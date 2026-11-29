import { productMerchant } from '../shared/product-import.js';
import { identifyCatalogProduct, identifyProduct } from './product-identity.js';
import { compressProductImage } from './product-image-jpeg.js';
import type { previewProductMetadata } from './product-preview.js';
import { downloadMarketplaceImage, hasTokopediaImageSelector } from './tokopedia-metadata.js';

type ImageRequest = Parameters<typeof downloadMarketplaceImage>[2];
type Marketplace = 'tokopedia' | 'shopee';

export async function loadMarketplacePhoto(merchant: Marketplace, image: string, request?: ImageRequest) {
  const bytes = await downloadMarketplaceImage(merchant, image, request);
  return bytes ? compressProductImage(bytes, true) : null;
}

function verifiedListing(value: string | null | undefined, merchant: Marketplace) {
  if (!value) return null;
  const listing = identifyCatalogProduct(value);
  if (!listing || listing.merchant.toLowerCase() !== merchant ||
      identifyProduct(listing.canonicalUrl)?.merchant !== listing.merchant ||
      (merchant === 'tokopedia' && new URL(listing.canonicalUrl).hostname !== 'www.tokopedia.com')) return null;
  return listing;
}

export function createWishlistImageRecovery(lookup: typeof previewProductMetadata, request?: ImageRequest) {
  const pending = new Map<string, Promise<Buffer | null>>();
  const cache = new Map<string, { photo: Buffer | null; expires: number }>();

  return async (listing: URL, savedListing?: string | null) => {
    const merchant = productMerchant(listing.hostname);
    if (listing.protocol !== 'https:' || listing.port || (merchant !== 'tokopedia' && merchant !== 'shopee')) return null;
    if (merchant === 'tokopedia' && (hasTokopediaImageSelector(listing.href) ||
        (savedListing && hasTokopediaImageSelector(savedListing)))) return null;
    const expected = verifiedListing(savedListing, merchant) ?? verifiedListing(listing.href, merchant);
    const key = JSON.stringify([listing.href, expected?.lookupKey]);
    const previous = cache.get(key);
    if (previous && previous.expires > Date.now()) return previous.photo;
    const active = pending.get(key);
    if (active) return active;
    if (pending.size >= 8) return null;

    const recover = async () => {
      let listingUnavailable = false;
      let transientFailure = false;
      let photo: Buffer | null = null;
      try {
        const metadata = await lookup(listing, undefined, (reason, _host, status) => {
          listingUnavailable ||= status === 404 || status === 410;
          transientFailure ||= reason === 'server_busy' || reason === 'marketplace_unavailable' ||
            reason.includes('timeout') || status === 429 || (status !== undefined && status >= 500);
        });
        const resolved = verifiedListing(metadata?.productUrl, merchant);
        if (metadata?.image && !metadata.imageRecoveryBlocked && resolved &&
            (!expected || (resolved.listingId === expected.listingId && resolved.market === expected.market))) {
          photo = await loadMarketplacePhoto(merchant, metadata.image, request);
        }
      } catch {
        transientFailure = true;
      }

      const ttl = photo || transientFailure ? 30_000 : listingUnavailable ? 24 * 60 * 60_000 : 30 * 60_000;
      cache.delete(key);
      if (cache.size >= 128) cache.delete(cache.keys().next().value!);
      cache.set(key, { photo, expires: Date.now() + ttl });
      return photo;
    };
    const task = recover();
    pending.set(key, task);
    try {
      return await task;
    } finally {
      pending.delete(key);
    }
  };
}
