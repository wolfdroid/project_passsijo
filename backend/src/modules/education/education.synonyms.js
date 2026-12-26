// Word lists for the education chatbot: data only, no logic. All words are lower case.
// Source: education.synonyms.draft.mjs (built from the training questions, never the holdout set).
// Removed from the question after lower-casing (guide 6.1 step 3).
// Do not add words that carry meaning in a section title, such as "arti", "masih" or "beda".
export const STOP_WORDS = [
  // question words
  'apa', 'apakah', 'bagaimana', 'gimana', 'kenapa', 'mengapa', 'kapan', 'berapa', 'mana', 'siapa',
  // pronouns and pointers
  'saya', 'aku', 'gue', 'gw', 'kamu', 'anda', 'kita', 'ini', 'itu', 'sini', 'situ', 'tersebut',
  // particles and fillers
  'sih', 'dong', 'deh', 'kok', 'ya', 'yah', 'nih', 'tuh', 'lho', 'kah', 'nya', 'nggak', 'ngga', 'gak', 'ga', 'enggak',
  // function words
  'yang', 'di', 'ke', 'dari', 'dan', 'atau', 'dengan', 'untuk', 'pada', 'dalam', 'adalah', 'ialah', 'juga', 'saja', 'aja',
  'sama', 'lagi', 'sudah', 'udah', 'belum', 'bisa', 'dapat', 'harus', 'mau', 'ingin', 'ada', 'punya', 'padahal', 'tapi', 'tetapi',
  'maksud', 'maksudnya', 'artinya', 'sebenarnya', 'tolong', 'jelaskan',
  // English question words
  'what', 'how', 'why', 'when', 'is', 'are', 'the', 'a', 'an', 'of', 'to', 'in', 'and', 'or', 'do', 'does', 'my', 'i',
];

// One group = words that count as one term (guide 6.1 step 4). A phrase with a space, such as
// "reksa dana", is searched as a phrase. Keep "+" and "_" inside tokens such as "t+2" and "partially_filled".
export const VARIANT_GROUPS = [
  ['jual', 'dijual', 'menjual', 'penjualan', 'sell'],
  ['beli', 'dibeli', 'membeli', 'pembelian', 'buy'],
  ['order', 'orderan', 'pesanan', 'pemesanan'],
  ['antre', 'antri', 'antrean', 'antrian', 'mengantre', 'queued'],
  ['settlement', 'penyelesaian', 't+2'],
  ['tolak', 'ditolak', 'penolakan', 'rejected'],
  ['terisi', 'filled', 'terpenuhi'],
  ['partially_filled', 'sebagian'],
  ['expired', 'kedaluwarsa', 'kadaluarsa', 'hangus'],
  ['biaya', 'fee', 'ongkos', 'komisi'],
  ['saldo', 'dana', 'uang'],
  ['tahan', 'ditahan', 'menahan', 'penahanan', 'reserved'],
  ['harga', 'price'],
  ['kelipatan', 'fraksi', 'tick'],
  ['beda', 'bedanya', 'perbedaan', 'membedakan'],
  ['turun', 'turunnya', 'penurunan', 'menurun'],
  ['naik', 'naiknya', 'kenaikan'],
  ['risiko', 'resiko', 'risk'],
  ['diversifikasi', 'diversifikasikan'],
  ['reksa dana', 'reksadana'],
  ['lembar', 'lembaran'],
  ['lot', 'lots'],
  ['simulator', 'simulasi'],
  ['asli', 'nyata', 'sungguhan'],
  ['bursa', 'pasar'],
  ['berkurang', 'kurang', 'pengurangan'],
];

// Maximum number of word groups kept from one question (guide 6.1 step 5).
export const MAX_GROUPS = 8;
