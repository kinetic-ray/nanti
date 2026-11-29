import { normalizePreferenceCategory, type ProductPreferenceCategory } from '../product-preferences.js';
import { currencies, maxPriceMinor, safeProductUrl, type Currency } from '../wishlist.js';

type AttributeFormat = 'text' | 'labels' | 'money' | 'rating' | 'integer' |
  'mass' | 'length' | 'storage' | 'volume' | 'duration' | 'battery';

const genericAttributes = {
  category: 'text', brand: 'text', model: 'text', price: 'money', variant: 'text', size: 'text',
  length: 'length', width: 'length', height: 'length', depth: 'length', weight: 'mass',
  materials: 'labels', features: 'labels', compatibility: 'labels', certification: 'labels',
  rating: 'rating', review_count: 'integer', color: 'text', style: 'text', intended_use: 'text',
} as const satisfies Record<string, AttributeFormat>;

const categoryAttributes = {
  helmets: { helmet_type: 'text', ventilation: 'labels', visor: 'labels' },
  electronics: { processor: 'text', memory: 'storage', storage: 'storage', display: 'text',
    display_size: 'length', battery_capacity: 'battery', battery_life: 'duration', connectivity: 'labels' },
  headphones: { form_factor: 'text', connectivity: 'labels', noise_cancellation: 'text',
    battery_life: 'duration', codecs: 'labels' },
  footwear: { fit: 'text' },
  furniture: { adjustability: 'labels', load_capacity: 'mass' },
  bags: { capacity: 'volume', compartments: 'integer', device_size: 'length' },
} as const satisfies Record<ProductPreferenceCategory | 'headphones' | 'bags', Record<string, AttributeFormat>>;

export type ProductCategory = keyof typeof categoryAttributes | 'generic';
type KeysOfUnion<T> = T extends unknown ? keyof T : never;
export type ProductAttributeId = keyof typeof genericAttributes |
  KeysOfUnion<(typeof categoryAttributes)[keyof typeof categoryAttributes]>;

const formats = new Map<string, AttributeFormat>(Object.entries(genericAttributes));
for (const definitions of Object.values(categoryAttributes)) {
  for (const [attribute, format] of Object.entries(definitions)) formats.set(attribute, format);
}

export type ProductListingIdentity = { lookupKey: string; merchant: string; market: string; listingId: string };
export type ProductSubject = { productId: string; listing?: ProductListingIdentity; variantId?: string; wishlistItemId?: string };

export type EvidenceScope = { kind: 'product'; productId: string } |
  { kind: 'listing'; lookupKey: string } | { kind: 'variant'; lookupKey: string; variantId: string } |
  { kind: 'wishlist_item'; itemId: string; productId: string };

export type EvidenceSource = {
  kind: 'independently_verified' | 'structured_marketplace' | 'marketplace_quote' | 'structured_seller' | 'unstructured_seller' |
    'catalog_curated' | 'user_reported' | 'inferred' | 'unknown';
  sourceId?: string;
  sourceUrl?: string;
  observedAt?: string;
};

export type ProductAttributeInput = {
  attribute: ProductAttributeId;
  value: unknown;
  scope: EvidenceScope;
  source: EvidenceSource;
};

export type ProductAttributeValue = { kind: 'text'; text: string } | { kind: 'labels'; labels: readonly string[] } |
  { kind: 'quantity'; amount: number; unit: string } | { kind: 'integer'; amount: number } |
  { kind: 'money'; priceMinor: number; currency: Currency } | { kind: 'rating'; rating: number; scale: number };

type OriginalValue = string | number | readonly string[] | { priceMinor: number; currency: Currency } |
  { rating: number; scale: number };

export type ProductAttributeEvidence = {
  originalValue: OriginalValue;
  value: ProductAttributeValue;
  scope: EvidenceScope;
  source: EvidenceSource;
};

export type ProductAttribute = { state: 'available' | 'conflicting'; evidence: readonly ProductAttributeEvidence[] };
export type ProductIntelligence = {
  identity: ProductSubject;
  category: ProductCategory;
  preferenceCategory?: ProductPreferenceCategory;
  attributes: Readonly<Partial<Record<ProductAttributeId, ProductAttribute>>>;
  limitations: readonly ('evidence_limit_exceeded' | 'invalid_attribute_evidence')[];
};

export const maxAttributeEvidence = 128;
const maxTextLength = 240;
const maxLabels = 32;

function boundedText(value: unknown): value is string {
  return typeof value === 'string' && value.length <= maxTextLength &&
    !/[\u0000-\u001f\u007f]/u.test(value) && Boolean(value.trim());
}

function textKey(value: string) {
  return value.trim().replace(/\s+/gu, ' ').toLowerCase();
}

export function explicitSize(label: string) {
  const match = /^(eu|uk|us (?:men|women|kids)|jp|mondopoint) (\d{1,3}(?:\.\d{1,2})?)$/u.exec(label);
  return match ? { system: match[1]!, number: Number(match[2]) } : undefined;
}

function productCategory(label: string): ProductCategory {
  if (label === 'headphones') return 'headphones';
  if (label === 'backpack' || label === 'ransel' || label === 'bags') return 'bags';
  return normalizePreferenceCategory(label) ?? 'generic';
}

export function supportsProductAttribute(category: ProductCategory, attribute: ProductAttributeId) {
  return Object.hasOwn(genericAttributes, attribute) ||
    (category !== 'generic' && Object.hasOwn(categoryAttributes[category], attribute));
}

type MeasurementFormat = 'mass' | 'length' | 'storage' | 'volume' | 'duration' | 'battery';
const units: Record<MeasurementFormat, ReadonlyMap<string, readonly [unit: string, factor: number]>> = {
  mass: new Map([['g', ['g', 1]], ['kg', ['g', 1000]]]),
  length: new Map([['mm', ['mm', 1]], ['cm', ['mm', 10]], ['m', ['mm', 1000]], ['in', ['mm', 25.4]]]),
  // Decimal and binary capacity labels retain their respective unit systems.
  storage: new Map([['MB', ['MB', 1]], ['GB', ['MB', 1000]], ['TB', ['MB', 1_000_000]],
    ['MiB', ['MiB', 1]], ['GiB', ['MiB', 1024]], ['TiB', ['MiB', 1_048_576]]]),
  volume: new Map([['mL', ['mL', 1]], ['L', ['mL', 1000]]]),
  duration: new Map([['min', ['min', 1]], ['h', ['min', 60]]]),
  battery: new Map([['mAh', ['mAh', 1]], ['Ah', ['mAh', 1000]], ['Wh', ['Wh', 1]]]),
};

function quantity(format: MeasurementFormat, value: unknown): ProductAttributeValue | undefined {
  if (!boundedText(value)) return undefined;
  const parts = /^(\d{1,9}(?:\.\d{1,3})?) *([a-z]{1,3})$/iu.exec(value.trim());
  const conversion = parts?.[2] && units[format].get(parts[2]);
  if (!conversion || !parts?.[1]) return undefined;
  const [unit, factor] = conversion;
  // Canonicalize floating-point noise within the supported input precision.
  const amount = Number((Number(parts[1]) * factor).toPrecision(15));
  return amount > 0 && amount <= Number.MAX_SAFE_INTEGER ? { kind: 'quantity', amount, unit } : undefined;
}

function nonnegativeInteger(value: unknown, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max;
}

export function normalizeProductAttribute(attribute: ProductAttributeId, value: unknown): ProductAttributeValue | undefined {
  const format = formats.get(attribute);
  switch (format) {
    case 'text': {
      if (!boundedText(value)) return undefined;
      const text = textKey(value);
      const size = attribute === 'size' ? explicitSize(text) : undefined;
      if (size) return { kind: 'text', text: `${size.system} ${size.number}` };
      const category = attribute === 'category' ? productCategory(text) : 'generic';
      return { kind: 'text', text: category === 'generic' ? text : category };
    }
    case 'labels': {
      if (!Array.isArray(value) || value.length === 0 || value.length > maxLabels) return undefined;
      const labels = new Set<string>();
      for (const entry of value) {
        if (!boundedText(entry)) return undefined;
        labels.add(textKey(entry));
      }
      return { kind: 'labels', labels: [...labels].sort() };
    }
    case 'integer':
      return nonnegativeInteger(value) ? { kind: 'integer', amount: value } : undefined;
    case 'money': {
      if (!value || typeof value !== 'object' || !('priceMinor' in value) || !('currency' in value)) return undefined;
      const currency = currencies.find(code => code === value.currency);
      return currency && nonnegativeInteger(value.priceMinor, maxPriceMinor)
        ? { kind: 'money', priceMinor: value.priceMinor, currency } : undefined;
    }
    case 'rating': {
      if (!value || typeof value !== 'object' || !('rating' in value) || !('scale' in value)) return undefined;
      const { rating, scale } = value;
      return typeof rating === 'number' && Number.isFinite(rating) && rating >= 0 &&
        typeof scale === 'number' && Number.isFinite(scale) && scale > 0 && rating <= scale
        ? { kind: 'rating', rating, scale } : undefined;
    }
    case undefined:
      return undefined;
    default:
      return quantity(format, value);
  }
}

function sanitizeSource({ kind, sourceId, sourceUrl, observedAt }: EvidenceSource): EvidenceSource {
  const url = typeof sourceUrl === 'string' && sourceUrl.length <= 2048 ? safeProductUrl(sourceUrl) : null;
  const iso = typeof observedAt === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/u.test(observedAt)
    ? new Date(observedAt) : null;
  const timestamp = iso && Number.isFinite(iso.getTime()) ? iso.toISOString() : undefined;
  return { kind, ...(boundedText(sourceId) && { sourceId }), ...(url && { sourceUrl: url.href }),
    ...(timestamp && (observedAt === timestamp || observedAt?.replace(/Z$/u, '.000Z') === timestamp) &&
      { observedAt: timestamp }) };
}

function listingAttribute(attribute: ProductAttributeId) {
  return attribute === 'rating' || attribute === 'review_count';
}

function appliesToSubject(subject: ProductSubject, { attribute, scope }: ProductAttributeInput) {
  if (listingAttribute(attribute) && scope.kind !== 'listing') return false;
  if (attribute === 'variant' && scope.kind !== 'variant') return false;
  if ((attribute === 'price' || attribute === 'category') && scope.kind === 'wishlist_item') {
    return scope.itemId === subject.wishlistItemId && scope.productId === subject.productId &&
      (attribute !== 'price' || subject.variantId === undefined);
  }
  if (scope.kind === 'wishlist_item') return false;
  if (scope.kind === 'product') {
    // Product-scoped specifications apply to all variants of that product. Prices need a selected quote.
    return scope.productId === subject.productId && (attribute !== 'price' || subject.variantId === undefined);
  }
  if (scope.lookupKey !== subject.listing?.lookupKey) return false;
  if (scope.kind === 'variant') return scope.variantId === subject.variantId;
  return subject.variantId === undefined || listingAttribute(attribute) ||
    attribute === 'category' || attribute === 'brand';
}

function copyScope(scope: EvidenceScope): EvidenceScope {
  switch (scope.kind) {
    case 'product': return { kind: scope.kind, productId: scope.productId };
    case 'listing': return { kind: scope.kind, lookupKey: scope.lookupKey };
    case 'variant': return { kind: scope.kind, lookupKey: scope.lookupKey, variantId: scope.variantId };
    case 'wishlist_item': return { kind: scope.kind, itemId: scope.itemId, productId: scope.productId };
  }
}

function makeEvidence(input: ProductAttributeInput, value: ProductAttributeValue): ProductAttributeEvidence {
  let originalValue: OriginalValue;
  if (value.kind === 'money') originalValue = { priceMinor: value.priceMinor, currency: value.currency };
  else if (value.kind === 'rating') originalValue = { rating: value.rating, scale: value.scale };
  else if (typeof input.value === 'string' || typeof input.value === 'number') originalValue = input.value;
  else originalValue = (input.value as string[]).slice();
  return { originalValue, value, scope: copyScope(input.scope), source: sanitizeSource(input.source) };
}

export function isCategoryEvidenceSource({ source, scope }: ProductAttributeEvidence) {
  return source.kind === 'independently_verified' || source.kind === 'catalog_curated' ||
    (source.kind === 'structured_marketplace' && (scope.kind === 'listing' || scope.kind === 'variant'));
}

function summarize(evidence: readonly ProductAttributeEvidence[]): ProductAttribute {
  const distinct = new Set(evidence.map(entry => JSON.stringify(entry.value)));
  return { state: distinct.size > 1 ? 'conflicting' : 'available', evidence };
}

export function buildProductIntelligence(subject: ProductSubject, input: readonly ProductAttributeInput[]): ProductIntelligence {
  const { productId, variantId, wishlistItemId } = subject;
  if (!boundedText(productId) || (variantId !== undefined && (!subject.listing || !boundedText(variantId))) ||
      (wishlistItemId !== undefined && !boundedText(wishlistItemId))) {
    throw new RangeError('Invalid product or selected variant identity');
  }
  const identity: ProductSubject = { productId, ...(variantId !== undefined && { variantId }),
    ...(wishlistItemId !== undefined && { wishlistItemId }) };
  if (subject.listing) {
    const { lookupKey, merchant, market, listingId } = subject.listing;
    if (![lookupKey, merchant, market, listingId].every(boundedText)) throw new RangeError('Invalid listing identity');
    identity.listing = { lookupKey, merchant, market, listingId };
  }
  if (input.length > maxAttributeEvidence) {
    return { identity, category: 'generic', attributes: {}, limitations: ['evidence_limit_exceeded'] };
  }

  let invalidEvidence = false;
  const byAttribute = new Map<ProductAttributeId, ProductAttributeEvidence[]>();
  for (const row of input) {
    if (!appliesToSubject(identity, row)) continue;
    const value = normalizeProductAttribute(row.attribute, row.value);
    if (!value) {
      invalidEvidence = true;
      continue;
    }
    const entries = byAttribute.get(row.attribute) ?? [];
    entries.push(makeEvidence(row, value));
    byAttribute.set(row.attribute, entries);
  }

  const categoryEvidence = summarize(byAttribute.get('category') ?? []);
  const classified = categoryEvidence.state === 'available' && categoryEvidence.evidence.find(entry =>
    isCategoryEvidenceSource(entry) && (entry.source.sourceId || entry.source.sourceUrl));
  const label = classified && classified.value.kind === 'text' ? classified.value.text : undefined;
  const category = label ? productCategory(label) : 'generic';
  const preferenceCategory = category === 'headphones' ? 'electronics' : normalizePreferenceCategory(label);
  const attributes: Partial<Record<ProductAttributeId, ProductAttribute>> = {};
  for (const [attribute, entries] of byAttribute) attributes[attribute] = summarize(entries);
  return { identity, category, ...(preferenceCategory && { preferenceCategory }), attributes,
    limitations: invalidEvidence ? ['invalid_attribute_evidence'] : [] };
}
