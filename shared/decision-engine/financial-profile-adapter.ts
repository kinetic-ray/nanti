import type { FinancialInput } from './financial-assessment.js';
import type { AdditionalSection, ExpenseClassification } from '../financial-profile.js';

type ProfileAmount = string | null;

export type FinancialProfileSource = {
  income: {
    items: readonly {
      monthlyNet: ProfileAmount;
    }[];
    stability: FinancialInput['incomeStability'];
    confirmed: boolean;
  } | null;

  expenses: {
    items: readonly {
      monthlyAmount: ProfileAmount;
      classification: string;
    }[];
    confirmed: boolean;
  } | null;

  debts: {
    status: 'unknown' | 'none' | 'listed';
    items: readonly {
      monthlyAmount: ProfileAmount;
      remainingMonths?: number | null;
      estimateDate?: string | null;
    }[];
  } | null;

  savings: {
    monthlyAmount: ProfileAmount;
  } | null;

  readiness: {
    availableCash: ProfileAmount;
    emergencyFund: ProfileAmount;
  } | null;

  additional?: Pick<AdditionalSection, 'goals'> | null;
};

export function parseRupiah(
  value: string | null | undefined,
): number | null {
  if (typeof value !== 'string') return null;
  if (!/^\d+$/.test(value)) return null;

  const amount = Number(value);

  return Number.isSafeInteger(amount) &&
    amount >= 0 &&
    amount <= 1_000_000_000_000
      ? amount
      : null;
}

export function priceMinorToRupiah(
  priceMinor: number | string | null,
  quantity = 1,
): number | null {
  if (priceMinor === null) return null;

  if (
    typeof priceMinor === 'string' &&
    !/^\d+$/.test(priceMinor)
  ) {
    return null;
  }

  const amount = Number(priceMinor);

  if (
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    !Number.isSafeInteger(quantity) ||
    quantity <= 0
  ) {
    return null;
  }

  const total = amount * quantity;

  if (!Number.isSafeInteger(total)) return null;

  return Math.ceil(total / 100);
}

function sumAmounts(
  values: readonly ProfileAmount[],
): number | null {
  let total = 0;

  for (const value of values) {
    const amount = parseRupiah(value);

    if (amount === null) return null;

    total += amount;

    if (!Number.isSafeInteger(total)) return null;
  }

  return total;
}

export type ResilienceExpenses = Readonly<Record<ExpenseClassification, number | null>>;

export function adaptResilienceExpenses(expenses: FinancialProfileSource['expenses']): ResilienceExpenses | null {
  if (!expenses?.confirmed) return null;

  const groups: Record<ExpenseClassification, ProfileAmount[]> = {
    essential: [], obligation: [], flexible: [], unclassified: [],
  };
  for (const { classification, monthlyAmount } of expenses.items) {
    const group = classification === 'essential' || classification === 'obligation' || classification === 'flexible'
      ? classification : 'unclassified';
    // Confirmed expense sections treat blank rows as unused categories.
    groups[group].push(monthlyAmount ?? '0');
  }
  return {
    essential: sumAmounts(groups.essential),
    obligation: sumAmounts(groups.obligation),
    flexible: sumAmounts(groups.flexible),
    unclassified: sumAmounts(groups.unclassified),
  };
}

export function adaptFinancialProfile(
  profile: FinancialProfileSource | null,
  options: {
    reserveIncludedInCash?: boolean;
    debtExcludedFromExpenses?: boolean;
  } = {},
): FinancialInput | null {
  if (!profile) return null;

  const hasData = Boolean(
    profile.income ||
    profile.expenses ||
    profile.debts ||
    profile.savings ||
    profile.readiness,
  );

  if (!hasData) return null;

  const monthlyIncome =
    profile.income?.confirmed
      ? sumAmounts(
          profile.income.items.map(item => item.monthlyNet),
        )
      : null;

  const monthlyExpenses =
    profile.expenses?.confirmed
      ? sumAmounts(
          profile.expenses.items.map(item => item.monthlyAmount ?? '0'),
        )
      : null;

  let monthlyDebtPayments: number | null = null;

  if (profile.debts?.status === 'none') {
    monthlyDebtPayments = 0;
  }

  if (
    profile.debts?.status === 'listed' &&
    options.debtExcludedFromExpenses === true &&
    profile.debts.items.length > 0
  ) {
    monthlyDebtPayments = sumAmounts(
      profile.debts.items.map(item => item.monthlyAmount),
    );
  }

  const emergencyFund = parseRupiah(
    profile.readiness?.emergencyFund,
  );

  const protectedReserve =
    options.reserveIncludedInCash === true
      ? emergencyFund
      : options.reserveIncludedInCash === false &&
        emergencyFund !== null
        ? 0
        : null;

  const existingDebts = monthlyDebtPayments !== null && profile.debts?.status === 'listed'
    ? profile.debts.items.flatMap(item => {
      const monthlyPayment = parseRupiah(item.monthlyAmount);
      return monthlyPayment === null || !item.remainingMonths || !item.estimateDate ? [] : [{
        monthlyPayment, remainingMonths: item.remainingMonths, estimateDate: item.estimateDate,
      }];
    })
    : [];

  return {
    monthlyIncome,
    monthlyExpenses,
    monthlyDebtPayments,
    ...(existingDebts.length > 0 && { existingDebts }),
    monthlySavings: parseRupiah(
      profile.savings?.monthlyAmount,
    ),
    availableCash: parseRupiah(
      profile.readiness?.availableCash,
    ),
    protectedReserve,
    incomeStability: profile.income?.stability ?? null,
  };
}
