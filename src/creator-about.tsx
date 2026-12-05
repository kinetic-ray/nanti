import { useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { StorefrontProduct } from '../shared/creator-catalog.js';
import type { CreatorDesign } from '../shared/creator-design.js';
import type { CreatorAboutBlock } from '../shared/creator-website.js';
import { editableAboutBlocks, httpsDestination, youtubeVideoId } from '../shared/creator-about-content.js';
import type { AboutBlock } from '../shared/creator-blocks.js';
import { useLocale } from './locale.js';
import { CreatorProductTile } from './creator-product-tile.js';
import './creator-about.css';

type GalleryPhoto = { id: string; src: string; alt: string };
const safeImages = (images: GalleryPhoto[]) => images.filter(image => httpsDestination(image.src));

function Gallery({ images }: { images: GalleryPhoto[] }) {
  const { language } = useLocale();
  const id = language === 'id';
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [index, setIndex] = useState(0);
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const title = useId();
  const photo = images[index] ?? images[0];
  const unavailable = id ? 'Foto tidak tersedia' : 'Photo unavailable';
  function markUnavailable(src: string) {
    setFailed(current => current.has(src) ? current : new Set([...current, src]));
  }
  const move = (step: number) => setIndex(current => (current + step + images.length) % images.length);
  return <>
    <div className="cw-about-gallery" data-count={images.length}>
      {images.map((image, index) => <button key={image.id} className="cw-about-photo" type="button"
        aria-label={(id ? 'Perbesar foto ' : 'Enlarge photo ') + (image.alt || (index + 1))}
        onClick={event => {
          trigger.current = event.currentTarget;
          setIndex(index);
          dialog.current?.showModal();
        }}>
        {failed.has(image.src) ? <span>{unavailable}</span> :
          <img src={image.src} alt={image.alt} loading="lazy" decoding="async" referrerPolicy="no-referrer"
            onError={() => markUnavailable(image.src)} />}
      </button>)}
    </div>
    <dialog ref={dialog} className="cw-about-lightbox" aria-labelledby={title}
      onClose={() => trigger.current?.focus({ preventScroll: true })}
      onKeyDown={event => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          move(event.key === 'ArrowLeft' ? -1 : 1);
        }
      }}>
      <div className="cw-actions">
        <h3 id={title}>{id ? 'Galeri foto' : 'Photo gallery'}</h3>
        <button type="button" className="cw-button cw-button-secondary" autoFocus onClick={() => dialog.current?.close()}>
          {id ? 'Tutup' : 'Close'}
        </button>
      </div>
      {photo && (failed.has(photo.src) ? <p role="status">{unavailable}</p> :
        <img src={photo.src} alt={photo.alt} loading="lazy" referrerPolicy="no-referrer"
          onError={() => markUnavailable(photo.src)} />)}
      <div className="cw-actions">
        {images.length > 1 && <button type="button" className="cw-button cw-button-secondary" onClick={() => move(-1)}>{id ? 'Sebelumnya' : 'Previous'}</button>}
        <span role="status">{index + 1} / {images.length}</span>
        {images.length > 1 && <button type="button" className="cw-button cw-button-secondary" onClick={() => move(1)}>{id ? 'Berikutnya' : 'Next'}</button>}
      </div>
    </dialog>
  </>;
}

function Video({ videoId, title }: { videoId: string; title?: string }) {
  const { language } = useLocale();
  const [playing, setPlaying] = useState(false);
  const label = language === 'id' ? 'Putar video YouTube' : 'Play YouTube video';
  return <div className="cw-about-video" data-playing={playing}>
    {playing ? <iframe title={title || label} src={'https://www.youtube-nocookie.com/embed/' + videoId}
      allow="encrypted-media; fullscreen; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
      : <button type="button" className="cw-button cw-button-primary" onClick={() => setPlaying(true)}>{label}</button>}
  </div>;
}

function blockContent(block: AboutBlock, products: ReadonlyMap<string, StorefrontProduct>, shop: string, language: string,
  design?: Pick<CreatorDesign, 'showPrices' | 'showCategories'>): ReactNode {
  switch (block.type) {
    case 'introduction': {
      const image = block.image && httpsDestination(block.image.src) ? block.image : null;
      return (block.text.trim() || image) ? <div className={image ? 'cw-about-intro' : undefined}>
        {block.text.trim() && <p className="cw-description cw-about-prose">{block.text}</p>}
        {image && <Gallery images={[image]} />}
      </div> : null;
    }
    case 'story':
      return block.text.trim() && <p className="cw-description cw-about-prose">{block.text}</p>;
    case 'gallery': {
      const images = safeImages(block.images);
      return images.length > 0 && <Gallery images={images} />;
    }
    case 'links': {
      const links = block.links.filter(({ label, url }) => label.trim() && httpsDestination(url));
      return links.length > 0 && <ul className="cw-about-links">
        {links.map(({ id, label, url }) => <li key={id}><a href={url.trim()} className="cw-button cw-button-text" rel="noreferrer">{label} <span aria-hidden="true">↗</span></a></li>)}
      </ul>;
    }
    case 'timeline': {
      const entries = block.entries.filter(({ label, text }) => label.trim() && text.trim());
      return entries.length > 0 && <ol className="cw-about-timeline">
        {entries.map(({ id, label, text }) => <li key={id}><strong>{label}</strong><p className="cw-about-prose">{text}</p></li>)}
      </ol>;
    }
    case 'faq': {
      const entries = block.entries.filter(({ question, answer }) => question.trim() && answer.trim());
      return entries.length > 0 && <div className="cw-about-faq">{entries.map(({ id, question, answer }) => <details key={id}>
        <summary>{question}</summary><p className="cw-about-prose">{answer}</p>
      </details>)}</div>;
    }
    case 'collaboration':
      return block.text.trim() && <div className="cw-about-contact">
        <p className="cw-description cw-about-prose">{block.text}</p>
        {block.contact && httpsDestination(block.contact.url) && block.contact.label.trim() &&
          <a className="cw-button cw-button-primary" href={block.contact.url.trim()} rel="noreferrer">{block.contact.label}</a>}
      </div>;
    case 'featured': {
      const selected = block.productIds.flatMap(id => products.get(id) ?? []);
      return selected.length > 0 && <div className="cw-product-grid" data-count={Math.min(4, selected.length)}>
        {selected.map(product => <CreatorProductTile key={product.id} product={product}
          showPrices={design?.showPrices} showCategories={design?.showCategories} headingLevel={block.title.trim() ? 3 : 2}
          action={<a className="cw-button cw-button-secondary" href={shop + '?' + new URLSearchParams({ product: product.id })}>
              {language === 'id' ? 'Lihat produk' : 'View product'}
            </a>} />)}
      </div>;
    }
    case 'video': {
      const id = youtubeVideoId(block.url);
      return id && <Video key={id} videoId={id} title={block.title} />;
    }
  }
}

export function creatorAboutSections(blocks: CreatorAboutBlock[] | undefined, products: StorefrontProduct[], shop: string, language: string,
  design?: Pick<CreatorDesign, 'showPrices' | 'showCategories'>) {
  const available = new Map(products.map(product => [product.id, product]));
  return editableAboutBlocks(blocks ?? []).flatMap(block => {
    if (block.hidden) return [];
    const content = blockContent(block, available, shop, language, design);
    const wide = ['gallery', 'featured', 'video', 'collaboration'].includes(block.type) || block.type === 'introduction' && Boolean(block.image);
    return content ? [<section data-block={block.type}
      className={wide ? 'cw-section cw-about-block' : 'cw-section cw-about-block cw-reading-width'} key={block.id}>
      {block.title.trim() && <h2 className="cw-heading cw-heading-section">{block.title}</h2>}
      {content}
    </section>] : [];
  });
}

export function CreatorAboutBiography({ biography }: { biography?: string }) {
  return biography?.trim() ? <section className="cw-section cw-about-biography cw-reading-width">
    <p className="cw-description cw-about-prose">{biography}</p>
  </section> : null;
}
