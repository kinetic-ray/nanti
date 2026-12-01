import type { Item } from '../shared/wishlist.js';
import type { ConcreteProductPreference, ProductPreferenceCategory } from '../shared/product-preferences.js';
import type { MotivationId } from '../shared/decision-engine/types.js';

type Localized = readonly [id: string, en: string];

export const purchaseReasons = [
  { id: 'replacement', label: ['Barang yang sekarang perlu diganti', 'I need to replace what I have'], motivation: 'replacement' },
  { id: 'need', label: ['Aku butuh untuk suatu aktivitas', 'I need it for something'], motivation: 'functional' },
  { id: 'upgrade', label: ['Aku ingin yang lebih baik', 'I want an upgrade'], motivation: null },
  { id: 'interest', label: ['Aku tertarik atau cari hadiah', 'I like it or want to give it as a gift'], motivation: null },
  { id: 'unclear', label: ['Belum yakin alasannya', 'I’m not sure why yet'], motivation: 'unclear' },
] as const;

export const reasonDetails = {
  upgrade: {
    prompt: ['Apa yang kamu cari dari barang baru?', 'What would you like to improve?'],
    options: [
      ['comfort_safety', ['Kenyamanan atau keamanan', 'Comfort or safety']],
      ['functional', ['Fungsi untuk aktivitasku', 'How well it works for my activities']],
      ['personal_satisfaction', ['Tampilan atau kepuasan pribadi', 'Style or personal enjoyment']],
      ['hobby_collection', ['Pengalaman hobi atau koleksi', 'My hobby or collection']],
    ],
  },
  interest: {
    prompt: ['Apa yang bikin kamu tertarik?', 'What makes you want it?'],
    options: [
      ['personal_satisfaction', ['Aku suka barangnya', 'I like the item itself']],
      ['hobby_collection', ['Untuk hobi atau koleksi', 'It’s for a hobby or collection']],
      ['gift', ['Untuk hadiah', 'It’s a gift']],
      ['external_influence', ['Promo, tren, atau rekomendasi', 'A deal, trend, or recommendation']],
    ],
  },
} as const satisfies Record<string, { prompt: Localized; options: readonly (readonly [MotivationId, Localized])[] }>;

type QuestionCopy = {
  prompt: Localized;
  options: Record<string, Localized>;
};

export const decisionQuestionCopy: Partial<Record<string, QuestionCopy>> = {
  condition: {
    prompt: ['Gimana kondisi barang yang sekarang?', 'How is your current item holding up?'],
    options: {
      broken: ['Sudah tidak bisa dipakai', 'It’s broken'],
      problematic: ['Fungsinya sering terganggu', 'It often doesn’t work as expected'],
      uncomfortable: ['Kurang nyaman', 'It’s uncomfortable'],
      unsafe: ['Aku khawatir barangnya tidak aman', 'I’m worried it may be unsafe'],
      good: ['Masih cukup buat kebutuhanku', 'It still does what I need'],
    },
  },
  impact: {
    prompt: ['Apa yang ingin kamu dapat dari barang ini?', 'What would this item do for you?'],
    options: {
      disruption: ['Mengatasi masalah yang mengganggu aktivitas', 'Solve a problem that gets in my way'],
      functional: ['Mempermudah aktivitas', 'Make an activity easier'],
      comfort: ['Bikin lebih nyaman', 'Make something more comfortable'],
      personal: ['Memberi kepuasan pribadi', 'Give me personal enjoyment'],
      unknown: ['Belum tahu', 'I’m not sure'],
    },
  },
  ownership: {
    prompt: ['Barang yang kamu punya sekarang sudah cukup?', 'Do you already have something for this?'],
    options: {
      none: ['Belum ada', 'No'],
      insufficient: ['Ada, tapi kurang memadai', 'Yes, but it falls short'],
      adequate: ['Ada dan masih cukup', 'Yes, and it does the job'],
      multiple: ['Ada beberapa barang yang sudah cukup', 'Several things I own would work'],
    },
  },
  delay_consequence: {
    prompt: ['Apa yang terjadi kalau belinya nanti?', 'What happens if you wait?'],
    options: {
      serious: ['Aktivitas penting terganggu', 'An important activity would be disrupted'],
      discomfort: ['Tetap bisa, tapi kurang nyaman', 'I can manage, with some discomfort'],
      minor: ['Manfaatnya saja yang tertunda', 'I’d just get the benefit later'],
      none: ['Tidak ada dampak berarti', 'Nothing significant'],
      unknown: ['Belum tahu', 'I’m not sure'],
    },
  },
  product_fit: {
    prompt: ['Barang ini sesuai dengan yang kamu cari?', 'Does this item fit what you’re looking for?'],
    options: {
      exact: ['Sesuai, tanpa fitur ekstra yang tidak perlu', 'Meets my needs without unnecessary extras'],
      essential: ['Fungsi utamanya sesuai', 'It covers the essentials'],
      excessive: ['Sesuai, tapi ada fitur ekstra yang tidak kubutuhkan', 'It fits, with more features than I need'],
      partial: ['Ada kekurangan kecil, tapi syarat pentingnya terpenuhi', 'It misses some nice-to-haves, but covers the essentials'],
      mismatch: ['Ada syarat penting yang tidak terpenuhi', 'It misses an essential requirement'],
      unknown: ['Belum yakin', 'I’m not sure'],
    },
  },
  problem_frequency: {
    prompt: ['Seberapa sering masalah ini terasa?', 'How often does the problem get in your way?'],
    options: {
      daily: ['Hampir setiap hari', 'Almost every day'],
      weekly: ['Beberapa kali seminggu', 'A few times a week'],
      monthly: ['Beberapa kali sebulan', 'A few times a month'],
      rarely: ['Sesekali', 'Occasionally'],
      unknown: ['Belum tahu', 'I’m not sure'],
    },
  },
  usage_frequency: {
    prompt: ['Seberapa sering barang ini akan dipakai?', 'How often would you use it?'],
    options: {
      daily: ['Hampir setiap hari', 'Almost every day'],
      weekly: ['Beberapa kali seminggu', 'A few times a week'],
      monthly: ['Beberapa kali sebulan', 'A few times a month'],
      rarely: ['Sesekali', 'Occasionally'],
      unknown: ['Belum tahu', 'I’m not sure'],
    },
  },
  additional_benefit: {
    prompt: ['Apa bedanya dengan barang yang kamu punya?', 'What does this item offer over what you have?'],
    options: {
      functional: ['Bisa melakukan hal baru', 'It lets me do something new'],
      efficiency: ['Menghemat waktu atau tenaga', 'It saves time or effort'],
      comfort: ['Lebih nyaman', 'More comfort'],
      experience: ['Pengalaman baru', 'A different experience'],
      appearance: ['Tampilan yang aku suka', 'A look I prefer'],
      similar: ['Tidak jauh berbeda', 'Very little difference'],
    },
  },
  need_timing: {
    prompt: ['Kapan kamu mulai butuh barang ini?', 'When would you need this item?'],
    options: {
      now: ['Sekarang', 'Now'],
      soon: ['Dalam beberapa minggu', 'In a few weeks'],
      future: ['Beberapa bulan lagi', 'In a few months'],
      flexible: ['Tidak ada waktu tertentu', 'No particular time'],
      unknown: ['Belum tahu', 'I’m not sure'],
    },
  },
  repair: {
    prompt: ['Barang yang sekarang masih bisa diperbaiki?', 'Could your current item be repaired?'],
    options: {
      yes: ['Kemungkinan bisa', 'Probably'],
      no: ['Tidak bisa', 'No'],
      unknown: ['Belum tahu', 'I’m not sure'],
    },
  },
  repair_willingness: {
    prompt: ['Setelah diperbaiki, barang yang sekarang masih cukup buat kamu?', 'Would repairing your current item still meet your needs?'],
    options: {
      accepted: ['Cukup, aku mau memperbaikinya', 'Yes, and I’d repair it'],
      unwilling: ['Cukup, tapi aku lebih ingin ganti', 'Yes, but I’d rather replace it'],
      insufficient: ['Tidak, kebutuhanku sudah berbeda', 'No, my needs have changed'],
      unknown: ['Belum tahu', 'I’m not sure'],
    },
  },
  safety_detail: {
    prompt: ['Apa risikonya kalau kamu tetap pakai barang yang sekarang?', 'What is the risk of using what you have now?'],
    options: {
      experienced: ['Sudah pernah ada masalah saat dipakai', 'I’ve already had a safety issue'],
      potential: ['Belum pernah bermasalah, tapi ada risiko yang jelas', 'No incident yet, but there’s a clear risk'],
      preventive: ['Hanya ingin perlindungan tambahan', 'I just want extra protection'],
      unknown: ['Belum yakin risikonya', 'I’m unsure about the risk'],
    },
  },
  alternatives: {
    prompt: ['Ada pilihan lain yang bisa memenuhi kebutuhanmu?', 'Is there another option that would meet your needs?'],
    options: {
      free_equivalent: ['Ada yang sama bermanfaat tanpa biaya', 'Yes, a free option with the same benefit'],
      cheaper: ['Ada yang sama bermanfaat dan lebih murah', 'Yes, a cheaper option that meets my needs'],
      insufficient: ['Ada, tapi belum cukup', 'Yes, but it falls short'],
      none: ['Belum ada yang sesuai', 'No suitable option yet'],
      unknown: ['Belum mencari', 'I haven’t looked'],
    },
  },
  comfort_safety: {
    prompt: ['Apa yang paling ingin kamu perbaiki?', 'What would make the activity better?'],
    options: {
      safety: ['Lebih aman', 'Better protection'],
      discomfort: ['Mengatasi rasa tidak nyaman', 'Relief from discomfort'],
      comfort: ['Tambah kenyamanan, kondisi sekarang masih cukup', 'Extra comfort, though what I have is fine'],
      both: ['Lebih aman dan nyaman', 'Both protection and comfort'],
    },
  },
  personal_value: {
    prompt: ['Apa yang bikin barang ini berarti buat kamu?', 'What do you value most about this item?'],
    options: {
      confidence: ['Bikin lebih percaya diri', 'It helps me feel confident'],
      emotional: ['Bikin aku senang atau nyaman', 'It makes me happy or comfortable'],
      appearance: ['Aku suka tampilannya', 'I like how it looks'],
      reward: ['Hadiah untuk diri sendiri', 'It’s a gift to myself'],
      unknown: ['Belum tahu', 'I’m not sure'],
    },
  },
  desire_duration: {
    prompt: ['Sudah berapa lama kamu menginginkannya?', 'How long have you wanted it?'],
    options: {
      today: ['Baru hari ini', 'Just today'],
      recent: ['Kurang dari sebulan, sebelum hari ini', 'Less than a month, before today'],
      months: ['Satu sampai kurang dari enam bulan', 'One to under six months'],
      long_term: ['Enam bulan atau lebih', 'Six months or longer'],
      unknown: ['Tidak ingat', 'I don’t remember'],
    },
  },
  reward_meaning: {
    prompt: ['Hadiah ini untuk merayakan apa?', 'What is this treat for?'],
    options: {
      achievement: ['Pencapaian yang berarti', 'An achievement that matters to me'],
      effort: ['Usaha yang sudah kulakukan', 'The effort I’ve put in'],
      enjoyment: ['Ingin menyenangkan diri sendiri', 'I’d like to treat myself'],
      unknown: ['Tidak ada alasan khusus', 'Nothing in particular'],
    },
  },
  reward_planning: {
    prompt: ['Hadiah ini sudah direncanakan?', 'Did you plan this treat?'],
    options: {
      planned: ['Sudah direncanakan', 'Yes, I planned it'],
      wanted: ['Belum, tapi sudah lama ingin', 'No, but I’ve wanted it for a while'],
      spontaneous: ['Baru terpikir', 'I just thought of it'],
    },
  },
  hobby_activity: {
    prompt: ['Barang ini untuk hobi atau koleksi yang seperti apa?', 'How does this fit into your hobby?'],
    options: {
      active: ['Hobi yang masih sering kulakukan', 'A hobby I actively enjoy'],
      collection: ['Melengkapi koleksiku', 'It adds to my collection'],
      returning: ['Hobi lama yang ingin kulanjutkan', 'A hobby I’m returning to'],
      new: ['Hobi baru yang ingin kucoba', 'A new hobby I’d like to try'],
    },
  },
  hobby_experience: {
    prompt: ['Apa yang baru atau berbeda dari barang ini?', 'What experience would this item offer?'],
    options: {
      distinct: ['Pengalaman baru', 'A new experience'],
      collection: ['Menambah nilai koleksiku', 'Something distinctive for my collection'],
      similar: ['Mirip dengan yang sudah ada', 'Much the same as what I have'],
      unknown: ['Belum tahu', 'I’m not sure'],
    },
  },
  gift_fit: {
    prompt: ['Apa yang membuat barang ini cocok jadi hadiah?', 'Why did you choose this gift?'],
    options: {
      recipient_need: ['Sesuai kebutuhannya', 'It meets a need'],
      meaningful: ['Punya makna khusus', 'It has a special meaning'],
      preference: ['Sesuai kesukaannya', 'It suits their tastes'],
      unknown: ['Belum yakin dia akan suka', 'I’m not sure they’ll like it'],
    },
  },
  gift_timing: {
    prompt: ['Kapan kamu perlu kasih hadiahnya?', 'When do you need to give it?'],
    options: {
      soon: ['Dalam waktu dekat', 'Soon'],
      future: ['Beberapa bulan lagi', 'In a few months'],
      flexible: ['Kapan saja', 'Anytime'],
    },
  },
  external_trigger: {
    prompt: ['Apa yang pertama kali menarik perhatianmu?', 'What first caught your attention?'],
    options: {
      promotion: ['Promo atau diskon', 'A deal or discount'],
      social: ['Rekomendasi atau tren', 'A recommendation or trend'],
      scarcity: ['Stok terbatas atau edisi khusus', 'Limited stock or a special edition'],
      benefit: ['Manfaat yang baru aku tahu', 'A benefit I just found out about'],
    },
  },
  promotion_dependency: {
    prompt: ['Kalau diskonnya tidak ada, kamu masih ingin barangnya?', 'Would you still want it without the discount?'],
    options: {
      yes: ['Ya, aku masih mempertimbangkannya di harga normal', 'Yes, I’d consider it at full price'],
      wait: ['Ya, tapi aku akan menunggu diskon lain', 'Yes, but I’d wait for another discount'],
      no: ['Tidak, aku tertarik karena diskonnya', 'No, the discount is what drew me in'],
      unknown: ['Belum yakin', 'I’m not sure'],
    },
  },
  social_influence: {
    prompt: ['Setelah lihat rekomendasi atau tren, kenapa kamu masih tertarik?', 'What keeps you interested after seeing the recommendation or trend?'],
    options: {
      independent: ['Memang sudah aku inginkan', 'I already wanted it'],
      introduced: ['Ternyata sesuai kebutuhanku', 'It turns out to suit my needs'],
      trend: ['Karena sedang tren', 'It’s trending'],
      fomo: ['Takut ketinggalan', 'I don’t want to miss out'],
    },
  },
  scarcity: {
    prompt: ['Kalau gampang didapat, kamu masih mau beli?', 'Would you still want it if it were always in stock?'],
    options: {
      yes: ['Ya, aku masih ingin beli sekarang', 'Yes, I’d still want to buy it now'],
      later: ['Ya, tapi bisa nanti', 'Yes, but I could wait'],
      no: ['Tidak, aku tertarik karena langka', 'No, being hard to find is what drew me in'],
      unknown: ['Belum yakin', 'I’m not sure'],
    },
  },
  quality: {
    prompt: ['Apa yang sudah kamu tahu soal kualitasnya?', 'What do you know about its quality?'],
    options: {
      verified: ['Sudah cek atau pernah coba', 'I checked or tried it'],
      familiar: ['Cukup kenal produk atau mereknya', 'I know the product or brand'],
      unknown: ['Belum mencari tahu', 'I haven’t looked into it'],
      concern: ['Masih ada keraguan', 'I still have concerns'],
    },
  },
  clarify_impact_delay: {
    prompt: ['Kalau belinya ditunda, aktivitasmu masih bisa jalan seperti biasa?', 'How would waiting affect your activities?'],
    options: {
      important: ['Aktivitas memang terganggu', 'They really would be disrupted'],
      optional: ['Masih bisa beraktivitas dengan baik', 'I can still manage fine'],
      unknown: ['Belum yakin', 'I’m not sure'],
    },
  },
  clarify_safety: {
    prompt: ['Ada risiko nyata kalau tetap pakai barang yang sekarang?', 'Is there a real risk if you keep using what you have?'],
    options: {
      yes: ['Ya, ada risiko nyata', 'Yes, there is a real risk'],
      preventive: ['Hanya ingin perlindungan tambahan', 'I just want extra protection'],
      unknown: ['Belum yakin', 'I’m not sure'],
    },
  },
  clarify_timing: {
    prompt: ['Kapan kamu butuh barang ini untuk aktivitasmu?', 'When does the activity start to need this item?'],
    options: {
      now: ['Sekarang, aktivitasku sudah terganggu', 'Now, my activity is already disrupted'],
      future: ['Nanti, saat aktivitasnya mulai', 'Later, when the activity starts'],
      unknown: ['Belum yakin', 'I’m not sure'],
    },
  },
  clarify_ownership: {
    prompt: ['Barang yang sekarang masih cukup dan aman dipakai?', 'Does your current item still meet your needs safely?'],
    options: {
      adequate: ['Ya, masih cukup dan aman', 'Yes, it still works safely'],
      insufficient: ['Tidak, sudah tidak cukup atau tidak aman', 'No, it falls short'],
      unknown: ['Belum yakin', 'I’m not sure'],
    },
  },
};

export const giftProductFitCopy: QuestionCopy = {
  prompt: ['Barang ini cocok untuk orang yang mau kamu kasih hadiah?', 'Does this item suit the person you’re buying it for?'],
  options: {
    exact: ['Ya, sesuai dengan yang dia butuhkan', 'It meets their needs without unnecessary extras'],
    excessive: ['Sesuai, tapi ada fitur ekstra yang tidak diperlukan', 'It fits, with more features than they need'],
    partial: ['Ada kekurangan kecil, tapi syarat pentingnya terpenuhi', 'It misses some nice-to-haves, but covers the essentials'],
    mismatch: ['Ada syarat penting yang tidak terpenuhi', 'It misses an essential requirement'],
    unknown: ['Belum yakin', 'I’m not sure'],
  },
};

const categoryFitCue: Record<ProductPreferenceCategory | 'mouse' | 'laptop', Localized> = {
  mouse: ['Misalnya, respons klik atau kenyamanan saat dipakai.', 'For example, click response or comfort during use.'],
  laptop: ['Cek spesifikasi yang kamu perlukan untuk pekerjaanmu.', 'Check the specs your workload requires.'],
  electronics: ['Misalnya, fitur atau spesifikasi yang kamu perlukan.', 'For example, the features or specs you need.'],
  helmets: ['Pertimbangkan ukuran, kenyamanan, dan perlindungan yang sudah kamu cek.', 'Consider the fit, comfort, and protection you’ve checked.'],
  footwear: ['Misalnya, ukuran dan kenyamanan saat dipakai.', 'For example, fit and comfort during use.'],
  furniture: ['Misalnya, ukuran dan ruang yang kamu punya.', 'For example, dimensions and the space you have.'],
};

const preferenceFitCue: Partial<Record<ConcreteProductPreference, Localized>> = {
  design: ['Kamu mengutamakan desain. Pertimbangkan juga apakah barang ini bisa dipakai sesuai kebutuhanmu.', 'You prioritize design. Also consider whether the item works for your needs.'],
  comfort: ['Kamu mengutamakan kenyamanan. Pertimbangkan bagaimana barang ini akan terasa saat dipakai.', 'You prioritize comfort. Consider how the item would feel in use.'],
  specifications: ['Kamu mengutamakan spesifikasi. Cek yang kamu perlukan untuk aktivitasmu.', 'You prioritize specs. Check the ones your activities require.'],
  dimensions: ['Kamu mengutamakan ukuran. Cek apakah barang ini muat di tempatnya.', 'You prioritize dimensions. Check whether the item fits where you’ll use it.'],
  fit: ['Kamu mengutamakan ukuran yang pas. Cek apakah barang ini pas saat dipakai.', 'You prioritize fit. Check how the item fits in use.'],
};

export function decisionFitCue(item: Item): Localized | undefined {
  const category = item.productPreferenceCategory;
  // A catalog category takes precedence. Title terms only select examples.
  const specific = category === undefined || category === 'electronics'
    ? /\bmouse\b/i.test(item.name) ? 'mouse' : /\b(laptop|notebook)\b/i.test(item.name) ? 'laptop' : undefined
    : undefined;
  const primary = item.productPreferences?.primary;
  if (category === 'helmets') return categoryFitCue.helmets;
  return (primary && preferenceFitCue[primary]) || (specific && categoryFitCue[specific]) ||
    (category && categoryFitCue[category]) || undefined;
}

export function prioritizeDecisionFit(item: Item): boolean {
  const primary = item.productPreferences?.primary;
  return item.productPreferenceCategory === 'helmets' ||
    primary === 'specifications' || primary === 'fit' || primary === 'dimensions';
}
