import { memo, useLayoutEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { aboutBlockSchema } from '../shared/creator-blocks.js';
import type { AboutBlock } from '../shared/creator-blocks.js';
import type { CatalogProduct } from '../shared/creator-catalog.js';

type Translate = (id: string, en: string) => string;
type Row = { id: string };
type Photo = Row & { src: string; alt: string };
type Destination = Row & { label: string; url: string };
type TextField = { name: string; label: string; value: string; limit: number; set: (value: string) => void;
  multiline?: boolean; url?: boolean; hint?: string };

export function moveAboutItem<T>(items: readonly T[], index: number, step: number): T[] {
  const next = index + step;
  const result = [...items];
  if (next >= 0 && next < result.length) [result[index], result[next]] = [result[next]!, result[index]!];
  return result;
}

function Rows<T extends Row>({ label, items, add, limit, update, render, summary, invalid, blockId, fieldName, firstField, reveal, l }: {
  label: string; items: T[]; add: () => T; limit: number; update: (items: T[]) => void;
  render: (item: T, set: (item: T) => void, index: number) => ReactNode;
  summary: (item: T) => string; invalid: (index: number) => boolean;
  blockId: string; fieldName: string; firstField: string; reveal: number; l: Translate;
}) {
  const [removed, setRemoved] = useState<{ item: T; index: number }>();
  const [expandedId, setExpandedId] = useState<string | null>(() => items.at(-1)?.id ?? null);
  useLayoutEffect(() => {
    if (!reveal) return;
    const first = items.find((_, index) => invalid(index));
    if (first) setExpandedId(first.id);
  }, [reveal]);
  const focus = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus({ preventScroll: true }));
  const fieldId = (index: number) => `${blockId}-${fieldName}-${index}-${firstField}`;
  const undoId = `${blockId}-${fieldName}-undo`;
  return <div className="about-rows">
    {items.map((item, index) => <fieldset className="about-row" key={item.id} data-expanded={expandedId === item.id}>
      <legend>{label} {index + 1}</legend>
      <button type="button" className="about-row-toggle" id={`${blockId}-${item.id}-toggle`}
        aria-label={`${label} ${index + 1}: ${summary(item).trim() || l('Belum diisi', 'Not filled in')}`}
        aria-expanded={expandedId === item.id} aria-controls={`${blockId}-${item.id}-body`}
        onClick={() => setExpandedId(current => current === item.id ? null : item.id)}>
        <span>{summary(item).trim() || l('Belum diisi', 'Not filled in')}</span>
        {invalid(index) && <small className="aw-error">{l('Periksa item ini', 'Check this item')}</small>}
      </button>
      {expandedId === item.id && <div id={`${blockId}-${item.id}-body`} className="about-row-body">
        {render(item, next => update(items.map(existing => existing.id === item.id ? next : existing)), index)}
        <div className="aw-actions">
          <button type="button" disabled={index === 0} aria-label={`${l('Naikkan', 'Move up')} ${label} ${index + 1}`} onClick={() => {
            update(moveAboutItem(items, index, -1)); focus(`${blockId}-${item.id}-toggle`);
          }}>{l('Naik', 'Move up')}</button>
          <button type="button" disabled={index === items.length - 1} aria-label={`${l('Turunkan', 'Move down')} ${label} ${index + 1}`} onClick={() => {
            update(moveAboutItem(items, index, 1)); focus(`${blockId}-${item.id}-toggle`);
          }}>{l('Turun', 'Move down')}</button>
          <button type="button" aria-label={`${l('Hapus', 'Remove')} ${label} ${index + 1}`} onClick={() => {
            setRemoved({ item, index }); update(items.filter(value => value.id !== item.id));
            setExpandedId(items[index + 1]?.id ?? items[index - 1]?.id ?? null);
            focus(undoId);
          }}>{l('Hapus item', 'Remove item')}</button>
        </div>
      </div>}
    </fieldset>)}
    <div className="aw-actions">
      <button type="button" disabled={items.length >= limit} onClick={() => {
        const next = add(); setExpandedId(next.id); update([...items, next]); focus(fieldId(items.length));
      }}>{l('Tambah', 'Add')} {label.toLowerCase()}</button>
      <small className="about-row-count">{items.length} / {limit}</small>
      {removed && <button type="button" id={undoId} disabled={items.length >= limit} onClick={() => {
        const next = [...items];
        next.splice(removed.index, 0, removed.item);
        update(next);
        setExpandedId(removed.item.id);
        focus(fieldId(removed.index));
        setRemoved(undefined);
      }}>{l('Urungkan hapus item', 'Undo item removal')}</button>}
    </div>
  </div>;
}

export const CreatorAboutFields = memo(function CreatorAboutFields({ block, products, update, attempted, reveal, l }: {
  block: AboutBlock; products: CatalogProduct[]; update: (block: AboutBlock) => void; attempted: boolean; reveal: number; l: Translate;
}) {
  const [visited, setVisited] = useState<ReadonlySet<string>>(() => new Set());
  const parsed = aboutBlockSchema.safeParse(block);
  const field = ({ name, label, value, limit, set, multiline, url, hint }: TextField) => {
    const id = block.id + '-' + name;
    const invalid = (attempted || visited.has(name)) && !parsed.success &&
      parsed.error.issues.some(issue => issue.path.join('-') === name);
    const properties = { id, value, maxLength: limit, 'aria-invalid': invalid, 'aria-describedby': id + '-hint',
      onBlur: () => setVisited(previous => previous.has(name) ? previous : new Set([...previous, name])) };
    return <div className="aw-field">
      <label htmlFor={id}>{label}</label>
      {multiline ? <textarea {...properties} onChange={event => set(event.target.value)} />
        : <input {...properties} type={url ? 'url' : 'text'} autoComplete={url ? 'off' : undefined}
          onChange={event => set(event.target.value)} />}
      <div id={id + '-hint'} className="about-field-feedback">
        <small className={invalid ? 'aw-error' : ''}>{invalid
          ? hint || l('Isi kolom ini.', 'Complete this field.') : hint}</small>
        <small className="about-counter">{value.length} / {limit}</small>
      </div>
    </div>;
  };
  const imageFields = (image: Photo, set: (image: Photo) => void, key: string) => <>
    {field({ name: key + '-src', label: l('Alamat foto', 'Photo address'), value: image.src, limit: 2048, url: true,
      hint: l('Gunakan alamat HTTPS dari images.unsplash.com.', 'Use an HTTPS address from images.unsplash.com.'),
      set: src => set({ ...image, src }) })}
    {field({ name: key + '-alt', label: l('Deskripsi foto', 'Image description'), value: image.alt, limit: 200,
      hint: l('Jelaskan isi foto secara singkat.', 'Briefly describe what the photo shows.'), set: alt => set({ ...image, alt }) })}
  </>;
  const linkFields = (link: Destination, set: (link: Destination) => void, key: string) => <>
    {field({ name: key + '-label', label: l('Nama tautan', 'Link label'), value: link.label, limit: 100,
      set: label => set({ ...link, label }) })}
    {field({ name: key + '-url', label: l('Alamat HTTPS', 'HTTPS address'), value: link.url, limit: 2048, url: true,
      hint: l('Masukkan alamat HTTPS tanpa nama pengguna atau kata sandi.', 'Enter an HTTPS address without a username or password.'),
      set: url => set({ ...link, url }) })}
  </>;
  const newImage = () => ({ id: crypto.randomUUID(), src: '', alt: '' });
  const newLink = () => ({ id: crypto.randomUUID(), label: '', url: '' });
  const featured = block.type === 'featured' ? [
    ...products.map(product => ({ id: product.id, name: product.title, published: product.published })),
    ...block.productIds.filter(id => !products.some(product => product.id === id))
      .map(id => ({ id, name: l('Produk tidak tersedia', 'Unavailable product'), published: false })),
  ] : [];

  return <>
    {field({ name: 'title', label: block.type === 'collaboration' ? l('Judul', 'Heading') : l('Judul (opsional)', 'Heading (optional)'),
      value: block.title, limit: 100, set: title => update({ ...block, title }) })}
    {'text' in block && field({ name: 'text', label: block.type === 'introduction' ? l('Perkenalan', 'Introduction text')
      : block.type === 'collaboration' ? l('Deskripsi kolaborasi', 'Collaboration description') : l('Isi cerita', 'Story text'),
      value: block.text, limit: 5000, multiline: true, set: text => update({ ...block, text }) })}
    {block.type === 'introduction' && (block.image ? <>
      {imageFields(block.image, image => update({ ...block, image }), 'image')}
      <div><button type="button" onClick={() => update({ ...block, image: null })}>{l('Hapus foto', 'Remove photo')}</button></div>
    </> : <div><button type="button" onClick={() => update({ ...block, image: newImage() })}>{l('Tambah foto', 'Add photo')}</button></div>)}
    {block.type === 'gallery' && <Rows label={l('Foto', 'Photo')} items={block.images} limit={12} l={l}
      blockId={block.id} fieldName="images" firstField="src" reveal={reveal}
      summary={image => image.alt || image.src}
      invalid={index => attempted && !parsed.success && parsed.error.issues.some(issue => issue.path[0] === 'images' && issue.path[1] === index)}
      add={newImage} update={images => update({ ...block, images })}
      render={(image, set, index) => imageFields(image, set, 'images-' + index)} />}
    {block.type === 'links' && <Rows label={l('Tautan', 'Link')} items={block.links} limit={12} l={l}
      blockId={block.id} fieldName="links" firstField="label" reveal={reveal}
      summary={link => link.label || link.url}
      invalid={index => attempted && !parsed.success && parsed.error.issues.some(issue => issue.path[0] === 'links' && issue.path[1] === index)}
      add={newLink} update={links => update({ ...block, links })}
      render={(link, set, index) => linkFields(link, set, 'links-' + index)} />}
    {block.type === 'collaboration' && (block.contact ? <>
      {linkFields(block.contact, contact => update({ ...block, contact }), 'contact')}
      <div><button type="button" onClick={() => update({ ...block, contact: null })}>{l('Hapus kontak', 'Remove contact')}</button></div>
    </> : <div><button type="button" onClick={() => update({ ...block, contact: newLink() })}>{l('Tambah kontak', 'Add contact')}</button></div>)}
    {block.type === 'timeline' && <Rows label={l('Pencapaian', 'Milestone')} items={block.entries} limit={20} l={l}
      blockId={block.id} fieldName="entries" firstField="label" reveal={reveal}
      summary={entry => entry.label || entry.text}
      invalid={index => attempted && !parsed.success && parsed.error.issues.some(issue => issue.path[0] === 'entries' && issue.path[1] === index)}
      add={() => ({ id: crypto.randomUUID(), label: '', text: '' })} update={entries => update({ ...block, entries })}
      render={(entry, set, i) => <>
        {field({ name: 'entries-' + i + '-label', label: l('Label atau tanggal', 'Label or date'), value: entry.label, limit: 100,
          set: label => set({ ...entry, label }) })}
        {field({ name: 'entries-' + i + '-text', label: l('Deskripsi', 'Description'), value: entry.text, limit: 1000,
          multiline: true, set: text => set({ ...entry, text }) })}
      </>} />}
    {block.type === 'faq' && <Rows label={l('Pertanyaan', 'Question')} items={block.entries} limit={20} l={l}
      blockId={block.id} fieldName="entries" firstField="question" reveal={reveal}
      summary={entry => entry.question || entry.answer}
      invalid={index => attempted && !parsed.success && parsed.error.issues.some(issue => issue.path[0] === 'entries' && issue.path[1] === index)}
      add={() => ({ id: crypto.randomUUID(), question: '', answer: '' })} update={entries => update({ ...block, entries })}
      render={(entry, set, i) => <>
        {field({ name: 'entries-' + i + '-question', label: l('Pertanyaan', 'Question'), value: entry.question, limit: 200,
          set: question => set({ ...entry, question }) })}
        {field({ name: 'entries-' + i + '-answer', label: l('Jawaban', 'Answer'), value: entry.answer, limit: 2000,
          multiline: true, set: answer => set({ ...entry, answer }) })}
      </>} />}
    {block.type === 'video' && field({ name: 'url', label: l('Tautan YouTube', 'YouTube link'), value: block.url,
      limit: 2048, url: true, hint: l('Gunakan tautan video atau Shorts dari YouTube.', 'Use a YouTube video or Shorts link.'),
      set: url => update({ ...block, url }) })}
    {block.type === 'featured' && <fieldset className="about-product-options">
      <legend>{l('Produk pilihan', 'Selected products')}</legend>
      <p>{l('Pilih hingga 12 produk. Pengunjung hanya melihat produk yang sudah diterbitkan.',
        'Select up to 12 products. Visitors only see published products.')}</p>
      {featured.length === 0 && <p>{l('Katalogmu masih kosong.', 'Your catalog is empty.')}</p>}
      {featured.map(product => {
        const selected = block.productIds.includes(product.id);
        return <label key={product.id}>
          <input type="checkbox" checked={selected} disabled={!selected && block.productIds.length >= 12}
            onChange={() => update({ ...block, productIds: selected
              ? block.productIds.filter(id => id !== product.id) : [...block.productIds, product.id] })} />
          {product.name} {!product.published && <small>({l('belum tayang', 'not public')})</small>}
        </label>;
      })}
    </fieldset>}
  </>;
});
