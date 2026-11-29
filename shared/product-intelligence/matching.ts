import { preferenceOptions, type ConcreteProductPreference, type ProductPreferenceCategory,
  type ProductPreferences } from '../product-preferences.js';
import { explicitSize, isCategoryEvidenceSource, normalizeProductAttribute, supportsProductAttribute, type ProductAttributeEvidence,
  type ProductAttributeId, type ProductAttributeValue, type ProductIntelligence } from './attributes.js';

type RequirementOperator = 'equals' | 'at_least' | 'at_most' | 'includes_all';
export type ProductRequirement = {
  attribute: ProductAttributeId;
  operator: RequirementOperator;
  value: unknown;
  preference?: ConcreteProductPreference;
};

export type ProductMatchingContext = {
  sourceItemId?: string;
  preferences?: ProductPreferences;
  preferenceCategory?: ProductPreferenceCategory | null;
  requirements?: readonly ProductRequirement[];
};

type MatchOutcome = 'matched' | 'mismatched' | 'partially_matched' | 'unknown' | 'not_applicable';
type EvidenceLimitation = 'conflicting_evidence' | 'missing_evidence' | 'missing_source_identity' |
  'missing_observation_time' | 'insufficient_source_reliability' | 'incompatible_value' | 'incomplete_coverage' |
  'missing_category';
type RequirementFinding = {
  outcome: MatchOutcome;
  reason: 'requirement_satisfied' | 'requirement_not_satisfied' | 'attribute_not_applicable' | 'invalid_requirement' |
    EvidenceLimitation;
  limitations: readonly EvidenceLimitation[];
};
type RequirementMatch = RequirementFinding & {
  requirement: Omit<ProductRequirement, 'value'> & { value?: ProductAttributeValue };
  primary: boolean;
  evidence: readonly ProductAttributeEvidence[];
};
type PreferenceDimension = {
  preference: ConcreteProductPreference;
  primary: boolean;
  outcome: 'unknown';
  reason: 'subjective_preference' | 'missing_concrete_requirement';
  evidence: readonly { attribute: ProductAttributeId; observations: readonly ProductAttributeEvidence[] }[];
  limitations: readonly (PreferenceDimension['reason'] | 'missing_evidence' | 'conflicting_evidence')[];
};

/** Private result for callers already authorized to use the originating wishlist item. */
export type ProductMatchingResult = {
  product: ProductIntelligence;
  sourceItemId?: string;
  preferences: ProductPreferences & { state: 'missing' | 'cleared' | 'unsure' | 'selected';
    options: ReturnType<typeof preferenceOptions> };
  dimensions: readonly PreferenceDimension[];
  requirements: readonly RequirementMatch[];
  limitations: readonly (ProductIntelligence['limitations'][number] | 'requirements_limit_exceeded')[];
};

// These are evidence indicators for an existing preference dimension, never requirements.
const dimensionAttributes: Record<ConcreteProductPreference, readonly ProductAttributeId[]> = {
  design: ['style', 'color'], features: ['features', 'connectivity', 'ventilation', 'visor', 'adjustability', 'noise_cancellation'],
  comfort: ['weight', 'size', 'height', 'width', 'depth', 'materials', 'ventilation', 'adjustability'],
  quality: ['materials', 'certification'], brand: ['brand'], price: ['price'], reviews: ['rating', 'review_count'],
  specifications: ['model', 'processor', 'memory', 'storage', 'display', 'display_size', 'battery_capacity',
    'battery_life', 'connectivity', 'compatibility', 'codecs'],
  dimensions: ['length', 'width', 'height', 'depth', 'size'], materials: ['materials'], fit: ['size', 'fit'],
};
const maxRequirements = 32;

function evidenceLimitations(attribute: ProductAttributeId, evidence: ProductAttributeEvidence): EvidenceLimitation[] {
  const { source, scope } = evidence;
  const review = attribute === 'rating' || attribute === 'review_count';
  const listingBound = scope.kind === 'listing' || scope.kind === 'variant';
  const sufficient = attribute === 'category' ? isCategoryEvidenceSource(evidence)
    : source.kind === 'independently_verified' ||
      (source.kind === 'structured_marketplace' && listingBound && (attribute === 'variant' || review)) ||
      (attribute === 'price' && ((listingBound && (source.kind === 'structured_marketplace' ||
        source.kind === 'marketplace_quote' || source.kind === 'structured_seller' ||
        (source.kind === 'catalog_curated' && source.observedAt !== undefined))) ||
        (source.kind === 'user_reported' && scope.kind === 'wishlist_item')));
  const limitations: EvidenceLimitation[] = [];
  if (!sufficient) limitations.push('insufficient_source_reliability');
  if (!source.sourceId && !source.sourceUrl) limitations.push('missing_source_identity');
  if (review && !source.observedAt) limitations.push('missing_observation_time');
  return limitations;
}

function unknown(reason: EvidenceLimitation): RequirementFinding {
  return { outcome: 'unknown', reason, limitations: [reason] };
}

function confirmed(passes: boolean): RequirementFinding {
  return passes ? { outcome: 'matched', reason: 'requirement_satisfied', limitations: [] }
    : { outcome: 'mismatched', reason: 'requirement_not_satisfied', limitations: [] };
}

function compareAmounts(actual: number, required: number, operator: RequirementOperator) {
  return confirmed(operator === 'at_least' ? actual >= required : operator === 'at_most' ? actual <= required : actual === required);
}

function compareAttribute(attribute: ProductAttributeId, actual: ProductAttributeValue, required: ProductAttributeValue,
  operator: RequirementOperator): RequirementFinding {
  if (actual.kind === 'text' && required.kind === 'text') {
    if (actual.text === required.text) return confirmed(true);
    if (attribute === 'size') {
      const size = explicitSize(actual.text);
      return size && size.system === explicitSize(required.text)?.system ? confirmed(false) : unknown('incompatible_value');
    }
    if (attribute === 'category' && actual.text === 'headphones' && required.text === 'electronics') return confirmed(true);
    if (attribute === 'category' && actual.text === 'electronics' && required.text === 'headphones') return unknown('missing_category');
    return confirmed(false);
  }
  if (actual.kind === 'labels' && required.kind === 'labels') {
    const covered = required.labels.filter(label => actual.labels.includes(label)).length;
    if (covered === required.labels.length) return confirmed(true);
    return { ...unknown('incomplete_coverage'), outcome: covered ? 'partially_matched' : 'unknown' };
  }
  if (actual.kind === 'money' && required.kind === 'money' && actual.currency === required.currency) {
    return compareAmounts(actual.priceMinor, required.priceMinor, operator);
  }
  if (actual.kind === 'rating' && required.kind === 'rating' && actual.scale === required.scale) {
    return compareAmounts(actual.rating, required.rating, operator);
  }
  if (actual.kind === 'quantity' && required.kind === 'quantity' && actual.unit === required.unit) {
    return compareAmounts(actual.amount, required.amount, operator);
  }
  if (actual.kind === 'integer' && required.kind === 'integer') return compareAmounts(actual.amount, required.amount, operator);
  return unknown('incompatible_value');
}

function compatibleOperator(value: ProductAttributeValue, operator: RequirementOperator) {
  if (value.kind === 'labels') return operator === 'includes_all';
  return operator === 'equals' || (value.kind !== 'text' && (operator === 'at_least' || operator === 'at_most'));
}

function evaluateRequirement(product: ProductIntelligence, requirement: ProductRequirement,
  required: ProductAttributeValue | undefined): RequirementFinding {
  const { attribute, operator } = requirement;
  if (!required || !compatibleOperator(required, operator)) {
    return { outcome: 'unknown', reason: 'invalid_requirement', limitations: [] };
  }
  const observation = product.attributes[attribute];
  if (!supportsProductAttribute(product.category, attribute)) {
    if (product.attributes.category?.state === 'conflicting') return unknown('conflicting_evidence');
    const unresolved = product.category === 'generic' || (product.category === 'electronics' &&
      supportsProductAttribute('headphones', attribute));
    if (!unresolved) return { outcome: 'not_applicable', reason: 'attribute_not_applicable', limitations: [] };
    if (!observation) return unknown('missing_category');
  }
  if (!observation) return unknown('missing_evidence');
  if (observation.state === 'conflicting') return unknown('conflicting_evidence');

  const limitations = new Set<EvidenceLimitation>();
  for (const entry of observation.evidence) {
    const entryLimitations = evidenceLimitations(attribute, entry);
    if (entryLimitations.length === 0) {
      const result = compareAttribute(attribute, entry.value, required, operator);
      // A comparison uses the recorded quote. Its freshness is only known when dated.
      return attribute === 'price' && !observation.evidence.some(candidate =>
        candidate.source.observedAt && evidenceLimitations(attribute, candidate).length === 0)
        ? { ...result, limitations: [...result.limitations, 'missing_observation_time'] } : result;
    }
    for (const limitation of entryLimitations) limitations.add(limitation);
  }
  return { outcome: 'unknown', reason: limitations.values().next().value ?? 'missing_evidence', limitations: [...limitations] };
}

export function matchProductAttributes(product: ProductIntelligence, context: ProductMatchingContext = {}): ProductMatchingResult {
  const { preferences, sourceItemId, preferenceCategory, requirements = [] } = context;
  const selected = [...(preferences?.selected ?? [])];
  const primary = preferences?.primary ?? null;
  const state = !preferences ? 'missing' : selected.length === 0 ? 'cleared'
    : selected.includes('unsure') ? 'unsure' : 'selected';
  const options = preferenceOptions(preferenceCategory === null ? undefined : preferenceCategory ?? product.preferenceCategory);
  const dimensions: PreferenceDimension[] = selected.filter(preference => preference !== 'unsure').map(preference => {
    const reason = preference === 'design' || preference === 'comfort' || preference === 'quality' || preference === 'fit'
      ? 'subjective_preference' : 'missing_concrete_requirement';
    const evidence = dimensionAttributes[preference].flatMap(attribute => {
      const observed = product.attributes[attribute];
      return observed ? [{ attribute, observations: observed.evidence }] : [];
    });
    const limitations: (typeof reason | 'missing_evidence' | 'conflicting_evidence')[] = [reason];
    if (evidence.length === 0) limitations.push('missing_evidence');
    if (evidence.some(({ attribute }) => product.attributes[attribute]?.state === 'conflicting')) limitations.push('conflicting_evidence');
    return { preference, primary: preference === primary, outcome: 'unknown', reason, evidence, limitations };
  });
  const bounded = requirements.length <= maxRequirements;
  return { product, ...(sourceItemId && { sourceItemId }), preferences: { selected, primary, state, options }, dimensions,
    requirements: bounded ? requirements.map(requirement => {
      const { attribute, operator, preference } = requirement;
      const value = normalizeProductAttribute(attribute, requirement.value);
      return { requirement: { attribute, operator, ...(preference && { preference }), ...(value && { value }) },
        primary: preference !== undefined && preference === primary, evidence: product.attributes[attribute]?.evidence ?? [],
        ...evaluateRequirement(product, requirement, value) };
    }) : [],
    limitations: bounded ? product.limitations : [...product.limitations, 'requirements_limit_exceeded'],
  };
}
