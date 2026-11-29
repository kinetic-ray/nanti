import type { MotivationId } from '../shared/decision-engine/types.js';

type Localized = readonly [id: string, en: string];

export const purchaseReasons = [
  { id: 'replacement', label: ['Barang yang sekarang perlu diganti', 'I need to replace what I have'], motivation: 'replacement' },
  { id: 'need', label: ['Ada kebutuhan yang belum terpenuhi', 'I need it for something'], motivation: 'functional' },
  { id: 'upgrade', label: ['Ingin upgrade atau punya yang lebih baik', 'I want an upgrade'], motivation: null },
  { id: 'interest', label: ['Lagi tertarik atau mau beli hadiah', 'I like it or want to give it as a gift'], motivation: null },
] as const;

export const reasonDetails = {
  upgrade: {
    prompt: ['Apa yang ingin kamu tingkatkan?', 'What would you like to improve?'],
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
      ['unclear', ['Belum tahu', 'I’m not sure yet']],
    ],
  },
} as const satisfies Record<string, { prompt: Localized; options: readonly (readonly [MotivationId, Localized])[] }>;

type QuestionCopy = {
  prompt: Localized;
  options: Record<string, Localized>;
};

export const decisionQuestionCopy: Partial<Record<string, QuestionCopy>> = {
  condition: {
    prompt: ['Ada masalah apa dengan barang yang sekarang?', 'What’s wrong with the one you have?'],
    options: {
      broken: ['Sudah rusak', 'It’s broken'],
      problematic: ['Sering bermasalah', 'It often gives me trouble'],
      uncomfortable: ['Kurang nyaman', 'It’s uncomfortable'],
      unsafe: ['Sudah tidak aman', 'It’s unsafe'],
      good: ['Masih bagus', 'It still works well'],
    },
  },
  impact: {
    prompt: ['Barang ini akan membantu kamu dalam hal apa?', 'What would this item do for you?'],
    options: {
      disruption: ['Mengatasi hambatan aktivitas', 'Solve a problem that gets in my way'],
      functional: ['Mempermudah aktivitas', 'Make an activity easier'],
      comfort: ['Bikin lebih nyaman', 'Make something more comfortable'],
      personal: ['Memberi kepuasan pribadi', 'Give me personal enjoyment'],
      unknown: ['Belum tahu', 'I’m not sure'],
    },
  },
  ownership: {
    prompt: ['Sudah ada yang bisa memenuhi kebutuhan ini?', 'Do you already have something for this?'],
    options: {
      none: ['Belum ada', 'No'],
      insufficient: ['Ada, tapi kurang memadai', 'Yes, but it falls short'],
      adequate: ['Ada dan masih cukup', 'Yes, and it does the job'],
      multiple: ['Ada beberapa pilihan', 'I have several options'],
    },
  },
  delay_consequence: {
    prompt: ['Kalau ditunda, apa dampaknya?', 'What happens if you wait?'],
    options: {
      serious: ['Aktivitas penting terganggu', 'An important activity would be disrupted'],
      discomfort: ['Tetap bisa, tapi kurang nyaman', 'I can manage, with some discomfort'],
      minor: ['Manfaatnya saja yang tertunda', 'I’d just get the benefit later'],
      none: ['Tidak ada dampak berarti', 'Nothing significant'],
      unknown: ['Belum tahu', 'I’m not sure'],
    },
  },
  product_fit: {
    prompt: ['Apakah barang ini sesuai dengan yang kamu cari?', 'Does this item fit what you’re looking for?'],
    options: {
      exact: ['Ya, sesuai', 'Yes, it fits'],
      essential: ['Fungsi utamanya sesuai', 'It covers the essentials'],
      excessive: ['Sesuai, tapi fiturnya berlebihan', 'It fits, with more features than I need'],
      partial: ['Hanya sebagian yang sesuai', 'It only partly fits'],
      mismatch: ['Kurang sesuai', 'It doesn’t fit well'],
      unknown: ['Belum yakin', 'I’m not sure'],
    },
  },
  problem_frequency: {
    prompt: ['Seberapa sering masalahnya mengganggu?', 'How often does the problem get in your way?'],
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
    prompt: ['Apa kelebihan barang ini dibanding yang kamu punya?', 'What does this item offer over what you have?'],
    options: {
      functional: ['Fungsi lebih membantu', 'More useful features'],
      efficiency: ['Lebih praktis', 'It saves time or effort'],
      comfort: ['Lebih nyaman', 'More comfort'],
      experience: ['Pengalaman baru', 'A different experience'],
      appearance: ['Tampilan yang aku suka', 'A look I prefer'],
      similar: ['Tidak jauh berbeda', 'Very little difference'],
    },
  },
  need_timing: {
    prompt: ['Kapan barang ini mulai dibutuhkan?', 'When would you need this item?'],
    options: {
      now: ['Sekarang', 'Now'],
      soon: ['Dalam beberapa minggu', 'In a few weeks'],
      future: ['Beberapa bulan lagi', 'In a few months'],
      flexible: ['Tidak ada waktu tertentu', 'No particular time'],
      unknown: ['Belum tahu', 'I’m not sure'],
    },
  },
  repair: {
    prompt: ['Barang yang lama masih bisa diperbaiki?', 'Could your current item be repaired?'],
    options: {
      yes: ['Kemungkinan bisa', 'Probably'],
      no: ['Tidak bisa', 'No'],
      unknown: ['Belum tahu', 'I’m not sure'],
    },
  },
  repair_willingness: {
    prompt: ['Kalau diperbaiki, barang lama masih cukup?', 'Would the old item meet your needs after a repair?'],
    options: {
      accepted: ['Cukup, aku mau memperbaikinya', 'Yes, and I’d repair it'],
      unwilling: ['Cukup, tapi aku lebih ingin ganti', 'Yes, but I’d rather replace it'],
      insufficient: ['Tidak, kebutuhanku sudah berbeda', 'No, my needs have changed'],
      unknown: ['Belum tahu', 'I’m not sure'],
    },
  },
  safety_detail: {
    prompt: ['Risiko apa yang ingin kamu hindari?', 'What makes the extra protection important?'],
    options: {
      experienced: ['Sudah pernah mengalami masalah', 'I’ve already had a safety issue'],
      potential: ['Ada risiko nyata', 'There’s a real risk'],
      preventive: ['Hanya ingin perlindungan tambahan', 'I just want extra protection'],
      unknown: ['Belum yakin risikonya', 'I’m unsure about the risk'],
    },
  },
  alternatives: {
    prompt: ['Ada pilihan lain dengan manfaat yang sama?', 'Is there another way to get the same benefit?'],
    options: {
      free_equivalent: ['Ada, tanpa keluar uang', 'Yes, for free'],
      cheaper: ['Ada yang lebih murah', 'Yes, a cheaper option'],
      insufficient: ['Ada, tapi manfaatnya beda', 'Yes, but it falls short'],
      none: ['Belum ada yang sesuai', 'No suitable option yet'],
      unknown: ['Belum mencari', 'I haven’t looked'],
    },
  },
  comfort_safety: {
    prompt: ['Apa yang ingin kamu perbaiki saat beraktivitas?', 'What would make the activity better?'],
    options: {
      safety: ['Lebih aman', 'Better protection'],
      discomfort: ['Mengatasi rasa tidak nyaman', 'Relief from discomfort'],
      comfort: ['Lebih nyaman', 'Extra comfort'],
      both: ['Lebih aman dan nyaman', 'Both protection and comfort'],
    },
  },
  personal_value: {
    prompt: ['Apa yang paling kamu suka dari barang ini?', 'What do you value most about this item?'],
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
      recent: ['Beberapa hari atau minggu', 'Days or weeks'],
      months: ['Satu sampai kurang dari enam bulan', 'One to under six months'],
      long_term: ['Enam bulan atau lebih', 'Six months or longer'],
      unknown: ['Tidak ingat', 'I don’t remember'],
    },
  },
  reward_meaning: {
    prompt: ['Apa yang ingin kamu apresiasi?', 'What would you like to recognize?'],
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
    prompt: ['Barang ini untuk hobi yang seperti apa?', 'How does this fit into your hobby?'],
    options: {
      active: ['Hobi yang masih aktif', 'A hobby I actively enjoy'],
      collection: ['Melengkapi koleksiku', 'It adds to my collection'],
      returning: ['Hobi lama yang ingin kulanjutkan', 'A hobby I’m returning to'],
      new: ['Hobi baru yang ingin kucoba', 'A new hobby I’d like to try'],
    },
  },
  hobby_experience: {
    prompt: ['Apa pengalaman yang ditawarkan barang ini?', 'What experience would this item offer?'],
    options: {
      distinct: ['Pengalaman baru', 'A new experience'],
      collection: ['Menambah nilai koleksiku', 'Something distinctive for my collection'],
      similar: ['Mirip dengan yang sudah ada', 'Much the same as what I have'],
      unknown: ['Belum tahu', 'I’m not sure'],
    },
  },
  gift_fit: {
    prompt: ['Kenapa kamu memilih barang ini sebagai hadiah?', 'Why did you choose this gift?'],
    options: {
      recipient_need: ['Sesuai kebutuhannya', 'It meets a need'],
      meaningful: ['Punya makna khusus', 'It has a special meaning'],
      preference: ['Sesuai kesukaannya', 'It suits their tastes'],
      unknown: ['Belum yakin dia akan suka', 'I’m not sure they’ll like it'],
    },
  },
  gift_timing: {
    prompt: ['Kapan hadiah ini perlu diberikan?', 'When do you need to give it?'],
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
    prompt: ['Kalau tanpa diskon, kamu masih ingin beli?', 'Would you still want it without the discount?'],
    options: {
      yes: ['Ya, masih ingin', 'Yes'],
      wait: ['Ya, tapi menunggu harga lebih baik', 'Yes, but I’d wait for a better price'],
      no: ['Tidak, aku tertarik karena diskonnya', 'No, the discount is what drew me in'],
      unknown: ['Belum yakin', 'I’m not sure'],
    },
  },
  social_influence: {
    prompt: ['Setelah lihat rekomendasi atau tren, apa yang bikin kamu tetap tertarik?', 'What keeps you interested after seeing the recommendation or trend?'],
    options: {
      independent: ['Memang sudah aku inginkan', 'I already wanted it'],
      introduced: ['Ternyata sesuai kebutuhanku', 'It turns out to suit my needs'],
      trend: ['Karena sedang tren', 'It’s trending'],
      fomo: ['Takut ketinggalan', 'I don’t want to miss out'],
    },
  },
  scarcity: {
    prompt: ['Kalau stoknya selalu ada, kamu masih ingin beli?', 'Would you still want it if it were always in stock?'],
    options: {
      yes: ['Ya, masih ingin', 'Yes'],
      later: ['Ya, tapi bisa nanti', 'Yes, but I could wait'],
      no: ['Tidak, aku tertarik karena langka', 'No, being hard to find is what drew me in'],
      unknown: ['Belum yakin', 'I’m not sure'],
    },
  },
  quality: {
    prompt: ['Sudah seberapa yakin dengan kualitasnya?', 'How sure are you about its quality?'],
    options: {
      verified: ['Sudah cek atau pernah coba', 'I checked or tried it'],
      familiar: ['Cukup kenal produk atau mereknya', 'I know the product or brand'],
      unknown: ['Belum mencari tahu', 'I haven’t looked into it'],
      concern: ['Masih ada keraguan', 'I still have concerns'],
    },
  },
  clarify_impact_delay: {
    prompt: ['Kalau ditunda, bagaimana aktivitasmu?', 'How would waiting affect your activities?'],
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
    prompt: ['Kapan aktivitasmu mulai membutuhkan barang ini?', 'When does the activity start to need this item?'],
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
      insufficient: ['Tidak, sudah tidak memadai', 'No, it falls short'],
      unknown: ['Belum yakin', 'I’m not sure'],
    },
  },
};
