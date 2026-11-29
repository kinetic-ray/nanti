import type { CuratedRecommendation, PriceObservation, ProductIdentity } from './generated/prisma/client.js';
import { identifyCatalogProduct, identifyProduct } from './product-identity.js';
import type { RecommendationProduct } from './recommendation-matching.js';
import { recommendationListing } from './recommendation-workspace-routes.js';
import { shopeeLandingProductUrl } from './shopee-short-link.js';
import { buildProductIntelligence, type EvidenceScope, type EvidenceSource, type ProductAttributeInput,
  type ProductIntelligence, type ProductSubject } from '../shared/product-intelligence/attributes.js';
import type { ProductMatchingContext } from '../shared/product-intelligence/matching.js';
import { productMerchant, safeImportUrl, type ProductImport } from '../shared/product-import.js';
import type { Currency, Item } from '../shared/wishlist.js';

type CatalogIdentity = Pick<ProductIdentity, 'id' | 'lookupKey' | 'merchant' | 'market' | 'listingId' | 'brand' | 'model'>;
type Candidate = RecommendationProduct & Partial<Pick<CuratedRecommendation, 'listingUrl' | 'importedPriceAt'>>;
type WishlistEvidence = {
  catalog?: (CatalogIdentity & { recommendation?: Pick<CuratedRecommendation, 'category' | 'published' | 'archivedAt'> | null }) | null;
  priceObservation?: Pick<PriceObservation, 'id' | 'itemId' | 'priceMinor' | 'currency' | 'source' | 'observedAt' | 'marketplaceIdentityId'>;
};

function productScope(subject: ProductSubject): EvidenceScope {
  return { kind: 'product', productId: subject.productId };
}

function catalogAttributes(catalog?: CatalogIdentity | null): ProductAttributeInput[] {
  if (!catalog) return [];
  const scope = { kind: 'listing', lookupKey: catalog.lookupKey } as const;
  // Affiliate identity review can record catalog fields. It does not establish independent verification.
  const source = { kind: 'catalog_curated', sourceId: catalog.id } as const;
  return [
    ...(catalog.brand ? [{ attribute: 'brand' as const, value: catalog.brand, scope, source }] : []),
    ...(catalog.model ? [{ attribute: 'model' as const, value: catalog.model, scope, source }] : []),
  ];
}

function importerPriceSource(merchant: string): EvidenceSource['kind'] {
  // IKEA exposes a structured retailer offer. Tokopedia can also return a reconciled rendered price.
  return merchant === 'IKEA' ? 'structured_seller' : 'marketplace_quote';
}

/** Adapts a candidate using data already loaded by the caller, without evaluating eligibility. */
export function productIntelligenceForCandidate(candidate: Candidate, catalog?: CatalogIdentity | null): ProductIntelligence {
  const listing = recommendationListing(candidate.listingUrl ?? candidate.url);
  const linkedCatalog = listing && catalog?.lookupKey === listing.lookupKey ? catalog : undefined;
  const subject: ProductSubject = { productId: linkedCatalog ? `catalog:${linkedCatalog.id}` :
    listing ? `listing:${listing.lookupKey}` : `recommendation:${candidate.id}`,
    ...(listing && { listing }) };
  const scope: EvidenceScope = listing ? { kind: 'listing', lookupKey: listing.lookupKey } : productScope(subject);
  const curated = { kind: 'catalog_curated', sourceId: candidate.id } as const;
  const checked = candidate.priceVerified && candidate.priceVerifiedAt instanceof Date &&
    Number.isFinite(candidate.priceVerifiedAt.getTime()) && listing;
  const imported = checked && candidate.importedPriceAt instanceof Date &&
    candidate.importedPriceAt.getTime() === candidate.priceVerifiedAt?.getTime();
  const priceSource: EvidenceSource = checked ? {
    kind: imported ? importerPriceSource(listing.merchant) : 'catalog_curated',
    sourceId: imported ? listing.merchant : candidate.id, sourceUrl: listing.canonicalUrl,
    observedAt: candidate.priceVerifiedAt!.toISOString(),
  } : { kind: 'unknown' };
  const attributes = catalogAttributes(linkedCatalog);
  for (const [attribute, value] of [
    ['category', candidate.category], ['style', candidate.style], ['color', candidate.color], ['intended_use', candidate.useCase],
  ] as const) {
    if (value) attributes.push({ attribute, value, scope, source: curated });
  }
  if (candidate.priceMinor !== null) {
    attributes.push({ attribute: 'price', value: { priceMinor: candidate.priceMinor, currency: candidate.currency },
      scope, source: priceSource });
  }
  return buildProductIntelligence(subject, attributes);
}

function savedPrice(item: Item, currency: Currency, scope: EvidenceScope, { catalog, priceObservation }: WishlistEvidence): ProductAttributeInput {
  const value = { priceMinor: item.priceMinor, currency };
  const recorded = priceObservation?.itemId === item.id && priceObservation.priceMinor === item.priceMinor &&
    priceObservation.currency === currency && Number.isFinite(priceObservation.observedAt.getTime());
  if (recorded) {
    const observedAt = priceObservation.observedAt.toISOString();
    const sourceId = priceObservation.id.toString();
    if (priceObservation.source === 'manual') {
      return { attribute: 'price', value, scope, source: { kind: 'user_reported', sourceId, observedAt } };
    }
    if (priceObservation.source === 'marketplace_verified' && catalog && priceObservation.marketplaceIdentityId === catalog.id) {
      return { attribute: 'price', value, scope: { kind: 'listing', lookupKey: catalog.lookupKey },
        source: { kind: 'marketplace_quote', sourceId, observedAt } };
    }
  }
  return { attribute: 'price', value, scope, source: { kind: 'unknown' } };
}

/** Use an authorized private item and optional evidence already loaded for that item. */
export function productIntelligenceForWishlistItem(item: Item, currency: Currency, evidence: WishlistEvidence = {}): {
  product: ProductIntelligence;
  matching: ProductMatchingContext;
} {
  const { catalog } = evidence;
  const listing = catalog ?? (item.url ? identifyCatalogProduct(item.url) : null);
  const subject: ProductSubject = { productId: catalog ? `catalog:${catalog.id}` :
    listing ? `listing:${listing.lookupKey}` : `wishlist:${item.id}`, wishlistItemId: item.id, ...(listing && { listing }) };
  const scope = { kind: 'wishlist_item', productId: subject.productId, itemId: item.id } as const;
  const attributes = catalogAttributes(catalog);
  const recommendation = catalog?.recommendation;
  if (catalog && recommendation?.published && recommendation.archivedAt === null) {
    attributes.push({ attribute: 'category', value: recommendation.category,
      scope: { kind: 'listing', lookupKey: catalog.lookupKey }, source: { kind: 'catalog_curated', sourceId: catalog.id } });
  } else if (item.productPreferenceCategory) {
    attributes.push({ attribute: 'category', value: item.productPreferenceCategory, scope,
      source: { kind: 'catalog_curated', sourceId: item.id } });
  }
  if (item.priceMinor !== null) attributes.push(savedPrice(item, currency, scope, evidence));
  const preferences = item.productPreferences;
  const product = buildProductIntelligence(subject, attributes);
  return { product, matching: {
    sourceItemId: item.id, preferenceCategory: item.productPreferenceCategory ?? product.preferenceCategory ?? null,
    ...(preferences && { preferences: { selected: [...preferences.selected], primary: preferences.primary } }),
  } };
}

type VariantOption = { id: string; name: string };

function importedListing(url: URL | null) {
  if (!url || url.protocol !== 'https:' || url.port) return null;
  const listing = identifyCatalogProduct(url.href);
  if (!listing || listing.merchant === 'Other' || identifyProduct(listing.canonicalUrl)?.merchant !== listing.merchant) return null;
  if (listing.merchant === 'Tokopedia' && new URL(listing.canonicalUrl).hostname !== 'www.tokopedia.com') return null;
  return listing;
}

/** Use server-produced importer metadata. Proofs, arbitrary descriptions and images are not attribute evidence. */
export function productIntelligenceFromImport(result: ProductImport, variantId?: string):
  (ProductIntelligence & { variants: readonly VariantOption[] }) | null {
  const original = safeImportUrl(result.originalUrl);
  if (!original || result.merchant === 'other' || productMerchant(original.hostname) !== result.merchant) return null;
  const originalListing = importedListing(shopeeLandingProductUrl(original) ?? original);
  const listing = result.productUrl === undefined ? originalListing : importedListing(safeImportUrl(result.productUrl));
  if (!listing || listing.merchant.toLowerCase() !== result.merchant ||
      (originalListing && originalListing.lookupKey !== listing.lookupKey)) return null;

  const models = result.merchant === 'shopee' ? result.shopeeDetails?.models ?? [] : [];
  const variants: VariantOption[] = [];
  const ids = new Set<string>();
  if (models.length <= 64) {
    for (const { id, name } of models) {
      if (!/^[1-9]\d{0,19}$/u.test(id) || (name !== '' && !name.trim()) || name.length > 160 ||
          /[\u0000-\u001f\u007f]/u.test(name) || ids.has(id)) {
        return null;
      }
      ids.add(id);
      variants.push({ id, name });
    }
  }
  const selected = variants.find(variant => variant.id === variantId);
  if (variantId !== undefined && !selected) return null;
  const subject: ProductSubject = { productId: `listing:${listing.lookupKey}`, listing, ...(selected && { variantId: selected.id }) };
  const source = { kind: 'structured_marketplace', sourceId: listing.merchant, sourceUrl: listing.canonicalUrl } as const;
  const attributes: ProductAttributeInput[] = [];
  if (result.price && models.length === 0 && result.merchant !== 'shopee') {
    attributes.push({ attribute: 'price', value: result.price, scope: { kind: 'listing', lookupKey: listing.lookupKey },
      source: { ...source, kind: importerPriceSource(listing.merchant) } });
  }
  if (selected?.name) {
    attributes.push({ attribute: 'variant', value: selected.name,
      scope: { kind: 'variant', lookupKey: listing.lookupKey, variantId: selected.id }, source });
  }
  return { ...buildProductIntelligence(subject, attributes), variants };
}
