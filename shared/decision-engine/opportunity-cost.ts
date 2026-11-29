import type { FinancialGoal } from '../financial-profile.js';
import type { CreditProjection } from './credit-projection.js';
import type { PurchaseTerms } from './financial-assessment.js';
import { parseRupiah } from './financial-profile-adapter.js';

export type OpportunityCostGoal = Omit<FinancialGoal, 'targetAmount' | 'savedAmount'> & {
  targetAmount: string | null;
  savedAmount: string | null;
  /** Set only for a known allocation to this specific goal. */
  monthlyContribution?: string | null;
};

type GoalDiversion = {
  goalId: string;
  savingsMinor: bigint;
  /** Fixed amount diverted each month through the installment term. */
  monthlyMinor: bigint;
};

type OpportunityCostOptions = {
  aggregateMonthlySavings?: number | null;
  estimatedPrice?: boolean;
  cashPriceMinor?: bigint | null;
  credit?: CreditProjection | null;
  /** Each entry confirms both amounts for that goal. An omitted goal's source is unknown. */
  funding?: 'independent' | readonly GoalDiversion[];
};

type OpportunityCostStatus =
  | 'confirmed_tradeoff'
  | 'potential_tradeoff'
  | 'insufficient_evidence'
  | 'no_material_tradeoff';

type Payment = {
  method: 'cash' | 'installment';
  evidence: 'confirmed' | 'provisional';
  upfrontMinor: bigint;
  monthlyMinor: bigint;
  months: number;
  totalMinor: bigint;
};

type GoalForecast = {
  baselineMonths: number;
  adjustedMonths: number;
  delayMonths: number;
};

type GoalAssessment = {
  id: string;
  name: string;
  targetMinor: bigint | null;
  savedMinor: bigint | null;
  remainingMinor: bigint | null;
  monthlyContributionMinor: bigint | null;
  targetDate: string | null;
  status: OpportunityCostStatus;
  kind: 'savings' | 'contributions' | 'both' | null;
  forecast: GoalForecast | null;
  divertedMinor: bigint | null;
};

export type OpportunityCostAssessment = {
  status: OpportunityCostStatus;
  payment: Payment | null;
  goals: readonly GoalAssessment[];
  finding: {
    status: 'confirmed_tradeoff' | 'potential_tradeoff';
    kind: NonNullable<GoalAssessment['kind']>;
    goalName: string | null;
    delayMonths: number | null;
  } | null;
};

function toMinor(amount: number | null | undefined): bigint | null {
  return typeof amount === 'number' && Number.isSafeInteger(amount) && amount >= 0
    ? BigInt(amount) * 100n : null;
}

function paymentFrom(purchase: PurchaseTerms | null, options: OpportunityCostOptions): Payment | null {
  if (!purchase || purchase.method === 'unknown') return null;
  const roundedPrice = toMinor(purchase.price);
  if (roundedPrice === null || roundedPrice === 0n) return null;

  if (purchase.method === 'cash') {
    const upfrontMinor = options.cashPriceMinor ?? roundedPrice;
    if (upfrontMinor > roundedPrice || upfrontMinor <= roundedPrice - 100n) return null;
    return {
      method: 'cash', evidence: options.estimatedPrice ? 'provisional' : 'confirmed',
      upfrontMinor, monthlyMinor: 0n, months: 0, totalMinor: upfrontMinor,
    };
  }

  const credit = options.credit;
  if (!credit || credit.missingPurchase.length || credit.cashPrice === null ||
      credit.cashPrice > roundedPrice || credit.cashPrice <= roundedPrice - 100n ||
      credit.months === null || credit.months !== purchase.months ||
      credit.downPayment === null || credit.downPayment !== toMinor(purchase.downPayment) ||
      credit.monthlyPayment === null || credit.monthlyPayment <= 0n ||
      credit.totalFuturePayments === null || credit.totalPurchaseCost === null ||
      credit.totalFuturePayments <= 0n ||
      (purchase.repaymentMinor !== undefined
        ? credit.totalFuturePayments !== purchase.repaymentMinor
        : credit.monthlyPayment !== toMinor(purchase.monthlyPayment))) return null;

  return {
    method: 'installment',
    evidence: options.estimatedPrice || purchase.estimated !== false ? 'provisional' : 'confirmed',
    upfrontMinor: credit.downPayment, monthlyMinor: credit.monthlyPayment,
    months: credit.months, totalMinor: credit.totalPurchaseCost,
  };
}

function checkedAllocations(
  funding: OpportunityCostOptions['funding'],
  payment: Payment | null,
  credit: OpportunityCostOptions['credit'],
): Map<string, GoalDiversion> | null {
  const allocations = new Map<string, GoalDiversion>();
  if (!funding || funding === 'independent' || funding.length === 0) return allocations;
  if (!payment) return null;
  // The final payment is the smallest when the projection distributes leftover minor units.
  const monthlyLimit = payment.method === 'cash' ? 0n : credit?.monthAt(payment.months)?.installment;
  if (monthlyLimit == null) return null;
  let upfront = 0n;
  let monthly = 0n;
  for (const entry of funding) {
    if (allocations.has(entry.goalId) || entry.savingsMinor < 0n || entry.monthlyMinor < 0n) return null;
    allocations.set(entry.goalId, entry);
    upfront += entry.savingsMinor;
    monthly += entry.monthlyMinor;
  }
  return upfront <= payment.upfrontMinor && monthly <= monthlyLimit ? allocations : null;
}

/** Contributions accrue at a constant rate in each phase. Convert exact ratios only for time outputs. */
function calculateGoalImpact(
  remaining: bigint,
  adjusted: bigint,
  contribution: bigint,
  monthlyDiversion: bigint,
  term: bigint,
): { forecast: GoalForecast | null; divertedMinor: bigint } {
  const duringRepayment = contribution - monthlyDiversion;
  const finishesDuringRepayment = duringRepayment > 0n && adjusted <= duringRepayment * term;
  const adjustedNumerator = finishesDuringRepayment ? adjusted : adjusted + monthlyDiversion * term;
  const adjustedDenominator = finishesDuringRepayment ? duringRepayment : contribution;
  const missedContributions = finishesDuringRepayment
    ? monthlyDiversion * adjusted / duringRepayment
    : monthlyDiversion * term;
  const divertedMinor = adjusted - remaining + missedContributions;
  if (adjustedNumerator > BigInt(Number.MAX_SAFE_INTEGER) * adjustedDenominator) {
    return { divertedMinor, forecast: null };
  }
  const delayNumerator = adjustedNumerator * contribution - remaining * adjustedDenominator;
  return {
    divertedMinor,
    forecast: {
      baselineMonths: Number(remaining) / Number(contribution),
      adjustedMonths: Number(adjustedNumerator) / Number(adjustedDenominator),
      delayMonths: Number(delayNumerator) / Number(adjustedDenominator * contribution),
    },
  };
}

function assessGoal(
  goal: OpportunityCostGoal,
  payment: Payment | null,
  allocations: Map<string, GoalDiversion> | null,
  options: OpportunityCostOptions,
): GoalAssessment {
  const target = toMinor(parseRupiah(goal.targetAmount));
  const saved = toMinor(parseRupiah(goal.savedAmount));
  const contribution = toMinor(parseRupiah(goal.monthlyContribution));
  const remaining = target === null || target === 0n || saved === null ? null : target > saved ? target - saved : 0n;
  const assessment: GoalAssessment = {
    id: goal.id, name: goal.name, targetMinor: target, savedMinor: saved, remainingMinor: remaining,
    targetDate: goal.targetDate, monthlyContributionMinor: contribution,
    status: 'insufficient_evidence', kind: null, forecast: null, divertedMinor: null,
  };
  const noTradeoff = { ...assessment, status: 'no_material_tradeoff' as const };
  if (options.funding === 'independent') return noTradeoff;
  if (remaining === null || target === null || saved === null || !payment || !allocations) return assessment;
  const funding = allocations.get(goal.id);
  if (!funding) {
    if (remaining === 0n) return payment.evidence === 'confirmed' && payment.upfrontMinor <= saved - target
      ? noTradeoff : assessment;
    // The aggregate plan supports the illustration without assigning any of it to this goal.
    const monthlyScenario = payment.monthlyMinor > 0n &&
      (contribution ?? toMinor(options.aggregateMonthlySavings) ?? 0n) > 0n;
    const savingsScenario = payment.upfrontMinor > 0n && saved > 0n;
    return monthlyScenario || savingsScenario
      ? { ...assessment, status: 'potential_tradeoff', kind: monthlyScenario ? 'contributions' : 'savings' }
      : assessment;
  }

  const { savingsMinor, monthlyMinor } = funding;
  if (savingsMinor > saved || (contribution !== null && monthlyMinor > contribution)) return assessment;
  const savedAfterPayment = saved - savingsMinor;
  const adjusted = target > savedAfterPayment ? target - savedAfterPayment : 0n;
  const drawsOnSavings = adjusted > remaining;
  const reducesContributions = adjusted > 0n && monthlyMinor > 0n;
  if (!drawsOnSavings && !reducesContributions) return noTradeoff;
  const kind = drawsOnSavings ? (reducesContributions ? 'both' : 'savings') : 'contributions';
  if (payment.evidence === 'provisional') return { ...assessment, status: 'potential_tradeoff', kind };

  const term = BigInt(payment.months);
  const impact = contribution !== null && contribution > 0n
    ? calculateGoalImpact(remaining, adjusted, contribution, monthlyMinor, term)
    : { forecast: null, divertedMinor: adjusted - remaining + monthlyMinor * term };
  return { ...assessment, status: 'confirmed_tradeoff', kind, ...impact };
}

export function assessOpportunityCost(
  goals: readonly OpportunityCostGoal[] | null,
  purchase: PurchaseTerms | null,
  options: OpportunityCostOptions = {},
): OpportunityCostAssessment {
  const payment = paymentFrom(purchase, options);
  const allocations = checkedAllocations(options.funding, payment, options.credit);
  const goalAssessments = (goals ?? []).map(goal => assessGoal(goal, payment, allocations, options));
  const result = { payment, goals: goalAssessments };
  const confirmed = goalAssessments.filter(goal => goal.status === 'confirmed_tradeoff');
  // Prefer known financial impact. Equal impacts use an order-independent tie break.
  const primary = confirmed.sort((left, right) => {
    const difference = (right.divertedMinor ?? 0n) - (left.divertedMinor ?? 0n);
    if (difference !== 0n) return difference > 0n ? 1 : -1;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  })[0];
  if (primary?.kind) return {
    ...result, status: 'confirmed_tradeoff', finding: {
      status: 'confirmed_tradeoff', kind: primary.kind, goalName: primary.name,
      delayMonths: primary.forecast?.delayMonths ?? null,
    },
  };

  const potential = goalAssessments.filter(goal => goal.status === 'potential_tradeoff');
  if (potential.length > 0) {
    const kind = potential.some(goal => goal.kind === 'both') ? 'both'
      : potential.some(goal => goal.kind === 'contributions') ? 'contributions' : 'savings';
    const relevant = potential.filter(goal => goal.kind === kind);
    return {
      ...result, status: 'potential_tradeoff', finding: {
        status: 'potential_tradeoff', kind, goalName: relevant.length === 1 ? relevant[0]?.name ?? null : null,
        delayMonths: null,
      },
    };
  }

  return {
    ...result, finding: null,
    status: options.funding === 'independent' || (goals !== null &&
      goalAssessments.every(goal => goal.status === 'no_material_tradeoff'))
      ? 'no_material_tradeoff' : 'insufficient_evidence',
  };
}
