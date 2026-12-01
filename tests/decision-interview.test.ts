import { describe, expect, it } from 'vitest';
import {
  assessFinancialReadiness, combineAssessments, createDecisionSession, getNextQuestion,
  goBack, resolveBehavioralDecision, setMotivation, submitAnswer, validateDecisionSession,
  type DecisionSession, type MotivationId,
} from '../shared/decision-engine/index.js';
import { decisionFitCue, decisionQuestionCopy, prioritizeDecisionFit } from '../src/decision-question-copy.js';

type Answers = Record<string, string>;

function replay(routing: DecisionSession['routing'], primary: MotivationId, answers: Answers, fitFirst?: boolean) {
  let session = setMotivation(createDecisionSession(routing, fitFirst), { primary });
  for (let step = 0; step < 12; step++) {
    const next = getNextQuestion(session);
    if (next.status === 'complete') return session;
    if (next.status !== 'question') throw new Error(next.status);
    const { id, options } = next.question;
    const answer = answers[id];
    if (!answer) throw new Error(`Missing fixture answer for ${id}`);
    if (routing === 'interview') {
      expect(options.length).toBeGreaterThanOrEqual(3);
      expect(options.length).toBeLessThanOrEqual(5);
      const copy = decisionQuestionCopy[id]!;
      expect(copy.prompt.every(Boolean)).toBe(true);
      for (const language of [0, 1] as const) {
        const labels = options.map(option => copy.options[option.id]?.[language]);
        expect(labels.every(Boolean)).toBe(true);
        expect(new Set(labels).size).toBe(labels.length);
      }
    }
    session = submitAnswer(session, id, answer);
  }
  throw new Error('Interview did not stop');
}

const broken = { condition: 'broken', alternatives: 'none', delay_consequence: 'serious', product_fit: 'exact' };
const functional = { impact: 'disruption', ownership: 'none', alternatives: 'none',
  delay_consequence: 'serious', product_fit: 'exact' };

describe('consumer decision interview', () => {
  it.each<{
    name: string; primary: MotivationId; answers: Answers; before: number; after: number;
    outcome: string; previousOutcome?: string; action?: string;
  }>([
    { name: 'broken mouse for daily work', primary: 'replacement', answers: broken,
      before: 5, after: 5, outcome: 'worth_considering' },
    { name: 'working mouse with cosmetic upgrade', primary: 'replacement',
      answers: { condition: 'good', additional_benefit: 'appearance', delay_consequence: 'none', product_fit: 'exact' },
      before: 5, after: 4, previousOutcome: 'unclear_need', outcome: 'can_wait' },
    { name: 'uncomfortable helmet impeding an activity', primary: 'comfort_safety',
      answers: { comfort_safety: 'discomfort', problem_frequency: 'daily', alternatives: 'none',
        delay_consequence: 'serious', product_fit: 'exact' },
      before: 5, after: 7, outcome: 'worth_considering' },
    { name: 'laptop with specs the buyer checked', primary: 'functional', answers: functional,
      before: 5, after: 6, outcome: 'worth_considering' },
    { name: 'personal enjoyment', primary: 'personal_satisfaction',
      answers: { personal_value: 'confidence', desire_duration: 'long_term', product_fit: 'exact' },
      before: 5, after: 4, outcome: 'worth_considering' },
    { name: 'gift with a near deadline', primary: 'gift',
      answers: { gift_fit: 'preference', gift_timing: 'soon', product_fit: 'exact' },
      before: 5, after: 5, outcome: 'worth_considering' },
    { name: 'discount with unclear benefit', primary: 'external_influence',
      answers: { external_trigger: 'promotion', desire_duration: 'today', promotion_dependency: 'no',
        impact: 'unknown', product_fit: 'exact' },
      before: 7, after: 5, outcome: 'not_needed' },
    { name: 'free substitute after a breakdown', primary: 'replacement',
      answers: { ...broken, alternatives: 'free_equivalent', delay_consequence: 'none' },
      before: 5, after: 3, outcome: 'not_needed', action: 'use_existing_alternative' },
    { name: 'unclear motivation and benefit', primary: 'unclear',
      answers: { impact: 'unknown', desire_duration: 'unknown', product_fit: 'unknown', quality: 'unknown' },
      before: 6, after: 2, outcome: 'unclear_need' },
    { name: 'urgent but incompatible product', primary: 'replacement',
      answers: { ...broken, product_fit: 'mismatch' },
      before: 5, after: 5, outcome: 'worth_considering', action: 'compare_more_suitable_products' },
    { name: 'conflicting evidence about disruption', primary: 'functional',
      answers: { ...functional, delay_consequence: 'none', clarify_impact_delay: 'unknown' },
      before: 6, after: 7, outcome: 'unclear_need' },
    { name: 'insufficient product evidence', primary: 'replacement',
      answers: { ...broken, product_fit: 'unknown', quality: 'verified' },
      before: 6, after: 5, outcome: 'worth_considering', action: 'verify_product_quality_and_fit' },
  ])('$name uses $after questions (previously $before)', ({ primary, answers, before, after, outcome, previousOutcome, action }) => {
    const prior = replay('adaptive', primary, answers);
    const session = replay('interview', primary, answers);
    const reasonFollowup = ['replacement', 'functional'].includes(primary) ? 0 : 1;
    expect(1 + reasonFollowup + prior.answers.length).toBe(before);
    expect(resolveBehavioralDecision(prior).outcome).toBe(previousOutcome ?? outcome);
    expect(1 + (primary === 'unclear' ? 0 : reasonFollowup) + session.answers.length).toBe(after);
    expect(validateDecisionSession(session)).toBe(true);
    const assessment = resolveBehavioralDecision(session);
    expect(assessment.outcome).toBe(outcome);
    if (action) expect(assessment.actionId).toBe(action);
  });

  it('recomputes the path and removes dependent answers after backtracking', () => {
    const session = replay('interview', 'replacement', broken);
    const previous = goBack(session);
    expect(getNextQuestion(previous)).toMatchObject({ question: { id: 'product_fit' } });
    const revised = submitAnswer(session, 'alternatives', 'free_equivalent');
    expect(revised.answers.map(answer => answer.questionId)).toEqual(['condition', 'alternatives']);
    expect(resolveBehavioralDecision(revised).outcome).toBe('not_needed');
    expect(validateDecisionSession({ ...revised, answers: [...revised.answers, session.answers.at(-1)!] })).toBe(false);
  });

  it('only stops for a free alternative after checking a potential safety problem', () => {
    const safeAlternative = replay('interview', 'replacement', {
      condition: 'unsafe', safety_detail: 'potential', alternatives: 'free_equivalent',
    });
    expect(resolveBehavioralDecision(safeAlternative).outcome).toBe('not_needed');
    const uncertain = replay('interview', 'replacement', {
      condition: 'unsafe', safety_detail: 'unknown', clarify_safety: 'unknown',
      alternatives: 'free_equivalent', product_fit: 'exact',
    });
    expect(resolveBehavioralDecision(uncertain)).toMatchObject({ outcome: 'unclear_need', unresolvedConflict: true });
  });

  it('checks prioritized fit before adding work and keeps that context when replaying', () => {
    const answers = { comfort_safety: 'discomfort', alternatives: 'none',
      delay_consequence: 'discomfort', problem_frequency: 'daily', product_fit: 'mismatch' };
    const session = replay('interview', 'comfort_safety', answers, true);
    expect(session.answers.map(answer => answer.questionId)).toEqual([
      'comfort_safety', 'alternatives', 'delay_consequence', 'product_fit',
    ]);
    expect(validateDecisionSession(session)).toBe(true);
    expect(validateDecisionSession({ ...session, interviewFitFirst: undefined })).toBe(false);
    expect(resolveBehavioralDecision(session).actionId).toBe('compare_more_suitable_products');
  });

  it('allows a repair to settle the need even when fit would have been checked early', () => {
    const session = replay('interview', 'replacement', {
      condition: 'problematic', alternatives: 'none', delay_consequence: 'discomfort',
      repair: 'yes', repair_willingness: 'accepted',
    }, true);
    expect(session.answers.some(answer => answer.questionId === 'product_fit')).toBe(false);
    expect(resolveBehavioralDecision(session)).toMatchObject({
      outcome: 'not_needed', actionId: 'repair_existing_item',
    });
  });

  it('retains the financial veto on an urgent, suitable replacement', () => {
    const behavioral = resolveBehavioralDecision(replay('interview', 'replacement', broken));
    const financial = assessFinancialReadiness({
      monthlyIncome: 1000, monthlyExpenses: 900, monthlyDebtPayments: 0, monthlySavings: 100,
      availableCash: 1000, protectedReserve: 1000, incomeStability: 'steady',
    }, { method: 'cash', price: 500 });
    expect(combineAssessments(behavioral, financial).outcome).toBe('do_not_buy_now');
  });

  it('keeps unknown compatibility unresolved even when a payment is affordable', () => {
    const behavioral = resolveBehavioralDecision(replay('interview', 'replacement', {
      ...broken, product_fit: 'unknown',
    }));
    const financial = assessFinancialReadiness({
      monthlyIncome: 5000, monthlyExpenses: 1000, monthlyDebtPayments: 0, monthlySavings: 100,
      availableCash: 4000, protectedReserve: 1000, incomeStability: 'steady',
    }, { method: 'cash', price: 500 });
    expect(financial.status).toBe('affordable');
    expect(combineAssessments(behavioral, financial)).toMatchObject({
      outcome: 'worth_considering', actionId: 'verify_product_quality_and_fit',
    });
  });

  it('uses category and preference examples without claiming evidence', () => {
    const item = { id: 'test', name: '', url: null, priceMinor: null, quantity: 1 };
    expect(decisionFitCue(item)).toBeUndefined();
    expect(prioritizeDecisionFit(item)).toBe(false);
    expect(prioritizeDecisionFit({ ...item,
      productPreferences: { primary: 'specifications', selected: ['specifications'] } })).toBe(true);
    expect(decisionFitCue({ ...item, name: 'Wireless Mouse' })?.[1]).toContain('click response');
    expect(decisionFitCue({ ...item, name: 'Laptop', productPreferenceCategory: 'electronics' })?.[1]).toContain('workload');
    expect(decisionFitCue({ ...item, productPreferenceCategory: 'helmets',
      productPreferences: { primary: 'design', selected: ['design'] } })?.[1]).toContain('protection');
  });
});
