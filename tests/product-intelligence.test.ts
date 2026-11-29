import { describe, expect, it } from 'vitest';
import {
  buildProductIntelligence, normalizeProductAttribute,
  type ProductAttributeInput, type ProductSubject,
} from '../shared/product-intelligence/attributes.js';
import { matchProductAttributes, type ProductRequirement } from '../shared/product-intelligence/matching.js';
import {
  productIntelligenceForCandidate, productIntelligenceForWishlistItem, productIntelligenceFromImport,
} from '../server/product-intelligence.js';
import { identifyCatalogProduct } from '../server/product-identity.js';
import { rankAlternatives, type RecommendationProduct } from '../server/recommendation-matching.js';
import type { ProductImport } from '../shared/product-import.js';
import type { Item } from '../shared/wishlist.js';
import {
  assessFinancialReadiness, combineAssessments, createDecisionSession, resolveBehavioralDecision,
  setMotivation, submitAnswer,
} from '../shared/decision-engine/index.js';

const listing = identifyCatalogProduct('https://shopee.co.id/product/12/34')!;
const subject: ProductSubject = { productId: 'catalog:laptop-gen-2', listing };
const verified = { kind: 'independently_verified', sourceId: 'test-lab:gen-2' } as const;
const marketplace = { kind: 'structured_marketplace', sourceId: 'Shopee' } as const;
const seller = { kind: 'structured_seller', sourceId: 'seller:12' } as const;
const productScope = { kind: 'product', productId: subject.productId } as const;
const listingScope = { kind: 'listing', lookupKey: listing.lookupKey } as const;
const category: ProductAttributeInput = { attribute: 'category', value: 'Elektronik', scope: listingScope, source: marketplace };
const memory: ProductAttributeInput = { attribute: 'memory', value: '16 GB', scope: productScope, source: verified };
const ram: ProductRequirement = { attribute: 'memory', operator: 'at_least', value: '16 GB', preference: 'specifications' };

function laptop(...evidence: ProductAttributeInput[]) {
  return buildProductIntelligence(subject, [category, ...evidence]);
}

const item: Item = { id: 'saved-laptop', name: 'Laptop 64GB RAM', url: null, priceMinor: 900_000, quantity: 1 };
const importResult: ProductImport = {
  merchant: 'shopee', hostname: 'shopee.co.id', originalUrl: listing.canonicalUrl, name: 'Laptop Gen 2 32GB',
  status: 'details_available', productUrl: listing.canonicalUrl,
  shopeeDetails: { gallery: [], tiers: [], models: [{ id: '101', name: '16 GB' }, { id: '102', name: '32 GB' }] },
};

describe('product attributes and evidence', () => {
  it('reuses catalog aliases and preserves the original structured value', () => {
    const profile = laptop(memory);
    expect(profile.category).toBe('electronics');
    expect(profile.attributes.memory).toMatchObject({ state: 'available', evidence: [{
      originalValue: '16 GB', value: { kind: 'quantity', amount: 16_000, unit: 'MB' }, source: verified,
    }] });
    expect(profile.attributes.processor).toBeUndefined();
  });

  it.each([['helm', 'helmets'], ['headphones', 'headphones'], ['mebel', 'furniture'],
    ['sepatu', 'footwear'], ['ransel', 'bags'], ['kitchenware', 'generic']])('maps %s to %s', (value, expected) => {
    expect(buildProductIntelligence(subject, [{ ...category, value }]).category).toBe(expected);
  });

  it('uses generic attributes for unfamiliar categories and keeps unsupported category evidence uncertain', () => {
    const profile = buildProductIntelligence(subject, [{ ...category, value: 'kitchenware' }, memory,
      { ...memory, attribute: 'brand', value: 'Acme' }]);
    expect(profile.attributes.brand?.state).toBe('available');
    expect(profile.attributes.memory?.state).toBe('available');
    expect(matchProductAttributes(profile, { requirements: [ram] }).requirements[0]?.outcome).toBe('matched');
    expect(matchProductAttributes(buildProductIntelligence(subject, [{ ...category, value: 'helm' }]),
      { requirements: [ram] }).requirements[0]?.outcome).toBe('not_applicable');
  });

  it('requires marketplace category evidence to identify the listing it describes', () => {
    const unscoped = buildProductIntelligence(subject, [{ ...category, value: 'helm', scope: productScope }, memory]);
    expect(unscoped.category).toBe('generic');
    expect(matchProductAttributes(unscoped, { requirements: [ram] }).requirements[0]?.outcome).toBe('matched');
  });

  it.each([
    ['weight', '1.5 kg', '1500 g'], ['width', '12.5 cm', '125 mm'], ['storage', '1 TB', '1000 GB'],
    ['storage', '16 GiB', '16384 MiB'], ['display_size', '10 in', '25.4 cm'],
    ['compatibility', ['USB-C', '  Bluetooth  5.2  '], ['bluetooth 5.2', 'usb-c']],
  ] as const)('normalizes comparable %s values', (attribute, left, right) => {
    const normalized = normalizeProductAttribute(attribute, left);
    expect(normalized).toBeDefined();
    expect(normalized).toEqual(normalizeProductAttribute(attribute, right));
  });

  it.each([
    ['weight', '1–2 kg'], ['width', '20 x 30 cm'], ['size', '  '], ['storage', '16 Gb'],
    ['storage', 16], ['weight', '-1 kg'], ['weight', '1,500 g'], ['weight', '1e3 g'],
    ['brand', 'x'.repeat(1000)], ['compatibility', Array(33).fill('USB-C')],
  ] as const)('rejects malformed or ambiguous %s values', (attribute, value) => {
    expect(normalizeProductAttribute(attribute, value)).toBeUndefined();
  });

  it('isolates models, listing selectors and selected variants', () => {
    const a = { ...subject, variantId: 'a' };
    const valueInVariant = { ...memory, scope: { ...listingScope, kind: 'variant', variantId: 'b' } } as const;
    const otherListing = identifyCatalogProduct('https://shopee.co.id/product/98/34')!;
    const result = buildProductIntelligence(a, [category, valueInVariant, { ...memory, scope: listingScope },
      { ...memory, scope: { ...listingScope, lookupKey: otherListing.lookupKey } },
      { ...memory, scope: { ...productScope, productId: 'catalog:laptop-gen-1' } }]);
    expect(result.attributes.memory).toBeUndefined();
    const same = buildProductIntelligence(a, [category, { ...valueInVariant, scope: { ...valueInVariant.scope, variantId: 'a' } }]);
    expect(matchProductAttributes(same, { requirements: [ram] }).requirements[0]?.outcome).toBe('matched');
  });

  it('does not use a base price for the selected variant', () => {
    const quote = { attribute: 'price', value: { priceMinor: 100_000, currency: 'IDR' }, scope: listingScope, source: marketplace } as const;
    const budget = { attribute: 'price', operator: 'at_most', value: { priceMinor: 120_000, currency: 'IDR' } } as const;
    const profile = buildProductIntelligence({ ...subject, variantId: 'a' }, [quote]);
    expect(matchProductAttributes(profile, { requirements: [budget] }).requirements[0]?.outcome).toBe('unknown');
    const exact = buildProductIntelligence({ ...subject, variantId: 'a' }, [{ ...quote,
      scope: { ...listingScope, kind: 'variant', variantId: 'a' } }]);
    expect(matchProductAttributes(exact, { requirements: [budget] }).requirements[0]?.outcome).toBe('matched');
  });

  it('fails closed for an oversized set that could conceal contradictory evidence', () => {
    const profile = laptop(...Array<ProductAttributeInput>(129).fill(memory));
    expect(profile.limitations).toContain('evidence_limit_exceeded');
    expect(matchProductAttributes(profile, { requirements: [ram] }).requirements[0]?.outcome).toBe('unknown');
  });
});

describe('product requirement matching', () => {
  it.each([['16 GB', 'matched'], ['8 GB', 'mismatched'], [undefined, 'unknown']])('evaluates a RAM minimum with %s', (value, outcome) => {
    const profile = value ? laptop({ ...memory, value }) : laptop();
    expect(matchProductAttributes(profile, { requirements: [ram] }).requirements[0]?.outcome).toBe(outcome);
  });

  it.each(['structured_seller', 'unstructured_seller', 'structured_marketplace', 'user_reported', 'inferred', 'unknown'] as const)(
    'preserves %s RAM claims without confirming the match', kind => {
      const result = matchProductAttributes(laptop({ ...memory, source: { ...seller, kind } }), { requirements: [ram] });
      expect(result.requirements[0]).toMatchObject({ outcome: 'unknown', evidence: [{ source: { kind } }],
        limitations: ['insufficient_source_reliability'] });
    },
  );

  it('keeps conflicting evidence visible regardless of order and weakens when support is removed', () => {
    const contradictory = { ...memory, value: '8 GB', source: seller };
    for (const profile of [laptop(memory, contradictory), laptop(contradictory, memory)]) {
      expect(profile.attributes.memory?.state).toBe('conflicting');
      expect(matchProductAttributes(profile, { requirements: [ram] }).requirements[0]).toMatchObject({
        outcome: 'unknown', reason: 'conflicting_evidence', evidence: expect.arrayContaining([
          expect.objectContaining({ originalValue: '16 GB' }), expect.objectContaining({ originalValue: '8 GB' }),
        ]),
      });
    }
    expect(matchProductAttributes(laptop(contradictory), { requirements: [ram] }).requirements[0]?.outcome).toBe('unknown');
    expect(matchProductAttributes(laptop(), { requirements: [ram] }).requirements[0]?.outcome).toBe('unknown');
    expect(laptop(memory, { ...memory, value: '16000 MB', source: seller }).attributes.memory?.state).toBe('available');
  });

  it('compares a specifically requested brand and preserves distinct model names and size systems', () => {
    const profile = laptop({ ...memory, attribute: 'brand', value: ' Acme ' },
      { ...memory, attribute: 'model', value: 'Acme Gen-2' }, { ...memory, attribute: 'size', value: 'EU 42' });
    expect(matchProductAttributes(profile, { requirements: [
      { attribute: 'brand', operator: 'equals', value: 'acme', preference: 'brand' },
      { attribute: 'model', operator: 'equals', value: 'Acme Gen-1' },
      { attribute: 'size', operator: 'equals', value: 'EU 44' },
      { attribute: 'size', operator: 'equals', value: 'US 9' },
      { attribute: 'size', operator: 'equals', value: 'EU 42.0' },
    ] }).requirements.map(match => match.outcome)).toEqual(['matched', 'mismatched', 'mismatched', 'unknown', 'matched']);
  });

  it('reports confirmed and missing compatibility identifiers without assuming a complete list', () => {
    const profile = laptop({ ...memory, attribute: 'compatibility', value: ['USB-C'] });
    const result = matchProductAttributes(profile, { requirements: [
      { attribute: 'compatibility', operator: 'includes_all', value: ['USB-C', 'Thunderbolt 4'] },
      { attribute: 'compatibility', operator: 'includes_all', value: ['HDMI'] },
    ] });
    expect(result.requirements.map(match => match.outcome)).toEqual(['partially_matched', 'unknown']);
  });

  it('compares a listing quote only in the requested currency', () => {
    const profile = laptop({ attribute: 'price', scope: listingScope, source: marketplace,
      value: { priceMinor: 90_000, currency: 'IDR' } });
    const result = matchProductAttributes(profile, { requirements: [
      { attribute: 'price', operator: 'at_most', value: { priceMinor: 100_000, currency: 'IDR' } },
      { attribute: 'price', operator: 'at_most', value: { priceMinor: 80_000, currency: 'IDR' } },
      { attribute: 'price', operator: 'at_most', value: { priceMinor: 100_000, currency: 'USD' } },
      { ...ram, value: '16 Gb' },
    ] });
    expect(result.requirements.map(match => [match.outcome, match.reason])).toEqual([
      ['matched', 'requirement_satisfied'], ['mismatched', 'requirement_not_satisfied'],
      ['unknown', 'incompatible_value'], ['unknown', 'invalid_requirement'],
    ]);
  });

  it('checks ratings only with listing-bound provenance, an explicit scale and an observation timestamp', () => {
    const rating = { attribute: 'rating', scope: listingScope, source: marketplace, value: { rating: 4.8, scale: 5 } } as const;
    const review = { attribute: 'rating', operator: 'at_least', value: { rating: 4, scale: 5 } } as const;
    const options = { requirements: [review] };
    expect(matchProductAttributes(laptop(rating), options).requirements[0]).toMatchObject({
      outcome: 'unknown', limitations: ['missing_observation_time'],
    });
    const observed = { ...rating, source: { ...marketplace, observedAt: '2026-11-25T12:00:00.000Z' } };
    expect(matchProductAttributes(laptop(observed), options).requirements[0]?.outcome).toBe('matched');
    expect(matchProductAttributes(laptop({ ...observed, source: { kind: 'structured_marketplace', observedAt: observed.source.observedAt } }),
      options).requirements[0]?.limitations).toContain('missing_source_identity');
    expect(matchProductAttributes(laptop({ ...observed, scope: productScope }), options).requirements[0]?.outcome).toBe('unknown');
    expect(normalizeProductAttribute('rating', 4.8)).toBeUndefined();
    expect(normalizeProductAttribute('review_count', 0)).toEqual({ kind: 'integer', amount: 0 });
  });

  it('keeps an unverified certification claim unknown and checks independently verified identifiers', () => {
    const claim = { attribute: 'certification', value: ['ECE 22.06'], scope: productScope, source: seller } as const;
    const options = { requirements: [{ attribute: 'certification', operator: 'includes_all', value: ['ECE 22.06'] }] } as const;
    expect(matchProductAttributes(laptop(claim), options).requirements[0]?.outcome).toBe('unknown');
    expect(matchProductAttributes(laptop({ ...claim, source: verified }), options).requirements[0]?.outcome).toBe('matched');
  });
});

describe('private item preferences and integration', () => {
  it('preserves importance and leaves unspecified values unknown for specifications, design, and brand', () => {
    const preferences = { selected: ['design', 'specifications', 'brand'], primary: 'specifications' } as const;
    const result = matchProductAttributes(laptop(memory), { preferences: {
      selected: [...preferences.selected], primary: preferences.primary,
    } });
    expect(result.preferences).toMatchObject({ state: 'selected', ...preferences });
    expect(result.dimensions.map(({ preference, primary, outcome }) => [preference, primary, outcome])).toEqual([
      ['design', false, 'unknown'], ['specifications', true, 'unknown'], ['brand', false, 'unknown'],
    ]);
    expect(result.preferences.options).toContain('specifications');
    expect(result.requirements).toEqual([]);
  });

  it('does not establish comfort or alternative design suitability from measured characteristics', () => {
    const helmet = buildProductIntelligence(subject, [{ ...category, value: 'helm' },
      { ...memory, attribute: 'weight', value: '1200 g' }, { ...memory, attribute: 'style', value: 'retro' }]);
    const result = matchProductAttributes(helmet, { preferences: { selected: ['comfort', 'design'], primary: 'comfort' },
      requirements: [{ attribute: 'weight', operator: 'at_most', value: '1.5 kg', preference: 'comfort' }] });
    expect(result.dimensions).toMatchObject([{ outcome: 'unknown' }, { outcome: 'unknown' }]);
    expect(result.requirements[0]).toMatchObject({ outcome: 'matched', primary: true });
  });

  it('distinguishes missing, cleared and explicit unsure preferences', () => {
    for (const [preferences, state] of [
      [undefined, 'missing'], [{ selected: [], primary: null }, 'cleared'],
      [{ selected: ['unsure'] as ['unsure'], primary: null }, 'unsure'],
    ] as const) {
      const privateItem = productIntelligenceForWishlistItem({ ...item, productPreferences: preferences && {
        selected: [...preferences.selected], primary: preferences.primary,
      } }, 'IDR');
      const report = matchProductAttributes(privateItem.product, privateItem.matching);
      expect(report.preferences.state).toBe(state);
      expect(report.dimensions).toEqual([]);
    }
  });

  it('keeps private preferences and saved prices out of catalog and import snapshots', () => {
    const privateItem = productIntelligenceForWishlistItem({ ...item, productPreferenceCategory: 'electronics',
      productPreferences: { selected: ['price'], primary: 'price' } }, 'IDR');
    expect(privateItem.product.identity.productId).toBe('wishlist:saved-laptop');
    expect(privateItem.product.category).toBe('electronics');
    expect(privateItem.product.attributes.memory).toBeUndefined();
    expect(privateItem.product.attributes.price?.evidence[0]?.source.kind).toBe('unknown');
    expect(privateItem.product).not.toHaveProperty('preferences');
    expect(privateItem.matching.preferences?.selected).toEqual(['price']);
    const imported = productIntelligenceFromImport(importResult, '102');
    expect(imported?.identity.variantId).toBe('102');
    expect(imported?.attributes.variant?.evidence[0]).toMatchObject({ originalValue: '32 GB', scope: { variantId: '102' } });
    expect(imported?.attributes.memory).toBeUndefined();
    expect(imported).not.toHaveProperty('preferences');
    expect(productIntelligenceFromImport({ ...importResult, productUrl: 'https://shopee.co.id/product/87/34' }, '102')).toBeNull();
  });

  it('preserves an unnamed Shopee model identity without fabricating an option label', () => {
    const imported = productIntelligenceFromImport({ ...importResult,
      shopeeDetails: { gallery: [], tiers: [], models: [{ id: '101', name: '' }] },
    }, '101');
    expect(imported?.identity.variantId).toBe('101');
    expect(imported?.attributes.variant).toBeUndefined();
    expect(productIntelligenceFromImport({ ...importResult, originalUrl: 'https://shopee.co.id/opaanlp/87/34' })).toBeNull();
  });

  it.each([
    ['ikea', 'https://www.ikea.com/id/en/p/example-12345678/', 'structured_seller'],
    ['tokopedia', 'https://www.tokopedia.com/store/example', 'marketplace_quote'],
  ] as const)('preserves the source of an existing %s quote without adding a timestamp', (merchant, url, kind) => {
    const price = { priceMinor: 10_000, currency: 'IDR' } as const;
    const result = productIntelligenceFromImport({ merchant, hostname: new URL(url).hostname, originalUrl: url,
      name: 'Example', status: 'details_available', price });
    expect(result?.attributes.price?.evidence[0]).toMatchObject({ originalValue: price, source: { kind, sourceUrl: url } });
    expect(result?.attributes.price?.evidence[0]?.source.observedAt).toBeUndefined();
    expect(result?.attributes.brand).toBeUndefined();
  });

  it('reuses a matching manual price observation only for its own saved item', () => {
    const observedAt = new Date('2026-11-25T12:00:00.000Z');
    const observation = { id: 123n, itemId: item.id, priceMinor: item.priceMinor!, currency: 'IDR',
      source: 'manual' as const, observedAt, marketplaceIdentityId: null };
    const own = productIntelligenceForWishlistItem({ ...item, url: listing.canonicalUrl }, 'IDR', { priceObservation: observation });
    expect(own.product.identity.listing?.lookupKey).toBe(listing.lookupKey);
    expect(own.product.attributes.price?.evidence[0]?.source).toEqual({
      kind: 'user_reported', sourceId: '123', observedAt: observedAt.toISOString(),
    });
    const context = { requirements: [{ attribute: 'price', operator: 'at_most',
      value: { priceMinor: 950_000, currency: 'IDR' } }] } as const;
    expect(matchProductAttributes(own.product, context).requirements[0]?.outcome).toBe('matched');
    const other = productIntelligenceForWishlistItem({ ...item, id: 'another-item' }, 'IDR', { priceObservation: observation });
    expect(matchProductAttributes(other.product, context).requirements[0]?.outcome).toBe('unknown');
  });

  it('keeps headphone-specific requirements uncertain with only a coarse saved category', () => {
    const context = { requirements: [{ attribute: 'codecs', operator: 'includes_all', value: ['AAC'] }] } as const;
    const saved = { ...item, url: listing.canonicalUrl, productPreferenceCategory: 'electronics' as const };
    const coarse = productIntelligenceForWishlistItem(saved, 'IDR');
    expect(matchProductAttributes(coarse.product, context).requirements[0]?.outcome).toBe('unknown');
    const specific = productIntelligenceForWishlistItem(saved, 'IDR', { catalog: {
      ...listing, id: 'saved-catalog-id', brand: 'Acme', model: 'Gen 2',
      recommendation: { category: 'headphones', published: true, archivedAt: null },
    } });
    expect(specific.product.category).toBe('headphones');
    expect(specific.product.attributes.model?.evidence[0]?.source.kind).toBe('catalog_curated');
    expect(matchProductAttributes(specific.product, specific.matching).preferences.options).toContain('specifications');
  });

  it('consumes the existing recommendation candidate contract without changing V1 eligibility', () => {
    const candidate: RecommendationProduct = { id: 'alternate', category: 'headphones', title: 'Acme wireless headphones',
      url: listing.canonicalUrl, priceMinor: 500_000, currency: 'IDR', published: true,
      priceVerified: true, priceVerifiedAt: new Date(), useCase: 'travel' };
    const source = { ...candidate, id: 'saved', priceMinor: 1_000_000 };
    const report = productIntelligenceForCandidate(candidate);
    expect(report.category).toBe('headphones');
    expect(report.attributes.price?.evidence[0]?.source).toMatchObject({
      kind: 'catalog_curated', observedAt: candidate.priceVerifiedAt?.toISOString(),
    });
    expect(report.attributes.brand).toBeUndefined();
    expect(rankAlternatives(source, [candidate]).map(match => match.product.id)).toEqual(['alternate']);
    expect(rankAlternatives(source, [{ ...candidate, priceVerified: false }])).toEqual([]);
  });

  it('keeps even a confirmed primary match out of necessity, product-fit and financial verdicts', () => {
    let session = setMotivation(createDecisionSession('adaptive'), { primary: 'functional' });
    for (const [question, option] of [['impact', 'disruption'], ['ownership', 'none'],
      ['delay_consequence', 'serious'], ['product_fit', 'mismatch']] as const) {
      session = submitAnswer(session, question, option);
    }
    const behavioral = resolveBehavioralDecision(session);
    const financial = assessFinancialReadiness({ monthlyIncome: 4_000_000, monthlyExpenses: 3_000_000,
      availableCash: 2_000_000, protectedReserve: 1_500_000, monthlyDebtPayments: 0, monthlySavings: 0,
      incomeStability: 'steady' }, { method: 'cash', price: 1_600_000 });
    const baseline = combineAssessments(behavioral, financial);
    const privateContext = { preferences: { selected: ['specifications'] as ['specifications'], primary: 'specifications' as const },
      requirements: [ram] };
    expect(matchProductAttributes(laptop(memory), privateContext).requirements[0]).toMatchObject({ outcome: 'matched', primary: true });
    expect(matchProductAttributes(laptop(), privateContext).requirements[0]?.outcome).toBe('unknown');
    const afterMatching = resolveBehavioralDecision(session);
    expect(afterMatching).toEqual(behavioral);
    expect(afterMatching.reasonIds).toContain('product_fit_limitation');
    expect(combineAssessments(afterMatching, financial)).toEqual(baseline);
    expect(baseline.outcome).toBe('do_not_buy_now');
  });
});
