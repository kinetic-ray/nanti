import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowLeft, BarChart3, CircleCheck, Clock3, ExternalLink, Eye, FileText, LayoutDashboard, LogOut, Package, Palette, Plus, Settings, Store, UserRound } from 'lucide-react';
import type { CreatorCatalog } from '../shared/creator-catalog.js';
import { validateDesign } from '../shared/creator-design.js';
import { announceAuthChange } from './account.js';
import { AdminWorkspace, WorkspaceAnalytics, WorkspaceEmpty, WorkspaceHeading, WorkspaceLoading, WorkspaceStats, WorkspaceThumbnail, useWorkspaceSection } from './admin-workspace.js';
import { api, errorMessage } from './api.js';
import { CreatorProducts } from './creator-products.js';
import { CreatorDesignStudio } from './creator-studio.js';
import { CreatorIdentityEditor } from './creator-identity.js';
import { CreatorAboutEditor } from './creator-about-editor.js';
import { CreatorWebsitePreview } from './creator-website.js';
import { creatorPreviewCollections } from './creator-theme.js';
import type { SavedCreatorContent } from '../shared/creator-website.js';
import { LanguagePicker, useLocale } from './locale.js';
import { useCreatorDraft } from './use-creator-draft.js';
import { CreatorDraftStatus } from './creator-draft-status.js';
import { creatorDraftRequest } from './creator-drafts.js';
import './creator-workspace.css';

const path = '/account/creator/catalog';
const sections = ['overview', 'products', 'storefront', 'identity', 'about', 'appearance', 'preview', 'settings', 'analytics'] as const;

export function CreatorWorkspace({ ownerId, draft }: { ownerId: string; draft: unknown }) {
  const { language, t, date, error } = useLocale();
  const l = (id: string, en: string) => language === 'id' ? id : en;
  const section = useWorkspaceSection(sections, 'overview');
  const active = section.active;
  const [openedAppearance, setOpenedAppearance] = useState(active === 'appearance');
  const [startDraft, setStartDraft] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<CreatorCatalog>();
  const [loadFailure, setLoadFailure] = useState('');
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [reload, setReload] = useState(0);
  const [savedDesign, setSavedDesign] = useState(() => validateDesign(draft));
  const [previewContent, setPreviewContent] = useState<SavedCreatorContent['content']>();
  const [previewMobile, setPreviewMobile] = useState(false);
  const [identityPending, setIdentityPending] = useState(true);
  const [aboutPending, setAboutPending] = useState(true);
  const nameDraft = useCreatorDraft(ownerId, 'name');
  const [nameInput, setNameInput] = useState<string | null>();
  const pendingName = nameInput === undefined ? nameDraft.initial : nameInput;
  const unpublish = useRef<HTMLDialogElement>(null);
  const catalogRequest = useRef(0);
  const catalogLoadedAt = useRef(0);
  const requestedReload = useRef(0);

  useEffect(() => {
    if (active === 'appearance') setOpenedAppearance(true);
  }, [active]);

  useEffect(() => {
    if (active !== 'preview') return;
    const controller = new AbortController();
    void api<SavedCreatorContent>(creatorDraftRequest(path + '/content', ownerId), { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setPreviewContent(result.content); }).catch(() => {});
    return () => controller.abort();
  }, [active, ownerId, catalog?.contentRevision]);

  useEffect(() => {
    if (pendingName === null) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pendingName]);

  const load = useCallback(async (signal?: AbortSignal) => {
    const requestId = ++catalogRequest.current;
    try {
      const data = await api<CreatorCatalog>(creatorDraftRequest(path, ownerId), { signal });
      if (requestId === catalogRequest.current && !signal?.aborted) {
        catalogLoadedAt.current = Date.now();
        setCatalog(data);
        setLoadFailure('');
      }
    } catch (problem) {
      if (requestId === catalogRequest.current && !signal?.aborted) throw problem;
    }
  }, [ownerId]);

  useEffect(() => {
    if (active === 'analytics') return;
    if (active !== 'storefront' && requestedReload.current === reload && Date.now() - catalogLoadedAt.current < 5000) return;
    requestedReload.current = reload;
    const controller = new AbortController();
    void load(controller.signal).catch(problem => setLoadFailure(errorMessage(problem)));
    return () => controller.abort();
  }, [active, load, reload]);

  async function updateStore(operation: () => Promise<unknown>, feedback: string) {
    setBusy(true);
    setFailure('');
    setNotice('');
    try {
      await operation();
      setNotice(feedback);
      await load();
    } catch (problem) {
      setFailure(errorMessage(problem));
    } finally { setBusy(false); }
  }

  async function publish(published: boolean) {
    if (!catalog || (published && (identityPending || aboutPending))) return;
    await updateStore(async () => {
      await api(creatorDraftRequest(path + '/publication', ownerId), {
        method: 'PUT', data: { published, publicationRevision: catalog.publicationRevision },
      });
      unpublish.current?.close();
    }, t(published ? 'Storefront published.' : 'Storefront unpublished.'));
  }

  const identitySaved = useCallback((revision: string | null) => {
    setCatalog(current => current && { ...current, contentRevision: revision });
    void load().catch(problem => setFailure(errorMessage(problem)));
  }, [load]);

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get('name') ?? '').trim();
    if (!name) {
      setFailure(t('Enter a creator name.'));
      event.currentTarget.querySelector('input')?.focus();
      return;
    }
    setBusy(true);
    setFailure('');
    setNotice('');
    try {
      if (await nameDraft.persist(pendingName ?? name) === 'conflict') return;
      await api(creatorDraftRequest(path + '/settings', ownerId), { method: 'PATCH', data: { name }, signal: nameDraft.signal() });
      setCatalog(current => current && { ...current, name });
      await nameDraft.persist(null);
      setNameInput(null);
      setNotice(t('Storefront name saved.'));
      await load();
    } catch (problem) {
      setFailure(errorMessage(problem));
    } finally { setBusy(false); }
  }

  async function discardName() {
    setBusy(true);
    try {
      const result = await nameDraft.persist(null);
      if (result === 'ready' || (result === 'error' && !nameDraft.hasBackup)) setNameInput(null);
    } finally { setBusy(false); }
  }

  async function signOut() {
    setSigningOut(true);
    setFailure('');
    try {
      await api('/account/logout', { method: 'POST' });
      announceAuthChange();
      location.replace('/account?next=creator');
    } catch (problem) {
      setFailure(errorMessage(problem));
      setSigningOut(false);
    }
  }

  function addProduct() {
    setStartDraft(crypto.randomUUID());
    section.open('products');
  }

  const visible = catalog?.products.filter(product => product.published) ?? [];
  const liveProducts = visible.filter(product => product.live);
  const store = catalog ? '/store/' + catalog.handle : '';
  const isLive = Boolean(catalog?.publishedDesign);
  const hasUnpublishedChanges = Boolean(catalog?.hasUnpublishedChanges);
  const canPublish = visible.length > 0 || catalog?.contentRevision != null;
  const labels = {
    overview: t('Overview'), products: t('Products'), storefront: l('Etalase', 'Storefront'), appearance: t('Appearance'),
    identity: l('Identitas', 'Identity'),
    about: l('Tentang Saya', 'About Me'),
    preview: t('Storefront preview'), settings: l('Pengaturan', 'Settings'), analytics: l('Analitik', 'Analytics'),
  };
  const catalogSection = active !== 'analytics';
  return <AdminWorkspace name={l('Studio Kreator', 'Creator Studio')} section={section} language={language}
    items={[
      { id: 'overview', label: labels.overview, icon: LayoutDashboard },
      { id: 'products', label: labels.products, icon: Package },
      { id: 'storefront', label: labels.storefront, icon: Store },
      { id: 'identity', label: labels.identity, icon: UserRound },
      { id: 'about', label: labels.about, icon: FileText },
      { id: 'appearance', label: labels.appearance, icon: Palette },
      { id: 'preview', label: labels.preview, icon: Eye, hidden: true },
      { id: 'analytics', label: labels.analytics, icon: BarChart3 },
      { id: 'settings', label: labels.settings, icon: Settings },
    ]}
    account={catalog?.name ?? l('Kreator', 'Creator')}
    accountActions={<>
      <a href="/app"><ArrowLeft size={16} aria-hidden="true" />{t('Back to wishlists')}</a>
      <a href="/account"><UserRound size={16} aria-hidden="true" />{t('Account')}</a>
      <button type="button" disabled={signingOut} onClick={() => void signOut()}><LogOut size={16} aria-hidden="true" />{l('Keluar', 'Sign out')}</button>
    </>}
    secondaryActions={<LanguagePicker />}>
    {catalogSection && !catalog && <>
      <WorkspaceHeading title={labels[active]} />
      {loadFailure ? <div className="aw-error aw-actions" role="alert">
        <span>{error(loadFailure)}</span>
        {loadFailure === 'Sign in to continue.' ? <a href="/account?next=creator">{t('Sign in again')}</a>
          : <button type="button" onClick={() => { setLoadFailure(''); setReload(value => value + 1); }}>{t('Try again')}</button>}
      </div> : <WorkspaceLoading label={t('Loading your storefront…')} />}
    </>}
    {failure && !unpublish.current?.open && <p className="aw-error" role="alert">{error(failure)} {failure === 'Sign in to continue.'
      ? <a href="/account?next=creator">{t('Sign in again')}</a> : <button type="button"
        onClick={() => { setFailure(''); void load().catch(problem => setFailure(errorMessage(problem))); }}>{t('Try again')}</button>}</p>}
    {catalog && <>
      {active === 'overview' && <>
        <WorkspaceHeading title={labels.overview}
          description={l('Pantau katalog dan aktivitas produk etalasemu.', 'Review your catalog and recent storefront product activity.')}
          action={<button type="button" className="aw-primary" onClick={addProduct}><Plus size={17} aria-hidden="true" />{t('Add product')}</button>} />
        <WorkspaceStats locale={language === 'id' ? 'id-ID' : 'en-US'} items={[
          { label: l('Total produk', 'Total products'), value: catalog.products.length, icon: Package },
          { label: l('Produk terbit', 'Published products'), value: liveProducts.length, icon: CircleCheck },
          { label: l('Produk belum tayang', 'Products not live'), value: catalog.products.length - liveProducts.length, icon: FileText },
        ]} />
        <section className="aw-card" aria-labelledby="creator-activity">
          <header className="aw-card-header"><div><h2 id="creator-activity">{l('Aktivitas produk terbaru', 'Recent product activity')}</h2>
            <p>{l('Produk yang terakhir ditambahkan ke katalog.', 'Products most recently added to your catalog.')}</p></div>
            <button type="button" onClick={() => section.open('products')}>{t('Manage products')}</button>
          </header>
          {catalog.products.length ? <ul className="aw-activity">{catalog.products.slice(0, 5).map(item => <li key={item.id}>
            <WorkspaceThumbnail name={item.title} image={item.image} />
            <div><strong>{item.title}</strong><p className="aw-muted">{l('Ditambahkan ke katalog', 'Added to catalog')}</p></div>
            <span className="aw-badge" data-live={item.live}>{item.live ? t('Published') : item.published
              ? l('Siap diterbitkan', 'Ready to publish') : t('Draft')}</span>
            {item.createdAt && <time dateTime={item.createdAt}>{date(item.createdAt)}</time>}
          </li>)}</ul> : <WorkspaceEmpty icon={Clock3} title={l('Belum ada aktivitas produk', 'No product activity yet')}
            description={l('Produk yang kamu tambahkan akan muncul di sini.', 'Products you add will appear here.')} />}
        </section>
        <section className="aw-card"><header className="aw-card-header">
          <div><h2>{catalog.name}</h2><p>{l('Etalase kreator', 'Creator storefront')}</p></div>
          <div className="aw-actions"><span className="aw-badge" data-live={isLive}>{t(isLive ? 'Storefront live' : 'Storefront private')}</span>
            <button type="button" onClick={() => section.open('storefront')}>{l('Kelola etalase', 'Manage storefront')}</button></div>
        </header></section>
      </>}
      <div hidden={active !== 'products'}>
        <CreatorProducts ownerId={ownerId} active={active === 'products'} catalog={catalog} load={load}
          openPublishing={() => section.open('storefront')} startDraft={startDraft} />
      </div>
      <div hidden={active !== 'identity'}>
        <WorkspaceHeading title={labels.identity} description={l('Atur cara kamu memperkenalkan diri di situsmu.',
          'Manage how you introduce yourself on your creator website.')} />
        <CreatorIdentityEditor ownerId={ownerId} onSaved={identitySaved} onPending={setIdentityPending} />
      </div>
      <div hidden={active !== 'about'}>
        <WorkspaceHeading title={labels.about} description={l('Susun cerita, foto, dan tautan untuk memperkenalkan dirimu.',
          'Arrange stories, photos, and links to introduce yourself.')} />
        <CreatorAboutEditor ownerId={ownerId} active={active === 'about'} catalog={catalog} design={savedDesign}
          onSaved={identitySaved} onPending={setAboutPending} />
      </div>
      {openedAppearance && <div hidden={active !== 'appearance'}>
        <WorkspaceHeading title={labels.appearance} description={l('Atur desain dan urutan konten etalase.', 'Customize your storefront design and section order.')} />
        <CreatorDesignStudio ownerId={ownerId} draft={draft} publishedDesign={catalog.publishedDesign} contentRevision={catalog.contentRevision}
          catalog={{ name: catalog.name, products: visible, collections: catalog.collections }} onSaved={design => {
            setSavedDesign(design);
            void load().catch(problem => setFailure(errorMessage(problem)));
          }} />
      </div>}
      {active === 'preview' && <>
        <WorkspaceHeading title={labels.preview}
          description={l('Pratinjau pribadi untuk desain tersimpan dan produk yang dipilih untuk terbit.',
            'Private preview of your saved design and products selected for publication.')}
          action={<button type="button" onClick={() => section.open('storefront')}>{l('Kembali ke etalase', 'Back to storefront settings')}</button>} />
        <div className="aw-actions" role="group" aria-label={l('Ukuran pratinjau', 'Preview size')}>
          <button type="button" aria-pressed={!previewMobile} onClick={() => setPreviewMobile(false)}>{l('Komputer', 'Desktop')}</button>
          <button type="button" aria-pressed={previewMobile} onClick={() => setPreviewMobile(true)}>{l('Ponsel', 'Mobile')}</button>
        </div>
        <div className={'studio-preview-frame studio-preview-' + (previewMobile ? 'mobile' : 'desktop')}>
          <CreatorWebsitePreview mobile={previewMobile} site={{ ...previewContent, name: catalog.name, design: savedDesign, products: visible,
            collections: creatorPreviewCollections(catalog.collections, visible) }} />
        </div>
      </>}
      {active === 'storefront' && <>
        <WorkspaceHeading title={labels.storefront} description={l('Kelola nama dan publikasi etalasemu.', 'Manage your storefront name and publication.')}
          action={<button type="button" onClick={() => section.open('preview')}><Eye size={17} aria-hidden="true" />{t('Preview storefront')}</button>} />
        <div className="aw-section-stack">
          <section className="aw-card" aria-labelledby="storefront-publication">
            <header className="aw-card-header"><h2 id="storefront-publication">{t('Storefront visibility')}</h2>
              <span className="aw-badge" data-live={isLive}>{t(isLive ? 'Storefront live' : 'Storefront private')}</span></header>
            <div className="aw-card-body aw-section-stack">
              <p>{t('{published} of {total} products are published.', { published: liveProducts.length, total: catalog.products.length })}</p>
              {hasUnpublishedChanges && <p>{l('Perubahan situs sudah tersimpan dan siap diterbitkan.',
                'Saved website changes are ready to publish.')}</p>}
              {identityPending && <p>{l('Selesaikan draf identitas di perangkat ini sebelum menerbitkan.',
                'Finish your local identity draft before publishing.')}</p>}
              {aboutPending && <p>{l('Selesaikan draf Tentang Saya di perangkat ini sebelum menerbitkan.',
                'Finish your local About Me draft before publishing.')}</p>}
              {!visible.length && <p>{t(catalog.products.length ? 'Publish a product from your catalog to show it here.' : 'Add your first product to get started.')}</p>}
              {notice && <p className="aw-notice" role="status">{notice}</p>}
              {isLive && <p className="aw-public-link"><a href={store} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={16} aria-hidden="true" />{t('View live storefront')}</a></p>}
              <div className="aw-actions">
                {!isLive && canPublish && <button className="aw-primary" type="button" disabled={busy || identityPending || aboutPending} onClick={() => void publish(true)}>{t('Publish storefront')}</button>}
                {identityPending && <button type="button" onClick={() => section.open('identity')}>{l('Buka identitas', 'Open identity')}</button>}
                {aboutPending && <button type="button" onClick={() => section.open('about')}>{l('Buka Tentang Saya', 'Open About Me')}</button>}
                {!visible.length && <button type="button" onClick={() => section.open('products')}>{t('Manage products')}</button>}
                {hasUnpublishedChanges && <button className="aw-primary" type="button" disabled={busy || identityPending || aboutPending}
                  onClick={() => void publish(true)}>{l('Terbitkan perubahan tersimpan', 'Publish saved changes')}</button>}
                {isLive && <button type="button" disabled={busy} onClick={() => { setFailure(''); unpublish.current?.showModal(); }}>{t('Unpublish storefront')}</button>}
              </div>
            </div>
          </section>
          <form className="aw-card" onSubmit={event => void saveSettings(event)}>
            <header className="aw-card-header"><h2>{t('Storefront settings')}</h2></header>
            <div className="aw-card-body aw-section-stack">
              <label className="aw-field">{t('Storefront name')}
                <input name="name" value={pendingName ?? catalog.name} required maxLength={100}
                  disabled={busy || nameDraft.status === 'loading'} onChange={event => {
                    setNameInput(event.target.value);
                    nameDraft.checkpoint(event.target.value);
                  }}
                  aria-describedby="storefront-name-hint" />
                <small id="storefront-name-hint">{l('Pengunjung melihat nama ini setelah kamu menerbitkan etalase.',
                  'Visitors see this name after you publish your storefront.')}</small>
              </label>
              <CreatorDraftStatus status={nameDraft.status} dirty={pendingName !== null} recovered={nameInput === undefined && nameDraft.initial !== null}
                retry={pendingName === null ? undefined : () => void nameDraft.persist(pendingName)} />
              <div className="aw-actions">
                <button type="submit" disabled={busy || nameDraft.status === 'loading' || nameDraft.status === 'conflict'}>{t('Save name')}</button>
                {(pendingName !== null || nameDraft.hasBackup) && <button type="button"
                  disabled={busy || nameDraft.status === 'conflict'} onClick={() => void discardName()}>
                  {l('Buang perubahan nama', 'Discard name changes')}
                </button>}
              </div>
            </div>
          </form>
        </div>
        <dialog ref={unpublish} className="aw-dialog" aria-labelledby="unpublish-storefront-title"
          onCancel={event => { if (busy) event.preventDefault(); }}>
          <h2 id="unpublish-storefront-title">{t('Unpublish storefront')}</h2>
          <p>{l('Pengunjung tidak bisa membuka etalase sampai kamu menerbitkannya lagi.', 'Visitors cannot open your storefront until you publish it again.')}</p>
          {failure && <p className="aw-error" role="alert">{error(failure)}</p>}
          <div className="aw-actions">
            <button type="button" autoFocus disabled={busy} onClick={() => unpublish.current?.close()}>{t('Cancel')}</button>
            <button type="button" className="aw-danger" disabled={busy} onClick={() => void publish(false)}>{t('Unpublish storefront')}</button>
          </div>
        </dialog>
      </>}
      {active === 'settings' && <>
        <WorkspaceHeading title={labels.settings} description={l('Kelola profil kreator dan akun Nanti.', 'Manage your creator profile and Nanti account.')} />
        <div className="aw-section-stack">
          <section className="aw-card"><header className="aw-card-header"><h2>{l('Profil kreator', 'Creator profile')}</h2></header>
            <div className="aw-card-body aw-actions"><strong>{catalog.name}</strong>
              <button type="button" onClick={() => section.open('storefront')}>{l('Ubah nama etalase', 'Change storefront name')}</button></div>
          </section>
          <section className="aw-card"><header className="aw-card-header"><h2>{l('Akun Nanti', 'Nanti account')}</h2></header>
            <div className="aw-card-body aw-section-stack"><p>{l('Kelola nama akun, metode masuk, dan kata sandi dari pengaturan akun.', 'Manage your account name, sign-in methods, and password in account settings.')}</p>
              <div><a href="/account" className="aw-button">{l('Buka pengaturan akun', 'Open account settings')}</a></div>
            </div>
          </section>
        </div>
      </>}
    </>}
    {active === 'analytics' && <WorkspaceAnalytics language={language} />}
  </AdminWorkspace>;
}
