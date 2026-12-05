import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { CreatorCatalog, CreatorCollection, CreatorCollectionInput } from '../shared/creator-catalog.js';
import { WorkspaceEmpty, WorkspaceHeading } from './admin-workspace.js';
import { Package, Plus } from 'lucide-react';
import { api, errorMessage } from './api.js';
import { creatorDraftRequest } from './creator-drafts.js';
import { useLocale } from './locale.js';

const path = '/account/creator/catalog/collections/';
type Draft = CreatorCollectionInput & { id: string; revision: number | null };

export function CreatorCollectionAssignment({ ownerId, collections, ids, disabled, onBusy, onDone }: {
  ownerId: string; collections: CreatorCollection[]; ids: string[]; disabled: boolean;
  onBusy: (busy: boolean) => void; onDone: (message: string) => Promise<void>;
}) {
  const { language, error } = useLocale();
  const l = (id: string, en: string) => language === 'id' ? id : en;
  const [selection, setSelection] = useState('');
  const [failure, setFailure] = useState('');
  const running = useRef(false);
  const collection = collections.find(item => item.id === selection);

  async function change(action: 'add' | 'remove') {
    if (!collection || running.current || disabled || !ids.length) return;
    running.current = true;
    onBusy(true);
    setFailure('');
    try {
      await api(creatorDraftRequest(path + collection.id + '/products', ownerId), { method: 'POST', data: { action, ids } });
      await onDone(action === 'add' ? l('Pilihan ditambahkan ke koleksi.', 'Selected products added to the collection.')
        : l('Pilihan dihapus dari koleksi.', 'Selected products removed from the collection.'));
    } catch (problem) { setFailure(error(errorMessage(problem))); }
    finally { running.current = false; onBusy(false); }
  }

  if (!collections.length) return null;
  return <div className="product-collection-assignment">
    <div className="aw-actions">
      <label className="aw-field">{l('Koleksi untuk produk terpilih', 'Collection for selected products')}
        <select value={collection?.id ?? ''} onChange={event => setSelection(event.target.value)} disabled={disabled}>
          <option value="">{l('Pilih koleksi', 'Choose a collection')}</option>
          {collections.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <button type="button" disabled={!collection || disabled} onClick={() => void change('add')}>{l('Tambahkan pilihan', 'Add selected to collection')}</button>
      <button type="button" disabled={!collection || disabled} onClick={() => void change('remove')}>{l('Hapus pilihan dari koleksi', 'Remove selected from collection')}</button>
    </div>
    {failure && <p className="aw-error" role="alert">{failure}</p>}
  </div>;
}

export function CreatorCollections({ ownerId, catalog, load, close }: {
  ownerId: string; catalog: CreatorCatalog; load: () => Promise<void>; close: () => void;
}) {
  const { language, t, error } = useLocale();
  const l = (id: string, en: string) => language === 'id' ? id : en;
  const [draft, setDraft] = useState<Draft>();
  const [prospect, setProspect] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [failure, setFailure] = useState('');
  const removing = useRef<HTMLDialogElement>(null);
  const submitted = useRef(false);
  const products = new Map(catalog.products.map(item => [item.id, item]));
  const update = (patch: Partial<Draft>) => setDraft(current => current && { ...current, ...patch });

  function start(collection?: CreatorCollection) {
    setFailure('');
    setFeedback('');
    setProspect('');
    setDraft(collection ?? {
      id: crypto.randomUUID(), revision: null, name: '', description: '', published: false, productIds: [], coverProductId: null,
    });
    requestAnimationFrame(() => document.getElementById('creator-collection-name')?.focus());
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || submitted.current || !draft.name.trim()) return;
    submitted.current = true;
    setBusy(true);
    setFailure('');
    try {
      const { id, ...data } = draft;
      await api(creatorDraftRequest(path + id, ownerId), { method: 'PUT', data });
      setDraft(undefined);
      setFeedback(l('Koleksi tersimpan.', 'Collection saved.'));
      await load();
    } catch (problem) { setFailure(error(errorMessage(problem))); }
    finally { submitted.current = false; setBusy(false); }
  }

  async function remove() {
    if (!draft || draft.revision === null || submitted.current) return;
    submitted.current = true;
    setBusy(true);
    setFailure('');
    try {
      await api(creatorDraftRequest(path + draft.id, ownerId), { method: 'DELETE', data: { revision: draft.revision } });
      removing.current?.close();
      setDraft(undefined);
      setFeedback(l('Koleksi dihapus. Produknya tetap ada.', 'Collection deleted. Its products are still in your catalog.'));
      await load();
    } catch (problem) { setFailure(error(errorMessage(problem))); }
    finally { submitted.current = false; setBusy(false); }
  }

  function shift(index: number, step: number) {
    if (!draft) return;
    const productIds = [...draft.productIds];
    const next = index + step;
    const left = productIds[index];
    const right = productIds[next];
    if (!left || !right) return;
    productIds[index] = right;
    productIds[next] = left;
    update({ productIds });
  }

  return <div className="aw-section-stack">
    <WorkspaceHeading title={l('Koleksi', 'Collections')} description={l('Susun produk pilihan dalam urutan yang kamu inginkan.',
      'Group selected products and choose the order visitors see.')}
      action={<div className="aw-actions">
        <button type="button" disabled={busy} onClick={close}>{l('Kembali ke produk', 'Back to products')}</button>
        {!draft && <button type="button" className="aw-primary" disabled={busy} onClick={() => start()}>
          <Plus size={16} aria-hidden="true" />{l('Buat koleksi', 'Create collection')}</button>}
      </div>} />
    {feedback && <p role="status" className="aw-notice">{feedback}</p>}
    {failure && !removing.current?.open && <p role="alert" className="aw-error">{failure}</p>}
    {draft ? <form className="aw-card creator-collection-editor" onSubmit={event => void save(event)}>
      <header className="aw-card-header"><h2>{draft.revision === null ? l('Koleksi baru', 'New collection') : l('Edit koleksi', 'Edit collection')}</h2></header>
      <fieldset className="aw-card-body aw-section-stack" disabled={busy}>
        <label className="aw-field">{l('Nama koleksi', 'Collection name')}
          <input id="creator-collection-name" maxLength={100} required value={draft.name} onChange={event => update({ name: event.target.value })} />
        </label>
        <label className="aw-field">{l('Deskripsi (opsional)', 'Description (optional)')}
          <textarea maxLength={500} value={draft.description} onChange={event => update({ description: event.target.value })} />
        </label>
        <label className="aw-field">{l('Gambar sampul', 'Cover image')}
          <select value={draft.coverProductId ?? ''} onChange={event => update({ coverProductId: event.target.value || null })}>
            <option value="">{l('Gunakan foto produk pertama yang tersedia', 'Use the first available product photo')}</option>
            {draft.productIds.filter(id => products.get(id)?.image).map(id =>
              <option key={id} value={id}>{products.get(id)?.title}</option>)}
          </select>
        </label>
        <label className="product-check"><input type="checkbox" checked={draft.published}
          onChange={event => update({ published: event.target.checked })} />
          {l('Tampilkan koleksi di situs', 'Show collection on website')}
        </label>
        <p>{l('Terbitkan etalase untuk menampilkan koleksi dan produk yang dipilih.',
          'Publish your storefront to show this collection and its selected products.')}</p>
        <div className="aw-field"><label htmlFor="creator-collection-picker">{l('Tambahkan produk', 'Add products')}</label>
          <div className="aw-link-input">
            <select id="creator-collection-picker" value={prospect} onChange={event => setProspect(event.target.value)}>
              <option value="">{l('Pilih produk', 'Choose a product')}</option>
              {catalog.products.filter(item => !draft.productIds.includes(item.id)).map(item =>
                <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
            <button type="button" disabled={!prospect || draft.productIds.length >= 100} onClick={() => {
              update({ productIds: [...draft.productIds, prospect] });
              setProspect('');
            }}>{l('Tambahkan ke koleksi', 'Add to collection')}</button>
          </div>
        </div>
        {draft.productIds.length > 0 && <ol className="creator-collection-order">
          {draft.productIds.map((id, index) => {
            const item = products.get(id);
            const title = item?.title ?? l('Produk tidak tersedia', 'Unavailable product');
            return <li key={id}><div><strong>{title}</strong>
              {!item?.published && <small>{l('Belum diterbitkan', 'Unpublished')}</small>}</div>
              <div className="aw-actions">
                <button type="button" disabled={index === 0} aria-label={l('Naikkan ', 'Move up ') + title} onClick={() => shift(index, -1)}>{l('Naik', 'Move up')}</button>
                <button type="button" disabled={index === draft.productIds.length - 1} aria-label={l('Turunkan ', 'Move down ') + title} onClick={() => shift(index, 1)}>{l('Turun', 'Move down')}</button>
                <button type="button" aria-label={l('Keluarkan ', 'Remove ') + title} onClick={() => update({
                  productIds: draft.productIds.filter(value => value !== id),
                  coverProductId: draft.coverProductId === id ? null : draft.coverProductId,
                })}>{l('Keluarkan', 'Remove')}</button>
              </div>
            </li>;
          })}
        </ol>}
        <div className="aw-actions">
          <button type="submit" className="aw-primary">{busy ? l('Menyimpan…', 'Saving…') : l('Simpan koleksi', 'Save collection')}</button>
          <button type="button" onClick={() => { setDraft(undefined); setFailure(''); }}>{t('Cancel')}</button>
          {draft.revision !== null && <button type="button" onClick={() => removing.current?.showModal()}>
            {l('Hapus koleksi', 'Delete collection')}</button>}
        </div>
      </fieldset>
    </form> : (catalog.collections?.length ? <div className="creator-collection-cards">
      {catalog.collections.map(collection => <article className="aw-card" key={collection.id}>
        <div className="aw-card-body aw-section-stack">
          <div><h2>{collection.name}</h2>{collection.description && <p>{collection.description}</p>}</div>
          <p>{collection.productIds.length} {l('produk', 'products')} · {collection.published ? l('Dipilih untuk terbit', 'Selected for publication') : l('Disembunyikan', 'Hidden')}</p>
          <div><button type="button" aria-label={l('Edit koleksi ', 'Edit collection ') + collection.name} onClick={() => start(collection)}>{t('Edit')}</button></div>
        </div>
      </article>)}
    </div> : <WorkspaceEmpty icon={Package} title={l('Belum ada koleksi', 'No collections yet')}
      description={l('Buat koleksi untuk mengelompokkan produk di situsmu.', 'Create a collection to group products on your website.')} />)}
    <dialog ref={removing} className="aw-dialog" aria-labelledby="creator-collection-delete"
      onCancel={event => { if (busy) event.preventDefault(); }}>
      <h2 id="creator-collection-delete">{l('Hapus koleksi?', 'Delete this collection?')}</h2>
      <p>{l('Produknya tetap ada di katalog.', 'The products will stay in your catalog.')}</p>
      {failure && <p role="alert" className="aw-error">{failure}</p>}
      <div className="aw-actions">
        <button type="button" autoFocus disabled={busy} onClick={() => removing.current?.close()}>{t('Cancel')}</button>
        <button type="button" className="aw-danger" disabled={busy} onClick={() => void remove()}>{l('Hapus koleksi', 'Delete collection')}</button>
      </div>
    </dialog>
  </div>;
}
