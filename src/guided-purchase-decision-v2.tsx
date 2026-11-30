import './decision-v2.css';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRightLeft, CalendarDays, Check, CircleHelp, Clock,
  Gift, Heart, Layers, Shield, Tag, Wrench, Zap,
  AlertTriangle, CheckCircle, XCircle, Package,
  Wallet, Sparkles, Users, Target, Star,
  TrendingUp, RefreshCw, MinusCircle, Frown,
  Search, ShieldCheck, ShieldAlert, Hourglass,
  type LucideIcon,
} from 'lucide-react';
import type { Item, Wishlist } from '../shared/wishlist.js';
import {
  type DecisionAnswer,
  priceMinorToRupiah,
  type MotivationId,
  type FinancialProfileSource,
  type PurchaseTerms,
} from '../shared/decision-engine/index.js';
import { decisionQuestionCopy, purchaseReasons, reasonDetails } from './decision-question-copy.js';
import { PersonalizedAlternatives } from './personalized-alternatives.js';
import { useDecisionEngine } from './use-decision-engine.js';
import { useLocale } from './locale.js';
import { api, financialProfileFreshness, financialProfilePath, onFinancialProfileChange,
  privateReadValidUntil } from './api.js';
import { ProductMedia } from './visual.js';
import { CreditProjectionPanel } from './credit-projection.js';
import { CreditFinancingFields, financingSelection, initialFinancing } from './credit-financing.js';
import { estimateCredit, parseMonthlyRate, transactionPrice } from '../shared/decision-engine/credit-estimation.js';

const motivationIcons = {
  replacement: ArrowRightLeft,
  functional: Zap,
  comfort_safety: Shield,
  personal_satisfaction: Heart,
  hobby_collection: Layers,
  gift: Gift,
  external_influence: Tag,
  unclear: CircleHelp,
} satisfies Record<MotivationId, LucideIcon>;

function questionOption(id: string, label: string, Icon: LucideIcon, selected: boolean, select: () => void) {
  return (
    <button key={id} type="button" className="decision-v2-option" aria-pressed={selected} onClick={select}>
      <span className="decision-v2-icon"><Icon aria-hidden="true" /></span>
      <span className="decision-v2-option-copy">{label}</span>
      <Check className="decision-v2-selected" aria-hidden="true" />
    </button>
  );
}

const answerIcons: Partial<Record<string, LucideIcon>> = {
  none: MinusCircle,
  insufficient: AlertTriangle,
  adequate: CheckCircle,
  multiple: Layers,
  broken: Wrench,
  problematic: AlertTriangle,
  uncomfortable: Frown,
  unsafe: ShieldAlert,
  good: CheckCircle,
  disruption: AlertTriangle,
  functional: Zap,
  comfort: Heart,
  personal: Heart,
  unknown: CircleHelp,
  daily: CalendarDays,
  weekly: CalendarDays,
  monthly: CalendarDays,
  rarely: Clock,
  efficiency: TrendingUp,
  experience: Sparkles,
  appearance: Star,
  similar: ArrowRightLeft,
  today: Clock,
  recent: CalendarDays,
  months: CalendarDays,
  long_term: Hourglass,
  yes: CheckCircle,
  no: XCircle,
  wait: Clock,
  independent: Target,
  introduced: Users,
  trend: TrendingUp,
  fomo: Users,
  later: Clock,
  free_equivalent: Wallet,
  cheaper: Wallet,
  accepted: Wrench,
  unwilling: ArrowRightLeft,
  now: Zap,
  soon: Clock,
  future: CalendarDays,
  flexible: CalendarDays,
  serious: AlertTriangle,
  discomfort: Frown,
  minor: MinusCircle,
  exact: Target,
  essential: CheckCircle,
  excessive: Layers,
  partial: AlertTriangle,
  mismatch: XCircle,
  verified: ShieldCheck,
  familiar: CheckCircle,
  concern: AlertTriangle,
  active: Zap,
  collection: Layers,
  returning: RefreshCw,
  new: Sparkles,
  distinct: Sparkles,
  confidence: ShieldCheck,
  emotional: Heart,
  reward: Gift,
  achievement: Star,
  effort: TrendingUp,
  enjoyment: Heart,
  planned: CalendarDays,
  wanted: Heart,
  spontaneous: Zap,
  recipient_need: Gift,
  meaningful: Heart,
  preference: Star,
  safety: ShieldCheck,
  both: Shield,
  experienced: ShieldAlert,
  potential: AlertTriangle,
  preventive: ShieldCheck,
  promotion: Tag,
  social: Users,
  scarcity: Package,
  benefit: Zap,
};

const scoreLabels = {
  need: ['Kebutuhan', 'Need'],
  personal_value: ['Nilai pribadi', 'Personal value'],
  urgency: ['Urgensi', 'Urgency'],
  impulse: ['Risiko impulsif', 'Impulse risk'],
  product_fit: ['Kesesuaian produk', 'Product fit'],
  evidence: ['Kelengkapan informasi', 'Completeness of information'],
} as const;

export function GuidedPurchaseDecisionV2({
  list,
  item,
  close,
}: {
  list: Wishlist;
  item: Item;
  close: () => void;
}) {
  const { money, language } = useLocale();
  const copy = (id: string, en: string) => language === 'id' ? id : en;

  const numberFormat = new Intl.NumberFormat(
    language === 'id' ? 'id-ID' : 'en-US',
  );

  const formatAmount = (value: string) =>
    value === '' ? '' : numberFormat.format(Number(value));

  const [profile, setProfile] =
    useState<FinancialProfileSource | null>(null);

  const [loadingProfile, setLoading] = useState(true);
  const [profileError, setProfileError] = useState(false);
  const [reason, setReason] = useState<(typeof purchaseReasons)[number]>();
  const [previousAnswer, setPreviousAnswer] = useState<DecisionAnswer>();
  const [method, setMethod] =
    useState<'cash' | 'installment' | 'unknown'>('unknown');

  const [estimate, setEstimate] = useState('');
  const [financing, setFinancing] = useState(initialFinancing);
  const [refresh, setRefresh] = useState(0);
  const [profileRead, setProfileRead] = useState({ refresh: -1, validUntil: 0 });
  const heading = useRef<HTMLHeadingElement>(null);
  const openedProfileEditor = useRef(false);

  const isIDR = list.currency === 'IDR';
  const profileExpired = profileRead.refresh === refresh && profileRead.validUntil > 0 &&
    profileRead.validUntil <= Date.now();
  const loading = isIDR && (loadingProfile || profileRead.refresh !== refresh || profileExpired);
  const totalMinor = item.priceMinor === null
    ? null
    : BigInt(item.priceMinor) * BigInt(item.quantity);

  const fixedPrice = isIDR
    ? priceMinorToRupiah(item.priceMinor, item.quantity)
    : null;

  function amount(value: string): number | null {
    if (!/^\d+$/.test(value)) return null;
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : null;
  }

  const price = fixedPrice ?? amount(estimate);
  const roundedCashPrice =
    method === 'cash' && totalMinor !== null && totalMinor % 100n !== 0n;
  const cashPriceMinor = fixedPrice !== null ? totalMinor : price === null ? null : BigInt(price) * 100n;
  const { account, manual } = financingSelection(financing);
  const months = amount(financing.months);
  const downPayment = amount(financing.downPayment);
  const discount = BigInt(financing.discount || '0') * 100n;
  const adjustedPrice = cashPriceMinor === null ? undefined
    : transactionPrice(cashPriceMinor, discount, financing.discountConfirmed) ?? 0n;
  const quote = method === 'installment' && account && !manual && adjustedPrice && months && downPayment !== null
    ? estimateCredit({
      account, priceMinor: adjustedPrice, months, downPaymentMinor: BigInt(downPayment) * 100n,
      zeroInterest: financing.zeroInterest, customRateBps: parseMonthlyRate(financing.rate),
      confirmedFeeBps: amount(financing.feeRate),
      feeOverrideMinor: financing.fee === '' ? null : BigInt(financing.fee) * 100n,
    }) : null;
  const estimateResult = quote && 'lower' in quote ? quote : null;
  const repayment = estimateResult?.upper ?? estimateResult?.lower;
  const estimatedMonthly = repayment ? Number((repayment.monthlyMinor + 99n) / 100n) : null;
  const monthlyPayment = manual ? amount(financing.actual)
    : Number.isSafeInteger(estimatedMonthly) ? estimatedMonthly : null;

  const purchase: PurchaseTerms =
    !isIDR || price === null || method === 'unknown'
      ? { method: 'unknown', price }
      : method === 'cash'
        ? { method: 'cash', price }
        : {
            method: 'installment',
            price,
            downPayment,
            monthlyPayment,
            months,
            transactionPriceMinor: adjustedPrice,
            repaymentMinor: repayment?.repaymentMinor,
            estimated: !manual,
          };

  const engine = useDecisionEngine({
    profile: isIDR && !loading ? profile : null,
    purchase,
    language,
    estimatedPrice: fixedPrice === null,
    cashPriceMinor,
    credit: isIDR && method === 'installment' ? {
      currency: list.currency,
      cashPriceMinor,
      transactionPriceMinor: adjustedPrice,
      repaymentMinor: repayment?.repaymentMinor,
      downPayment,
      monthlyPayment,
      months,
      asOf: new Date().toLocaleDateString('sv-SE'),
    } : undefined,
    lowerRepaymentMinor: estimateResult?.upper ? estimateResult.lower.repaymentMinor : undefined,
  });

  const { next, assessment, explanation, creditProjection, lowerCreditProjection } = engine;
  const invalidFinancing = creditProjection?.missingPurchase.includes('validInstallmentTerms') ?? false;
  const financingMessage = adjustedPrice === 0n && financing.discountConfirmed && discount > 0n
    ? copy('Potongan harus lebih kecil dari harga barang.', 'The discount must be lower than the item price.')
    : quote?.kind === 'invalid_down_payment' || (adjustedPrice && downPayment !== null && BigInt(downPayment) * 100n >= adjustedPrice)
      ? copy('Uang muka harus lebih kecil dari harga setelah potongan.', 'The down payment must be lower than the transaction price.')
      : invalidFinancing
        ? copy('Uang muka dan total cicilan belum cukup untuk membayar barang ini. Cek jumlah cicilan atau potongan di penawaranmu.',
          'The installments do not cover the item price. Check the installment amount or enter a promotional discount.')
        : quote?.kind === 'below_minimum'
          ? copy(`Untuk lama cicilan ini, harga belinya minimal ${money(quote.minimumMinor.toString(), list.currency)}.`,
            `The minimum transaction for this term is ${money(quote.minimumMinor.toString(), list.currency)}.`)
          : quote?.kind === 'unsupported'
            ? copy('Perkiraan untuk pilihan ini belum tersedia. Isi cicilan dari penawaranmu.', 'We don’t have an estimate for this option. Enter the installment from your offer.')
            : quote?.kind === 'manual_required'
              ? copy('Isi cicilan dari penawaran, atau masukkan bunga perkiraan di bagian Promo dan biaya.',
                'Enter the installment from your offer or enter an interest rate under Promotions and fees.')
              : null;

  const missingLabels: Record<string, [string, string]> = {
    monthlyIncome: ['Penghasilan bulanan', 'Monthly income'],
    monthlyExpenses: ['Pengeluaran bulanan', 'Monthly expenses'],
    monthlyDebtPayments: ['Cicilan dan utang yang masih dibayar', 'Debt payments'],
    monthlySavings: ['Target tabungan', 'Monthly savings'],
    availableCash: ['Uang tersedia sekarang', 'Available cash'],
    protectedReserve: ['Dana darurat yang disisihkan', 'Emergency reserve'],
    incomeStability: ['Keteraturan penghasilan', 'Income stability'],
    purchasePrice: ['Harga pembelian', 'Purchase price'],
    paymentMethod: ['Rencana pembayaran', 'Payment method'],
    downPayment: ['Uang muka (isi 0 jika tanpa DP)', 'Down payment (enter 0 if none)'],
    monthlyPayment: ['Nominal cicilan per bulan', 'Monthly installment'],
    installmentMonths: ['Lama cicilan', 'Installment duration'],
    validInstallmentTerms: ['Nominal dan lama cicilan yang sesuai', 'Valid installment terms'],
  };

  const purchaseFields = new Set([
    'purchasePrice',
    'paymentMethod',
    'downPayment',
    'monthlyPayment',
    'installmentMonths',
    'validInstallmentTerms',
  ]);

  const missingFields = engine.financial?.missingFields ?? [];

  const missingProfile = (engine.hasFinancialProfile ? missingFields : Object.keys(missingLabels))
    .filter(field => !purchaseFields.has(field));


  const missingLabel = (field: string) =>
    missingLabels[field]?.[language === 'id' ? 0 : 1] ?? field;

  useEffect(() => {
    if (!isIDR) return;
    const controller = new AbortController();

    setLoading(true);
    setProfileError(false);

    void api<FinancialProfileSource>(
      financialProfilePath,
      { signal: controller.signal, reuse: refresh > 0 ? 'refresh' : 'fresh' },
    )
      .then(value => {
        if (controller.signal.aborted) return;
        setProfile(value);
        setProfileRead({
          refresh,
          validUntil: privateReadValidUntil(financialProfilePath) || Date.now() + financialProfileFreshness,
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setProfile(null);
          setProfileRead({ refresh, validUntil: 0 });
          setProfileError(true);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [refresh, isIDR]);

  useEffect(() => {
    if (next.status === 'complete' && profileExpired) setRefresh(value => value + 1);
  }, [next.status, profileExpired]);

  const detail = reason && (reason.id === 'upgrade' || reason.id === 'interest')
    ? reasonDetails[reason.id]
    : undefined;
  const question = next.status === 'question' ? next.question : null;
  const localizedQuestion = question && decisionQuestionCopy[question.id];
  const step = next.status === 'motivation_required'
    ? (detail ? 2 : 1)
    : engine.answeredCount + 1 + Number(Boolean(detail));

  useEffect(() => {
    heading.current?.focus();
  }, [step, next.status]);

  useEffect(() => {
    if (!isIDR) return;
    const unsubscribe = onFinancialProfileChange(() => {
      openedProfileEditor.current = false;
      setRefresh(value => value + 1);
    });
    const refreshAfterEdit = () => {
      if (document.visibilityState !== 'visible') return;
      const expired = next.status === 'complete' && profileRead.refresh === refresh &&
        profileRead.validUntil > 0 && profileRead.validUntil <= Date.now();
      if (!openedProfileEditor.current && !expired) return;
      openedProfileEditor.current = false;
      setRefresh(value => value + 1);
    };
    window.addEventListener('focus', refreshAfterEdit);
    document.addEventListener('visibilitychange', refreshAfterEdit);
    return () => {
      unsubscribe();
      window.removeEventListener('focus', refreshAfterEdit);
      document.removeEventListener('visibilitychange', refreshAfterEdit);
    };
  }, [isIDR, next.status, profileRead, refresh]);

  function restart() {
    engine.restart();
    setReason(undefined);
    setPreviousAnswer(undefined);
    setMethod('unknown');
    setEstimate('');
    setFinancing(initialFinancing);
  }

  function backToQuestion() {
    const lastAnswer = engine.session.answers.at(-1);
    if (lastAnswer) {
      setPreviousAnswer(lastAnswer);
      engine.back();
    } else if (detail && engine.session.motivation) {
      setPreviousAnswer({ questionId: 'reason_detail', optionId: engine.session.motivation.primary });
      engine.back();
    } else if (reason) {
      setPreviousAnswer({ questionId: 'reason', optionId: reason.id });
      setReason(undefined);
      if (engine.session.motivation) engine.back();
    }
  }

  function returnToProduct() {
    const dialogTitle = heading.current?.closest('dialog')?.querySelector('h2');
    close();
    requestAnimationFrame(() => dialogTitle?.focus());
  }

  return (
    <div className="guided-decision decision-v2">
      <div className="decision-v2-product">
        <ProductMedia item={item} listId={list.id} />
        <div className="decision-v2-product-copy">
          <strong>{item.name}</strong>
          <span>
            {totalMinor === null
              ? copy('Harga belum tersedia', 'Price unavailable')
              : money(totalMinor.toString(), list.currency)}
          </span>
        </div>
      </div>

      {next.status !== 'complete' && (
        <section className="decision-v2-section">
          <p className="decision-v2-step">{copy('Pertanyaan', 'Question')} {step}</p>
          <h3 ref={heading} tabIndex={-1}>
            {question
              ? (localizedQuestion ? copy(...localizedQuestion.prompt) : question.prompt)
              : detail
                ? copy(detail.prompt[0], detail.prompt[1])
                : copy('Kenapa kamu mau beli barang ini?', 'Why do you want to buy this?')}
          </h3>
          <div className="decision-v2-options decision-v2-motivations">
            {question
              ? question.options.map(option => {
                  const label = localizedQuestion?.options[option.id];
                  const AnswerIcon = answerIcons[option.id] ?? CircleHelp;
                  return questionOption(option.id, label ? copy(...label) : option.label, AnswerIcon,
                    previousAnswer?.questionId === question.id && previousAnswer.optionId === option.id,
                    () => {
                      setPreviousAnswer(undefined);
                      engine.answer(question.id, option.id);
                    });
                })
              : detail
                ? detail.options.map(([motivation, label]) =>
                    questionOption(motivation, copy(label[0], label[1]), motivationIcons[motivation],
                      previousAnswer?.questionId === 'reason_detail' && previousAnswer.optionId === motivation,
                      () => {
                        setPreviousAnswer(undefined);
                        engine.selectMotivation({ primary: motivation });
                      }))
                : purchaseReasons.map(option => questionOption(option.id, copy(option.label[0], option.label[1]),
                    option.motivation ? motivationIcons[option.motivation] : option.id === 'upgrade' ? TrendingUp : Sparkles,
                    previousAnswer?.questionId === 'reason' && previousAnswer.optionId === option.id,
                    () => {
                      setReason(option);
                      setPreviousAnswer(undefined);
                      if (option.motivation) engine.selectMotivation({ primary: option.motivation });
                    }))}
          </div>

          <button type="button" className="decision-v2-back" onClick={step === 1 ? returnToProduct : backToQuestion}>
            <ArrowLeft aria-hidden="true" />
            {step === 1 ? copy('Kembali ke produk', 'Back to product') : copy('Kembali', 'Back')}
          </button>
        </section>
      )}

      {assessment && explanation && (
        <section className="decision-v2-section decision-v2-assessment">
          <section className="decision-v2-group decision-v2-recommendation">
            <h3 ref={heading} tabIndex={-1}>{explanation.title}</h3>
            {explanation.primaryReason && <p>{explanation.primaryReason}</p>}
            {explanation.resilienceNotice && <p>{explanation.resilienceNotice}</p>}
            {explanation.opportunityCostNotice && <p>{explanation.opportunityCostNotice}</p>}
            <h4>{copy('Langkah berikutnya', 'What you can do next')}</h4>
            <p>{explanation.action}</p>

            {engine.financial && !loading && !profileError && (() => {
              const f = engine.financial;

              const rp = (value: number) =>
                money(
                  (BigInt(value) * 100n).toString(),
                  list.currency,
                );

              const l = (id: string, en: string) =>
                language === 'id' ? id : en;

              const insights: string[] = [];

              if (f.monthlySurplus !== null && f.monthlySurplus < 0) {
                insights.push(l(
                  `Pengeluaran dan uang yang kamu sisihkan tiap bulan melebihi penghasilan sebesar ${rp(Math.abs(f.monthlySurplus))}.`,
                  `Your monthly expenses and allocations exceed your income by ${rp(Math.abs(f.monthlySurplus))}.`,
                ));
              }

              if (f.remainingCash !== null && f.remainingCash < 0) {
                const shortfall = rp(Math.abs(f.remainingCash));
                insights.push(method !== 'cash'
                  ? l(`Uang yang bisa kamu pakai untuk uang muka masih kurang ${shortfall}.`,
                    `You’re ${shortfall} short of what you need for the down payment.`)
                  : assessment.resilience?.upfrontPaymentEvidence === 'provisional' ? l(
                    `Dengan perkiraan harga ini, uang tunai bisa kurang ${shortfall}.`,
                    `At this estimated price, you could be ${shortfall} short in cash.`,
                  ) : l(`Uang yang bisa kamu pakai untuk bayar tunai masih kurang ${shortfall}.`,
                    `You’re ${shortfall} short of what you need to pay in cash.`));
              }

              if (
                method === 'installment' &&
                f.remainingMonthlySurplus !== null &&
                f.remainingMonthlySurplus < 0
              ) {
                const shortfall = rp(Math.abs(f.remainingMonthlySurplus));
                insights.push(f.estimated
                  ? l(`Dengan perkiraan ini, uangmu bisa kurang ${shortfall} tiap bulan.`,
                    `At this estimate, you could be ${shortfall} short each month.`)
                  : l(`Cicilan ini membuat anggaran bulananmu kurang ${shortfall}.`,
                    `This installment creates a monthly budget shortfall of ${shortfall}.`));
              }

              if (
                !f.estimated && f.status === 'affordable' &&
                !assessment.resilience?.finding &&
                f.remainingCash !== null &&
                f.remainingCash > 0
              ) {
                insights.push(l(
                  'Berdasarkan profilmu, pembayaran ini masih menyisakan dana tersedia.',
                  'Based on your profile, this payment leaves some funds available.',
                ));
              }

              return insights.length > 0 ? (
                <ul className="decision-reasons">
                  {insights.map(insight => (
                    <li key={insight}>{insight}</li>
                  ))}
                </ul>
              ) : null;
            })()}
          </section>

          {!loading && next.status === 'complete' && <PersonalizedAlternatives
            key={JSON.stringify([list.id,item.id,item.priceMinor,item.quantity,item.url,item.productPreferences,language,
              refresh,method,estimate,financing,engine.session])}
            listId={list.id} itemId={item.id} session={engine.session} method={method} />}

          {loading ? (
            <p role="status" className="hint">
              {copy('Memuat data keuanganmu…', 'Loading your budget details…')}
            </p>
          ) : profileError ? (
            <div className="decision-v2-group">
              <p role="alert">
                {copy('Data keuanganmu belum bisa dimuat. Kamu masih bisa melihat hasil dari jawabanmu.', 'We couldn’t load your budget details. You can still see what your answers suggest.')}
              </p>
              <button
                type="button"
                onClick={() => setRefresh(value => value + 1)}
              >
                {copy('Coba lagi', 'Try again')}
              </button>
            </div>
          ) : null}

          {isIDR && (
            <section className="decision-v2-group decision-v2-payment">
              <h4>{copy('Cek cara bayar', 'Check your payment plan')}</h4>
              <p className="hint">{copy(
                'Setelah melihat alasan belinya, sekarang cek apakah cara bayarnya sesuai anggaranmu.',
                'Now that you’ve looked at why you want it, check whether the payment fits your budget.',
              )}</p>
              <div className="decision-v2-payment-fields" data-installment={method === 'installment'}>

              {fixedPrice === null && (
                <label className="decision-v2-field">
                  {copy('Perkiraan harga (Rp)', 'Estimated price (Rp)')}
                  <input
                    inputMode="numeric"
                    value={formatAmount(estimate)}
                    onChange={event =>
                      setEstimate(
                        event.target.value.replace(/\D/g, '').slice(0, 12),
                      )
                    }
                  />
                </label>
              )}

              <label className="decision-v2-field">
                {copy('Cara bayar', 'Payment method')}
                <select
                  value={method}
                  onChange={event =>
                    setMethod(
                      event.target.value as typeof method,
                    )
                  }
                >
                  <option value="unknown">
                    {copy('Belum tahu', 'Undecided')}
                  </option>
                  <option value="cash">{copy('Tunai', 'Cash')}</option>
                  <option value="installment">{copy('Cicilan', 'Installments')}</option>
                </select>
              </label>

              {method === 'installment' && (
                <CreditFinancingFields draft={financing} setDraft={setFinancing}
                  message={financingMessage} invalid={invalidFinancing} formatAmount={formatAmount} />
              )}
              </div>

              {creditProjection?.monthlyPayment != null && creditProjection.months !== null && creditProjection.downPayment !== null && (
                <CreditProjectionPanel projection={creditProjection} lowerProjection={lowerCreditProjection}
                  estimatedPrice={fixedPrice === null} estimate={estimateResult}
                  assumedFlat={account?.method === 'assumed_flat' || account?.method === 'custom_flat'} />
              )}

              {roundedCashPrice && fixedPrice !== null && (
                <p className="hint">
                  {copy('Perhitungan tunai membulatkan harga ke atas ke Rupiah penuh.', 'The cash calculation rounds the price up to the nearest whole rupiah.')}
                </p>
              )}

              {method === 'cash' && engine.hasFinancialProfile && engine.financial && (
                <dl className="decision-v2-financial-impact decision-v2-cash-metrics" aria-live="polite">
                  {[
                    {
                      label: language === 'id'
                        ? 'Uang tersisa tiap bulan sebelum beli'
                        : 'Monthly disposable income',
                      value: engine.financial.monthlySurplus,
                    },
                    {
                      label: fixedPrice === null || roundedCashPrice
                        ? copy('Perkiraan total pembayaran', 'Estimated total payment')
                        : copy('Total pembayaran', 'Total payment'),
                      value: engine.financial.totalPurchaseCost,
                    },
                    {
                      label: language === 'id'
                        ? 'Sisa uang tunai setelah bayar'
                        : 'Remaining available cash',
                      value: engine.financial.remainingCash,
                    },
                  ].filter(metric => metric.value !== null)
                    .map(metric => (
                      <div
                        className="decision-v2-financial-metric"
                        key={metric.label}
                      >
                        <dt>{metric.label}</dt>
                        <dd
                          data-negative={metric.value! < 0}
                        >
                          {money(
                            (BigInt(metric.value!) * 100n).toString(),
                            list.currency,
                          )}
                        </dd>
                      </div>
                    ))}
                </dl>
              )}
            </section>
          )}

          {!loading && !profileError && isIDR && (
            <section className="decision-v2-profile-status">
              {missingProfile.length === 0 ? (
                <>
                  <h4 className="decision-v2-profile-complete">
                    <ShieldCheck size={19} aria-hidden="true" />
                    {copy('Data keuanganmu lengkap', 'Financial Profile Complete')}
                  </h4>
                </>
              ) : (
                <>
                  <h4 className="decision-v2-profile-incomplete">
                    {copy('Data keuanganmu belum lengkap', 'Your budget details are incomplete')}
                  </h4>
                  <p className="hint">{copy(
                    'Kamu tetap bisa melihat alasan belinya. Lengkapi data untuk mengecek apakah pembelian ini sesuai anggaranmu.',
                    'You can still review why you want the item. Add the missing details to check whether it fits your budget.',
                  )}</p>
                  <a href="/account?section=financial-profile" target="_blank" rel="noopener noreferrer"
                    onClick={() => { openedProfileEditor.current = true; }}>
                    {copy('Lengkapi profil keuangan', 'Update profile')}
                  </a>
                </>
              )}
              <button className="decision-v2-text-action" type="button" onClick={() => setRefresh(value => value + 1)}>
                {copy('Perbarui data', 'Refresh data')}
              </button>
            </section>
          )}

          {!isIDR && (
            <p className="hint">
              {language === 'id'
                ? 'Penilaian finansial saat ini tersedia untuk pembelian dalam Rupiah.'
                : 'Financial assessment is currently available for purchases in Indonesian rupiah.'}
            </p>
          )}

          <details className="decision-v2-details">
            <summary>{copy('Lihat rincian', 'Assessment details')}</summary>

            {explanation.financialNotice && <p className="hint">{explanation.financialNotice}</p>}
            {!loading && !profileError && isIDR && missingProfile.length > 0 && <p className="hint">
              {copy('Data profil yang belum tersedia', 'Missing profile information')}{' '}
              <span>{missingProfile.map(missingLabel).join(', ')}</span>
            </p>}
            <ul className="decision-reasons">
              {[...new Set([...explanation.reasons, ...explanation.financialReasons])]
                .filter(reason => reason !== explanation.primaryReason)
                .map(reason => <li key={reason}>{reason}</li>)}
            </ul>
            {estimateResult?.upper && <p className="hint">
              {copy('Cek anggaran memakai angka cicilan tertinggi dalam perkiraan ini.', 'The budget check uses the highest installment in this estimate.')}
            </p>}

            {Object.entries(assessment.behavioral.scores)
              .map(([key, score]) => (
                <div className="decision-v2-score" key={key}>
                  <span>
                    {scoreLabels[key as keyof typeof scoreLabels][language === 'id' ? 0 : 1]}
                  </span>
                  <strong>
                    {score === null
                      ? copy('Belum dinilai', 'Not assessed')
                      : `${score.toLocaleString(language === 'id' ? 'id-ID' : 'en-US', {
                        minimumFractionDigits: 1, maximumFractionDigits: 1,
                      })} / 5`}
                  </strong>
                  {score !== null && (
                    <progress aria-hidden="true" value={score} max={5} />
                  )}
                </div>
              ))}
          </details>

          <div className="decision-v2-actions">
            <button type="button" className="decision-v2-primary" onClick={returnToProduct}>
              {copy('Selesai', 'Done')}
            </button>
            <button type="button" onClick={backToQuestion}>
              {copy('Kembali ke pertanyaan', 'Back to questions')}
            </button>
            <button type="button" className="decision-v2-text-action" onClick={restart}>
              {copy('Ulangi pertimbangan', 'Start over')}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
