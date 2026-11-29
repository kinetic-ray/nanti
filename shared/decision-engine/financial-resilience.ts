import type { FinancialAssessment, FinancialInput, PurchaseTerms } from './financial-assessment.js';
import type { ResilienceExpenses } from './financial-profile-adapter.js';

type PaymentEvidence = 'unknown' | 'provisional' | 'confirmed';

export type FinancialResilience = {
  status: 'confirmed_vulnerability' | 'potential_vulnerability' | 'insufficient_evidence' | 'no_material_vulnerability';
  evidence: 'none' | 'partial' | 'complete';
  paymentEvidence: PaymentEvidence;
  upfrontPaymentEvidence: PaymentEvidence;
  incomeStability: NonNullable<FinancialInput['incomeStability']> | 'unknown';
  finding: 'thin_accessible_buffer' | 'thin_repayment_buffer' | null;
  /** Whole IDR accessible outside the protected reserve, using readiness's conservative rounding. */
  remainingAccessibleCash: number | null;
  protectedReserveDraw: number | null;
  monthlyEssentialObligations: number | null;
  essentialCashHeadroom: number | null;
  monthlyHeadroom: number | null;
  /** Lower bound while the current cash budget holds. The actual recovery allocation is unknown. */
  minimumRecoveryMonths: number | null;
};

type ResilienceOptions = {
  expenses?: ResilienceExpenses | null;
  estimatedPrice?: boolean;
};

function safeInteger(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : null;
}

/** Use readiness for transaction arithmetic and add a post-purchase check against known commitments. */
export function assessFinancialResilience(
  input: FinancialInput | null,
  purchase: PurchaseTerms,
  readiness: FinancialAssessment,
  { expenses, estimatedPrice }: ResilienceOptions = {},
): FinancialResilience {
  const invalidTerms = readiness.missingFields.includes('validInstallmentTerms');
  const knownPrice = purchase.price !== null && Number.isSafeInteger(purchase.price) && purchase.price > 0;
  const immediatePayment = !knownPrice || invalidTerms || purchase.method === 'unknown' ? null
    : purchase.method === 'cash' ? purchase.price : safeInteger(purchase.downPayment);
  const provisionalTerms = purchase.method === 'installment' && purchase.estimated;
  const upfrontPaymentEvidence = immediatePayment === null ? 'unknown'
    : provisionalTerms || (purchase.method === 'cash' && estimatedPrice) ? 'provisional' : 'confirmed';
  const remainingAccessibleCash = immediatePayment === null ? null : safeInteger(readiness.remainingCash);
  const protectedReserveDraw = remainingAccessibleCash !== null && input?.protectedReserve != null &&
    input.availableCash !== null
    ? Math.min(input.protectedReserve, input.availableCash, Math.max(0, -remainingAccessibleCash))
    : null;

  const monthlySurplus = safeInteger(readiness.monthlySurplus);
  const installmentPayment = purchase.method === 'cash' ? 0
    : knownPrice && !invalidTerms ? readiness.monthlyInstallment ?? null : null;
  const monthlyHeadroom = purchase.method === 'cash' && knownPrice ? monthlySurplus
    : installmentPayment !== null ? safeInteger(readiness.remainingMonthlySurplus) : null;
  const paymentEvidence = immediatePayment === null || installmentPayment === null
    ? 'unknown'
    : estimatedPrice || provisionalTerms ? 'provisional' : 'confirmed';

  const debt = safeInteger(input?.monthlyDebtPayments);
  const monthlyEssentialObligations = expenses?.essential != null && expenses.obligation !== null &&
    debt !== null && installmentPayment !== null
    ? safeInteger(expenses.essential + expenses.obligation + debt + installmentPayment)
    : null;
  const essentialCashHeadroom = remainingAccessibleCash !== null && monthlyEssentialObligations !== null
    ? safeInteger(remainingAccessibleCash - monthlyEssentialObligations)
    : null;

  const incomeStability = input?.incomeStability ?? 'unknown';
  // Leave classification unresolved when unclassified spending could change coverage.
  const unclassified = expenses?.unclassified;
  const classificationSufficient = unclassified === 0 ||
    (unclassified != null && essentialCashHeadroom !== null && essentialCashHeadroom >= unclassified);
  const evidence = !input ? 'none'
    : paymentEvidence === 'confirmed' && remainingAccessibleCash !== null &&
      monthlyHeadroom !== null && monthlyEssentialObligations !== null && classificationSufficient &&
      readiness.missingFields.length === 0
      ? 'complete' : 'partial';

  const knownBaselineRisk = readiness.reasonIds.some(reason =>
    reason === 'negative_monthly_surplus' || reason === 'protected_reserve_not_met');
  const upfrontRisk = remainingAccessibleCash !== null && remainingAccessibleCash < 0;
  const recurringRisk = purchase.method === 'installment' && monthlyHeadroom !== null && monthlyHeadroom < 0;

  // One month of recorded essential spending is a reference amount, not a forecast
  // of bills or a reserve target. Flag pressure if even the reported spare budget
  // for one month could not close the gap, or if there is no spare-budget evidence.
  const addsExposure = (immediatePayment !== null && immediatePayment > 0) ||
    (installmentPayment !== null && installmentPayment > 0);
  const belowCommitments = !knownBaselineRisk && !upfrontRisk && !recurringRisk && addsExposure &&
    essentialCashHeadroom !== null && essentialCashHeadroom < 0;
  const budgetCannotCover = belowCommitments && monthlyHeadroom !== null &&
    essentialCashHeadroom < -Math.max(0, monthlyHeadroom);
  const thinBuffer = belowCommitments && (budgetCannotCover || monthlyHeadroom === null || incomeStability !== 'steady');
  // Attribute the finding to the upfront payment if it would create pressure
  // even with the existing monthly obligations and spare budget.
  const cashOnlyHeadroom = thinBuffer && installmentPayment !== null ? essentialCashHeadroom + installmentPayment : null;
  const upfrontPressure = immediatePayment !== null && immediatePayment > 0 &&
    cashOnlyHeadroom !== null && cashOnlyHeadroom < 0 &&
    (monthlySurplus === null || incomeStability !== 'steady' || cashOnlyHeadroom < -Math.max(0, monthlySurplus));
  const finding = !thinBuffer ? null
    : upfrontPressure ? 'thin_accessible_buffer' : 'thin_repayment_buffer';

  const confirmed = knownBaselineRisk || (upfrontRisk && upfrontPaymentEvidence === 'confirmed') ||
    (recurringRisk && !provisionalTerms) ||
    (budgetCannotCover && paymentEvidence === 'confirmed');
  const status = confirmed ? 'confirmed_vulnerability'
    : upfrontRisk || recurringRisk || thinBuffer ? 'potential_vulnerability'
    : evidence === 'complete' ? 'no_material_vulnerability' : 'insufficient_evidence';

  let minimumRecoveryMonths: number | null = null;
  if (purchase.method === 'cash' && paymentEvidence === 'confirmed' && incomeStability === 'steady' &&
      remainingAccessibleCash !== null && remainingAccessibleCash >= 0 &&
      monthlySurplus !== null && monthlySurplus > 0) {
    const upperMonthlyCapacity = BigInt(monthlySurplus);
    minimumRecoveryMonths = Number((BigInt(purchase.price) + upperMonthlyCapacity - 1n) / upperMonthlyCapacity);
  }

  return {
    status, evidence, paymentEvidence, upfrontPaymentEvidence, incomeStability, finding, remainingAccessibleCash,
    protectedReserveDraw, monthlyEssentialObligations, essentialCashHeadroom, monthlyHeadroom, minimumRecoveryMonths,
  };
}
