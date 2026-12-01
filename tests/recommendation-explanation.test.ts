import { expect, it } from 'vitest';
import { emptyAlternatives, projectAlternatives } from '../server/recommendation-explanation.js';
import type { PersonalizedRankingResult } from '../server/personalized-ranking.js';
import { buildProductIntelligence } from '../shared/product-intelligence/attributes.js';
import { matchProductAttributes } from '../shared/product-intelligence/matching.js';

function match(memory: string, color: string) {
  const identity = { productId: 'fixture' };
  const scope = { kind: 'product' as const, ...identity },
    source = { kind: 'independently_verified' as const, sourceId: 'private-evidence' };
  const product = buildProductIntelligence(identity, [
    { attribute: 'category', value: 'electronics', scope, source },
    { attribute: 'memory', value: memory, scope, source },
    { attribute: 'color', value: color, scope, source },
  ]);
  return matchProductAttributes(product, {
    preferences: { selected: ['design', 'specifications'], primary: 'specifications' },
    requirements: [
      { attribute: 'memory', operator: 'at_least', value: '16 GB', preference: 'specifications' },
      { attribute: 'color', operator: 'equals', value: 'red', preference: 'design' },
    ],
  });
}
const baseline = match('8 GB', 'red'),
  matching = match('16 GB', 'blue');
const candidate: PersonalizedRankingResult['assessments'][number] = {
  id: '2',
  matching,
  mandatory: [],
  preferences: [...matching.requirements],
  reasons: ['primary_improvement'],
  tradeOffs: [1],
  disposition: 'ranked',
  financial: 'affordable',
  resilience: 'no_material_vulnerability',
  paymentEvidence: 'confirmed',
  financialReasons: [],
  missingFinancialFields: [],
  resilienceEvidence: 'complete',
  opportunityCost: 'no_material_tradeoff',
  withinBudget: true,
  priceMinor: 10000,
};
const result: PersonalizedRankingResult = {
  originalId: 'private-item',
  baseline,
  outcome: 'ranked',
  assessments: [{ ...candidate, reasons: [...candidate.reasons], tradeOffs: [1] }],
  alternatives: [{ id: '2', position: 1 }],
};
const display = new Map([
  [
    '2',
    {
      id: '2',
      title: 'Catalog lamp',
      url: 'https://shopee.co.id/product/12/2',
      priority: 120,
      affiliateCommission: 900,
    },
  ],
]);
it('explains primary and mandatory improvements from matching findings in both languages', () => {
  expect(projectAlternatives(result, display, 'IDR', 'en').alternatives[0]).toMatchObject({
    reason: 'Matches your preference for at least 16 GB of RAM.',
    note: 'Misses a preference (color).',
  });
  const a = {
    ...result.assessments[0]!,
    mandatory: [...matching.requirements],
    reasons: ['requirement_improvement' as const],
  };
  expect(
    projectAlternatives({ ...result, assessments: [a] }, display, 'IDR', 'id').alternatives[0],
  ).toMatchObject({
    reason: 'Memenuhi kebutuhan RAM minimal 16 GB.',
    note: 'Ada preferensi yang tidak terpenuhi (warna).',
  });
});
it('preserves order, projects financial relief, and omits private and commercial fields', () => {
  const a = { ...result.assessments[0]!, reasons: ['reduced_financial_pressure' as const] };
  const r = projectAlternatives(
    {
      ...result,
      assessments: [a, { ...a, id: '1' }],
      alternatives: [
        { id: '2', position: 1 },
        { id: '1', position: 2 },
      ],
    },
    new Map([...display, ['1', { ...display.get('2')!, id: '1' }]]),
    'IDR',
    'en',
  );
  expect(r.alternatives.map((p) => p.id)).toEqual(['2', '1']);
  expect(r.alternatives[0]?.reason).toBe('Puts less pressure on your current budget.');
  expect(JSON.stringify(r)).not.toMatch(
    /private-evidence|private-item|affiliateCommission|priority|safeCash|financialReasons|sourceId/,
  );
});
it('qualifies missing financial evidence separately from a confirmed budget conflict', () => {
  const a = { ...result.assessments[0]!, disposition: 'no_financially_appropriate_alternatives' as const };
  const r = { ...result, outcome: a.disposition, alternatives: [] };
  expect(
    projectAlternatives({ ...r, assessments: [{ ...a, withinBudget: false }] }, display, 'IDR', 'id').outcome,
  ).toBe(a.disposition);
  expect(
    projectAlternatives({ ...r, assessments: [{ ...a, paymentEvidence: 'unknown' }] }, display, 'IDR', 'id')
      .outcome,
  ).toBe('insufficient_financial_evidence');
});
it('qualifies the original choice only with affirmative assessment evidence', () => {
  const r = { ...result, outcome: 'no_material_improvement' as const };
  expect(projectAlternatives(r, display, 'IDR', 'en', true).message).toMatch(/original choice fits/);
  expect(projectAlternatives(r, display, 'IDR', 'en').message).toMatch(/No alternative offers/);
});
it.each([
  'unavailable',
  'no_eligible_alternatives',
  'insufficient_product_evidence',
  'inappropriate_context',
] as const)('localizes %s without suggestions', (outcome) => {
  expect(emptyAlternatives(outcome, 'en').alternatives).toEqual([]);
  expect(emptyAlternatives(outcome, 'id').message).not.toBe(emptyAlternatives(outcome, 'en').message);
});
