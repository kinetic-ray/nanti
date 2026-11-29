import type {
  CombinedAssessment,
  CombinedOutcome,
} from './combined-assessment.js';

type Localized = readonly [id: string, en: string];

const productFitLimitation = [
  'Barang ini belum sepenuhnya sesuai dengan kebutuhanmu.',
  'This item falls short of what you’re looking for.',
] as const;

export const outcomeLabels: Record<CombinedOutcome, string> = {
  not_needed: 'Belum perlu beli',
  can_wait: 'Belinya bisa nanti',
  worth_considering: 'Bisa dipertimbangkan',
  unclear_need: 'Belum cukup informasi untuk memutuskan',
  worth_buying: 'Layak dibeli',
  should_wait: 'Sebaiknya tunggu dulu',
  do_not_buy_now: 'Sebaiknya jangan beli sekarang',
};

const englishOutcomeLabels: Record<CombinedOutcome, string> = {
  not_needed: 'No need to buy',
  can_wait: 'This can wait',
  worth_considering: 'Worth considering',
  unclear_need: 'More information would help',
  worth_buying: 'Worth buying',
  should_wait: 'Best to wait',
  do_not_buy_now: 'Best to hold off on buying',
};

const reasons: Record<string, Localized> = {
  free_equivalent_available: [
    'Ada pilihan tanpa biaya yang bisa memenuhi kebutuhanmu.',
    'You have a free option that meets your needs.',
  ],
  confirmed_safety_need: [
    'Ada risiko keselamatan yang perlu kamu tangani.',
    'There’s a safety risk worth addressing.',
  ],
  future_need: [
    'Kamu baru akan membutuhkan barang ini nanti.',
    'You’ll only need this item later.',
  ],
  repair_meets_need: [
    'Barang yang sekarang masih bisa memenuhi kebutuhanmu setelah diperbaiki.',
    'Your current item could still meet your needs after a repair.',
  ],
  multiple_equivalent_items: [
    'Kamu sudah punya beberapa barang dengan manfaat serupa.',
    'You already have several items that do much the same thing.',
  ],
  existing_item_still_adequate: [
    'Barang yang kamu punya masih cukup untuk kebutuhanmu.',
    'What you have still meets your needs.',
  ],
  promotion_without_clear_benefit: [
    'Diskonnya menarik, tapi manfaat barangnya belum jelas buat kamu.',
    'The discount caught your eye, and the item’s benefit to you is still unclear.',
  ],
  insufficient_evidence: [
    'Jawabanmu belum cukup untuk menentukan apakah barang ini perlu dibeli.',
    'There’s too little information to decide whether to buy this.',
  ],
  functional_and_personal_benefit: [
    'Barang ini bisa membantu aktivitasmu dan memberi manfaat yang kamu hargai.',
    'This could help with your activities and give you something you value.',
  ],
  strong_functional_benefit: [
    'Barang ini bisa membantu aktivitasmu.',
    'This item could help with your activities.',
  ],
  strong_personal_value: [
    'Barang ini punya manfaat yang kamu hargai.',
    'This item offers something you value.',
  ],
  impulse_without_clear_benefit: [
    'Manfaat barang ini buat kamu belum jelas.',
    'It’s still unclear what you’d get out of buying this item.',
  ],
  limited_purchase_benefit: [
    'Barang ini ada manfaatnya, tapi belinya masih bisa nanti.',
    'There’s some benefit, and the purchase can wait.',
  ],
  unclear_purchase_motivation: [
    'Belum jelas apa yang ingin kamu dapatkan dari barang ini.',
    'It’s still unclear what you want from this item.',
  ],
  product_fit_limitation: productFitLimitation,
  product_quality_or_fit_uncertain: [
    'Belum jelas apakah kualitas dan fungsi barang ini sesuai dengan kebutuhanmu.',
    'It’s still unclear whether the item’s quality and features meet your needs.',
  ],
  impulse_risk_present: [
    'Ada baiknya beri waktu sebelum memutuskan.',
    'It may help to give yourself time to decide.',
  ],
  unresolved_evidence_conflict: [
    'Beberapa jawabanmu masih perlu diperjelas sebelum kamu memutuskan.',
    'Some of your answers still need clarifying before you decide.',
  ],
  activity_disruption: [
    'Tanpa solusi, aktivitasmu terganggu.',
    'Without a solution, your activities are disrupted.',
  ],
  replacement_needed: [
    'Barang yang sekarang sudah kurang membantu.',
    'Your current item no longer does enough.',
  ],
  replacement_confirmed: [
    'Barang yang sekarang sudah tidak bisa dipakai sebagaimana mestinya.',
    'Your current item no longer works as it should.',
  ],
  recurring_problem: [
    'Masalah pada barangmu sering terulang.',
    'The problem with your current item keeps coming back.',
  ],
  functional_benefit: [
    'Barang ini bisa mempermudah aktivitasmu.',
    'This item could make an activity easier.',
  ],
  efficiency_gain: [
    'Barang ini bisa menghemat waktu atau tenaga.',
    'This item could save you time or effort.',
  ],
  safety_concern: [
    'Keamanan perlu kamu pertimbangkan.',
    'Safety is worth considering.',
  ],
  daily_discomfort: [
    'Kamu merasa tidak nyaman hampir setiap hari.',
    'You deal with discomfort almost every day.',
  ],
  recurring_discomfort: [
    'Rasa tidak nyaman ini sering muncul lagi.',
    'The discomfort keeps coming back.',
  ],
  daily_comfort: [
    'Barang ini bisa membuat aktivitasmu lebih nyaman setiap hari.',
    'This item could make your daily activities more comfortable.',
  ],
  emotional_value: [
    'Barang ini bisa membuatmu senang atau lebih nyaman.',
    'This item could bring you enjoyment or comfort.',
  ],
  confidence_value: [
    'Barang ini bisa membuatmu lebih percaya diri.',
    'This item could help you feel more confident.',
  ],
  personal_value: [
    'Barang ini memberi manfaat yang kamu hargai.',
    'This item offers a benefit you value.',
  ],
  hobby_value: [
    'Barang ini berkaitan dengan hobi yang kamu nikmati.',
    'This item is related to a hobby you enjoy.',
  ],
  active_hobby: [
    'Barang ini mendukung hobi yang masih sering kamu jalani.',
    'This item supports a hobby you do regularly.',
  ],
  collection_value: [
    'Barang ini punya tempat tersendiri dalam koleksimu.',
    'This item would add something to your collection.',
  ],
  distinct_experience: [
    'Barang ini memberi pengalaman yang berbeda.',
    'This item offers a different experience.',
  ],
  planned_reward: [
    'Kamu sudah merencanakan hadiah ini untuk diri sendiri.',
    'You’ve planned this treat for yourself.',
  ],
  meaningful_achievement: [
    'Hadiah ini berkaitan dengan pencapaian yang berarti buat kamu.',
    'This treat marks an achievement that matters to you.',
  ],
  meaningful_gift: [
    'Barang ini cocok sebagai hadiah untuk dia.',
    'This item would make a fitting gift for them.',
  ],
  recipient_benefit: [
    'Barang ini sesuai dengan kebutuhan orang yang akan menerimanya.',
    'This item meets a need for the person receiving it.',
  ],
  equivalent_free_alternative: [
    'Ada pilihan tanpa biaya dengan manfaat yang sama.',
    'There’s a free option with the same benefit.',
  ],
  repair_accepted: [
    'Kamu masih mau memakai barang yang sekarang setelah diperbaiki.',
    'You’re happy to keep using what you have after a repair.',
  ],
  negative_monthly_surplus: [
    'Pengeluaran dan kewajiban bulananmu melebihi pemasukan.',
    'Your monthly expenses and commitments exceed your income.',
  ],
  purchase_exceeds_safe_cash: [
    'Pembayaran ini melebihi uang yang bisa kamu pakai di luar dana cadangan.',
    'This payment exceeds the cash you can use without touching reserves.',
  ],
  installment_exceeds_monthly_surplus: [
    'Cicilan ini melebihi uang yang tersisa tiap bulan.',
    'The installment exceeds what you have left each month.',
  ],
  protected_reserve_not_met: [
    'Dana yang tersedia belum cukup untuk menjaga cadanganmu.',
    'Your available money falls short of the reserve you want to protect.',
  ],
  financial_information_incomplete: [
    'Data yang ada belum cukup untuk memastikan pembayaran ini sesuai anggaranmu.',
    'There’s too little information to tell whether this payment fits your budget.',
  ],
  no_remaining_financial_buffer: [
    'Hampir tidak ada uang tersisa setelah pembayaran ini.',
    'Very little money would be left after this payment.',
  ],
  income_not_steady: [
    'Sisakan lebih banyak uang karena pemasukanmu bisa berubah.',
    'Leave more room in your budget because your income can vary.',
  ],
  installment_consumes_surplus: [
    'Cicilan ini akan memakai sebagian besar uang yang tersisa tiap bulan.',
    'This installment would use most of what you have left each month.',
  ],
  purchase_consumes_cash_buffer: [
    'Pembayaran ini akan memakai sebagian besar uang yang bisa kamu pakai sekarang.',
    'This payment would use most of the cash you have available.',
  ],
  purchase_within_available_budget: [
    'Dari data yang ada, pembayaran ini sesuai anggaranmu.',
    'Based on the information provided, this payment fits your budget.',
  ],
};

const actions: Record<string, Localized> = {
  use_existing_alternative: [
    'Coba pakai pilihan yang sudah ada sebelum beli.',
    'Try the option you already have before buying.',
  ],
  prioritize_safe_product: [
    'Pilih barang yang bisa mengatasi risiko keselamatanmu.',
    'Choose an item that addresses the safety risk.',
  ],
  review_closer_to_need: [
    'Pertimbangkan lagi saat barangnya mulai dibutuhkan.',
    'Revisit this when you’re closer to needing it.',
  ],
  repair_existing_item: [
    'Cek biaya perbaikan dan apakah barangnya bisa dipakai lagi.',
    'Check what a repair would cost and whether it would get the item working again.',
  ],
  use_existing_items: [
    'Pakai dulu barang yang sudah kamu punya.',
    'Keep using what you already have for now.',
  ],
  review_incremental_benefit: [
    'Bandingkan apa yang barang baru tawarkan dengan barang yang kamu punya.',
    'Compare what the new item offers with what you already have.',
  ],
  reconsider_without_promotion: [
    'Coba pertimbangkan lagi kalau harganya tanpa diskon.',
    'Ask yourself whether you’d still want it at full price.',
  ],
  identify_expected_benefit: [
    'Tentukan dulu apa yang kamu harapkan dari barang ini.',
    'Start by deciding what you want this item to do for you.',
  ],
  review_purchase_readiness: [
    'Cek apakah cara bayarnya sesuai anggaranmu.',
    'Check whether your payment plan fits your budget.',
  ],
  reconsider_purchase_later: [
    'Beri waktu sebelum memutuskan untuk beli.',
    'Give yourself some time before deciding.',
  ],
  review_benefit_later: [
    'Simpan dulu, lalu lihat lagi manfaatnya saat kamu siap memutuskan.',
    'Save it for now and revisit what it offers when you’re ready.',
  ],
  find_suitable_safe_alternative: [
    'Cari pilihan lain yang bisa mengatasi risiko keselamatanmu.',
    'Look for another option that addresses the safety risk.',
  ],
  compare_more_suitable_products: [
    'Bandingkan dengan barang lain yang memenuhi kebutuhanmu.',
    'Compare other items that meet your needs.',
  ],
  verify_product_quality_and_fit: [
    'Cek kualitas dan fungsi barang sebelum beli.',
    'Check the item’s quality and features before buying.',
  ],
  review_product_choice_without_pressure: [
    'Beri waktu, lalu lihat lagi manfaat barangnya buat kamu.',
    'Give it some time, then consider what the item would do for you.',
  ],
  find_affordable_safe_alternative: [
    'Cari pilihan yang aman dan masih sesuai anggaranmu.',
    'Look for a safe option that fits your budget.',
  ],
  protect_financial_obligations: [
    'Dahulukan pengeluaran rutin, cicilan yang ada, dan dana darurat.',
    'Keep your regular expenses, existing installments, and emergency savings covered.',
  ],
  build_purchase_budget: [
    'Sisihkan uang dulu sebelum melanjutkan pembelian.',
    'Set some money aside before going ahead.',
  ],
  purchase_within_budget: [
    'Cek lagi apakah harga akhirnya masih sesuai anggaranmu.',
    'Check that the final price still fits your budget.',
  ],
};

export type DecisionExplanation = {
  title: string;
  primaryReason: string | null;
  reasons: readonly string[];
  financialReasons: readonly string[];
  action: string;
  financialNotice: string | null;
  resilienceNotice: string | null;
  opportunityCostNotice: string | null;
};

function explainOpportunityCost(
  finding: NonNullable<CombinedAssessment['opportunityCost']>['finding'],
  language: 'id' | 'en',
): string | null {
  if (!finding) return null;
  const copy = (id: string, en: string) => language === 'id' ? id : en;
  const goal = finding.goalName ? `“${finding.goalName}”` : null;
  if (finding.status === 'confirmed_tradeoff') {
    if (goal && finding.delayMonths !== null) {
      if (finding.delayMonths < 0.1) return copy(
        `Dengan pola menabung sekarang, mencapai ${goal} bisa butuh waktu kurang dari sebulan lebih lama.`,
        `At your current saving pace, reaching ${goal} could take less than a month longer.`,
      );
      const months = new Intl.NumberFormat(language === 'id' ? 'id-ID' : 'en-US', {
        maximumFractionDigits: 1,
      }).format(finding.delayMonths);
      return copy(
        `Dengan pola menabung sekarang, mencapai ${goal} bisa butuh sekitar ${months} bulan lebih lama.`,
        `At your current saving pace, reaching ${goal} could take about ${months} ${months === '1' ? 'month' : 'months'} longer.`,
      );
    }

    const destination = goal ?? copy('tujuan finansialmu', 'your financial goal');
    if (finding.kind === 'contributions') return copy(
      `Cicilan ini akan memakai sebagian uang yang kamu sisihkan tiap bulan untuk ${destination}.`,
      `These installments would use some of the money you set aside each month for ${destination}.`,
    );
    if (finding.kind === 'both') return copy(
      `Pembelian ini akan memakai sebagian tabungan dan alokasi bulananmu untuk ${destination}.`,
      `This purchase would use some of the savings and monthly contributions for ${destination}.`,
    );
    return copy(
      `Pembelian ini akan memakai sebagian tabungan untuk ${destination}.`,
      `This purchase would use some of the savings set aside for ${destination}.`,
    );
  }

  if (finding.kind === 'both') return copy(
    `Kalau kamu memakai tabungan untuk uang muka dan mengurangi tabungan bulanan untuk cicilan, kamu mungkin butuh waktu lebih lama untuk mencapai ${goal ?? 'tujuan finansialmu'}.`,
    `If you use savings for the down payment and redirect monthly savings to the installments, reaching ${goal ?? 'your financial goals'} could take longer.`,
  );
  if (finding.kind === 'contributions') return copy(
    `Kalau cicilan ini dibayar dari uang yang ingin kamu tabung tiap bulan, kamu mungkin butuh waktu lebih lama untuk mencapai ${goal ?? 'tujuan finansialmu'}.`,
    `If you use part of the money you plan to save each month for these installments, reaching ${goal ?? 'your financial goals'} could take longer.`,
  );
  return goal ? copy(
    `Kalau kamu memakai tabungan untuk ${goal}, kamu mungkin butuh waktu lebih lama untuk mencapai tujuan itu.`,
    `If you use savings set aside for ${goal}, reaching that goal could take longer.`,
  ) : copy(
    'Kalau kamu memakai tabungan yang sudah disisihkan, kamu mungkin butuh waktu lebih lama untuk mencapai tujuan finansialmu.',
    'If you use savings set aside for a financial goal, reaching it could take longer.',
  );
}

export function buildExplanation(
  assessment: CombinedAssessment,
  language: 'id' | 'en' = 'id',
): DecisionExplanation {
  const copy = (id: string, en: string) => language === 'id' ? id : en;
  const { behavioral, financial, resilience, outcome, mode, actionId } = assessment;
  const provisionalRisk = financial.estimated && financial.status === 'risky';
  const estimatedInstallmentRisk = provisionalRisk && financial.reasonIds.includes('installment_exceeds_monthly_surplus');
  const estimatedCashRisk = !financial.estimated && resilience?.upfrontPaymentEvidence === 'provisional' &&
    financial.reasonIds.includes('purchase_exceeds_safe_cash');
  const confirmedBaselineRisk = financial.reasonIds.some(id =>
    id === 'negative_monthly_surplus' || id === 'protected_reserve_not_met');
  const leadWithInstallmentEstimate = estimatedInstallmentRisk &&
    !(actionId === 'find_affordable_safe_alternative' && confirmedBaselineRisk);
  const provisionalReason = copy(
    'Perkiraan cicilannya melebihi uang yang tersisa tiap bulan.',
    'The estimated installment exceeds what you have left each month.',
  );
  const translate = (ids: readonly string[]) =>
    [...new Set(ids.flatMap(id => {
      if (estimatedInstallmentRisk && id === 'installment_exceeds_monthly_surplus') return [provisionalReason];
      if (estimatedCashRisk && id === 'purchase_exceeds_safe_cash') return [copy(
        'Dengan perkiraan harga ini, uang di luar dana cadangan bisa kurang untuk membayar.',
        'At the estimated price, you could be short of cash available outside your reserves.',
      )];
      const reason = reasons[id];
      return reason ? [copy(...reason)] : [];
    }))].slice(0, 3);

  const behavioralReasons = translate(behavioral.reasonIds);
  const repeatsReadiness = financial.status === 'risky' || (resilience?.finding === 'thin_accessible_buffer'
    ? financial.remainingCash === 0 || financial.reasonIds.includes('purchase_consumes_cash_buffer')
    : financial.remainingMonthlySurplus === 0 || financial.reasonIds.includes('installment_consumes_surplus'));
  const resilienceReason = !resilience?.finding || repeatsReadiness ||
    outcome === 'not_needed' || outcome === 'unclear_need' ? null
    : resilience.paymentEvidence === 'provisional' ? copy(
        'Dengan perkiraan ini, uang yang tersisa bisa terlalu sedikit untuk kebutuhan rutin dan pengeluaran mendadak.',
        'At this estimate, you could have little money left for essentials and unexpected expenses.',
      )
    : resilience.finding === 'thin_repayment_buffer' ? copy(
        'Cicilan baru ini bisa menyisakan sedikit ruang untuk kebutuhan rutin dan pengeluaran mendadak.',
        'This new installment could leave little room for essentials and unexpected expenses.',
      )
    : copy(
        'Setelah bayar, uang yang tersisa bisa terlalu sedikit untuk kebutuhan rutin dan pengeluaran mendadak.',
        'After paying, you could have little money left for essentials and unexpected expenses.',
      );
  const financialReasons = financial.estimated && financial.status === 'affordable'
    ? []
    : translate(financial.reasonIds.filter(id => !resilienceReason || id !== 'purchase_within_available_budget'));
  const fitLimitation = behavioral.reasonIds.includes('product_fit_limitation');
  const mismatch = fitLimitation && behavioral.evidence.some(item =>
    item.flagId === 'product_mismatch' && item.effectiveWeight > 0,
  );
  const replacement = behavioral.reasonIds.includes('replacement_confirmed');
  const financialLead = actionId === 'protect_financial_obligations' ||
    actionId === 'find_affordable_safe_alternative' || actionId === 'build_purchase_budget';
  const resilienceLeads = !fitLimitation && financialLead && resilience?.status === 'confirmed_vulnerability' &&
    resilienceReason !== null;
  const action = actions[actionId];
  const title = outcome === 'worth_considering' && fitLimitation
    ? mismatch
      ? copy('Barang ini belum sesuai kebutuhanmu', 'This item does not meet your needs')
      : copy('Bandingkan pilihan yang lebih sesuai', 'Compare options that fit better')
    : (language === 'id' ? outcomeLabels : englishOutcomeLabels)[outcome];

  const fitReason = replacement && mismatch
    ? copy(
        'Kamu perlu barang pengganti, tapi barang ini belum sesuai dengan kebutuhanmu.',
        'You need a replacement, but this item does not meet your needs.',
      )
    : copy(...productFitLimitation);
  const behavioralLead = behavioral.reasonIds[0] === 'strong_functional_benefit' && replacement
    ? copy(
        'Barang yang sekarang sudah tidak bisa dipakai sebagaimana mestinya. Menggantinya masuk akal.',
        'Your current item no longer works as it should, so replacing it makes sense.',
      )
    : behavioralReasons[0];

  return {
    title,
    primaryReason: fitLimitation ? fitReason
      : leadWithInstallmentEstimate ? provisionalReason
      : resilienceLeads ? resilienceReason
      : financialLead ? financialReasons[0] ?? behavioralReasons[0] ?? null
      : behavioralLead ?? financialReasons[0] ?? null,
    reasons: behavioralReasons,
    financialReasons,
    action: leadWithInstallmentEstimate
      ? copy(
          'Cek cicilan akhirnya di aplikasi penyedia sebelum memutuskan.',
          'Check the final installment in the provider’s app before deciding.',
        )
      : action ? copy(...action) : copy('Cek lagi manfaat barang ini dan cara bayarnya.', 'Review what this item offers and how you would pay.'),
    financialNotice: mode === 'basic'
      ? copy('Anggaranmu belum ikut diperhitungkan.', 'Your budget hasn’t been checked yet.')
      : mode === 'partial'
        ? copy('Pembayaran ini belum bisa dinilai sepenuhnya dari data yang ada.', 'There isn’t enough information for a full budget check.')
        : null,
    resilienceNotice: resilienceLeads ? null : resilienceReason,
    opportunityCostNotice: explainOpportunityCost(assessment.opportunityCost?.finding ?? null, language),
  };
}
