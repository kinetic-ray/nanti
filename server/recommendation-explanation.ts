import type {
  ConsumerAlternative,
  ConsumerAlternatives,
  ConsumerAlternativeOutcome,
} from '../shared/consumer-alternatives.js';
import type { Currency } from '../shared/wishlist.js';
import type { PersonalizedRankingResult } from './personalized-ranking.js';
import { safeHttpsUrl } from './recommendation-matching.js';

const messages = {
  unavailable: [
    'Penilaian alternatif belum tersedia untuk pilihan ini.',
    'Alternative assessment is unavailable for this choice.',
  ],
  no_eligible_alternatives: [
    'Belum ada pilihan lain yang bisa dibandingkan.',
    'There are no eligible alternatives to compare yet.',
  ],
  no_financially_appropriate_alternatives: [
    'Belum ada alternatif yang sesuai dengan anggaranmu saat ini.',
    'No alternative fits your assessed budget right now.',
  ],
  insufficient_financial_evidence: [
    'Informasinya belum cukup untuk memastikan alternatif ini sesuai anggaranmu.',
    'There isn’t enough information to tell whether an alternative fits your budget.',
  ],
  insufficient_product_evidence: [
    'Informasi produknya belum cukup untuk menyarankan pengganti.',
    'There isn’t enough product information to suggest a replacement.',
  ],
  no_material_improvement: [
    'Belum ada alternatif dengan kelebihan yang jelas untuk kebutuhanmu.',
    'No alternative offers a clear improvement for your needs.',
  ],
  inappropriate_context: [
    'Untuk saat ini, ikuti hasil pertimbangan belimu di atas.',
    'For now, use the purchase guidance above.',
  ],
} as const;
const reasons = {
  requirement_improvement: [
    'Memenuhi syarat yang belum terpenuhi oleh pilihan awalmu.',
    'Meets a requirement your original choice misses.',
  ],
  primary_improvement: ['Lebih sesuai dengan prioritas utamamu.', 'Better matches your top preference.'],
  secondary_improvement: [
    'Lebih sesuai dengan salah satu preferensimu.',
    'Better matches one of your preferences.',
  ],
  reduced_financial_pressure: [
    'Lebih ringan untuk anggaranmu saat ini.',
    'Puts less pressure on your current budget.',
  ],
  improved_resilience: [
    'Menyisakan ruang lebih untuk kebutuhan setelah pembelian.',
    'Leaves more room for your needs after the purchase.',
  ],
  comparable_at_lower_price: [
    'Memenuhi kebutuhan yang sama dengan harga lebih rendah.',
    'Meets the same assessed needs at a lower price.',
  ],
} as const;
type Language = 'id' | 'en';
export type AlternativeDisplay = {
  id: string;
  title: string;
  url: string;
  listingUrl?: string | null;
  importedImage?: string | null;
};
export function emptyAlternatives(
  outcome: Exclude<ConsumerAlternativeOutcome, 'ranked'>,
  language: Language,
): ConsumerAlternatives {
  return { outcome, message: messages[outcome][language === 'id' ? 0 : 1], alternatives: [] };
}

export function projectAlternatives(
  result: PersonalizedRankingResult,
  display: ReadonlyMap<string, AlternativeDisplay>,
  currency: Currency,
  language: Language,
  originalWorthBuying = false,
): ConsumerAlternatives {
  const i = language === 'id' ? 0 : 1;
  if (result.outcome !== 'ranked') {
    if (result.outcome === 'no_material_improvement' && originalWorthBuying) {
      return {
        ...emptyAlternatives(result.outcome, language),
        message: [
          'Pilihan awalmu sudah sesuai dengan kebutuhan dan anggaranmu.',
          'Your original choice fits your assessed needs and budget.',
        ][i],
      };
    }
    const blocked = result.assessments.filter(
      (a) => a.disposition === 'no_financially_appropriate_alternatives',
    );
    const uncertain = blocked.some(
      (a) =>
        a.withinBudget &&
        (a.paymentEvidence !== 'confirmed' ||
          a.resilienceEvidence !== 'complete' ||
          a.financial === 'not_assessed' ||
          a.financial === 'insufficient_data'),
    );
    return emptyAlternatives(
      result.outcome === 'no_financially_appropriate_alternatives' && uncertain
        ? 'insufficient_financial_evidence'
        : result.outcome,
      language,
    );
  }
  const byId = new Map(result.assessments.map((a) => [a.id, a]));
  const alternatives: ConsumerAlternative[] = [];
  for (const { id } of result.alternatives.slice(0, 3)) {
    const a = byId.get(id),
      product = display.get(id);
    if (!product || !a || a.disposition !== 'ranked' || !safeHttpsUrl(product.listingUrl ?? product.url))
      continue;
    const reason = (Object.keys(reasons) as (keyof typeof reasons)[]).find((key) => a.reasons.includes(key));
    if (!reason) continue;
    const subject = reason === 'requirement_improvement' ? a.mandatory : a.preferences;
    const finding = subject.find(
      (f) =>
        f.outcome === 'matched' &&
        (reason !== 'primary_improvement' || f.primary) &&
        (reason !== 'secondary_improvement' || !f.primary) &&
        result.baseline?.requirements[a.matching.requirements.indexOf(f)]?.outcome === 'mismatched',
    );
    const labels = {
      memory: ['RAM', 'RAM'],
      storage: ['penyimpanan', 'storage'],
      color: ['warna', 'color'],
      ventilation: ['ventilasi', 'ventilation'],
      size: ['ukuran', 'size'],
      compatibility: ['kompatibilitas', 'compatibility'],
    } as const;
    function label(attribute?: string) {
      return attribute && Object.hasOwn(labels, attribute)
        ? labels[attribute as keyof typeof labels][i]
        : undefined;
    }
    const detail = label(finding?.requirement.attribute);
    const trade = a.matching.requirements[a.tradeOffs[0] ?? -1];
    const tradeLabel = label(trade?.requirement.attribute);
    const unknownPrimary =
      a.matching.preferences.primary === 'comfort' &&
      !a.preferences.some((p) => p.primary && p.outcome === 'matched');
    const note = trade
      ? (trade.outcome === 'mismatched'
          ? ['Ada preferensi yang tidak terpenuhi', 'Misses a preference'][i]
          : [
              'Salah satu kecocokan pilihan awalmu belum terbukti',
              'One match from your original choice is still unconfirmed',
            ][i]) + (tradeLabel ? ' (' + tradeLabel + ').' : '.')
      : unknownPrimary
        ? ['Kenyamanannya belum bisa dipastikan.', 'Comfort is still unconfirmed.'][i]
        : undefined;
    const image = URL.parse(product.importedImage ?? '');
    const safeImage =
      image?.protocol === 'https:' &&
      !image.username &&
      !image.password &&
      !image.port &&
      /(^|\.)(susercontent\.com|tokopedia\.net|tokopedia-static\.net|tokopedia\.com|tiktokcdn\.com|ibytedtos\.com|cf\.shopee\.co\.id)$/u.test(
        image.hostname,
      );
    let explanation: string = reasons[reason][i];
    if (
      detail &&
      finding &&
      ['requirement_improvement', 'primary_improvement', 'secondary_improvement'].includes(reason)
    ) {
      const value = finding.requirement.value;
      if (
        finding.requirement.attribute === 'memory' &&
        value?.kind === 'quantity' &&
        value.unit === 'MB' &&
        finding.requirement.operator === 'at_least'
      ) {
        const gb = new Intl.NumberFormat(language === 'id' ? 'id-ID' : 'en-US').format(value.amount / 1000);
        explanation = reason === 'requirement_improvement' ? [
          `Memenuhi kebutuhan RAM minimal ${gb} GB.`,
          `Meets your requirement for at least ${gb} GB of RAM.`,
        ][i]! : [
          `Sesuai dengan preferensimu untuk RAM minimal ${gb} GB.`,
          `Matches your preference for at least ${gb} GB of RAM.`,
        ][i]!;
      } else {
        explanation = [
          `Lebih sesuai dengan pilihanmu untuk ${detail}.`,
          `Better matches your preference for ${detail}.`,
        ][i]!;
      }
    }
    alternatives.push({
      id,
      title: product.title,
      priceMinor: a.priceMinor,
      currency,
      destination: '/api/recommendations/products/' + encodeURIComponent(id) + '/open',
      ...(safeImage && { image: image.href }),
      financialStatus: 'within_assessed_budget',
      reason: explanation,
      ...(note && { note }),
    });
  }
  return alternatives.length
    ? { outcome: 'ranked', alternatives }
    : emptyAlternatives('insufficient_product_evidence', language);
}
