import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Copy, Eye, EyeOff, Package, Pencil, Plus, Search, Star, Trash2 } from 'lucide-react';
import type { CatalogProduct, CreatorCatalog, CreatorCollection, CreatorProductInput } from '../shared/creator-catalog.js';
import { affiliateDestination, normalizeCreatorPrice, productPriceMinor } from '../shared/creator-product-entry.js';
import type { ProductImport } from '../shared/product-import.js';
import { currencies } from '../shared/wishlist.js';
import type { Currency } from '../shared/wishlist.js';
import { api, errorMessage } from './api.js';
import { creatorJpeg, photoDataUrl, validateCreatorPhoto } from './creator-photo.js';
import { useLocale } from './locale.js';
import { productSource, productSources as sources } from './workspace-product-source.js';
import { WorkspaceEmpty, WorkspaceHeading, WorkspacePagination, WorkspaceThumbnail } from './admin-workspace.js';
import { creatorDraftRequest, listProductDrafts, maxCreatorDraftPhoto, restoreProductDraftPhoto, stripProductLinkCredentials } from './creator-drafts.js';
import type { ProductDraft } from './creator-drafts.js';
import { useCreatorDraft } from './use-creator-draft.js';
import { CreatorDraftStatus } from './creator-draft-status.js';
import { CreatorCollections, CreatorCollectionAssignment } from './creator-collections.js';
import './creator-product-management.css';

const base = '/account/creator/catalog/products';
const pageSize = 10;
type Edit = { id: string; item?: CatalogProduct; copy?: CatalogProduct; sourceId?: string; copiedPhoto?: Blob };
const sorts = ['recent', 'oldest', 'name', 'price'] as const;
type Sort = typeof sorts[number];

export function CreatorProducts({ ownerId, active, catalog, load, openPublishing, startDraft }: {
  ownerId: string;
  active: boolean;
  catalog: CreatorCatalog;
  load: () => Promise<void>;
  openPublishing: () => void;
  startDraft: string | null;
}) {
  const { language, locale, money, t, error } = useLocale();
  const l = (id: string, en: string) => language === 'id' ? id : en;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [source, setSource] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [collectionFilter, setCollectionFilter] = useState('');
  const [manageCollections, setManageCollections] = useState(false);
  const [sort, setSort] = useState<Sort>('recent');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [editor, setEditor] = useState<Edit | null>(null);
  const [deleting, setDeleting] = useState<CatalogProduct | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  const [showPublishLink, setShowPublishLink] = useState(false);
  const previousDraft = useRef<string | null>(null);
  const checkedRecovery = useRef(false);
  const [multipleDrafts, setMultipleDrafts] = useState(false);
  const [duplicateDrafts, setDuplicateDrafts] = useState<Edit[]>([]);
  const editTrigger = useRef<string | null>(null);
  const listScroll = useRef(0);
  const add = useRef<HTMLButtonElement>(null);
  const confirmation = useRef<HTMLDialogElement>(null);
  const cancelDelete = useRef<HTMLButtonElement>(null);
  const tableLabel = t('Products');
  const productFailure = failure === 'Each product needs a name, photo, and HTTPS affiliate link before publishing.'
    ? l('Lengkapi nama, foto, dan tautan afiliasi HTTPS untuk semua produk yang akan diterbitkan.',
      'Each product needs a name, photo, and HTTPS affiliate link before publishing.')
    : error(failure);
  const search = query.trim().toLocaleLowerCase(locale);
  const collections = catalog.collections ?? [];
  const categories = [...new Set(catalog.products.map(item => item.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, locale));
  const filteredCollection = collections.find(collection => collection.id === collectionFilter);
  const products = catalog.products.filter(item =>
    (filter === 'all' || item.published === (filter === 'published')) &&
    (source === 'all' || productSource(item.url) === source) &&
    (!categoryFilter || item.category === categoryFilter) &&
    (!filteredCollection || filteredCollection.productIds.includes(item.id)) &&
    [item.title, item.category, item.description, item.color, item.productType].some(value => value?.toLocaleLowerCase(locale).includes(search)));
  if (sort === 'oldest') products.reverse();
  if (sort === 'name') products.sort((a, b) => a.title.localeCompare(b.title, locale));
  if (sort === 'price') {
    products.sort((a, b) => {
      if (a.priceMinor == null || b.priceMinor == null) return Number(a.priceMinor == null) - Number(b.priceMinor == null);
      return (a.currency ?? '').localeCompare(b.currency ?? '') || a.priceMinor - b.priceMinor;
    });
  }
  const pages = Math.max(1, Math.ceil(products.length / pageSize));
  const currentPage = Math.min(page, pages);
  const rows = products.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const chosen = rows.filter(item => selected.includes(item.id));

  useEffect(() => {
    if (!startDraft || startDraft === previousDraft.current) return;
    previousDraft.current = startDraft;
    setNotice('');
    setManageCollections(false);
    setEditor(current => current ?? { id: startDraft });
  }, [startDraft]);

  useEffect(() => {
    if (!active || checkedRecovery.current) return;
    let cancelled = false;
    void listProductDrafts(ownerId).then(kinds => {
      if (cancelled) return;
      checkedRecovery.current = true;
      const drafts = kinds.flatMap<Edit>(kind => {
        if (kind === 'product:create') return [{ id: crypto.randomUUID() }];
        if (kind.startsWith('product:duplicate:')) return [{ id: crypto.randomUUID(), sourceId: kind.slice(18) }];
        const item = catalog.products.find(product => kind === 'product:edit:' + product.id);
        return item ? [{ id: item.id, item }] : [];
      });
      if (drafts.length === 1) setEditor(current => current ?? drafts[0]!);
      setDuplicateDrafts(drafts.filter(draft => draft.sourceId));
      setMultipleDrafts(drafts.length > 1);
    }, () => {
      if (!cancelled) checkedRecovery.current = true;
    });
    return () => { cancelled = true; };
  }, [active, catalog.products, ownerId]);

  useEffect(() => {
    if (deleting) {
      confirmation.current?.showModal();
      cancelDelete.current?.focus();
    } else confirmation.current?.close();
  }, [deleting]);

  function resetPage(next = 1) {
    setPage(next);
    setSelected([]);
  }

  async function mutate(ids: string[], action: 'publish' | 'draft' | 'delete') {
    setBusy(true);
    setFailure('');
    setNotice('');
    setShowPublishLink(false);
    try {
      if (action === 'delete') {
        await api(creatorDraftRequest(base + '/' + ids[0], ownerId), { method: 'DELETE' });
        setDeleting(null);
      } else if (ids.length === 1) {
        await api(creatorDraftRequest(base + '/' + ids[0] + '/publication', ownerId), { method: 'PUT', data: { published: action === 'publish' } });
      } else {
        await api(creatorDraftRequest('/account/creator/catalog/bulk-publication', ownerId), {
          method: 'POST', data: { ids, published: action === 'publish' },
        });
      }
      setSelected([]);
      const pendingStore = action === 'publish' && !catalog.publishedDesign;
      setShowPublishLink(pendingStore);
      setNotice(action === 'delete' ? t('Product deleted.') : action === 'draft'
        ? ids.length > 1 ? l('Produk dipindahkan ke draf.', 'Products moved to draft.') : t('Product unpublished.')
        : pendingStore ? l('Terbitkan etalase agar produk dapat dilihat pengunjung.', 'Publish your storefront to make these products visible.')
          : ids.length > 1 ? l('Produk diterbitkan.', 'Products published.') : t('Product published.'));
      await load();
      if (action === 'delete') requestAnimationFrame(() => add.current?.focus());
    } catch (problem) {
      setFailure(errorMessage(problem));
    } finally { setBusy(false); }
  }

  function openEditor(item?: CatalogProduct) {
    editTrigger.current = item?.id ?? null;
    listScroll.current = window.scrollY;
    setFailure('');
    setNotice('');
    setEditor(item ? { id: item.id, item } : { id: crypto.randomUUID() });
  }

  async function duplicate(item: CatalogProduct) {
    setBusy(true);
    setFailure('');
    setNotice('');
    listScroll.current = window.scrollY;
    editTrigger.current = item.id;
    try {
      let copiedPhoto: Blob | undefined;
      if (item.image) {
        try {
          const response = await fetch(creatorDraftRequest(item.image, ownerId), { redirect: 'error', cache: 'no-store' });
          if (response.ok) copiedPhoto = await response.blob();
        } catch { /* Metadata is still useful when the photo is unavailable. */ }
      }
      setEditor({ id: crypto.randomUUID(), sourceId: item.id, copy: item, copiedPhoto });
    } finally { setBusy(false); }
  }

  async function feature(item: CatalogProduct) {
    setBusy(true);
    setFailure('');
    try {
      const { title, url, description, category, priceMinor, currency, productType, color, featured, editRevision } = item;
      await api(creatorDraftRequest(base + '/' + item.id, ownerId), {
        method: 'PATCH', data: { title, url, description, category, priceMinor, currency, productType, color,
          featured: !featured, revision: editRevision },
      });
      await load();
      setNotice(featured ? l('Produk tidak lagi diunggulkan.', 'Product removed from featured picks.') :
        l('Produk diunggulkan.', 'Product featured.'));
    } catch (problem) {
      setFailure(errorMessage(problem));
    } finally { setBusy(false); }
  }

  function closeEditor() {
    setEditor(null);
    requestAnimationFrame(() => {
      const trigger = editTrigger.current ? document.getElementById('edit-' + editTrigger.current) : null;
      window.scrollTo({ top: listScroll.current, behavior: 'instant' });
      (trigger ?? add.current)?.focus({ preventScroll: true });
    });
  }

  return <section className="creator-product-management">
    {manageCollections && !editor ? <CreatorCollections ownerId={ownerId} catalog={catalog} load={load}
      close={() => setManageCollections(false)} /> : <>
    <WorkspaceHeading title={editor ? t(editor.item ? 'Edit product' : 'Add product') : tableLabel}
      description={editor ? undefined : l('Kelola produk yang tampil di etalasemu.', 'Manage the products shown in your storefront.')}
      action={!editor && <div className="aw-actions"><button type="button" onClick={() => setManageCollections(true)}>
        {l('Kelola koleksi', 'Manage collections')}</button><button type="button" className="aw-primary" ref={add} onClick={() => openEditor()}>
        <Plus size={17} aria-hidden="true" />{t('Add product')}
      </button></div>} />
    {editor ? <ProductDraftEditor key={editor.id} ownerId={ownerId} entry={editor}
      categories={categories} collections={collections}
      close={closeEditor} saved={async another => {
        setNotice(t('Product saved.'));
        setDuplicateDrafts(current => current.filter(draft => draft.sourceId !== editor.sourceId));
        if (another) setEditor({ id: crypto.randomUUID() });
        else closeEditor();
        try { await load(); } catch (problem) { setFailure(errorMessage(problem)); }
      }} /> : <div className="aw-section-stack">
        {multipleDrafts && <p role="status">{l('Ada beberapa draf di perangkat ini. Pilih Tambah produk atau buka produk yang ingin kamu lanjutkan.',
          'Several drafts are on this device. Choose Add product or open the product you want to continue editing.')}</p>}
      {duplicateDrafts.map(draft => <div className="aw-actions" key={draft.sourceId}>
        <button type="button" onClick={() => setEditor(draft)}>{l('Lanjutkan draf duplikat', 'Resume duplicate draft')}
          {catalog.products.find(item => item.id === draft.sourceId)?.title && ' · ' + catalog.products.find(item => item.id === draft.sourceId)?.title}
        </button>
      </div>)}
      {failure && !deleting && <p className="aw-error" role="alert">{productFailure} {failure === 'Sign in to continue.'
        ? <a href="/account?next=creator">{t('Sign in again')}</a>
        : <button type="button" onClick={() => { setFailure(''); void load().catch(problem => setFailure(errorMessage(problem))); }}>{t('Try again')}</button>}</p>}
      {notice && <div className="aw-notice aw-actions"><span role="status">{notice}</span>
        {showPublishLink && !catalog.publishedDesign && <button type="button" onClick={openPublishing}>{l('Buka pengaturan etalase', 'Open storefront settings')}</button>}
      </div>}
      <div className="aw-card">
        <div className="aw-filter-row">
          <label className="aw-field">{t('Search products')}<span className="aw-search"><Search size={16} aria-hidden="true" />
            <input type="search" value={query} placeholder={l('Nama', 'Name')}
              onChange={event => { setQuery(event.target.value); resetPage(); }} />
          </span></label>
          <div className="aw-field"><label htmlFor="catalog-status">{t('Status')}</label>
            <select id="catalog-status" value={filter} onChange={event => { setFilter(event.target.value); resetPage(); }}>
              <option value="all">{l('Semua status', 'All statuses')}</option>
              <option value="draft">{t('Draft')}</option><option value="published">{t('Published')}</option>
            </select>
          </div>
          <div className="aw-field"><label htmlFor="catalog-source">{l('Sumber', 'Source')}</label>
            <select id="catalog-source" value={source} onChange={event => { setSource(event.target.value); resetPage(); }}>
              <option value="all">{l('Semua sumber', 'All sources')}</option>
              {Object.entries(sources).map(([value, label]) => <option key={value} value={value}>{value === 'other' ? l(label, 'Other') : label}</option>)}
            </select>
          </div>
          {categories.length > 0 && <div className="aw-field"><label htmlFor="catalog-category-filter">{l('Kategori', 'Category')}</label>
            <select id="catalog-category-filter" value={categoryFilter} onChange={event => { setCategoryFilter(event.target.value); resetPage(); }}>
              <option value="">{l('Semua kategori', 'All categories')}</option>
              {categories.map(name => <option key={name}>{name}</option>)}
            </select>
          </div>}
          {collections.length > 0 && <div className="aw-field"><label htmlFor="catalog-collection-filter">{l('Koleksi', 'Collection')}</label>
            <select id="catalog-collection-filter" value={filteredCollection?.id ?? ''} onChange={event => { setCollectionFilter(event.target.value); resetPage(); }}>
              <option value="">{l('Semua koleksi', 'All collections')}</option>
              {collections.map(collection => <option key={collection.id} value={collection.id}>{collection.name}</option>)}
            </select>
          </div>}
          <div className="aw-field"><label htmlFor="catalog-sort">{l('Urutkan', 'Sort')}</label>
            <select id="catalog-sort" value={sort} onChange={event => { setSort(event.target.value as Sort); resetPage(); }}>
              <option value="recent">{l('Terbaru', 'Newest')}</option>
              <option value="oldest">{l('Terlama', 'Oldest')}</option>
              <option value="name">{l('Nama A–Z', 'Name A–Z')}</option>
              <option value="price">{l('Harga per mata uang', 'Price by currency')}</option>
            </select>
          </div>
        </div>
        {chosen.length > 0 && <div className="aw-card-header aw-actions">
          <span role="status">{chosen.length} {l('dipilih', 'selected')}</span>
          <div className="aw-actions">
            <button type="button" disabled={busy || chosen.every(item => item.published)}
              onClick={() => void mutate(chosen.map(item => item.id), 'publish')}>{t('Publish')}</button>
            <button type="button" disabled={busy || chosen.every(item => !item.published)}
              onClick={() => void mutate(chosen.map(item => item.id), 'draft')}>{l('Jadikan draf', 'Move to draft')}</button>
            <button type="button" disabled={busy} onClick={() => setSelected([])}>{l('Hapus pilihan', 'Clear selection')}</button>
          </div>
          <CreatorCollectionAssignment ownerId={ownerId} collections={collections} ids={chosen.map(item => item.id)}
            disabled={busy} onBusy={setBusy} onDone={async message => { setNotice(message); setSelected([]); await load(); }} />
        </div>}
        {rows.length ? <>
          <div className="aw-table-scroll" role="region" aria-label={tableLabel} tabIndex={0}>
            <table className="aw-table aw-creator-table" role="table">
              <thead role="rowgroup"><tr role="row">
                <th scope="col" role="columnheader"><label className="aw-check-target"><input type="checkbox" disabled={busy}
                  aria-label={l('Pilih semua produk di halaman ini', 'Select all products on this page')}
                  checked={chosen.length === rows.length} ref={input => { if (input) input.indeterminate = chosen.length > 0 && chosen.length < rows.length; }}
                  onChange={event => setSelected(event.target.checked ? rows.map(item => item.id) : [])} />
                  <span aria-hidden="true">{l('Pilih semua di halaman ini', 'Select all on this page')}</span></label></th>
                <th scope="col" role="columnheader">{t('Product name')}</th><th scope="col" role="columnheader">{t('Price')}</th>
                <th scope="col" role="columnheader">{l('Sumber', 'Source')}</th><th scope="col" role="columnheader">{t('Status')}</th>
                <th scope="col" role="columnheader">{l('Tindakan', 'Actions')}</th>
              </tr></thead>
              <tbody role="rowgroup">{rows.map(item => {
                const merchant = productSource(item.url);
                const visibility = t(item.published ? 'Unpublish' : 'Publish');
                return <tr key={item.id} role="row">
                  <td role="cell"><label className="aw-check-target"><input type="checkbox" checked={selected.includes(item.id)} disabled={busy}
                    aria-label={l('Pilih ', 'Select ') + item.title}
                    onChange={event => setSelected(current => event.target.checked ? [...current, item.id] : current.filter(id => id !== item.id))} /></label></td>
                  <td className="aw-product-cell" role="cell"><div className="aw-product-name"><WorkspaceThumbnail image={item.image} name={item.title} />
                    <div><strong>{item.title}</strong>{item.category && <small>{item.category}</small>}
                      {item.featured && <small>{l('Unggulan', 'Featured')}</small>}
                      {collections.filter(collection => collection.productIds.includes(item.id)).map(collection => <small key={collection.id}>{collection.name}</small>)}
                    </div>
                  </div></td>
                  <td className="aw-nowrap" role="cell">{item.priceMinor != null && item.currency ? money(item.priceMinor, item.currency) : '—'}</td>
                  <td role="cell">{merchant === 'other' ? l('Lainnya', 'Other') : sources[merchant]}</td>
                  <td role="cell"><span className="aw-badge" data-live={item.published}>{t(item.published ? 'Published' : 'Draft')}</span></td>
                  <td role="cell"><div className="aw-table-actions creator-product-actions">
                    <button type="button" id={'edit-' + item.id} className="aw-icon-button" disabled={busy} title={t('Edit')} aria-label={t('Edit') + ' ' + item.title}
                      onClick={() => openEditor(item)}><Pencil size={16} aria-hidden="true" /></button>
                    <details className="creator-product-more"><summary aria-label={l('Tindakan lainnya untuk ', 'More actions for ') + item.title}>{l('Lainnya', 'More')}</summary><div className="creator-product-more-list">
                    <button type="button" className="aw-icon-button" disabled={busy} title={l('Duplikat', 'Duplicate')}
                      aria-label={l('Duplikat ', 'Duplicate ') + item.title} onClick={() => void duplicate(item)}><Copy size={16} aria-hidden="true" /></button>
                    <button type="button" className="aw-icon-button" disabled={busy} title={l('Unggulan', 'Featured')}
                      aria-label={l('Unggulkan ', 'Feature ') + item.title} aria-pressed={Boolean(item.featured)}
                      onClick={() => void feature(item)}><Star size={16} fill={item.featured ? 'currentColor' : 'none'} aria-hidden="true" /></button>
                    <button type="button" className="aw-icon-button" disabled={busy} title={visibility} aria-label={visibility + ' ' + item.title}
                      onClick={() => void mutate([item.id], item.published ? 'draft' : 'publish')}>
                      {item.published ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                    </button>
                    <button type="button" className="aw-icon-button aw-delete" disabled={busy} title={t('Delete')} aria-label={t('Delete') + ' ' + item.title}
                      onClick={() => { setFailure(''); setDeleting(item); }}><Trash2 size={16} aria-hidden="true" /></button>
                    </div></details>
                  </div></td>
                </tr>;
              })}</tbody>
            </table>
          </div>
          <div className="aw-table-footer"><span>{(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, products.length)} {l('dari', 'of')} {products.length} {l('produk', 'products')}</span>
            <WorkspacePagination page={currentPage} pages={pages} onPage={resetPage} language={language} /></div>
        </> : <WorkspaceEmpty icon={Package} title={t(catalog.products.length ? 'No products match your filters.' : 'Add your first product')}
          description={catalog.products.length ? l('Ubah pencarian atau filter untuk melihat hasil lain.', 'Change the search or filters to see other results.')
            : t('Paste a retailer link or enter the details yourself. New products start as drafts.')} />}
      </div>
    </div>}
    <dialog ref={confirmation} className="aw-dialog" aria-labelledby="catalog-delete-title" onCancel={event => {
      event.preventDefault();
      if (!busy) setDeleting(null);
    }}>
      <h2 id="catalog-delete-title">{t('Delete product?')}</h2>
      {deleting && <>
        <p>{l('Produk ini akan dihapus dari katalog dan etalase.', 'This product will be removed from your catalog and storefront.')}</p>
        <p><strong>{deleting.title}</strong></p>
        {failure && <p role="alert" className="aw-error">{error(failure)}</p>}
        <div className="aw-actions">
          <button type="button" ref={cancelDelete} disabled={busy} onClick={() => setDeleting(null)}>{t('Cancel')}</button>
          <button type="button" className="aw-danger" disabled={busy} onClick={() => void mutate([deleting.id], 'delete')}>{t('Delete product')}</button>
        </div>
      </>}
    </dialog>
    </>}
  </section>;
}

function displayPrice(price: string, language: 'id' | 'en') {
  const match = /^(\d*)(?:\.(\d*))?$/u.exec(price);
  if (!match) return price;
  const whole = (match[1] ?? '').replace(/\B(?=(\d{3})+(?!\d))/gu, language === 'id' ? '.' : ',');
  return match[2] === undefined ? whole : (whole || '0') + (language === 'id' ? ',' : '.') + match[2];
}

type ProductEditorProps = {
  entry: Edit; categories: string[]; collections: CreatorCollection[];
  close: () => void; saved: (another?: boolean) => Promise<void>;
};

type ProductDraftKind = 'product:create' | `product:edit:${string}` | `product:duplicate:${string}`;
type ProductReview = CatalogProduct & { collectionIds?: string[] };

function ProductDraftEditor({ ownerId, ...props }: ProductEditorProps & { ownerId: string }) {
  const { language } = useLocale();
  const kind: ProductDraftKind = props.entry.item ? `product:edit:${props.entry.id}`
    : props.entry.sourceId ? `product:duplicate:${props.entry.sourceId}` : 'product:create';
  const draft = useCreatorDraft(ownerId, kind);
  if (draft.status === 'loading') return <p role="status">{language === 'id' ? 'Memeriksa draf…' : 'Checking for a draft…'}</p>;
  return <ProductEditor {...props} ownerId={ownerId} draft={draft} />;
}

function ProductEditor({ ownerId, entry, categories, collections, close, saved, draft }: ProductEditorProps & {
  ownerId: string;
  draft: ReturnType<typeof useCreatorDraft<ProductDraftKind>>;
}) {
  const { language, t, error } = useLocale();
  const l = (id: string, en: string) => language === 'id' ? id : en;
  const item = entry.item;
  const original = item ?? entry.copy;
  const recovered = draft.initial;
  const [draftRevision, setDraftRevision] = useState(recovered ? recovered.editRevision : item?.editRevision);
  const [review, setReview] = useState<ProductReview | null>(() => recovered && item &&
    item.editRevision !== recovered.editRevision ? {
      ...item, collectionIds: collections.filter(collection => collection.productIds.includes(item.id)).map(collection => collection.id),
    } : null);
  const [existingProduct, setExistingProduct] = useState(item);
  const [color, setColor] = useState(recovered?.color ?? original?.color ?? '');
  const [productType, setProductType] = useState(recovered?.productType ?? original?.productType ?? '');
  const [newCategory, setNewCategory] = useState(() => Boolean(recovered?.newCollection ||
    (recovered?.category && !categories.includes(recovered.category))));
  const [title, setTitle] = useState(recovered?.title ?? original?.title ?? '');
  const [url, setUrl] = useState(recovered?.url ?? original?.url ?? '');
  const [description, setDescription] = useState(recovered?.description ?? original?.description ?? '');
  const [category, setCategory] = useState(recovered?.category ?? original?.category ?? '');
  const [featured, setFeatured] = useState(recovered?.featured ?? item?.featured ?? false);
  const [initialCollections] = useState(() => item ? collections.filter(collection => collection.productIds.includes(item.id)).map(collection => collection.id) : []);
  const [collectionIds, setCollectionIds] = useState(recovered?.collectionIds ?? initialCollections);
  const [hadMembership, setHadMembership] = useState(initialCollections.length > 0);
  const [price, setPrice] = useState(recovered?.price ?? (original?.priceMinor == null ? '' : String(original.priceMinor / 100)));
  const [priceInput, setPriceInput] = useState<string | null>(null);
  const [currency, setCurrency] = useState<Currency>(recovered?.currency ?? original?.currency ?? 'IDR');
  const [photo, setPhoto] = useState<ProductDraft['photo']>(() => recovered ? restoreProductDraftPhoto(recovered.photo) : entry.copiedPhoto ?? null);
  const [squarePhoto, setSquarePhoto] = useState(recovered?.squarePhoto ?? false);
  const [localPhoto, setLocalPhoto] = useState('');
  const [imageBusy, setImageBusy] = useState(false);
  const [pendingPhoto, setPendingPhoto] = useState(recovered?.pendingPhoto);
  const restoredPhoto = useRef(recovered?.pendingPhoto);
  const [imageFeedback, setImageFeedback] = useState('');
  const [pending, setPending] = useState<'import' | 'save' | null>(null);
  const [dirty, setDirty] = useState(Boolean(recovered || entry.copy));
  const [failure, setFailure] = useState('');
  const [saveUnavailable, setSaveUnavailable] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [cleanupPending, setCleanupPending] = useState<'another' | 'close'>();
  const [importNotice, setImportNotice] = useState('');
  const [fields, setFields] = useState<{ title?: string; url?: string; price?: string; photo?: string }>({});
  const urlError = stripProductLinkCredentials(url) !== url
    ? l('Hapus nama pengguna atau kata sandi dari tautan.', 'Remove the username or password from the link.') : fields.url;
  const photoError = photo === 'unavailable'
    ? l('Pilih ulang foto atau lanjutkan tanpa foto.', 'Select the photo again or continue without it.') : fields.photo;
  const linkField = useRef<HTMLInputElement>(null);
  const titleField = useRef<HTMLInputElement>(null);
  const priceField = useRef<HTMLInputElement>(null);
  const photoField = useRef<HTMLInputElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const processing = useRef(0);
  const savedPhoto = useRef<{ file: Blob; square: boolean; jpeg: string } | null>(
    photo instanceof Blob && recovered?.preparedPhoto ? { file: photo, square: squarePhoto, jpeg: recovered.preparedPhoto } : null);
  const productId = item ? entry.id : recovered?.id ?? entry.id;
  const snapshot = useMemo<ProductDraft>(() => ({
    id: productId, title, url, description, category, newCollection: newCategory, color, productType, price, currency, photo,
    editRevision: draftRevision, featured, collectionIds, squarePhoto, pendingPhoto,
  }), [productId, title, url, description, category, newCategory, color, productType, price, currency, photo,
    draftRevision, featured, collectionIds, squarePhoto, pendingPhoto]);
  const checkpointed = useRef(entry.copy && !recovered ? null : snapshot);
  useLayoutEffect(() => {
    if (checkpointed.current === snapshot) return;
    checkpointed.current = snapshot;
    setDirty(true);
    draft.checkpoint(snapshot);
  }, [draft.checkpoint, snapshot]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => titleField.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    if (!(photo instanceof Blob)) { setLocalPhoto(''); return; }
    let active = true;
    const cached = savedPhoto.current;
    if (cached?.file === photo && cached.square === squarePhoto) {
      setLocalPhoto('data:image/jpeg;base64,' + cached.jpeg);
      return;
    }
    void prepareProductPhoto(photo, squarePhoto).then(jpeg => {
      if (active) {
        savedPhoto.current = { file: photo, square: squarePhoto, jpeg };
        setLocalPhoto('data:image/jpeg;base64,' + jpeg);
      }
    }, () => { if (active) setFields(previous => ({ ...previous, photo: t('Could not read this photo. Choose another image up to 15 MB.') })); });
    return () => { active = false; };
  }, [photo, squarePhoto, t]);

  useEffect(() => () => { processing.current++; }, []);
  useEffect(() => {
    if (!dirty || draft.status === 'stored') return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, draft.status]);

  async function selectPhoto(file: Blob, square = squarePhoto) {
    if (file.size > maxCreatorDraftPhoto) {
      setImageFeedback(l('Pilih foto berukuran maksimal 15 MB.', 'Choose a photo up to 15 MB.'));
      return;
    }
    const attempt = ++processing.current;
    setImageBusy(true);
    setPendingPhoto({ file, square });
    setImageFeedback('');
    try {
      const encoded = await prepareProductPhoto(file, square);
      if (attempt !== processing.current) return;
      savedPhoto.current = { file, square, jpeg: encoded };
      setSquarePhoto(square);
      setPhoto(file);
      setLocalPhoto('data:image/jpeg;base64,' + encoded);
      setFields(previous => ({ ...previous, photo: undefined }));
    } catch {
      if (attempt === processing.current) {
        if (!photo && !existingProduct?.image) setPhoto('unavailable');
        else setImageFeedback(l('Foto tidak dapat diproses. Foto sebelumnya tetap dipilih.',
          'Could not process the replacement. Your previous photo is still selected.'));
      }
    } finally {
      if (attempt === processing.current) {
        setImageBusy(false);
        setPendingPhoto(undefined);
      }
    }
  }

  const resumePhoto = useRef(selectPhoto);
  useEffect(() => {
    const candidate = restoredPhoto.current;
    if (candidate) void resumePhoto.current(candidate.file, candidate.square);
  }, []);

  async function importProduct() {
    if (!affiliateDestination(url)) {
      setFields(previous => ({ ...previous, url: t('Enter a valid product link.') }));
      linkField.current?.focus();
      return;
    }
    setPending('import');
    setImportNotice('');
    setFields(previous => ({ ...previous, url: undefined }));
    try {
      const result = await api<ProductImport>('/products/import', { method: 'POST', data: { url: url.trim() } });
      if (result.status === 'manual_required') {
        setImportNotice(t('The retailer details are unavailable. You can enter them below.'));
        return;
      }
      if (result.name && !title.trim()) setTitle(result.name.slice(0, 160));
      if (result.price && !price) {
        setPrice(String(result.price.priceMinor / 100));
        setCurrency(result.price.currency);
      }
      const canImportPhoto = (photo === null && !existingProduct?.image) ||
        (photo && typeof photo === 'object' && 'jpeg' in photo && photo.imported);
      if (result.imagePath && canImportPhoto) {
        try {
          const jpeg = await retailerPhoto(url.trim(), result.imagePath, result.productUrl, result.shopeeImageProof);
          const prepared = restoreProductDraftPhoto({ jpeg, imported: true });
          if (prepared === 'unavailable') throw new Error('Retailer photo unavailable');
          setPhoto(prepared);
        } catch {
          setImportNotice(l('Detail diimpor. Foto belum tersedia dan bisa kamu unggah sendiri.', 'Details were imported. You can upload a photo.'));
          return;
        }
      }
      setImportNotice(t('Review the imported details before saving.'));
    } catch {
      setImportNotice(t('Could not import retailer details. Enter them below or try again.'));
    } finally {
      setPending(null);
      requestAnimationFrame(() => importButton.current?.focus());
    }
  }

  const saving = useRef(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || pending || imageBusy || review) return;
    const another = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'another';
    const amount = productPriceMinor(price);
    const destination = affiliateDestination(url);
    const errors = {
      title: title.trim() ? undefined : t('Enter a product name.'),
      url: destination ? undefined : l('Masukkan tautan afiliasi HTTPS yang valid.', 'Enter a valid HTTPS affiliate link.'),
      price: amount === undefined ? l('Masukkan harga 0 sampai 21.474.836,47.', 'Enter a price from 0 to 21,474,836.47.') : undefined,
      photo: photoError,
    };
    setFields(errors);
    if (!destination || errors.title || amount === undefined || errors.photo) {
      (errors.title ? titleField.current : errors.url ? linkField.current : errors.price ? priceField.current : photoField.current)?.focus();
      return;
    }
    saving.current = true;
    setPending('save');
    setFailure('');
    setSaveUnavailable(false);
    try {
      let backup = await draft.persist(snapshot);
      if (backup === 'conflict' || draft.signal()?.aborted) return;
      let encoded: string | null | undefined = photo === 'remove' ? null : undefined;
      if (photo instanceof Blob) {
        try {
          const cached = savedPhoto.current;
          encoded = cached?.file === photo && cached.square === squarePhoto
            ? cached.jpeg : await prepareProductPhoto(photo, squarePhoto);
        } catch {
          setFields(previous => ({ ...previous, photo: t('Could not read this photo. Choose another image up to 15 MB.') }));
          requestAnimationFrame(() => photoField.current?.focus());
          return;
        }
      } else if (photo && typeof photo === 'object') encoded = photo.jpeg;
      if (photo instanceof Blob && encoded) {
        backup = await draft.persist({ ...snapshot, preparedPhoto: encoded });
        if (backup === 'conflict' || draft.signal()?.aborted) return;
      }
      const data: CreatorProductInput = { title, url: destination, description, category, color, productType, featured,
        priceMinor: amount, currency: amount === null ? null : currency };
      await api(creatorDraftRequest(base + '/' + productId, ownerId), {
        method: existingProduct ? 'PATCH' : 'PUT',
        data: { ...data, photo: encoded, revision: draftRevision,
          ...(collectionIds.length > 0 || hadMembership ? { collectionIds } : {}) },
        signal: draft.signal(),
      });
      if (draft.signal()?.aborted) return;
      const removed = await draft.persist(null);
      setDirty(false);
      if (removed !== 'ready' && (backup === 'stored' || draft.hasBackup)) {
        setCleanupPending(another ? 'another' : 'close');
        return;
      }
      await saved(another);
    } catch (problem) {
      if (draft.signal()?.aborted) return;
      const status = (problem as { status?: number }).status;
      if (status === 409) {
        try {
          const latest = await api<ProductReview>(creatorDraftRequest(base + '/' + productId, ownerId), { signal: draft.signal() });
          setReview(latest);
        } catch { setFailure(errorMessage(problem)); }
      } else if (status && status >= 500) setSaveUnavailable(true);
      else setFailure(errorMessage(problem));
    } finally {
      saving.current = false;
      setPending(null);
    }
  }

  async function discard() {
    if (dirty && !window.confirm(t('Discard unsaved changes?'))) return;
    if (!dirty && !draft.hasBackup) { close(); return; }
    setDiscarding(true);
    try {
      const removed = await draft.persist(null);
      if (removed === 'ready' || (!draft.hasBackup && removed === 'error') || removed === 'conflict') close();
    } finally { setDiscarding(false); }
  }

  if (cleanupPending) return <div className="aw-section-stack">
    <p className="aw-error" role="alert">{l('Produk tersimpan. Cadangan di perangkat ini belum bisa dihapus.',
      'Product saved. The backup on this device could not be removed.')}</p>
    <div className="aw-actions">
      <button type="button" disabled={discarding} onClick={async () => {
        setDiscarding(true);
        try { if (await draft.persist(null) === 'ready') await saved(cleanupPending === 'another'); }
        finally { setDiscarding(false); }
      }}>{l('Coba hapus cadangan lagi', 'Retry removing backup')}</button>
      <button type="button" disabled={discarding} onClick={() => void saved()}>{l('Tutup editor', 'Close editor')}</button>
    </div>
  </div>;

  const image = photo instanceof Blob ? localPhoto || existingProduct?.image : photo && typeof photo === 'object'
    ? 'data:image/jpeg;base64,' + photo.jpeg : photo === 'remove' ? '' : existingProduct?.image;
  const merchant = affiliateDestination(url) ? productSource(url.trim()) : 'other';
  const controlsDisabled = pending !== null || discarding;
  return <form className="aw-section-stack creator-product-form" noValidate onSubmit={event => void save(event)}>
    {entry.sourceId && <p className="aw-notice">{l('Ini salinan. Periksa tautan afiliasi dan foto sebelum menyimpan.',
      'This is a copy. Review its affiliate link and photo before saving.')}</p>}
    {review && <section className="aw-card product-review">
      <p role="alert">{l('Produk tersimpan sudah berubah. Tinjau detailnya sebelum menggunakan draf ini.',
        'The saved product changed. Review the current details before using this draft.')}</p>
      <details><summary>{l('Tinjau produk tersimpan', 'Review saved product')}</summary>
        <dl><dt>{t('Product name')}</dt><dd>{review.title}</dd>
          <dt>{l('Tautan afiliasi', 'Affiliate link')}</dt><dd>{review.url}</dd>
          <dt>{l('Rekomendasi', 'Recommendation')}</dt><dd>{review.description || '—'}</dd>
          <dt>{l('Harga referensi', 'Reference price')}</dt><dd>{review.priceMinor == null ? '—' : (review.currency ?? '') + ' ' + displayPrice(String(review.priceMinor / 100), language)}</dd>
          <dt>{l('Kategori', 'Category')}</dt><dd>{review.category || '—'}</dd>
          <dt>{t('Product photo')}</dt><dd>{review.image ? <img src={review.image} className="aw-edit-photo" alt={t('Product photo')} /> : '—'}</dd>
          {review.collectionIds && <><dt>{l('Koleksi', 'Collections')}</dt><dd>{collections.filter(item => review.collectionIds?.includes(item.id)).map(item => item.name).join(', ') || '—'}</dd></>}
        </dl>
      </details>
      <div><button type="button" onClick={() => {
        setDraftRevision(review.editRevision);
        setExistingProduct(review);
        if (review.collectionIds?.length) setHadMembership(true);
        setReview(null);
      }}>{l('Gunakan draf saya', 'Use my draft')}</button></div>
    </section>}
    <section className="aw-card">
      <header className="aw-card-header"><div><h2>{t('Product details')}</h2>
        <p>{l('Isi nama, tautan afiliasi, dan foto agar produk siap diterbitkan.',
          'Add a name, affiliate link, and photo to make this product ready to publish.')}</p></div></header>
      <fieldset className="aw-card-body aw-fields" disabled={controlsDisabled}>
        <div className="aw-field aw-full">
          <label htmlFor="catalog-product-name">{t('Product name')}</label>
          <input id="catalog-product-name" name="title" autoComplete="off" ref={titleField} required maxLength={160} value={title}
            placeholder={l('Contoh: Tas kanvas harian', 'e.g. Everyday canvas tote')}
            aria-invalid={Boolean(fields.title)} aria-describedby="catalog-title-error"
            onChange={event => { setTitle(event.target.value); setFields(previous => ({ ...previous, title: undefined })); }} />
          <div className="product-field-feedback" id="catalog-title-error">
            <small className={fields.title ? 'aw-error' : ''} role={fields.title ? 'alert' : undefined}>{fields.title}</small>
            <small className="product-count">{title.length} / 160</small>
          </div>
        </div>
        <div className="aw-field aw-full">
          <label htmlFor="catalog-url">{l('Tautan afiliasi', 'Affiliate link')}</label>
          <div className="aw-link-input">
            <input id="catalog-url" name="url" autoComplete="off" spellCheck={false} ref={linkField} type="url" required maxLength={2048}
              placeholder="https://…" value={url} aria-invalid={Boolean(urlError)} aria-describedby="catalog-url-error"
              onChange={event => {
                setUrl(event.target.value);
                setImportNotice('');
                setFields(previous => ({ ...previous, url: undefined }));
                if (photo && typeof photo === 'object' && 'jpeg' in photo && photo.imported) setPhoto(null);
              }} />
            <button type="button" ref={importButton} onClick={() => void importProduct()}>{pending === 'import' ? l('Mengimpor…', 'Importing…') : t('Import details')}</button>
          </div>
          <small id="catalog-url-error" className={urlError ? 'aw-error' : ''} role={urlError ? 'alert' : undefined}>
            {urlError || (merchant === 'other' ? l('Tempel tautan HTTPS lengkap, termasuk parameter pelacakan.',
              'Paste the full HTTPS link, including its tracking parameters.') : sources[merchant])}
          </small>
          {importNotice && <p role="status" className="aw-notice">{importNotice}</p>}
        </div>
        <div className="aw-field aw-full"><label htmlFor="catalog-recommendation">{l('Rekomendasi (opsional)', 'Recommendation (optional)')}</label>
          <small id="catalog-recommendation-hint">{l('Ceritakan kenapa kamu merekomendasikan produk ini dan siapa yang cocok menggunakannya.',
            'Explain why you recommend this product and who might find it useful.')}</small>
          <textarea id="catalog-recommendation" maxLength={1000} value={description} aria-describedby="catalog-recommendation-hint catalog-recommendation-count"
            onChange={event => setDescription(event.target.value)} />
          <small id="catalog-recommendation-count" className="product-count">{description.length} / 1000</small>
        </div>
      </fieldset>
    </section>
    <section className="aw-card">
      <header className="aw-card-header"><div><h2>{t('Product photo')}</h2>
        <p>{l('Wajib sebelum produk bisa diterbitkan.', 'Required before the product can be published.')}</p></div></header>
      <fieldset className="aw-card-body aw-photo-editor" disabled={controlsDisabled}>
        {image && <img key={image} className="aw-edit-photo" src={image} alt={t('Product photo')} onError={event => { event.currentTarget.hidden = true; }} />}
        <div className="aw-field">
          <label htmlFor="catalog-photo">{l(image ? 'Ganti foto' : 'Unggah foto', image ? 'Replace photo' : 'Upload photo')}</label>
          <input id="catalog-photo" name="photo" type="file" accept="image/*" ref={photoField}
            aria-invalid={Boolean(photoError || imageFeedback)} aria-describedby="catalog-photo-error"
            onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void selectPhoto(file);
            }} />
          <small className={photoError || imageFeedback ? 'aw-error' : ''} id="catalog-photo-error"
            role={photoError || imageFeedback ? 'alert' : 'status'}>{photoError || imageFeedback ||
            (imageBusy ? l('Memproses foto…', 'Processing photo…') : photo instanceof File ? photo.name : '')}</small>
          <div className="aw-actions">
            <input className="product-camera-input" id="catalog-camera" type="file" accept="image/*" capture="environment"
              onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void selectPhoto(file);
              }} />
            <label className="aw-button product-camera-trigger" htmlFor="catalog-camera">{l('Ambil foto', 'Take photo')}</label>
            {photo instanceof Blob && <button type="button" disabled={imageBusy} aria-pressed={squarePhoto}
              onClick={() => void selectPhoto(photo, !squarePhoto)}>{l('Potong persegi', 'Square crop')}</button>}
            {(image || photo instanceof Blob || photoError) && <button type="button" onClick={() => {
              processing.current++;
              setImageBusy(false);
              setPendingPhoto(undefined);
              setPhoto(image || photo instanceof Blob ? 'remove' : null);
              setImageFeedback('');
              setFields(previous => ({ ...previous, photo: undefined }));
            }}>{t('Continue without photo')}</button>}
          </div>
        </div>
      </fieldset>
    </section>
    <section className="aw-card">
      <header className="aw-card-header"><h2>{l('Harga dan pengelompokan', 'Price and organization')}</h2></header>
      <fieldset className="aw-card-body aw-fields" disabled={controlsDisabled}>
        <div className="aw-field">
          <label htmlFor="catalog-price">{l('Harga referensi', 'Reference price')}</label>
          <input id="catalog-price" name="price" autoComplete="off" ref={priceField} inputMode="decimal" value={priceInput ?? displayPrice(price, language)}
            maxLength={28} aria-invalid={Boolean(fields.price)} aria-describedby="catalog-price-error"
            onChange={event => {
              const value = event.target.value;
              setPriceInput(value);
              setPrice(normalizeCreatorPrice(value, language));
              setFields(previous => ({ ...previous, price: undefined }));
            }} onBlur={() => setPriceInput(null)} />
          <small id="catalog-price-error" className={fields.price ? 'aw-error' : ''}
            role={fields.price ? 'alert' : undefined}>{fields.price || l('Opsional. Harga ini tidak diperbarui otomatis.', 'Optional. This price is not updated automatically.')}</small>
        </div>
        <div className="aw-field"><label htmlFor="catalog-currency">{t('Currency')}</label>
          <select id="catalog-currency" value={currency} onChange={event => setCurrency(event.target.value as Currency)}>
            {currencies.map(value => <option key={value}>{value}</option>)}
          </select>
        </div>
        <details className="aw-details aw-full">
          <summary>{t('Optional product details')}</summary>
          <div className="aw-fields">
            <div className="aw-field"><label htmlFor="catalog-category">{l('Kategori (opsional)', 'Category (optional)')}</label>
              <select id="catalog-category" value={newCategory ? 'new' : category ? 'existing:' + category : ''} onChange={event => {
                const value = event.target.value;
                setNewCategory(value === 'new');
                setCategory(value.startsWith('existing:') ? value.slice(9) : '');
              }}>
                <option value="">{l('Tanpa kategori', 'No category')}</option>
                {categories.map(name => <option key={name} value={'existing:' + name}>{name}</option>)}
                <option value="new">{l('Kategori baru', 'New category')}</option>
              </select>
            </div>
            {newCategory && <label className="aw-field">{l('Nama kategori', 'Category name')}<input maxLength={60} value={category} onChange={event => setCategory(event.target.value)} /></label>}
            <label className="aw-field">{t('Color')}<input maxLength={60} value={color} onChange={event => setColor(event.target.value)} /></label>
            <label className="aw-field">{t('Product type')}<input maxLength={60} value={productType} onChange={event => setProductType(event.target.value)} /></label>
            <label className="product-check aw-full"><input type="checkbox" checked={featured} onChange={event => setFeatured(event.target.checked)} />
              {l('Unggulkan produk di Beranda', 'Feature product on Home')}
            </label>
            {(collections.length > 0 || collectionIds.length > 0) && <fieldset className="product-collection-options aw-full">
              <legend>{l('Koleksi pilihan', 'Curated collections')}</legend>
              {[...collections.map(collection => ({ id: collection.id, name: collection.name })),
                ...collectionIds.filter(id => !collections.some(item => item.id === id)).map(id => ({ id, name: l('Koleksi tidak tersedia', 'Unavailable collection') }))]
                .map(collection => <label className="product-check" key={collection.id}>
                  <input type="checkbox" checked={collectionIds.includes(collection.id)}
                    disabled={!collectionIds.includes(collection.id) && collectionIds.length >= 30}
                    onChange={event => setCollectionIds(current => event.target.checked ? [...current, collection.id] : current.filter(id => id !== collection.id))} />
                  {collection.name}
                </label>)}
            </fieldset>}
          </div>
        </details>
      </fieldset>
    </section>
    <CreatorDraftStatus status={draft.status} dirty={dirty} recovered={Boolean(recovered)}
      retry={dirty ? () => void draft.persist(snapshot) : undefined} />
    {saveUnavailable && <p role="alert" className="aw-error">{l('Produk belum tersimpan. Drafmu masih tersedia. Coba lagi.',
      'Could not save the product. Your draft is still here. Try again.')}</p>}
    {failure && <p role="alert" className="aw-error">{error(failure)} {failure === 'Sign in to continue.' && <a href="/account?next=creator">{t('Sign in again')}</a>}</p>}
    <div className="aw-actions product-save-actions">
      <button type="submit" className="aw-primary" disabled={controlsDisabled || imageBusy || Boolean(review) || draft.status === 'conflict'}>
        {pending === 'save' ? l('Menyimpan…', 'Saving…') : existingProduct ? t('Save changes') : l('Simpan produk', 'Save product')}
      </button>
      {!existingProduct && <button type="submit" value="another" disabled={controlsDisabled || imageBusy || Boolean(review) || draft.status === 'conflict'}>
        {l('Simpan dan tambah lagi', 'Save and add another')}</button>}
      {dirty && <button type="button" disabled={controlsDisabled || imageBusy} onClick={async () => {
        if (await draft.persist(snapshot) === 'stored') close();
      }}>{l('Simpan draf di perangkat', 'Keep local draft')}</button>}
      <button type="button" disabled={controlsDisabled} onClick={() => void discard()}>{t('Cancel')}</button>
    </div>
  </form>;
}


async function photoBase64(blob: Blob) {
  const encoded = (await photoDataUrl(blob)).split(',')[1];
  if (!encoded) throw new Error('Invalid photo');
  return encoded;
}

async function prepareProductPhoto(file: Blob, square: boolean) {
  await validateCreatorPhoto(file);
  return photoBase64(await creatorJpeg(file, square));
}

async function retailerPhoto(url: string, preview: string, productUrl?: string, proof?: string) {
  if (preview.startsWith('/api/products/import/image?')) {
    const response = await fetch(preview, { redirect: 'error' });
    if (response.ok) {
      const blob = await response.blob();
      return photoBase64(await creatorJpeg(new File([blob], 'retailer-photo', { type: blob.type })));
    }
  }
  const response = await fetch('/api/account/creator/catalog/import-photo', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Nanti-Request': '1' },
    body: JSON.stringify({ url, ...(productUrl && proof && { productUrl, imageUrl: preview, proof }) }),
  });
  if (response.status === 401) throw new Error('Sign in to continue.');
  if (!response.ok) throw new Error('Retailer photo unavailable');
  return photoBase64(await response.blob());
}
