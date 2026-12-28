import { http } from 'msw';
import { apiPath, errorResponse, fieldIssue, jsonResponse, validationError } from '../http.js';
import { publishedLessons, TRUSTED_HOSTS } from '../researchStaffState.js';
import { withScenario } from '../scenarios.js';
import { readAssistant } from '../staffConsoleState.js';
import { authenticateBearer } from './bearer.js';
import { authenticateStaff } from './staffGate.js';

/**
 * POST /ai/education/questions for the demo. No AI runs here: a few fixed answers, written from backend/education-content, for the page's sample questions and a few investing topics, and the text of a lesson the demo staff published when the question holds its title.
 * A greeting is CHAT, anything else NOT_FOUND, and a question about a prediction or a recommendation is OUT_OF_SCOPE. The notices are the ones of the backend (education.texts.js).
 * GET /staff/ai/knowledge: the lessons above, an example of one without an official source, and what the demo staff published.
 */
const NOTICES = {
  ANSWERED: {
    id: 'Jawaban ini diambil dari materi edukasi BIONS. Ini bukan saran investasi dan tidak memakai data akunmu.',
    en: 'This answer comes from BIONS education material. It is not investment advice and does not use your account data.',
  },
  CHAT: {
    id: 'Aku asisten AI. Aku hanya menjawab dari materi edukasi yang sudah disetujui BIONS dan tidak memberi saran investasi.',
    en: 'I am an AI assistant. I only answer from education material approved by BIONS, and I do not give investment advice.',
  },
  OUT_OF_SCOPE: {
    id: 'Aku tidak bisa memprediksi harga, merekomendasikan saham, atau menilai penyebab pergerakan satu saham. Aku bisa bantu menjelaskan konsep investasi dan cara kerja simulator.',
    en: 'I cannot predict prices, recommend stocks, or explain why one stock moved. I can help explain investing concepts and how the simulator works.',
  },
};
const RULES = { sourceCode: 'SIMULATOR_RULES', documentTitle: 'Aturan Simulator BIONS', publisher: 'Tim BIONS (simulasi)', versionNo: 2 };
const GENERAL = { sourceCode: 'INVESTING_BASICS', versionNo: 1 };
const OJK = 'Otoritas Jasa Keuangan (OJK), diringkas tim BIONS';
const IDX = 'Bursa Efek Indonesia (IDX), diringkas tim BIONS';
const HELD_BACK = { sectionTitle: 'Cara membaca grafik harga', documentTitle: 'Catatan Belajar Saham', documentId: null, publisher: null, sourceUrl: null, versionNo: 1, publishedAt: null, withheld: 'NO_TRUSTED_SOURCE' };
const SMALL_TALK = [
  { asks: /^(hai|halo|hi|hello|hey|selamat (pagi|siang|sore|malam)|good (morning|afternoon|evening))\b/i, id: 'Hai! Senang bisa bantu. Mau mulai dari mana: arti satu lot, biaya transaksi, atau dasar investasi seperti diversifikasi dan saham syariah?', en: 'Hi! Happy to help. Where shall we start: what one lot means, the fees, or investing basics such as diversification and Sharia shares?' },
  { asks: /terima ?kasih|makasih|thank/i, id: 'Sama-sama! Kalau ada yang masih membingungkan soal simulator, tanya saja lagi.', en: 'You are welcome! If anything about the simulator is still unclear, just ask.' },
];
const NO_LESSON = {
  id: 'Maaf, soal itu belum ada di materiku. Aku bisa bantu soal simulator BIONS, misalnya arti satu lot atau biaya transaksi, dan dasar investasi, misalnya diversifikasi, IPO, atau ciri investasi ilegal. Mau bahas yang mana?',
  en: 'Sorry, my material does not cover that yet. I can help with the BIONS simulator, for example what one lot means or the fees, and with investing basics, for example diversification, IPOs or the signs of an illegal investment. Which one would you like?',
};

const LESSONS = [
  {
    asks: /\blot\b/i,
    id: 'Satu lot berisi 100 lembar saham. Jumlah lembar pada order harus kelipatan 100, jadi 200 lembar diterima dan 150 lembar ditolak.',
    en: 'One lot is 100 shares. The number of shares in an order has to be a multiple of 100, so 200 shares are accepted and 150 are refused.',
    source: { ...RULES, sectionTitle: 'Satu lot itu berapa lembar', excerpt: 'Satu lot berisi 100 lembar saham. Jumlah lembar pada pesanan harus kelipatan 100. Contoh: 100, 200, dan 300 lembar diterima. 150 lembar ditolak.' },
  },
  {
    asks: /antre|queued/i,
    id: 'Order yang dibuat di luar jam sesi perdagangan menunggu sesi berikutnya. Saat sesi berjalan, order tetap menunggu sampai harga pasar sesuai dengan harga limit Anda.',
    en: 'An order placed outside trading hours waits for the next session. During a session it still waits until the market price meets your limit price.',
    source: { ...RULES, sectionTitle: 'Kenapa pesanan masih antre', excerpt: 'Pesanan yang dibuat di luar jam sesi perdagangan berstatus QUEUED dan dikirim ke sesi berikutnya. Pesanan yang dibuat saat sesi berjalan langsung diproses, tetapi tetap menunggu harga pasar yang sesuai dengan harga limit.' },
  },
  {
    asks: /bisa dijual|can i sell/i,
    id: 'Saham langsung bisa dijual setelah order beli terisi, juga pada hari yang sama. Uang hasil penjualannya baru bisa dipakai setelah settlement, yaitu pukul 08.00 WIB pada hari bursa kedua.',
    en: 'You can sell shares as soon as your buy order has filled, also on the same day. The money from the sale can be used after settlement: 08:00 WIB on the second trading day.',
    source: { ...RULES, sectionTitle: 'Settlement T+2', excerpt: 'Settlement adalah penyelesaian transaksi. Di BIONS, settlement terjadi pukul 08.00 WIB pada hari bursa kedua setelah transaksi. Setelah pembelian terisi, saham langsung ada di portofolio dan bisa dijual pada hari yang sama, tanpa menunggu settlement.' },
  },
  {
    asks: /biaya|\bfees?\b/i,
    id: 'Untuk order yang dibuat sampai 31 Desember 2026, biayanya 0,15% untuk beli dan 0,25% untuk jual. Mulai 1 Januari 2027 menjadi 0,13% dan 0,23%. Biaya jual lebih tinggi karena sudah termasuk pajak 0,1%.',
    en: 'For orders placed until 31 December 2026 the fee is 0.15% to buy and 0.25% to sell. From 1 January 2027 it is 0.13% and 0.23%. Selling costs more because it includes a 0.1% tax.',
    source: { ...RULES, sectionTitle: 'Biaya transaksi', excerpt: 'Pesanan yang dibuat sampai 31 Desember 2026: beli 0,15% dan jual 0,25% dari nilai transaksi. Pesanan yang dibuat mulai 1 Januari 2027: beli 0,13% dan jual 0,23% dari nilai transaksi. Biaya jual lebih tinggi karena sudah termasuk pajak 0,1%. Tidak ada biaya minimum.' },
  },
  {
    asks: /saham syariah|efek syariah|sharia (stock|share)/i,
    id: 'Saham syariah adalah saham yang tidak bertentangan dengan prinsip syariah di pasar modal. Daftarnya ada di Daftar Efek Syariah (DES), yang diterbitkan OJK setiap Mei dan November.',
    en: 'Sharia shares are shares that do not conflict with Sharia principles in the capital market. They are listed in the Daftar Efek Syariah (DES), which OJK publishes every May and November.',
    source: { ...GENERAL, documentTitle: 'Saham Syariah', publisher: IDX, sourceUrl: 'https://idxislamic.idx.co.id/edukasi-pasar-modal-syariah/saham-syariah/', sectionTitle: 'Apa itu saham syariah', excerpt: 'Saham syariah adalah saham yang tidak bertentangan dengan prinsip syariah di pasar modal. Saham bisa masuk karena diterbitkan emiten syariah, atau karena lolos seleksi OJK. Semuanya tercantum di Daftar Efek Syariah (DES), yang diterbitkan OJK setiap Mei dan November.\n\nPerusahaan yang usahanya antara lain perjudian, bank berbasis bunga, asuransi konvensional, atau barang haram tidak lolos.' },
  },
  {
    asks: /\bipo\b/i,
    id: 'IPO adalah saat sebuah perusahaan pertama kali menawarkan sahamnya kepada masyarakat, sebelum saham itu tercatat di bursa. Kalau peminatnya terlalu banyak, kamu bisa mendapat lebih sedikit dari yang dipesan, dan kelebihan uangnya dikembalikan.',
    en: 'An IPO is when a company offers its shares to the public for the first time, before they are listed on the exchange. If demand is too high you may get fewer shares than you ordered, and the extra money is returned.',
    source: { ...GENERAL, documentTitle: 'Hai Calon Investor, Yuk Mengenal Jenis Pasar Modal', publisher: OJK, sourceUrl: 'https://sikapiuangmu.ojk.go.id/id/sikapipedia/articles/bdcb9e21-5c6a-4776-9782-7b936bc0eef1', sectionTitle: 'Apa itu IPO', excerpt: 'IPO (Initial Public Offering), atau penawaran umum perdana, adalah saat sebuah perusahaan pertama kali menawarkan sahamnya kepada masyarakat, sebelum saham itu tercatat di bursa. Harga dan jumlah sahamnya sudah ditentukan lebih dulu dan ditulis di prospektus. Kalau peminatnya melebihi saham yang ditawarkan (oversubscribed), kamu bisa mendapat lebih sedikit dari yang dipesan, dan kelebihan uangnya dikembalikan.' },
  },
  {
    asks: /diversif/i,
    id: 'Diversifikasi berarti menyebar dana ke beberapa instrumen dan sektor yang berbeda, supaya satu kerugian tidak menentukan semuanya. Ini mengurangi dampak kerugian, bukan menghilangkan risiko.',
    en: 'Diversification means spreading your money over different instruments and sectors, so that one loss does not decide everything. It softens losses; it does not remove the risk.',
    source: { ...GENERAL, documentTitle: 'Diversifikasi Portofolio Investasi Bagi Milenial', publisher: OJK, sourceUrl: 'https://sikapiuangmu.ojk.go.id/id/sikapipedia/articles/8a536612-4af6-4389-a2ce-967a560c3cf8', sectionTitle: 'Apa itu diversifikasi', excerpt: 'Diversifikasi berarti menyebar dana ke beberapa instrumen yang berbeda sifatnya, dan ke sektor yang berbeda. Ibarat telur: kalau semuanya ada di satu keranjang dan keranjang itu jatuh, semuanya pecah.\n\nContoh: kamu punya saham dari dua perusahaan dan salah satunya turun. Kerugianmu lebih kecil daripada kalau semua uangmu ada di saham yang turun itu.\n\nDiversifikasi mengurangi dampak kerugian, bukan menghilangkan risiko. Portofolio tetap perlu diperiksa secara berkala.' },
  },
  {
    asks: /ilegal|illegal|bodong|ponzi|scam/i,
    id: 'Waspadai tawaran yang tidak punya izin regulator, menjanjikan untung tinggi dan bebas risiko, memberi bonus besar kalau kamu mengajak orang lain, atau menjamin dana pasti aman.',
    en: 'Watch out for offers without a licence from a regulator, promises of high and risk-free profit, big bonuses for bringing in others, or a guarantee that your money is always safe.',
    source: { ...GENERAL, documentTitle: 'Kenali Ciri-ciri Investasi Ilegal dan Cara Menghindarinya dengan Prinsip 2L', publisher: OJK, sourceUrl: 'https://sikapiuangmu.ojk.go.id/id/sikapipedia/articles/f0c6d736-972e-4a17-9dff-a20a846d5ea5', sectionTitle: 'Ciri investasi ilegal', excerpt: '- Tidak punya izin dari regulator, misalnya OJK.\n- Menjanjikan untung tinggi dalam waktu singkat dan bebas risiko.\n- Memberi bonus besar kalau kamu mengajak investor baru.\n- Menjamin dana selalu aman atau pasti dibeli kembali.\n\nSalah satu modusnya adalah skema ponzi: keuntungan investor lama dibayar dari uang investor baru, bukan dari usaha sungguhan. Skema ini runtuh saat tidak ada lagi investor baru.' },
  },
  {
    asks: /short.?sell/i,
    id: 'Short selling adalah menjual saham yang belum kamu miliki: sahamnya dipinjam, dijual, lalu dibeli kembali untuk dikembalikan. Penjual untung kalau harganya turun dan rugi kalau harganya naik.',
    en: 'Short selling is selling shares you do not own yet: they are borrowed, sold, then bought back to be returned. The seller gains when the price falls and loses when it rises.',
    source: { ...GENERAL, documentTitle: 'Short Selling Bukan Jual Beli Saham Singkat!', publisher: IDX, sourceUrl: 'https://idxislamic.idx.co.id/whats-on-idx-islamic/berita-dan-artikel/short-selling-bukan-jual-beli-saham-singkat/', sectionTitle: 'Apa itu short selling', excerpt: 'Short selling adalah menjual saham yang belum kamu miliki. Sahamnya dipinjam dari pihak lain, dijual, lalu dibeli kembali untuk dikembalikan dalam jangka waktu tertentu. Penjual berharap harganya turun supaya bisa membeli kembali lebih murah. Kalau harganya malah naik, penjual rugi. Menurut Fatwa DSN-MUI Nomor 80 Tahun 2011, short selling bertentangan dengan prinsip syariah.' },
  },
  {
    // "per" is also an everyday word, so only capitals count.
    asks: /\bPER\b|\bPBV\b|\bpbv\b/,
    id: 'PER adalah harga saham dibagi laba per saham, dan PBV adalah harga saham dibagi nilai buku per saham. Contoh: harga Rp1.000 dan laba per saham Rp100, PER-nya 10 kali.',
    en: 'PER is the share price divided by the earnings per share, and PBV is the share price divided by the book value per share. Example: a price of Rp1,000 and earnings of Rp100 per share give a PER of 10.',
    source: { ...GENERAL, documentTitle: 'Stock Screener Column Explanation', publisher: IDX, sourceUrl: 'https://www.idx.co.id/id/investor/stock-screener-column-explanation/', sectionTitle: 'Arti PER, PBV, ROE, ROA, DER, dan NPM', excerpt: '- PER: harga saham dibagi laba per saham (EPS). Contoh: harga Rp1.000 dan EPS Rp100, PER-nya 10 kali.\n- PBV: harga saham dibagi nilai buku per saham. Nilai buku per saham adalah total ekuitas dibagi jumlah saham.\n- ROE: laba dibagi total ekuitas.\n- ROA: laba dibagi total aset.\n- DER: total liabilitas dibagi total ekuitas.\n- NPM: laba dibagi total pendapatan.\n\nLabanya adalah laba 12 bulan terakhir untuk pemilik perusahaan. Rasio ini menggambarkan kondisi perusahaan, bukan tanda untuk membeli atau menjual.' },
  },
  {
    asks: /dividen|capital gain/i,
    id: 'Ada dua sumber keuntungan saham: dividen, yaitu bagian laba yang dibagikan perusahaan, dan capital gain, yaitu selisih saat harga jual lebih tinggi dari harga beli. Keduanya tidak pasti.',
    en: 'Shares can pay off in two ways: dividends, the part of the profit that a company hands out, and capital gain, the difference when you sell for more than you paid. Neither is certain.',
    source: { ...GENERAL, documentTitle: 'Saham', publisher: IDX, sourceUrl: 'https://www.idx.co.id/id/produk/saham', sectionTitle: 'Keuntungan membeli saham', excerpt: 'Ada dua sumber keuntungan:\n\n- Dividen, yaitu bagian laba yang dibagikan perusahaan setelah disetujui RUPS. Bentuknya bisa uang tunai atau saham. Untuk menerimanya, kamu harus memegang saham itu sampai kamu diakui sebagai pemegang saham yang berhak atas dividen.\n- Capital gain, yaitu selisih saat harga jual lebih tinggi dari harga beli. Contoh: beli di harga Rp2.000 dan jual di harga Rp2.300, untungnya Rp300 per lembar.\n\nKeduanya tidak pasti: laba belum tentu dibagikan dan harga bisa turun.' },
  },
  {
    asks: /(apa itu saham|saham itu apa|what (is|are) (a )?(stock|share)s?)\W*$/i,
    id: 'Saham adalah bukti bahwa kamu ikut memiliki sebagian kecil dari sebuah perusahaan. Kamu punya klaim atas pendapatan dan aset perusahaan, dan berhak hadir dalam RUPS.',
    en: 'A share shows that you own a small part of a company. It gives you a claim on the income and assets of the company, and the right to attend the general meeting of shareholders (RUPS).',
    source: { ...GENERAL, documentTitle: 'Saham', publisher: IDX, sourceUrl: 'https://www.idx.co.id/id/produk/saham', sectionTitle: 'Apa itu saham', excerpt: 'Saham adalah bukti bahwa kamu ikut menanamkan modal di sebuah perusahaan. Artinya, kamu ikut memiliki perusahaan itu, walaupun bagiannya kecil. Pemilik saham punya klaim atas pendapatan dan aset perusahaan, dan berhak hadir dalam Rapat Umum Pemegang Saham (RUPS).' },
  },
];

function reply(question, language) {
  const answer = (status, text = null, citations = []) => ({ status, answer: text, citations, notice: NOTICES[status]?.[language] });
  if (/rekomendasi|recommend|prediksi|predict|besok|tomorrow|harus (beli|jual)|should i (buy|sell)/i.test(question)) return answer('OUT_OF_SCOPE');
  const cite = (source) => [{ rank: 1, truncated: false, sourceUrl: null, ...source }];
  const added = publishedLessons().find(({ sectionTitle }) => question.toLowerCase().includes(sectionTitle.toLowerCase()));
  if (added) return answer('ANSWERED', added.body, cite({ sourceCode: `RESEARCH_${added.documentId}`, documentTitle: added.documentTitle, sectionTitle: added.sectionTitle, publisher: added.publisher, versionNo: added.versionNo, excerpt: added.body, sourceUrl: added.sourceUrl }));
  const lesson = LESSONS.find(({ asks }) => asks.test(question));
  if (lesson) return answer('ANSWERED', lesson[language], cite(lesson.source));
  const talk = SMALL_TALK.find(({ asks }) => asks.test(question.trim()));
  return talk ? answer('CHAT', talk[language]) : { ...answer('NOT_FOUND', NO_LESSON[language]), notice: NOTICES.CHAT[language] };
}

function knowledge() {
  const fixed = LESSONS.map(({ source }) => ({ sectionTitle: source.sectionTitle, documentTitle: source.documentTitle, documentId: null, publisher: source.publisher, sourceUrl: source.sourceUrl ?? null, versionNo: source.versionNo, publishedAt: null, withheld: null }));
  const added = publishedLessons();
  return {
    usedChars: [...LESSONS.map(({ source }) => source.sectionTitle + source.excerpt), ...added.map(({ sectionTitle, body }) => sectionTitle + body)].join('').length,
    maxChars: 120_000,
    trustedHosts: TRUSTED_HOSTS,
    lessons: [...fixed, HELD_BACK, ...added.map((lesson) => ({ ...lesson, body: undefined, withheld: null }))],
  };
}

export const educationHandlers = [
  http.post(
    apiPath('/ai/education/questions'),
    withScenario('education', async ({ request }) => {
      const auth = authenticateBearer(request);
      if (auth.response) return auth.response;
      if (!readAssistant().enabled) return errorResponse({ status: 503, code: 'CAPABILITY_DISABLED', message: 'The learning assistant is switched off for now.' });
      const body = await request.json().catch(() => null);
      if (body === null) return errorResponse({ status: 400, code: 'MALFORMED_JSON', message: 'The request body is not valid JSON.' });
      const { question, language = 'id', history = [], ...unknown } = body;
      const length = typeof question === 'string' ? question.trim().length : 0;
      if (length < 2 || length > 300) return validationError([fieldIssue('body', 'question', 'INVALID_LENGTH', 'question must have 2 to 300 characters.')]);
      if (!['id', 'en'].includes(language) || Object.keys(unknown).length > 0) return validationError([fieldIssue('body', 'body', 'INVALID_VALUE', 'Send only question, language (id or en) and history.')]);
      if (!Array.isArray(history) || history.length > 3 || history.some((turn) => !turn?.question || !turn.answer || turn.answer.length > 2000)) return validationError([fieldIssue('body', 'history', 'INVALID_VALUE', 'history must have at most 3 questions with their answers.')]);
      return jsonResponse(reply(question, language));
    }),
  ),
  http.get(apiPath('/staff/ai/knowledge'), ({ request }) => {
    const gate = authenticateStaff(request, ['RESEARCH_PUBLISHER']);
    return gate.response ?? jsonResponse(knowledge());
  }),
];
