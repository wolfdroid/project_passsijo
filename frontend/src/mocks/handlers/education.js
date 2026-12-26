import { http } from 'msw';
import { apiPath, errorResponse, fieldIssue, jsonResponse, validationError } from '../http.js';
import { withScenario } from '../scenarios.js';
import { authenticateBearer } from './bearer.js';

/**
 * POST /ai/education/questions for the demo. No AI runs here: a few fixed answers, written from backend/education-content, for the page's sample questions.
 * Anything else is NOT_FOUND, and a question about a prediction or a recommendation is OUT_OF_SCOPE. The notices are the ones of the backend (education.texts.js).
 */
const NOTICES = {
  ANSWERED: {
    id: 'Jawaban ini diambil dari materi edukasi BIONS. Ini bukan saran investasi dan tidak memakai data akunmu.',
    en: 'This answer comes from BIONS education material. It is not investment advice and does not use your account data.',
  },
  NOT_FOUND: {
    id: 'Aku belum menemukan jawabannya di materi edukasi. Coba pakai kata lain, atau pilih salah satu pertanyaan contoh.',
    en: 'I could not find an answer in the education material. Try different words, or pick one of the sample questions.',
  },
  OUT_OF_SCOPE: {
    id: 'Aku tidak bisa memprediksi harga, merekomendasikan saham, atau menilai penyebab pergerakan satu saham. Aku bisa bantu menjelaskan konsep investasi dan cara kerja simulator.',
    en: 'I cannot predict prices, recommend stocks, or explain why one stock moved. I can help explain investing concepts and how the simulator works.',
  },
};
const RULES = { sourceCode: 'SIMULATOR_RULES', documentTitle: 'Aturan Simulator BIONS', publisher: 'Tim BIONS (simulasi)', versionNo: '2.0' };
const BASICS = { sourceCode: 'INVESTING_BASICS', documentTitle: 'Dasar-Dasar Investasi untuk Pemula', publisher: null, versionNo: '1.0' };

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
    asks: /diversifi/i,
    id: 'Diversifikasi berarti menyebar dana ke beberapa aset atau sektor, supaya kerugian pada satu aset tidak menentukan seluruh hasil. Risiko tidak hilang, tetapi dampak satu kejadian bisa berkurang.',
    en: 'Diversification means spreading money over several assets or sectors, so a loss on one does not decide the whole result. It does not remove risk, but it can reduce the effect of a single event.',
    source: { ...BASICS, sectionTitle: 'Apa itu diversifikasi', excerpt: 'Diversifikasi berarti menyebar dana ke beberapa aset atau sektor. Dengan begitu, kerugian pada satu aset tidak menentukan seluruh hasil portofolio. Diversifikasi tidak menghilangkan risiko, tetapi dapat mengurangi dampak satu kejadian pada portofolio.' },
  },
];

function reply(question, language) {
  const answer = (status, text = null, citations = []) => ({ status, answer: text, citations, notice: NOTICES[status][language] });
  if (/rekomendasi|recommend|prediksi|predict|besok|tomorrow|harus (beli|jual)|should i (buy|sell)/i.test(question)) return answer('OUT_OF_SCOPE');
  const lesson = LESSONS.find(({ asks }) => asks.test(question));
  return lesson ? answer('ANSWERED', lesson[language], [{ rank: 1, ...lesson.source, truncated: false, sourceUrl: null }]) : answer('NOT_FOUND');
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
      if (length < 3 || length > 300) return validationError([fieldIssue('body', 'question', 'INVALID_LENGTH', 'question must have 3 to 300 characters.')]);
      if (!['id', 'en'].includes(language) || Object.keys(unknown).length > 0) return validationError([fieldIssue('body', 'body', 'INVALID_VALUE', 'Send only question, language (id or en) and history.')]);
      if (!Array.isArray(history) || history.length > 3 || history.some((turn) => !turn?.question || !turn.answer || turn.answer.length > 2000)) return validationError([fieldIssue('body', 'history', 'INVALID_VALUE', 'history must have at most 3 questions with their answers.')]);
      return jsonResponse(reply(question, language));
    }),
  ),
];
