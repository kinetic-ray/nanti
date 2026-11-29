import './motion.css';
import { useState } from 'react';
import { safeProductUrl } from '../shared/wishlist.js';
import type { Item } from '../shared/wishlist.js';
import { isIkeaMetadataLink, productMerchant } from '../shared/product-import.js';

type Glyph = 'plus' | 'edit' | 'trash' | 'arrow' | 'person' | 'privacy' | 'compare' | 'clock' | 'check' | 'close' | 'bookmark' | 'bell' | 'sparkles';

export type IconMotion = 'success' | 'pop' | 'shake' | 'bounce' | 'spin' | 'pulse' | 'slide' | 'spark';

export function Icon({ name, motion }: { name: Glyph; motion?: IconMotion }) {
  const motionClass = motion ? ` motion-${motion}` : '';

  if (name === 'check' && motion === 'success') return (
    <svg className="icon motion-check-svg" viewBox="0 0 24 24"
      width="28" height="28" fill="none" stroke="currentColor"
      strokeWidth="2.5" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12 L10 17 L19 7" pathLength="1" />
    </svg>
  );
  if (name === 'edit') return <svg className={`icon icon-edit-pencil${motionClass}`} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L9 17l-4 1 1-4L16.5 3.5Z" /></svg>;
  return <span className={`icon icon-${name}${motionClass}`} aria-hidden="true" />;
}

export function BookmarkArt() {
  return <div className="bookmark-art" aria-hidden="true"><span /><span /><span /></div>;
}

export function Loading({ label }: { label: string }) {
  return <div role="status" className="loading-surface">
    <span className="sr-only">{label}</span>
    <div aria-hidden="true"><i /><i /><i /></div>
  </div>;
}

function ProductPhoto({ src, priority = false }: { src: string; priority?: boolean }) {
  const [available, setAvailable] = useState(false);
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return <img src={src} alt="" loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : 'auto'} decoding="async" className={available ? 'is-ready' : undefined}
    onLoad={() => setAvailable(true)} onError={() => setFailed(true)} />;
}

export function ProductMedia({ item, listId, priority = false }: { item: Item; listId: string; priority?: boolean }) {
  const listing = item.url ? safeProductUrl(item.url) : null;
  const ikea = listing && isIkeaMetadataLink(listing);
  const merchant = listing?.protocol === 'https:' && !listing.port && productMerchant(listing.hostname);
  const supported = ikea || merchant === 'tokopedia' || merchant === 'shopee';
  const path = `/api/wishlists/${listId}/items/${item.id}`;
  const src = item.imageKey ? `${path}/uploaded-image?v=${encodeURIComponent(item.imageKey)}`
    : (item.hasStoredPhoto || supported) && !item.imageRecoveryDisabled ? `${path}/image` : null;
  return <div aria-hidden="true" className="product-media">
    <span>{Array.from(item.name)[0]?.toLocaleUpperCase()}</span>
    {src && <ProductPhoto key={item.imageKey ? src : `${src}:${listing?.href}`} src={src}
      priority={priority && Boolean(item.imageKey || item.hasStoredPhoto || ikea)} />}
  </div>;
}
