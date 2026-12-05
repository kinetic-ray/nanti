import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { Package } from 'lucide-react';
import type { StorefrontProduct } from '../shared/creator-catalog.js';
import { formatPrice } from '../shared/wishlist.js';
import { useLocale } from './locale.js';

export function CreatorProductTile({ product, showPrices, showCategories, action, headingLevel = 3, shop = false }: {
  product: StorefrontProduct; showPrices?: boolean; showCategories?: boolean; action: ReactNode; headingLevel?: 2 | 3; shop?: boolean;
}) {
  const { locale } = useLocale();
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  const attributes = [product.color, product.productType].filter(Boolean).join(' · ');
  return <article className={'cw-product-card' + (shop ? ' storefront-product' : '')}>
    <div className="cw-media cw-product-media">
      <Package size={26} strokeWidth={1.15} aria-hidden="true" />
      {product.image && <img src={product.image} alt="" width={640} height={512} loading="lazy" decoding="async"
        onError={event => { event.currentTarget.hidden = true; }} />}
    </div>
    <div className="cw-product-copy">
      {showCategories && product.category && <p className="cw-product-category">{product.category}</p>}
      <Heading className="cw-product-title">{product.title}</Heading>
      {attributes && <p className="cw-product-meta">{attributes}</p>}
      {showPrices && product.priceMinor != null && product.currency &&
        <p className="cw-product-price">{formatPrice(product.priceMinor, product.currency, locale)}</p>}
      <div className="cw-product-actions">{action}</div>
    </div>
  </article>;
}

export function CreatorProductDialog({ product, close, showPrices, website }: {
  product: { title: string; price: string; description?: string; url?: string; photo: string | null };
  close: () => void; showPrices: boolean; website: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const { language } = useLocale();
  const id = language === 'id';
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  function dismiss() {
    dialog.current?.close();
    close();
  }
  return <dialog ref={dialog} className="storefront-modal storefront-live-dialog"
    aria-labelledby={title} onCancel={event => { event.preventDefault(); dismiss(); }}>
    <button type="button" className="storefront-modal-close" onClick={dismiss} aria-label={id ? 'Tutup' : 'Close'}>×</button>
    {product.photo && <img key={product.photo} className="storefront-live-photo" src={product.photo} alt="" width={640} height={512}
      onError={event => { event.currentTarget.hidden = true; }} />}
    <h2 id={title}>{product.title}</h2>
    {showPrices && product.price && <p>{id ? 'Harga referensi' : 'Reference price'} <strong>{product.price}</strong></p>}
    {product.description && <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{product.description}</p>}
    <a className={website ? 'cw-button cw-button-affiliate' : undefined} href={product.url} target="_blank" rel="noopener noreferrer">
      {id ? 'Buka toko (tab baru)' : 'Open retailer (new tab)'}
    </a>
  </dialog>;
}
