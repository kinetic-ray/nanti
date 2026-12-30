// Private Recommendation V2 boundary. Call with one authorized item's preloaded snapshot.
import { isDeepStrictEqual } from 'node:util';
import type { WishlistRepository } from './wishlist.js';
import type { Item, Currency } from '../shared/wishlist.js';
import type { CombinedAssessment } from '../shared/decision-engine/combined-assessment.js';
import { assessFinancialReadiness, type FinancialInput, type PurchaseTerms } from '../shared/decision-engine/financial-assessment.js';
import { priceMinorToRupiah, type ResilienceExpenses } from '../shared/decision-engine/financial-profile-adapter.js';
import { assessFinancialResilience } from '../shared/decision-engine/financial-resilience.js';
import { assessOpportunityCost, type OpportunityCostGoal } from '../shared/decision-engine/opportunity-cost.js';
import { matchProductAttributes, type ProductRequirement } from '../shared/product-intelligence/matching.js';
import type { ProductIntelligence } from '../shared/product-intelligence/attributes.js';
import { productIntelligenceForCandidate, productIntelligenceForWishlistItem } from './product-intelligence.js';
import { eligibleRecommendationMatches, type RecommendationProduct } from './recommendation-matching.js';

type Candidate = Parameters<typeof productIntelligenceForCandidate>[0] & {
  archivedAt: Date | null;
  productIdentityId: string | null;
  // Optional scoped, reconciled product from the existing intelligence adapter.
  evidence?: ProductIntelligence;
  goalFunding?: NonNullable<Parameters<typeof assessOpportunityCost>[2]>['funding'];
  installmentQuote?: { listingKey: string; quantity: number; observedAt: number;
    terms: Extract<PurchaseTerms, { method: 'installment' }> };
};
type Source = ReturnType<typeof productIntelligenceForWishlistItem>;
export interface PersonalizedRankingInput {
  original: Source;
  sourceListing: RecommendationProduct;
  assessment: CombinedAssessment;
  candidates: readonly Candidate[];
  asOf: number;
  quantity: number;
  mandatory: readonly ProductRequirement[];
  preferenceCriteria: readonly (ProductRequirement & { preference: NonNullable<ProductRequirement['preference']> })[];
  financial: FinancialInput | null;
  expenses?: ResilienceExpenses;
  goals?: readonly OpportunityCostGoal[];
  paymentMethod: PurchaseTerms['method'];
  confirmedBudgetMinor?: number;
}
type Reason = 'requirement_improvement' | 'primary_improvement' | 'secondary_improvement' |
  'reduced_financial_pressure' | 'improved_resilience' | 'comparable_at_lower_price';
type Outcome = 'ranked' | 'no_eligible_alternatives' | 'no_financially_appropriate_alternatives' |
  'insufficient_product_evidence' | 'no_material_improvement' | 'inappropriate_context';

function freshPrice(product: ProductIntelligence, row: RecommendationProduct, now: number) {
  const price = product.attributes.price;
  return price?.state === 'available' && price.evidence.some(({ source, value }) => {
    const at = Date.parse(source.observedAt ?? '');
    return ['independently_verified', 'structured_marketplace', 'structured_seller', 'marketplace_quote', 'catalog_curated'].includes(source.kind) &&
      !!(source.sourceId || source.sourceUrl) && at <= now && at >= now - 7 * 86400000 &&
      value.kind === 'money' && value.priceMinor === row.priceMinor && value.currency === row.currency;
  });
}

function assessCandidate(input: PersonalizedRankingInput, candidate: Candidate, product: ProductIntelligence,
  criteria: readonly ProductRequirement[], original: ReturnType<typeof matchProductAttributes>) {
  const matching = matchProductAttributes(product, { ...input.original.matching, requirements: criteria });
  const mandatory = matching.requirements.slice(0, input.mandatory.length);
  const preferences = matching.requirements.slice(input.mandatory.length);
  const reasons: Reason[] = [];
  const tradeOffs: number[] = [];
  const primary = matching.preferences.primary;
  for (const [index, finding] of matching.requirements.entries()) {
    const before = original.requirements[index]?.outcome;
    if (before === 'matched' && finding.outcome !== 'matched') tradeOffs.push(index);
    if (before !== 'mismatched' || finding.outcome !== 'matched') continue;
    const reason = index < mandatory.length ? 'requirement_improvement' :
      finding.requirement.preference === primary ? 'primary_improvement' : 'secondary_improvement';
    if (!reasons.includes(reason)) reasons.push(reason);
  }
  const price = candidate.currency === 'IDR' ? priceMinorToRupiah(candidate.priceMinor, input.quantity) : null;
  const quote = candidate.installmentQuote;
  const exactMinor = BigInt(candidate.priceMinor!) * BigInt(input.quantity);
  let purchase: PurchaseTerms = { method: 'unknown', price };
  if (input.paymentMethod === 'cash' && price !== null) purchase = { method: 'cash', price };
  if (input.paymentMethod === 'installment' && quote && quote.quantity === input.quantity &&
    quote.listingKey === product.identity.listing?.lookupKey && quote.terms.price === price &&
    quote.terms.transactionPriceMinor === exactMinor && quote.observedAt <= input.asOf &&
    quote.observedAt >= input.asOf - 7 * 86400000) purchase = quote.terms;
  const estimatedPrice = !freshPrice(product, candidate, input.asOf);
  const readiness = assessFinancialReadiness(input.financial, purchase);
  const resilience = assessFinancialResilience(input.financial, purchase, readiness, { expenses: input.expenses, estimatedPrice });
  const opportunity = assessOpportunityCost(input.goals ?? null, purchase, { funding: candidate.goalFunding, cashPriceMinor: exactMinor,
    estimatedPrice });
  const withinBudget = input.confirmedBudgetMinor === undefined ||
    (Number.isSafeInteger(input.confirmedBudgetMinor) && candidate.priceMinor! * input.quantity <= input.confirmedBudgetMinor);
  const safe = opportunity.status !== 'confirmed_tradeoff' && opportunity.status !== 'potential_tradeoff' && withinBudget && readiness.status === 'affordable' && resilience.evidence === 'complete' &&
    resilience.status === 'no_material_vulnerability' && resilience.paymentEvidence === 'confirmed';
  const originalFinancial = input.assessment.financial;
  if (safe && !originalFinancial.estimated && input.assessment.resilience?.paymentEvidence === 'confirmed' &&
    ['limited', 'risky'].includes(originalFinancial.status)) reasons.push('reduced_financial_pressure');
  if (safe && input.assessment.resilience?.status === 'confirmed_vulnerability') reasons.push('improved_resilience');
  const allMatched = criteria.length > 0 && matching.requirements.length === criteria.length &&
    matching.requirements.every((r, i) => r.outcome === 'matched' && original.requirements[i]?.outcome === 'matched');
  const coversPreferences = matching.dimensions.every(d => matching.requirements.some(r => r.requirement.preference === d.preference && r.outcome === 'matched'));
  if (purchase.method === 'cash' && allMatched && coversPreferences && freshPrice(original.product, input.sourceListing, input.asOf))
    reasons.push('comparable_at_lower_price');
  const verifiedSuitability = mandatory.length > 0 || preferences.some(p => p.outcome === 'matched');
  const mismatch = mandatory.some(r => r.outcome === 'mismatched' || r.outcome === 'not_applicable');
  const unresolvedFit = input.assessment.behavioral.reasonIds.some(r =>
    r === 'product_fit_limitation' || r === 'product_quality_or_fit_uncertain');
  const safetyNeed = input.assessment.behavioral.reasonIds.includes('confirmed_safety_need');
  const incomplete = (unresolvedFit && !reasons.includes('requirement_improvement')) ||
    (safetyNeed && mandatory.length === 0) || !verifiedSuitability || mandatory.some(r => r.outcome !== 'matched') ||
    matching.requirements.length !== criteria.length || matching.limitations.length > 0 ||
    estimatedPrice;
  const disposition = mismatch ? 'ineligible' : incomplete ? 'insufficient_product_evidence' :
    !safe ? 'no_financially_appropriate_alternatives' : reasons.length ? 'ranked' : 'no_material_improvement';
  return { id: candidate.id, matching, mandatory, preferences, reasons, tradeOffs, disposition,
    financial: readiness.status, resilience: resilience.status, paymentEvidence: resilience.paymentEvidence,
    financialReasons: readiness.reasonIds, missingFinancialFields: readiness.missingFields, resilienceEvidence: resilience.evidence,
    opportunityCost: opportunity.status, withinBudget, priceMinor: candidate.priceMinor! } as const;
}

type Assessment = ReturnType<typeof assessCandidate>;
export interface PersonalizedRankingResult {
  originalId: string;
  baseline?: ReturnType<typeof matchProductAttributes>;
  outcome: Outcome;
  assessments: readonly Assessment[];
  alternatives: readonly { id: string; position: number }[];
}

export function rankPersonalizedAlternatives(input: PersonalizedRankingInput): PersonalizedRankingResult {
  const { original, sourceListing, assessment, asOf } = input;
  const result: PersonalizedRankingResult = { originalId: original.product.identity.productId, outcome: 'no_eligible_alternatives',
    assessments: [], alternatives: [] };
  if (assessment.behavioral.outcome !== 'worth_considering' || assessment.behavioral.unresolvedConflict ||
    assessment.behavioral.reasonIds.includes('impulse_risk_present')) return { ...result, outcome: 'inappropriate_context' };
  if (!Number.isSafeInteger(input.quantity) || input.quantity < 1 || !Number.isFinite(asOf) || original.product.identity.wishlistItemId !== sourceListing.id ||
    original.matching.sourceItemId !== sourceListing.id || !original.product.identity.listing ||
    original.product.attributes.category?.state === 'conflicting' || original.product.category === 'generic' || original.product.limitations.length) return { ...result, outcome: 'insufficient_product_evidence' };
  const criteria = [...input.mandatory, ...input.preferenceCriteria.filter(r => original.matching.preferences?.selected.includes(r.preference))];
  const baseline = matchProductAttributes(original.product, { ...original.matching, requirements: criteria });
  const seen = new Set<string>();
  const prepared = new Map<string, { row: Candidate; product: ProductIntelligence }>();
  let missingEvidence = false;
  // Repeated rows must agree. Contradictory observations for the same catalog ID
  // cannot be resolved by whichever copy the repository happened to return last.
  const distinct = new Map<string, Candidate>();
  const conflictingIds = new Set<string>();
  for (const row of input.candidates) {
    const existing = distinct.get(row.id);
    if (existing && !isDeepStrictEqual(existing, row)) conflictingIds.add(row.id);
    else distinct.set(row.id, row);
  }
  const rows = [...distinct.values()].sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  for (const row of rows) {
    if (conflictingIds.has(row.id)) { missingEvidence = true; continue; }
    if (row.archivedAt !== null || !row.published || !row.priceVerified || !row.priceVerifiedAt ||
      row.priceVerifiedAt.getTime() > asOf || row.priceVerifiedAt.getTime() < asOf - 7 * 86400000) continue;
    const adapted = productIntelligenceForCandidate(row);
    const product = row.evidence ?? adapted;
    const listing = adapted.identity.listing?.lookupKey;
    if (!listing || listing !== product.identity.listing?.lookupKey || product.identity.variantId ||
      product.identity.wishlistItemId || product.category !== adapted.category || product.attributes.category?.state === 'conflicting' ||
      product.attributes.variant?.state === 'conflicting') { missingEvidence = true; continue; }
    if (listing === original.product.identity.listing.lookupKey || 'catalog:' + row.productIdentityId === original.product.identity.productId ||
      product.identity.productId === original.product.identity.productId || product.category !== original.product.category) continue;
    prepared.set(row.id, { row: { ...row, url: row.listingUrl ?? row.url }, product });
  }
  const eligible = eligibleRecommendationMatches(sourceListing, [...prepared.values()].map(p => p.row), asOf);
  const evaluated = eligible.map(({ product }) => {
    const p = prepared.get(product.id)!;
    return assessCandidate(input, p.row, p.product, criteria, baseline);
  });
  // Hard gates precede preference ordering. Counts are internal, never compatibility scores.
  function alignedDimensions(a: Assessment, primary: boolean) {
    return a.matching.dimensions.filter(d => {
      const findings = a.preferences.filter(p => p.requirement.preference === d.preference);
      return d.primary === primary && findings.length > 0 && findings.every(p => p.outcome === 'matched');
    }).length;
  }
  const ranked = evaluated.filter(a => a.disposition === 'ranked').sort((a,b) =>
    alignedDimensions(b, true) - alignedDimensions(a, true) || alignedDimensions(b, false) - alignedDimensions(a, false) ||
    Number(b.reasons.includes('requirement_improvement')) - Number(a.reasons.includes('requirement_improvement')) ||
    a.tradeOffs.length - b.tradeOffs.length ||
    a.preferences.filter(p => p.outcome === 'unknown').length - b.preferences.filter(p => p.outcome === 'unknown').length ||
    a.priceMinor - b.priceMinor || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const alternatives = ranked.filter(a => {
    const p = prepared.get(a.id)!;
    const keys = [p.product.identity.listing!.lookupKey, ...(p.row.productIdentityId ? ['catalog:' + p.row.productIdentityId] : [])];
    if (keys.some(k => seen.has(k))) return false;
    keys.forEach(k => seen.add(k));
    return true;
  }).map((a,i) => ({ id: a.id, position: i + 1 }));
  const outcome: Outcome = alternatives.length ? 'ranked' : evaluated.some(a => a.disposition === 'no_material_improvement') ?
    'no_material_improvement' : evaluated.some(a => a.disposition === 'no_financially_appropriate_alternatives') ?
    'no_financially_appropriate_alternatives' : missingEvidence || evaluated.some(a => a.disposition === 'insufficient_product_evidence') ?
    'insufficient_product_evidence' : 'no_eligible_alternatives';
  return { ...result, outcome, baseline, assessments: evaluated, alternatives };
}

type OwnedContext = Omit<PersonalizedRankingInput, 'original' | 'sourceListing' | 'quantity'> & {
  wishlistEvidence?: Parameters<typeof productIntelligenceForWishlistItem>[2];
  originalEvidence?: ProductIntelligence;
};

/** Server-side entry point. Resolve private inputs in bulk only after owner/item lookup succeeds. */
export async function rankOwnedWishlistAlternatives(wishlists: Pick<WishlistRepository, 'find'>,
  actorId: string, wishlistId: string, itemId: string,
  loadContext: (scope: { actorId: string; ownerId: string; wishlistId: string; item: Item; currency: Currency }) => Promise<OwnedContext>) {
  const list = await wishlists.find(actorId, wishlistId, { includeProductPreferences: true });
  const item = list?.items.find(entry => entry.id === itemId);
  if (!list || !item) return null;
  const context = await loadContext({ actorId, ownerId: list.scopeId ?? actorId, wishlistId, item, currency: list.currency });
  const original = productIntelligenceForWishlistItem(item, list.currency, context.wishlistEvidence);
  const evidence = context.originalEvidence;
  if (evidence && evidence.identity.productId === original.product.identity.productId &&
    evidence.identity.wishlistItemId === item.id && !evidence.identity.variantId &&
    evidence.identity.listing?.lookupKey === original.product.identity.listing?.lookupKey) original.product = evidence;
  return rankPersonalizedAlternatives({ ...context, original, quantity: item.quantity, sourceListing: {
    id: item.id, title: item.name, url: item.url ?? '', currency: list.currency, category:
      context.wishlistEvidence?.catalog?.recommendation?.category ?? item.productPreferenceCategory ?? null,
    published: true, priceVerified: false, priceMinor: item.priceMinor,
  } });
}
