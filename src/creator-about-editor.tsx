import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { CircleHelp, Handshake, Image, Link, ListOrdered, Package, Play, Text, UserRound } from 'lucide-react';
import { aboutBlocksSchema, maxAboutBlocks, newAboutBlock } from '../shared/creator-blocks.js';
import { editableAboutBlocks } from '../shared/creator-about-content.js';
import { validateCreatorWebsiteContent } from '../shared/creator-content-validation.js';
import type { AboutBlock, AboutBlockType, AboutDraft } from '../shared/creator-blocks.js';
import type { CreatorCatalog } from '../shared/creator-catalog.js';
import type { CreatorDesign } from '../shared/creator-design.js';
import type { SavedCreatorContent } from '../shared/creator-website.js';
import { api } from './api.js';
import { creatorAboutSections } from './creator-about.js';
import { CreatorWebsitePreview } from './creator-website.js';
import { creatorPreviewCollections, creatorThemeAttributes } from './creator-theme.js';
import { CreatorAboutFields, moveAboutItem } from './creator-about-fields.js';
import { CreatorDraftStatus } from './creator-draft-status.js';
import { creatorDraftRequest } from './creator-drafts.js';
import { useLocale } from './locale.js';
import { useCreatorDraft } from './use-creator-draft.js';
import './creator-about-editor.css';

const library = {
  introduction: [UserRound, 'Perkenalan', 'Introduction', 'Sapa pengunjung dan perkenalkan dirimu.', 'Welcome visitors and introduce yourself.'],
  story: [Text, 'Cerita', 'Story', 'Ceritakan pengalaman atau hal yang kamu sukai.', 'Share an experience or something you care about.'],
  gallery: [Image, 'Galeri', 'Gallery', 'Tampilkan beberapa foto yang bisa diperbesar.', 'Show photos visitors can enlarge.'],
  timeline: [ListOrdered, 'Perjalanan', 'Timeline', 'Susun momen penting dalam perjalananmu.', 'Put milestones from your journey in order.'],
  faq: [CircleHelp, 'Tanya jawab', 'FAQ', 'Jawab pertanyaan yang sering muncul.', 'Answer common questions from your audience.'],
  links: [Link, 'Tautan', 'Links', 'Arahkan pengunjung ke sumber atau situs lain.', 'Point visitors to other resources or sites.'],
  collaboration: [Handshake, 'Kolaborasi', 'Collaboration', 'Jelaskan peluang kerja sama dan cara menghubungimu.', 'Describe partnership opportunities and how to contact you.'],
  featured: [Package, 'Produk pilihan', 'Featured products', 'Sorot produk dari katalogmu.', 'Highlight products from your catalog.'],
  video: [Play, 'Video', 'Video', 'Bagikan video YouTube yang diputar atas pilihan pengunjung.', 'Share a YouTube video visitors can choose to play.'],
} as const;

const blockTypes = Object.keys(library) as AboutBlockType[];
const contentPath = '/account/creator/catalog/content';
const snapshot = (saved: SavedCreatorContent) => JSON.stringify(editableAboutBlocks(saved.content.about));
type EditorSnapshot = SavedCreatorContent & { fingerprint: string };

async function editorSnapshot(saved: SavedCreatorContent): Promise<EditorSnapshot> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(snapshot(saved)));
  const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  return { ...saved, fingerprint };
}
type Action = 'up' | 'down' | 'duplicate' | 'visibility' | 'remove';
type Translate = (id: string, en: string) => string;

const AboutBlockCard = memo(function AboutBlockCard({ block, index, total, removalCount, attempted, reveal, products, l, update, manage }: {
  block: AboutBlock; index: number; total: number; removalCount: number; attempted: boolean; reveal: number;
  products: CreatorCatalog['products']; l: Translate; update: (block: AboutBlock) => void; manage: (id: string, action: Action) => void;
}) {
  const [Icon, idName, enName] = library[block.type];
  const title = l(idName, enName);
  const [expanded, setExpanded] = useState(index === total - 1);
  useLayoutEffect(() => { if (reveal) setExpanded(true); }, [reveal]);
  const summary = block.type === 'story' && 'text' in block ? block.text :
    block.type === 'introduction' && 'text' in block ? block.text : title;
  return <section className="aw-card about-block" aria-labelledby={block.id + '-heading'} data-expanded={expanded}>
    <header className="aw-card-header"><div className="about-block-heading"><h3 id={block.id + '-heading'}><button type="button" className="about-block-toggle" aria-expanded={expanded}
      aria-controls={block.id + '-body'} onClick={() => setExpanded(value => !value)}><Icon aria-hidden="true" size={20} /> {title}
    </button></h3><small>{summary || l('Belum diisi', 'Not filled in')}</small></div>
      {block.hidden && <span className="aw-badge">{l('Disembunyikan', 'Hidden')}</span>}
    </header>
    {expanded && <div id={block.id + '-body'} className="aw-card-body about-block-body">
      <CreatorAboutFields block={block} products={products} update={update} attempted={attempted} reveal={reveal} l={l} />
      <div className="aw-actions about-block-actions">
        <button type="button" disabled={index === 0} onClick={() => manage(block.id, 'up')}>{l('Naikkan blok', 'Move block up')}</button>
        <button type="button" disabled={index === total - 1} onClick={() => manage(block.id, 'down')}>{l('Turunkan blok', 'Move block down')}</button>
        <button type="button" onClick={() => manage(block.id, 'visibility')}>{block.hidden ? l('Tampilkan', 'Show block') : l('Sembunyikan', 'Hide block')}</button>
        <details className="about-block-more"><summary>{l('Aksi lainnya', 'More actions')}</summary>
          <div className="about-block-more-items">
            <button type="button" disabled={total >= maxAboutBlocks} onClick={() => manage(block.id, 'duplicate')}>{l('Duplikat', 'Duplicate')}</button>
            <button type="button" disabled={removalCount >= maxAboutBlocks} onClick={() => manage(block.id, 'remove')}>{l('Hapus blok', 'Remove block')}</button>
          </div>
        </details>
      </div>
    </div>}
  </section>;
});

export function CreatorAboutEditor({ ownerId, active, catalog, design, onSaved, onPending }: {
  ownerId: string; active: boolean; catalog: CreatorCatalog; design: CreatorDesign;
  onSaved: (revision: string | null) => void; onPending: (pending: boolean) => void;
}) {
  const { language } = useLocale();
  const l = useCallback<Translate>((id, en) => language === 'id' ? id : en, [language]);
  const backup = useCreatorDraft(ownerId, 'about');
  const request = creatorDraftRequest(contentPath, ownerId);
  const [saved, setSaved] = useState<EditorSnapshot>();
  const [input, setInput] = useState<AboutDraft | null>();
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [revealBlock, setRevealBlock] = useState<{ id: string; revision: number }>();
  const [feedback, setFeedback] = useState<'load' | 'save' | 'saved' | 'invalid' | 'oversize' | 'backup' | 'discard'>();
  const [preview, setPreview] = useState(false);
  const [phone, setPhone] = useState(false);
  const addDialog = useRef<HTMLDialogElement>(null);
  const discardDialog = useRef<HTMLDialogElement>(null);
  const pending = input === undefined ? backup.initial : input;
  const current = useMemo((): AboutDraft | undefined => saved && ({
    version: 1, revision: saved.revision, baseline: saved.fingerprint, blocks: editableAboutBlocks(saved.content.about), removed: [],
  }), [saved]);
  const draft = pending ?? current;
  const storageLoading = backup.status === 'loading';
  const changed = Boolean(pending && current && pending.baseline !== current.baseline &&
    JSON.stringify(pending.blocks) !== JSON.stringify(current.blocks));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const next = await editorSnapshot(await api<SavedCreatorContent>(request, { signal: backup.signal() }));
      setSaved(next);
      setFeedback(value => value === 'load' ? undefined : value);
      return next;
    } catch {
      if (!backup.signal()?.aborted) setFeedback('load');
    } finally {
      if (!backup.signal()?.aborted) setLoading(false);
    }
  }, [request, backup.signal]);

  const read = useRef(load);
  read.current = load;
  useEffect(() => {
    if (active) void read.current();
  }, [active, catalog.contentRevision]);

  useEffect(() => onPending(pending !== null || storageLoading), [pending, storageLoading, onPending]);

  useEffect(() => {
    if (!pending || backup.status === 'stored' || input === undefined && backup.hasBackup) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [backup.hasBackup, backup.status, input, pending]);

  const latest = useRef(draft);
  latest.current = draft;
  const checkpoint = useRef(backup.checkpoint);
  checkpoint.current = backup.checkpoint;
  const apply = useCallback((next: AboutDraft) => {
    latest.current = next;
    setInput(next);
    setFeedback(current => current === 'load' ? current : undefined);
    checkpoint.current(next);
  }, []);
  const update = useCallback((block: AboutBlock) => {
    if (!latest.current) return;
    const current = latest.current;
    apply({ ...current, blocks: current.blocks.map(existing => existing.id === block.id ? block : existing) });
  }, [apply]);

  function focus(elementId: string, preventScroll = false) {
    requestAnimationFrame(() => document.getElementById(elementId)?.focus({ preventScroll }));
  }

  function reveal(id: string) {
    setRevealBlock(current => ({ id, revision: (current?.revision ?? 0) + 1 }));
  }

  const manage = useCallback((id: string, action: Action) => {
    const current = latest.current;
    if (!current) return;
    const index = current.blocks.findIndex(block => block.id === id);
    const block = current.blocks[index];
    if (!block) return;
    const blocks = [...current.blocks];
    if (action === 'duplicate') {
      const duplicate = { ...block, id: crypto.randomUUID() };
      blocks.splice(index + 1, 0, duplicate);
      apply({ ...current, blocks });
      reveal(duplicate.id);
      focus(duplicate.id + '-title', true);
    } else if (action === 'visibility') {
      update({ ...block, hidden: !block.hidden });
    } else if (action === 'remove') {
      blocks.splice(index, 1);
      apply({ ...current, blocks, removed: [...current.removed, { block, index }] });
      focus('about-undo', true);
    } else {
      apply({ ...current, blocks: moveAboutItem(blocks, index, action === 'up' ? -1 : 1) });
      focus(block.id + '-title', true);
    }
  }, [apply, update]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !pending || !saved || busy || changed || loading) return;
    const parsed = aboutBlocksSchema.safeParse(draft.blocks);
    setAttempted(true);
    if (!parsed.success) {
      const issue = parsed.error.issues[0]?.path ?? [];
      const block = typeof issue[0] === 'number' ? draft.blocks[issue[0]] : undefined;
      setPreview(false);
      setFeedback('invalid');
      if (block) {
        reveal(block.id);
        focus(block.id + '-' + issue.slice(1).join('-'));
      }
      return;
    }
    setBusy(true);
    setFeedback(undefined);
    const signal = backup.signal();
    try {
      await backup.persist(draft);
      if (signal?.aborted) return;
      const server = await editorSnapshot(await api<SavedCreatorContent>(request, { signal }));
      if (signal?.aborted) return;
      setSaved(server);
      const proposed = JSON.stringify(parsed.data);
      if (draft.baseline !== server.fingerprint && proposed !== snapshot(server)) return;
      if (!validateCreatorWebsiteContent({ ...server.content, about: parsed.data }).success) {
        setFeedback('oversize');
        return;
      }
      const { revision } = await api<{ revision: string | null }>(request, {
        method: 'PUT', data: { revision: server.revision, about: parsed.data }, signal,
      });
      if (signal?.aborted) return;
      setSaved(await editorSnapshot({ revision, content: { ...server.content, about: parsed.data } }));
      const result = await backup.persist(null);
      if (signal?.aborted) return;
      setInput(null);
      setAttempted(false);
      setFeedback(result === 'ready' ? 'saved' : 'backup');
      onSaved(revision);
    } catch (problem) {
      if (signal?.aborted) return;
      if ((problem as { status?: number }).status === 409) await read.current();
      setFeedback(previous => previous === 'load' ? previous : 'save');
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }

  async function discard() {
    setBusy(true);
    try {
      const result = await backup.persist(null);
      if (result === 'ready' || result === 'error' && !backup.hasBackup && input !== undefined) {
        setInput(null);
        setAttempted(false);
        setFeedback(undefined);
        discardDialog.current?.close();
        focus('about-add', true);
      } else setFeedback('discard');
    } finally { setBusy(false); }
  }

  const statusText = feedback === 'saved' ? l('Perubahan disimpan. Terbitkan dari Etalase.', 'Changes saved. Publish them from Storefront.')
    : feedback === 'backup' ? l('Perubahan disimpan. Cadangan lama masih ada di perangkat ini.', 'Changes saved. An older backup is still on this device.')
    : catalog.contentRevision !== catalog.publishedContentRevision ? l('Ada perubahan situs yang siap diterbitkan.', 'Saved website changes are ready to publish.') : '';
  const error = feedback === 'invalid' ? l('Periksa kolom yang ditandai sebelum menyimpan.', 'Check the highlighted fields before saving.')
    : feedback === 'oversize' ? l('Isi halaman terlalu panjang. Persingkat teks atau kurangi jumlah tautan dan foto.',
      'This page is too large. Shorten the text or remove some links or photos.')
    : feedback === 'save' ? l('Penyimpanan belum bisa dikonfirmasi. Coba lagi. Drafmu masih ada.', 'The save could not be confirmed. Try again. Your draft is still here.')
    : undefined;
  const publicProducts = catalog.products.filter(product => product.published);
  const shop = '/store/' + catalog.handle + '/shop';

  return <form className="about-editor" noValidate onSubmit={event => void save(event)}>
    {(!draft || storageLoading) && !feedback && <p role="status">{l('Membuka draf Tentang Saya…', 'Loading your About Me draft…')}</p>}
    {feedback === 'load' && <div className="aw-actions">
      <p role="alert" className="aw-error">{l('Konten tersimpan belum bisa dibuka.', 'Saved content could not be loaded.')}</p>
      <button type="button" disabled={loading} onClick={() => void read.current()}>{l('Coba lagi', 'Try again')}</button>
    </div>}
    {draft && !storageLoading && <>
      <div className="aw-actions about-editor-toolbar">
        <button id="about-add" type="button" disabled={busy || preview || draft.blocks.length >= maxAboutBlocks}
          onClick={() => addDialog.current?.showModal()}>{l('Tambah blok', 'Add block')}</button>
        <button type="button" aria-pressed={preview} onClick={() => {
          setPreview(value => !value);
          if (!preview) void read.current();
        }}>{preview ? l('Kembali mengedit', 'Back to editing') : l('Pratinjau', 'Preview')}</button>
        <button type="submit" className="aw-primary" disabled={busy || loading || !saved || !pending || changed}>{busy ? l('Menyimpan…', 'Saving…') : l('Simpan perubahan', 'Save changes')}</button>
        {pending && <button type="button" disabled={busy || backup.status === 'conflict'} onClick={() => discardDialog.current?.showModal()}>{l('Buang draf', 'Discard draft')}</button>}
      </div>
      <div className="about-editor-status">
        <CreatorDraftStatus status={backup.status} dirty={pending !== null}
          recovered={input === undefined && backup.initial !== null}
          retry={pending ? () => void backup.persist(pending) : undefined} />
        {error && <p className="aw-error" role="alert">{error}</p>}
        <p role="status">{statusText}</p>
      </div>
      {changed && current && <div className="aw-card about-conflict">
        <p role="alert">{l('Konten Tentang Saya tersimpan telah berubah. Tinjau versi tersimpan sebelum menggantinya dengan drafmu.',
          'Your saved About Me content changed. Review the saved version before replacing it with your draft.')}</p>
        <details><summary>{l('Tinjau versi tersimpan', 'Review the saved version')}</summary>
          <div className="creator-website" {...creatorThemeAttributes(design)}><div className="cw-container">
            {current.blocks.some(block => block.hidden) && <p>{l('Tinjauan ini juga menampilkan blok yang disembunyikan.',
              'This review also shows hidden blocks.')}</p>}
            {creatorAboutSections(current.blocks.map(block => ({ ...block, hidden: false })), publicProducts, shop, language)}
            {!current.blocks.length && <p>{l('Belum ada blok tersimpan.', 'There are no saved blocks.')}</p>}
          </div></div>
        </details>
        <button type="button" disabled={busy || loading} onClick={() => apply({ ...draft, baseline: current.baseline, revision: current.revision })}>
          {l('Gunakan draf saya', 'Use my draft')}
        </button>
      </div>}
      {preview && <div className="about-preview">
        <div className="aw-actions">
          <p>{l('Pratinjau pribadi', 'Private preview')}</p>
          <button type="button" aria-pressed={phone} onClick={() => setPhone(true)}>{l('Ponsel', 'Mobile')}</button>
          <button type="button" aria-pressed={!phone} onClick={() => setPhone(false)}>{l('Komputer', 'Desktop')}</button>
        </div>
        <div className="about-preview-site" data-preview-mobile={phone}>
          <CreatorWebsitePreview initialPage="about" mobile={phone} site={{
            ...saved?.content, name: catalog.name, design, products: publicProducts, about: draft.blocks,
            collections: creatorPreviewCollections(catalog.collections, publicProducts),
          }} />
        </div>
      </div>}
      <fieldset className="about-editor-blocks" hidden={preview} disabled={busy}>
        <legend className="about-sr-only">{l('Blok Tentang Saya', 'About Me blocks')}</legend>
        {!draft.blocks.length && <p>{l('Tambahkan blok untuk mulai menyusun halamanmu.', 'Add a block to start building your page.')}</p>}
        {draft.blocks.map((block, index) => <AboutBlockCard key={block.id} block={block} index={index}
          total={draft.blocks.length} removalCount={draft.removed.length} attempted={attempted}
          reveal={revealBlock?.id === block.id ? revealBlock.revision : 0}
          products={catalog.products} l={l} update={update} manage={manage} />)}
        {draft.removed.length > 0 && <div><button type="button" id="about-undo" disabled={draft.blocks.length >= maxAboutBlocks} onClick={() => {
          const removed = draft.removed.at(-1);
          if (!removed) return;
          const blocks = [...draft.blocks];
          blocks.splice(removed.index, 0, removed.block);
          apply({ ...draft, blocks, removed: draft.removed.slice(0, -1) });
          reveal(removed.block.id);
          focus(removed.block.id + '-title', true);
        }}>{l('Urungkan penghapusan', 'Undo removal')}</button></div>}
      </fieldset>
      <dialog ref={addDialog} className="aw-dialog about-add-dialog" aria-labelledby="about-add-title">
        <h2 id="about-add-title">{l('Pilih blok', 'Choose a block')}</h2>
        <div className="about-library">
          {blockTypes.map(type => {
            const [Icon, id, en, idInfo, enInfo] = library[type];
            return <button key={type} type="button" aria-label={l(id, en)} aria-describedby={'about-description-' + type} onClick={() => {
              const block = newAboutBlock(type);
              apply({ ...draft, blocks: [...draft.blocks, block] });
              addDialog.current?.close();
              focus(block.id + '-title');
            }}><Icon aria-hidden="true" size={22} /><span><strong>{l(id, en)}</strong>
              <small id={'about-description-' + type}>{l(idInfo, enInfo)}</small></span></button>;
          })}
        </div>
        <button type="button" onClick={() => addDialog.current?.close()}>{l('Batal', 'Cancel')}</button>
      </dialog>
      <dialog ref={discardDialog} className="aw-dialog" aria-labelledby="about-discard-title"
        onCancel={event => { if (busy) event.preventDefault(); }}>
        <h2 id="about-discard-title">{l('Buang draf Tentang Saya?', 'Discard the About Me draft?')}</h2>
        <p>{l('Perubahan pada perangkat ini akan dihapus.', 'This removes the changes on this device.')}</p>
        {feedback === 'discard' && <p className="aw-error" role="alert">{l('Cadangan belum bisa dihapus.', 'The draft backup could not be removed.')}</p>}
        <div className="aw-actions"><button type="button" autoFocus disabled={busy} onClick={() => discardDialog.current?.close()}>{l('Batal', 'Cancel')}</button>
          <button type="button" className="aw-danger" disabled={busy} onClick={() => void discard()}>{l('Buang draf', 'Discard draft')}</button></div>
      </dialog>
    </>}
  </form>;
}
