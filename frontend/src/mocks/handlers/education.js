import { http } from 'msw';
import { apiPath, errorResponse, fieldIssue, jsonResponse, validationError } from '../http.js';
import { publishedLessons, TRUSTED_HOSTS } from '../researchStaffState.js';
import { withScenario } from '../scenarios.js';
import { authenticateBearer } from './bearer.js';
import { authenticateStaff } from './staffGate.js';

/**
 * POST /ai/education/questions for the demo. No AI runs here: a few fixed answers, written from backend/education-content, for the page's sample questions, and the text of a lesson the demo staff published when the question holds its title.
 * A greeting is CHAT, anything else NOT_FOUND, and a question about a prediction or a recommendation is OUT_OF_SCOPE. The notices are the ones of the backend (education.texts.js).
 * GET /staff/ai/knowledge: the lessons above, one that is held back like in the backend, and what the demo staff published.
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
const HELD_BACK = { sectionTitle: 'Apa itu diversifikasi', documentTitle: 'Dasar-Dasar Investasi untuk Pemula', documentId: null, publisher: null, sourceUrl: null, versionNo: 1, publishedAt: null, withheld: 'NO_TRUSTED_SOURCE' };
const SMALL_TALK = [
  { asks: /^(hai|halo|hi|hello|hey|selamat (pagi|siang|sore|malam)|good (morning|afternoon|evening))\b/i, id: 'Hai! Senang bisa bantu. Mau mulai dari mana: arti satu lot, cara kerja order, atau biaya transaksi?', en: 'Hi! Happy to help. Where shall we start: what one lot means, how orders work, or the fees?' },
  { asks: /terima ?kasih|makasih|thank/i, id: 'Sama-sama! Kalau ada yang masih membingungkan soal simulator, tanya saja lagi.', en: 'You are welcome! If anything about the simulator is still unclear, just ask.' },
];
const NO_LESSON = {
  id: 'Maaf, soal itu belum ada di materiku. Aku bisa bantu soal simulator BIONS, misalnya arti satu lot, kenapa order antre, kapan saham bisa dijual, atau biaya transaksi. Mau bahas yang mana?',
  en: 'Sorry, my material does not cover that yet. I can help with the BIONS simulator, for example what one lot means, why an order is queued, when you can sell, or the fees. Which one would you like?',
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
    id: 'Saham bisa dijual setelah settlement, yaitu pukul 08.00 WIB pada hari bursa kedua setelah pembelian. Contoh: pembelian hari Senin bisa dijual mulai hari Rabu.',
    en: 'You can sell shares after settlement: 08:00 WIB on the second trading day after you bought them. Shares bought on Monday can be sold from Wednesday.',
    source: { ...RULES, sectionTitle: 'Settlement T+2', excerpt: 'Settlement adalah penyelesaian transaksi. Di BIONS, settlement terjadi pukul 08.00 WIB pada hari bursa kedua setelah transaksi. Setelah pembelian terisi, saham sudah ada di portofolio, tetapi baru bisa dijual setelah settlement.' },
  },
  {
    asks: /biaya|\bfees?\b/i,
    id: 'Untuk order yang dibuat sampai 31 Desember 2026, biayanya 0,15% untuk beli dan 0,25% untuk jual. Mulai 1 Januari 2027 menjadi 0,13% dan 0,23%. Biaya jual lebih tinggi karena sudah termasuk pajak 0,1%.',
    en: 'For orders placed until 31 December 2026 the fee is 0.15% to buy and 0.25% to sell. From 1 January 2027 it is 0.13% and 0.23%. Selling costs more because it includes a 0.1% tax.',
    source: { ...RULES, sectionTitle: 'Biaya transaksi', excerpt: 'Pesanan yang dibuat sampai 31 Desember 2026: beli 0,15% dan jual 0,25% dari nilai transaksi. Pesanan yang dibuat mulai 1 Januari 2027: beli 0,13% dan jual 0,23% dari nilai transaksi. Biaya jual lebih tinggi karena sudah termasuk pajak 0,1%. Tidak ada biaya minimum.' },
  },
];

function reply(question, language) {
  const answer = (status, text = null, citations = []) => ({ status, answer: text, citations, notice: NOTICES[status]?.[language] });
  if (/rekomendasi|recommend|prediksi|predict|besok|tomorrow|harus (beli|jual)|should i (buy|sell)/i.test(question)) return answer('OUT_OF_SCOPE');
  const cite = (source) => [{ rank: 1, truncated: false, sourceUrl: null, ...source }];
  const lesson = LESSONS.find(({ asks }) => asks.test(question));
  if (lesson) return answer('ANSWERED', lesson[language], cite(lesson.source));
  const added = publishedLessons().find(({ sectionTitle }) => question.toLowerCase().includes(sectionTitle.toLowerCase()));
  if (added) return answer('ANSWERED', added.body, cite({ sourceCode: `RESEARCH_${added.documentId}`, documentTitle: added.documentTitle, sectionTitle: added.sectionTitle, publisher: added.publisher, versionNo: added.versionNo, excerpt: added.body, sourceUrl: added.sourceUrl }));
  const talk = SMALL_TALK.find(({ asks }) => asks.test(question.trim()));
  return talk ? answer('CHAT', talk[language]) : { ...answer('NOT_FOUND', NO_LESSON[language]), notice: NOTICES.CHAT[language] };
}

function knowledge() {
  const fixed = LESSONS.map(({ source }) => ({ sectionTitle: source.sectionTitle, documentTitle: source.documentTitle, documentId: null, publisher: source.publisher, sourceUrl: null, versionNo: source.versionNo, publishedAt: null, withheld: null }));
  const added = publishedLessons();
  return {
    usedChars: [...LESSONS.map(({ source }) => source.sectionTitle + source.excerpt), ...added.map(({ sectionTitle, body }) => sectionTitle + body)].join('').length,
    maxChars: 60_000,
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
