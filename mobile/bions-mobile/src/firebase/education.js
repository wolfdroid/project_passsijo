/**
 * Asisten belajar di mode Firebase: tidak ada AI, hanya jawaban tetap untuk pertanyaan contoh. Isinya aturan simulator
 * di folder ini (ledger.js dan market.js), jadi ikut diubah bila aturan itu berubah.
 */
import { invalid } from './failure';

const source = (documentTitle, sectionTitle, excerpt) => ({
  rank: 1, sourceCode: 'FIREBASE', documentTitle, sectionTitle, publisher: 'BIONS', versionNo: 1, excerpt, truncated: false, sourceUrl: null,
});

/** Urutannya sama dengan `assistantSamples`: [kata yang dicari, judul bagian, jawaban]. */
const LESSONS = {
  id: {
    title: 'Aturan simulator BIONS',
    notice: 'Jawaban contoh untuk mode pengembangan, bukan dari AI.',
    unknown: 'Mode pengembangan hanya punya jawaban untuk pertanyaan contoh.',
    rows: [
      [/1 lot|satu lot/, 'Ukuran lot', '1 lot = 100 lembar saham. Jumlah order selalu kelipatan 1 lot.'],
      [/antre/, 'Order di luar jam pasar', 'Order yang dikirim di luar jam terima order mengantre sampai sesi berikutnya dibuka. Setelah itu order terisi bila harga pasar mencapai harga limit Anda.'],
      [/bisa dijual/, 'Penyelesaian T+2', 'Saham yang baru dibeli langsung bisa dijual setelah order terisi. Uang hasil jualnya bisa dipakai setelah penyelesaian, yaitu 2 hari bursa sesudahnya (T+2).'],
      [/biaya/, 'Biaya transaksi', 'Biaya simulasi 0,15% dari nilai transaksi, sama untuk beli dan jual. Perkiraannya tampil saat order ditinjau.'],
    ],
  },
  en: {
    title: 'BIONS simulator rules',
    notice: 'A sample answer for development mode, not from an AI.',
    unknown: 'Development mode only has answers for the sample questions.',
    rows: [
      [/1 lot|one lot/, 'Lot size', '1 lot = 100 shares. An order is always a whole number of lots.'],
      [/queued/, 'Orders outside market hours', 'An order sent outside the hours that accept orders waits until the next session opens. After that it is filled when the market price reaches your limit price.'],
      [/sell shares/, 'Settlement T+2', 'Shares you just bought can be sold after settlement, 2 trading days after the order is filled (T+2).'],
      [/fee/, 'Transaction fee', 'The simulated fee is 0.15% of the transaction value, the same for buying and selling. The estimate shows when you review an order.'],
    ],
  },
};

export function answerQuestion({ body }) {
  const { question, language = 'id' } = body ?? {};
  const text = typeof question === 'string' ? question.trim().toLowerCase() : '';
  if (text.length < 2 || text.length > 300) invalid('question', 'INVALID_VALUE');
  const { title, notice, unknown, rows } = LESSONS[language] ?? LESSONS.id;
  const found = rows.find(([words]) => words.test(text));
  if (!found) return { status: 'NOT_FOUND', answer: null, citations: [], notice: unknown };
  return { status: 'ANSWERED', answer: found[2], citations: [source(title, found[1], found[2])], notice };
}
