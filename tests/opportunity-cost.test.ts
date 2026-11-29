import { describe, expect, it } from 'vitest';
import {
  assessFinancialReadiness, buildExplanation, combineAssessments, createDecisionSession,
  resolveBehavioralDecision, setMotivation, submitAnswer, type FinancialInput, type PurchaseTerms,
} from '../shared/decision-engine/index.js';
import { projectCredit } from '../shared/decision-engine/credit-projection.js';
import { assessFinancialResilience } from '../shared/decision-engine/financial-resilience.js';
import { assessOpportunityCost, type OpportunityCostGoal } from '../shared/decision-engine/opportunity-cost.js';

const goal: OpportunityCostGoal = {
  id: 'laptop', name: 'Laptop', targetAmount: '10000000', savedAmount: '4000000',
  targetDate: '2027-06-01', monthlyContribution: '1000000',
};
const cash = { method: 'cash', price: 2_000_000 } as const;
const allocate = (savingsMinor: bigint, monthlyMinor = 0n, goalId = goal.id) => ({
  goalId, savingsMinor, monthlyMinor,
});

describe('cash opportunity cost', () => {
  it('uses saved progress and adds a confirmed diversion only once', () => {
    const result = assessOpportunityCost([goal], cash, { funding: [allocate(200_000_000n)] });
    expect(result).toMatchObject({
      status: 'confirmed_tradeoff',
      finding: { goalName: 'Laptop', kind: 'savings', delayMonths: 2 },
      goals: [{
        targetMinor: 1_000_000_000n, savedMinor: 400_000_000n, remainingMinor: 600_000_000n,
        targetDate: '2027-06-01', monthlyContributionMinor: 100_000_000n,
        forecast: { baselineMonths: 6, adjustedMonths: 8, delayMonths: 2 },
      }],
    });
  });

  it('identifies independent funding and keeps unknown funding conditional', () => {
    expect(assessOpportunityCost([goal], cash, { funding: 'independent' })).toMatchObject({
      status: 'no_material_tradeoff', finding: null,
    });
    expect(assessOpportunityCost([goal], cash)).toMatchObject({
      status: 'potential_tradeoff', finding: { kind: 'savings', delayMonths: null },
      goals: [{ forecast: null }],
    });
    expect(assessOpportunityCost([goal], { method: 'unknown', price: cash.price })).toMatchObject({
      status: 'insufficient_evidence', finding: null,
    });
    expect(assessOpportunityCost([goal], cash, {
      funding: [allocate(200_000_000n)], estimatedPrice: true,
    })).toMatchObject({ status: 'potential_tradeoff', finding: { delayMonths: null } });
  });

  it.each([undefined, '0'])('reports a confirmed cash diversion without a forecast at contribution %s', monthlyContribution => {
    expect(assessOpportunityCost([{ ...goal, monthlyContribution }], cash, {
      funding: [allocate(200_000_000n)], aggregateMonthlySavings: 7_000_000,
    })).toMatchObject({
      status: 'confirmed_tradeoff', goals: [{ forecast: null }], finding: { delayMonths: null },
    });
  });

  it('does not turn aggregate savings into a goal allocation', () => {
    const result = assessOpportunityCost([{ ...goal, monthlyContribution: undefined }], cash, {
      aggregateMonthlySavings: 2_000_000,
    });
    expect(result).toMatchObject({
      status: 'potential_tradeoff', goals: [{ monthlyContributionMinor: null, forecast: null }],
      finding: { delayMonths: null },
    });
    expect(assessOpportunityCost(null, cash, { aggregateMonthlySavings: 2_000_000 })).toMatchObject({
      status: 'insufficient_evidence', finding: null,
    });
    expect(assessOpportunityCost([], cash)).toMatchObject({ status: 'no_material_tradeoff', finding: null });
  });

  it('only reopens a completed goal when a confirmed draw creates a shortfall', () => {
    const funded = { ...goal, savedAmount: '11000000' };
    expect(assessOpportunityCost([funded], cash).finding).toBeNull();
    expect(assessOpportunityCost([funded], { ...cash, price: 500_000 }, { estimatedPrice: true }).status)
      .toBe('insufficient_evidence');
    expect(assessOpportunityCost([funded], cash, { funding: [allocate(100_000_000n)] }).status)
      .toBe('no_material_tradeoff');
    expect(assessOpportunityCost([funded], cash, { funding: [allocate(200_000_000n)] }).goals[0]?.forecast)
      .toEqual({ baselineMonths: 0, adjustedMonths: 1, delayMonths: 1 });
  });

  it('leaves several hypothetical goals unnamed and selects confirmed impact by materiality', () => {
    const bigger = { ...goal, id: 'house', name: 'House', targetAmount: '500000000' };
    expect(assessOpportunityCost([bigger, goal], cash).finding?.goalName).toBeNull();
    const funding = [allocate(150_000_000n), allocate(50_000_000n, 0n, bigger.id)];
    for (const goals of [[bigger, goal], [goal, bigger]]) {
      expect(assessOpportunityCost(goals, cash, { funding }).finding?.goalName).toBe(goal.name);
    }
  });

  it('handles missing, invalid, and extreme amounts without coercing them to zero', () => {
    for (const targetAmount of [null, '0', '-10', '1.5', '1000000000001', 'NaN']) {
      expect(assessOpportunityCost([{ ...goal, targetAmount }], cash).status).toBe('insufficient_evidence');
    }
    for (const price of [NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, -1, 1.5]) {
      expect(assessOpportunityCost([goal], { method: 'cash', price }).finding).toBeNull();
    }
    expect(assessOpportunityCost([goal], cash, { funding: [allocate(200_000_001n)] }).status)
      .toBe('insufficient_evidence');
    expect(assessOpportunityCost([goal, { ...goal, id: 'second' }], cash, {
      funding: [allocate(150_000_000n), allocate(150_000_000n, 0n, 'second')],
    }).status).toBe('insufficient_evidence');
    const large = { ...goal, targetAmount: '1000000000000', savedAmount: '100000000000', monthlyContribution: '1' };
    const result = assessOpportunityCost([large], cash, { funding: [allocate(199_999_999n)] });
    expect(result.finding?.delayMonths).toBeCloseTo(1_999_999.99);
    expect(result.goals[0]?.forecast?.adjustedMonths).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
  });

  it('uses the exact cash price to validate a diversion when the budget rounds to whole rupiah', () => {
    const cashPriceMinor = 199_999_950n;
    expect(assessOpportunityCost([goal], cash, { cashPriceMinor, funding: [allocate(cashPriceMinor)] }))
      .toMatchObject({ status: 'confirmed_tradeoff', payment: { upfrontMinor: cashPriceMinor } });
    expect(assessOpportunityCost([goal], cash, { cashPriceMinor, funding: [allocate(cashPriceMinor + 1n)] })
      .status).toBe('insufficient_evidence');
  });

  it('delay moves in the expected direction before rounding, including fractional months', () => {
    const delay = (diverted: bigint, monthlyContribution: string) => assessOpportunityCost(
      [{ ...goal, monthlyContribution }], cash, { funding: [allocate(diverted)] },
    ).finding?.delayMonths ?? -1;
    const values = [1n, 30_000_000n, 100_000_001n, 200_000_000n];
    for (let index = 1; index < values.length; index++) {
      expect(delay(values[index]!, '900001')).toBeGreaterThanOrEqual(delay(values[index - 1]!, '900001'));
    }
    expect(delay(100_000_001n, '900001')).toBeGreaterThanOrEqual(delay(100_000_001n, '1000000'));
    expect(delay(1n, '1000000')).toBeGreaterThan(0);
  });
});

describe('installment opportunity cost', () => {
  const installment = {
    method: 'installment', price: 2_000_000, downPayment: 500_000, monthlyPayment: 500_000,
    months: 3, estimated: false,
  } as const;
  const credit = projectCredit({
    currency: 'IDR', cashPriceMinor: 200_000_000n, downPayment: installment.downPayment,
    monthlyPayment: installment.monthlyPayment, months: installment.months, profile: null,
    asOf: '2026-11-30',
  });

  it('reuses the payment plan and restores contributions when repayments end', () => {
    const result = assessOpportunityCost([goal], installment, {
      credit, funding: [allocate(50_000_000n, 25_000_000n)],
    });
    expect(result).toMatchObject({
      status: 'confirmed_tradeoff',
      payment: { upfrontMinor: 50_000_000n, monthlyMinor: 50_000_000n, months: 3, totalMinor: 200_000_000n },
      finding: { kind: 'both', delayMonths: 1.25 },
      goals: [{ forecast: { baselineMonths: 6, adjustedMonths: 7.25, delayMonths: 1.25 } }],
    });
    expect(assessOpportunityCost([goal], installment, {
      credit, funding: [allocate(100_000_000n, 25_000_000n)],
    }).status).toBe('insufficient_evidence');
  });

  it('stops counting missed contributions once the goal is funded during repayment', () => {
    const almostFunded = { ...goal, savedAmount: '9250000' };
    expect(assessOpportunityCost([almostFunded], installment, {
      credit, funding: [allocate(0n, 25_000_000n)],
    }).goals[0]?.forecast).toEqual({ baselineMonths: 0.75, adjustedMonths: 1, delayMonths: 0.25 });
  });

  it('ranks repayment trade-offs by contributions lost before each goal is funded', () => {
    const almostFunded = { ...goal, id: 'near', savedAmount: '9995000', monthlyContribution: '800000' };
    const furtherAway = { ...goal, id: 'far', name: 'Course', savedAmount: '9550000', monthlyContribution: '650000' };
    const result = assessOpportunityCost([almostFunded, furtherAway], installment, {
      credit, funding: [allocate(0n, 30_000_000n, 'near'), allocate(0n, 20_000_000n, 'far')],
    });
    expect(result.finding?.goalName).toBe('Course');
    expect(result.goals.map(goal => goal.divertedMinor)).toEqual([300_000n, 20_000_000n]);
  });

  it('models a complete contribution pause only over the confirmed term', () => {
    const slower = { ...goal, monthlyContribution: '250000' };
    expect(assessOpportunityCost([slower], installment, {
      credit, funding: [allocate(0n, 25_000_000n)],
    }).goals[0]?.forecast).toEqual({ baselineMonths: 24, adjustedMonths: 27, delayMonths: 3 });
  });

  it('keeps provider terms and unlinked recurring savings provisional and omits incomplete terms', () => {
    const funding = [allocate(50_000_000n, 25_000_000n)];
    expect(assessOpportunityCost([goal], { ...installment, estimated: true }, { credit, funding }))
      .toMatchObject({ status: 'potential_tradeoff', finding: { delayMonths: null } });
    expect(assessOpportunityCost([goal], installment, { credit, aggregateMonthlySavings: 500_000 }))
      .toMatchObject({ status: 'potential_tradeoff', finding: { kind: 'contributions', delayMonths: null } });
    expect(assessOpportunityCost([goal], installment, { funding }).status).toBe('insufficient_evidence');
    const invalidCredit = projectCredit({
      currency: 'IDR', cashPriceMinor: 200_000_000n, downPayment: 0, monthlyPayment: 1,
      months: 3, profile: null, asOf: '2026-11-30',
    });
    expect(assessOpportunityCost([goal], installment, { credit: invalidCredit, funding }).finding).toBeNull();
  });

  it('does not suggest reducing a goal contribution confirmed to be zero', () => {
    const noDownPayment = { ...installment, downPayment: 0, monthlyPayment: 700_000 };
    const noDownPaymentCredit = projectCredit({
      currency: 'IDR', cashPriceMinor: 200_000_000n, downPayment: 0,
      monthlyPayment: noDownPayment.monthlyPayment, months: noDownPayment.months,
      profile: null, asOf: '2026-11-30',
    });
    expect(assessOpportunityCost([{ ...goal, monthlyContribution: '0' }], noDownPayment, {
      credit: noDownPaymentCredit, aggregateMonthlySavings: 500_000,
    })).toMatchObject({ status: 'insufficient_evidence', finding: null });
  });

  it('omits durations outside the safe integer range', () => {
    const extremeTerm = Number.MAX_SAFE_INTEGER - 1;
    const longPause = { ...installment, monthlyPayment: 1, months: extremeTerm };
    const longCredit = projectCredit({
      currency: 'IDR', cashPriceMinor: 200_000_000n, downPayment: longPause.downPayment,
      monthlyPayment: 1, months: extremeTerm, profile: null, asOf: '2026-11-30',
    });
    expect(assessOpportunityCost([{ ...goal, monthlyContribution: '1' }], longPause, {
      credit: longCredit, funding: [allocate(0n, 100n)],
    })).toMatchObject({ status: 'confirmed_tradeoff', finding: { delayMonths: null } });
  });

  it('does not increase delay when the contribution rises or reduce it when the diversion grows', () => {
    const delay = (monthlyContribution: string, monthlyMinor: bigint) => assessOpportunityCost(
      [{ ...goal, savedAmount: '8500000', monthlyContribution }], installment,
      { credit, funding: [allocate(0n, monthlyMinor)] },
    ).finding?.delayMonths ?? -1;
    expect(delay('1000000', 50_000_000n)).toBeGreaterThan(delay('1000000', 25_000_000n));
    expect(delay('1000000', 50_000_000n)).toBeLessThan(delay('750000', 50_000_000n));
  });
});

describe('decision and explanation integration', () => {
  const profile: FinancialInput = {
    monthlyIncome: 12_000_000, monthlyExpenses: 5_000_000, monthlyDebtPayments: 0,
    monthlySavings: 1_000_000, availableCash: 15_000_000, protectedReserve: 3_000_000,
    incomeStability: 'steady',
  };
  const behavior = (urgent: boolean) => {
    const session = setMotivation(createDecisionSession('adaptive'), { primary: 'replacement' });
    const answers = urgent
      ? 'condition=unsafe safety_detail=potential alternatives=none product_fit=exact'
      : 'condition=broken alternatives=none delay_consequence=serious product_fit=exact';
    return resolveBehavioralDecision(answers.split(' ').reduce((previous, answer) => {
      const [question, option] = answer.split('=') as [string, string];
      return submitAnswer(previous, question, option);
    }, session));
  };
  const confirmed = assessOpportunityCost([goal], cash, { funding: [allocate(200_000_000n)] });
  const conditional = assessOpportunityCost([goal], cash);
  const missing = assessOpportunityCost(null, cash);
  const assess = (behavioral: ReturnType<typeof behavior>, input = profile, purchase: PurchaseTerms = cash) => {
    const financial = assessFinancialReadiness(input, purchase);
    const resilience = assessFinancialResilience(input, purchase, financial);
    return combineAssessments(behavioral, financial, resilience, confirmed);
  };

  it('shows the delay alongside an affordable verdict and explains it in both languages', () => {
    const result = assess(behavior(false));
    expect(result).toMatchObject({ outcome: 'worth_buying', opportunityCost: confirmed });
    expect(buildExplanation(result, 'en').opportunityCostNotice).toMatch(/Laptop.*2 months longer/);
    expect(buildExplanation(result, 'id').opportunityCostNotice).toMatch(/Laptop.*2 bulan lebih lama/);
  });

  it('keeps existing financial and safety precedence with a confirmed finding', () => {
    const unsafeProfile = { ...profile, availableCash: 3_000_000 };
    expect(assess(behavior(false), unsafeProfile)).toMatchObject({
      outcome: 'do_not_buy_now', actionId: 'protect_financial_obligations', opportunityCost: confirmed,
    });
    const urgent = behavior(true);
    expect(urgent.reasonIds).toContain('confirmed_safety_need');
    expect(assess(urgent, unsafeProfile)).toMatchObject({
      behavioral: urgent, outcome: 'do_not_buy_now', actionId: 'find_affordable_safe_alternative',
      opportunityCost: confirmed,
    });
    expect(assess(urgent)).toMatchObject({ behavioral: urgent, outcome: 'worth_buying' });
  });

  it('does not promote behavioral evidence or turn hypothetical or missing data into an adverse verdict', () => {
    const behavioral = behavior(false);
    const financial = assessFinancialReadiness(profile, cash);
    const expected = combineAssessments(behavioral, financial);
    expect([confirmed.status, conditional.status, missing.status]).toEqual([
      'confirmed_tradeoff', 'potential_tradeoff', 'insufficient_evidence',
    ]);
    for (const opportunityCost of [confirmed, conditional, missing]) {
      const result = combineAssessments(behavioral, financial, undefined, opportunityCost);
      expect(result.behavioral).toBe(behavioral);
      expect(result).toMatchObject({ outcome: expected.outcome, actionId: expected.actionId });
    }
    const unnecessary = { ...behavioral, outcome: 'not_needed' as const, reasonIds: ['existing_item_still_adequate'] };
    const result = combineAssessments(unnecessary, financial, undefined, assessOpportunityCost([], cash));
    expect(result.outcome).toBe('not_needed');
    expect(buildExplanation(result, 'en').opportunityCostNotice).toBeNull();
  });
});
