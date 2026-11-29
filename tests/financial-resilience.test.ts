import { describe, expect, it } from 'vitest';

import {
  adaptFinancialProfile, assessFinancialReadiness, buildExplanation,
  combineAssessments, createDecisionSession, resolveBehavioralDecision,
  setMotivation, submitAnswer, type FinancialInput, type PurchaseTerms,
} from '../shared/decision-engine/index.js';
import { adaptResilienceExpenses } from '../shared/decision-engine/financial-profile-adapter.js';
import { assessFinancialResilience } from '../shared/decision-engine/financial-resilience.js';

const profile: FinancialInput = {
  monthlyIncome: 7_000_000, monthlyExpenses: 5_000_000, monthlyDebtPayments: 500_000,
  monthlySavings: 500_000, availableCash: 10_000_000, protectedReserve: 0, incomeStability: 'steady',
};
const expenses = { essential: 4_000_000, obligation: 500_000, flexible: 400_000, unclassified: 100_000 };
const cash = { method: 'cash', price: 4_000_000 } satisfies PurchaseTerms;
const installment = {
  method: 'installment', price: 4_000_000, downPayment: 1_000_000, monthlyPayment: 400_000, months: 10,
} satisfies PurchaseTerms;
const cashConstrained = { ...profile, availableCash: 6_000_000 };

function assess(
  input: FinancialInput | null = profile, terms: PurchaseTerms = cash,
  options: Parameters<typeof assessFinancialResilience>[3] = { expenses },
) {
  const readiness = assessFinancialReadiness(input, terms);
  const resilience = assessFinancialResilience(input, terms, readiness, options);
  return { readiness, resilience };
}

function behavior(motivation: 'replacement' | 'external_influence', answers: Record<string, string>) {
  let session = setMotivation(createDecisionSession('adaptive'), { primary: motivation });
  for (const [question, answer] of Object.entries(answers)) session = submitAnswer(session, question, answer);
  return resolveBehavioralDecision(session);
}

describe('post-purchase financial resilience', () => {
  it('checks available cash against essential spending and existing obligations', () => {
    const { readiness, resilience } = assess();
    expect(readiness.status).toBe('affordable');
    expect(resilience).toMatchObject({
      status: 'no_material_vulnerability', evidence: 'complete', remainingAccessibleCash: 6_000_000,
      monthlyEssentialObligations: 5_000_000, essentialCashHeadroom: 1_000_000, protectedReserveDraw: 0,
    });
  });

  it('distinguishes affordability from a depleted cash buffer', () => {
    const { readiness, resilience } = assess(cashConstrained);
    expect(readiness.status).toBe('affordable');
    expect(resilience).toMatchObject({
      status: 'confirmed_vulnerability', finding: 'thin_accessible_buffer',
      remainingAccessibleCash: 2_000_000, essentialCashHeadroom: -3_000_000,
    });
  });

  it('identifies actual exposure to reserves held in the same cash balance', () => {
    expect(assess({ ...profile, availableCash: 6_000_000, protectedReserve: 3_000_000 }).resilience)
      .toMatchObject({ status: 'confirmed_vulnerability', protectedReserveDraw: 1_000_000 });
  });

  it('does not treat variable income with adequate cash as a new vulnerability', () => {
    expect(assess({ ...profile, incomeStability: 'variable' }).resilience).toMatchObject({
      status: 'no_material_vulnerability', incomeStability: 'variable', minimumRecoveryMonths: null,
    });
  });

  it('treats a cash gap that depends on irregular income as potential pressure', () => {
    expect(assess({ ...profile, availableCash: 8_500_000, incomeStability: 'irregular' }).resilience)
      .toMatchObject({ status: 'potential_vulnerability', finding: 'thin_accessible_buffer' });
  });

  it('retains uncertainty for irregular and unknown income', () => {
    expect(assess({ ...profile, incomeStability: 'irregular', monthlyIncome: null }).resilience)
      .toMatchObject({ status: 'insufficient_evidence', evidence: 'partial', incomeStability: 'irregular' });
    expect(assess({ ...profile, incomeStability: null }).resilience)
      .toMatchObject({ status: 'insufficient_evidence', evidence: 'partial', incomeStability: 'unknown' });
  });

  it('keeps missing cash and missing expenses unknown', () => {
    expect(assess({ ...profile, availableCash: null }).resilience)
      .toMatchObject({ status: 'insufficient_evidence', remainingAccessibleCash: null, essentialCashHeadroom: null });
    expect(assess({ ...profile, monthlyExpenses: null }, cash, {}).resilience)
      .toMatchObject({ status: 'insufficient_evidence', monthlyEssentialObligations: null, minimumRecoveryMonths: null });
    expect(assess(null).resilience).toMatchObject({ status: 'insufficient_evidence', evidence: 'none' });
  });

  it('identifies potential buffer pressure without assuming missing income is zero', () => {
    expect(assess({ ...cashConstrained, monthlyIncome: null }).resilience)
      .toMatchObject({ status: 'potential_vulnerability', finding: 'thin_accessible_buffer', monthlyHeadroom: null });
  });

  it('keeps large unclassified expenses from supporting a confident buffer assessment', () => {
    expect(assess(cashConstrained, cash, {
      expenses: { essential: 0, obligation: 0, flexible: 0, unclassified: 5_000_000 },
    }).resilience).toMatchObject({
      status: 'insufficient_evidence', evidence: 'partial', monthlyEssentialObligations: 500_000,
    });
  });

  it.each([6_000_000, 5_900_000])('leaves recovery unknown on nonpositive surplus at income %i', monthlyIncome => {
    expect(assess({ ...profile, monthlyIncome }).resilience).toMatchObject({ minimumRecoveryMonths: null });
  });

  it('combines debt and the proposed recurring payment exactly once', () => {
    const { resilience } = assess({ ...profile, availableCash: 5_000_000 }, installment);
    expect(resilience).toMatchObject({
      status: 'confirmed_vulnerability', finding: 'thin_repayment_buffer',
      monthlyEssentialObligations: 5_400_000, monthlyHeadroom: 600_000,
      remainingAccessibleCash: 4_000_000, minimumRecoveryMonths: null,
    });
  });

  it('deducts only confirmed upfront cash from immediate liquidity', () => {
    expect(assess(profile, { ...installment, downPayment: 2_000_000 }).resilience).toMatchObject({
      remainingAccessibleCash: 8_000_000, monthlyHeadroom: 600_000, paymentEvidence: 'confirmed',
    });
  });

  it('confirms an upfront shortfall even when the ongoing payment is unknown', () => {
    const { resilience } = assess({ ...profile, availableCash: 2_000_000 }, {
      ...installment, downPayment: 3_000_000, monthlyPayment: null, months: null,
    });
    expect(resilience).toMatchObject({
      status: 'confirmed_vulnerability', evidence: 'partial',
      remainingAccessibleCash: -1_000_000, monthlyHeadroom: null,
    });
  });

  it('qualifies estimates and skips invalid installment plans', () => {
    const context = { ...profile, availableCash: 5_000_000 };
    expect(assess(context, { ...installment, estimated: true }).resilience).toMatchObject({
      status: 'potential_vulnerability', evidence: 'partial', finding: 'thin_repayment_buffer',
      paymentEvidence: 'provisional',
    });
    expect(assess(context, { ...installment, monthlyPayment: 100_000 }).resilience).toMatchObject({
      status: 'insufficient_evidence', paymentEvidence: 'unknown', remainingAccessibleCash: null,
    });
    expect(assess(cashConstrained, cash, { expenses, estimatedPrice: true }).resilience).toMatchObject({
      status: 'potential_vulnerability', evidence: 'partial', paymentEvidence: 'provisional',
      minimumRecoveryMonths: null,
    });
  });

  it('protects separately held reserves and preserves expense classifications', () => {
    const source = {
      income: { confirmed: true, stability: 'steady' as const, items: [{ monthlyNet: '7000000' }] },
      expenses: { confirmed: true, items: [
        { classification: 'essential', monthlyAmount: '4000000' },
        { classification: 'obligation', monthlyAmount: '500000' },
        { classification: 'flexible', monthlyAmount: '400000' },
        { classification: 'unclassified', monthlyAmount: '100000' },
        { classification: 'flexible', monthlyAmount: null },
      ] },
      debts: { status: 'listed' as const, items: [{ monthlyAmount: '500000' }] },
      savings: { monthlyAmount: '500000' },
      readiness: { availableCash: '10000000', emergencyFund: '8000000' },
    };
    const input = adaptFinancialProfile(source, { debtExcludedFromExpenses: true, reserveIncludedInCash: false });
    const breakdown = adaptResilienceExpenses(source.expenses);
    expect(breakdown).toEqual(expenses);
    expect(adaptResilienceExpenses({ ...source.expenses, confirmed: false })).toBeNull();
    expect(assess(input, cash, { expenses: breakdown }).resilience).toMatchObject({
      protectedReserveDraw: 0, remainingAccessibleCash: 6_000_000, monthlyEssentialObligations: 5_000_000,
      monthlyHeadroom: 1_000_000,
    });
    expect(assess(input, { ...cash, price: 11_000_000 }, { expenses: breakdown }).resilience)
      .toMatchObject({ status: 'confirmed_vulnerability', protectedReserveDraw: 0 });
  });

  it('retains a provisional installment amount when profile income is missing', () => {
    const { resilience } = assess({ ...profile, availableCash: 5_000_000, monthlyIncome: null }, {
      ...installment, estimated: true, repaymentMinor: 400_000_001n,
    });
    expect(resilience).toMatchObject({
      status: 'potential_vulnerability', evidence: 'partial', monthlyHeadroom: null,
      monthlyEssentialObligations: 5_400_001, paymentEvidence: 'provisional',
    });
  });

  it('gives a conditional minimum recovery time for cash depletion with steady surplus', () => {
    expect(assess(profile, { method: 'cash', price: 4_000_001 }).resilience.minimumRecoveryMonths).toBe(5);
    expect(assess({ ...profile, monthlySavings: null }).resilience.minimumRecoveryMonths).toBeNull();
    expect(assess({ ...profile, incomeStability: 'irregular' }).resilience.minimumRecoveryMonths).toBeNull();
  });
});

describe('resilience precedence and direction', () => {
  const urgent = behavior('replacement', {
    condition: 'unsafe', safety_detail: 'potential', alternatives: 'none', product_fit: 'exact',
  });

  it('keeps the urgent need and suggests a safe alternative when resilience is weak', () => {
    expect(urgent.reasonIds).toContain('confirmed_safety_need');
    const { readiness, resilience } = assess(cashConstrained);
    const combined = combineAssessments(urgent, readiness, resilience);
    expect(combined).toMatchObject({ behavioral: urgent, outcome: 'should_wait', actionId: 'find_affordable_safe_alternative' });
    expect(buildExplanation(combined, 'en').primaryReason).toMatch(/essentials/);
    expect(buildExplanation(combined, 'id').primaryReason).toMatch(/kebutuhan rutin/);
    expect(buildExplanation(combined, 'en').financialReasons).not.toContain('Based on the information provided, this payment fits your budget.');
  });

  it('does not repeat readiness warnings for the same constraint', () => {
    const { readiness, resilience } = assess({ ...cashConstrained, protectedReserve: 3_000_000 });
    const combined = combineAssessments(urgent, readiness, resilience);
    expect(combined).toMatchObject({ outcome: 'do_not_buy_now', actionId: 'find_affordable_safe_alternative' });
    expect(buildExplanation(combined, 'en').primaryReason).toMatch(/without touching reserves/);
    expect(buildExplanation(combined, 'en').resilienceNotice).toBeNull();
  });

  it('keeps a separate cash-buffer finding when readiness flags the recurring payment share', () => {
    const { readiness, resilience } = assess({ ...profile, availableCash: 4_000_000 }, {
      ...installment, monthlyPayment: 600_000,
    });
    expect(readiness.reasonIds).toEqual(['installment_consumes_surplus']);
    expect(resilience.finding).toBe('thin_accessible_buffer');
    const explanation = buildExplanation(combineAssessments(urgent, readiness, resilience), 'en');
    expect(explanation.primaryReason).toMatch(/After paying/);
    expect(explanation.financialReasons[0]).toMatch(/use most/);
  });

  it('lowers neither evidence standards nor behavioral independence as finances improve', () => {
    const unnecessary = behavior('external_influence', {
      external_trigger: 'promotion', desire_duration: 'today', promotion_dependency: 'no',
      impact: 'unknown', product_fit: 'exact',
    });
    expect(unnecessary.outcome).toBe('not_needed');
    for (const input of [profile, cashConstrained]) {
      const { readiness, resilience } = assess(input);
      const result = combineAssessments(unnecessary, readiness, resilience);
      expect(result).toMatchObject({ behavioral: unnecessary, outcome: 'not_needed' });
      expect(buildExplanation(result).resilienceNotice).toBeNull();
    }
  });

  it('keeps potential and missing resilience from rejecting a purchase', () => {
    for (const input of [null, { ...cashConstrained, monthlyIncome: null }]) {
      const { readiness, resilience } = assess(input);
      expect(combineAssessments(urgent, readiness, resilience).outcome).toBe('worth_considering');
    }
    const { readiness, resilience } = assess({ ...profile, availableCash: 5_000_000 }, { ...installment, estimated: true });
    const result = combineAssessments(urgent, readiness, resilience);
    expect(result.outcome).toBe('worth_considering');
    expect(buildExplanation(result, 'en').resilienceNotice).toMatch(/estimate/);
  });

  it('preserves unresolved product-fit guidance when a separate buffer concern exists', () => {
    const mismatch = behavior('replacement', {
      condition: 'broken', alternatives: 'none', delay_consequence: 'serious', product_fit: 'mismatch',
    });
    const { readiness, resilience } = assess(cashConstrained);
    const result = combineAssessments(mismatch, readiness, resilience);
    expect(result).toMatchObject({ behavioral: mismatch, outcome: 'worth_considering', actionId: 'compare_more_suitable_products' });
    expect(buildExplanation(result, 'en').resilienceNotice).toMatch(/essentials/);
  });

  it('keeps an assessment provisional when the price is estimated', () => {
    const { readiness, resilience } = assess(cashConstrained, cash, { expenses, estimatedPrice: true });
    const result = combineAssessments(urgent, readiness, resilience);
    expect(result.outcome).toBe('worth_considering');
    expect(buildExplanation(result, 'en').resilienceNotice).toMatch(/estimate/);
  });

  it('qualifies a cash shortfall caused only by an estimated price', () => {
    const input = { ...profile, availableCash: 3_000_000 };
    const { readiness, resilience } = assess(input, cash, { expenses, estimatedPrice: true });
    const result = combineAssessments(urgent, readiness, resilience);
    expect(result.outcome).toBe('should_wait');
    expect(buildExplanation(result, 'en').primaryReason).toMatch(/estimated price/);

    const baseline = assess({ ...input, monthlyIncome: 5_900_000 }, cash, { expenses, estimatedPrice: true });
    expect(combineAssessments(urgent, baseline.readiness, baseline.resilience).outcome).toBe('do_not_buy_now');
  });

  it('preserves the safe-alternative action when a financing estimate accompanies a confirmed budget deficit', () => {
    const { readiness, resilience } = assess({ ...profile, monthlyIncome: 5_900_000 }, {
      ...installment, estimated: true,
    });
    const result = combineAssessments(urgent, readiness, resilience);
    expect(result.actionId).toBe('find_affordable_safe_alternative');
    expect(buildExplanation(result, 'en').action).toBe('Look for a safe option that fits your budget.');
  });

  it('worsens cash and reserve exposure as available cash falls or protection rises', () => {
    const baseline = assess().resilience;
    const lowerCash = assess(cashConstrained).resilience;
    expect(lowerCash.essentialCashHeadroom!).toBeLessThan(baseline.essentialCashHeadroom!);
    expect(lowerCash.status).toBe('confirmed_vulnerability');
    const higherReserve = assess({ ...profile, protectedReserve: 7_000_000 }).resilience;
    expect(higherReserve.protectedReserveDraw!).toBeGreaterThan(baseline.protectedReserveDraw!);
    expect(higherReserve.status).toBe('confirmed_vulnerability');
  });

  it('lowers cash and repayment headroom as recurring obligations rise', () => {
    const lower = assess({ ...profile, availableCash: 6_550_000 }, installment).resilience;
    const higher = assess({ ...profile, availableCash: 6_550_000, monthlyDebtPayments: 900_000 }, installment).resilience;
    expect(lower.status).toBe('no_material_vulnerability');
    expect(higher.status).toBe('confirmed_vulnerability');
    expect(higher.essentialCashHeadroom!).toBeLessThan(lower.essentialCashHeadroom!);
    expect(higher.monthlyHeadroom!).toBeLessThan(lower.monthlyHeadroom!);
  });

  it('never increases confidence when evidence is removed', () => {
    expect(assess().resilience.evidence).toBe('complete');
    expect(assess({ ...profile, availableCash: null }).resilience.evidence).toBe('partial');
    expect(assess(null).resilience.evidence).toBe('none');
  });
});
