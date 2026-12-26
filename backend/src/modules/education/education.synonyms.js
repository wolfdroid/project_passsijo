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
  // English question and function words
  'what', 'how', 'why', 'when', 'where', 'which', 'who', 'is', 'are', 'was', 'were', 'be', 'been', 'the', 'a', 'an', 'of', 'to', 'in', 'on', 'for',
  'from', 'with', 'between', 'and', 'or', 'do', 'does', 'did', 'can', 'could', 'will', 'would', 'should', 'has', 'have', 'my', 'i', 'me', 'you', 'it',
  'this', 'that', 'there', 'just', 'still', 'yet', 'not', 'many', 'much', 'mean', 'means', 'meaning', 'explain', 'please',
];

// One group = words that count as one term (guide 6.1 step 4). A phrase with a space, such as
// "reksa dana", is searched as a phrase. The material is in Indonesian, so an English question only
// finds a section through the English words listed here. Keep "+" and "_" inside tokens such as "t+2" and "partially_filled".
export const VARIANT_GROUPS = [
  ['jual', 'dijual', 'menjual', 'penjualan', 'sell', 'selling', 'sold'],
  ['beli', 'dibeli', 'membeli', 'pembelian', 'buy', 'buying', 'bought'],
  ['order', 'orderan', 'pesanan', 'pemesanan', 'orders'],
  ['antre', 'antri', 'antrean', 'antrian', 'mengantre', 'queued', 'queue', 'waiting'],
  ['settlement', 'penyelesaian', 't+2', 'settle', 'settled'],
  ['tolak', 'ditolak', 'penolakan', 'rejected'],
  ['terisi', 'filled', 'terpenuhi'],
  ['partially_filled', 'sebagian', 'partially', 'partial'],
  ['expired', 'kedaluwarsa', 'kadaluarsa', 'hangus', 'expire', 'expires'],
  ['biaya', 'fee', 'ongkos', 'komisi', 'fees', 'cost', 'costs'],
  ['saldo', 'dana', 'uang', 'money', 'cash', 'balance', 'funds'],
  ['tahan', 'ditahan', 'menahan', 'penahanan', 'reserved', 'hold', 'held'],
  ['harga', 'price', 'prices'],
  ['kelipatan', 'fraksi', 'tick'],
  ['beda', 'bedanya', 'perbedaan', 'membedakan', 'difference', 'different'],
  ['turun', 'turunnya', 'penurunan', 'menurun', 'down', 'fall', 'drop'],
  ['naik', 'naiknya', 'kenaikan', 'up', 'rise'],
  ['risiko', 'resiko', 'risk', 'risks'],
  ['diversifikasi', 'diversifikasikan', 'diversification', 'diversify'],
  ['reksa dana', 'reksadana', 'mutual fund', 'mutual funds'],
  ['lembar', 'lembaran'],
  ['lot', 'lots'],
  ['simulator', 'simulasi'],
  ['asli', 'nyata', 'sungguhan', 'real'],
  ['bursa', 'pasar', 'market', 'exchange'],
  ['berkurang', 'kurang', 'pengurangan'],
  ['saham', 'stock', 'stocks', 'share', 'shares'],
  ['transaksi', 'transaction', 'transactions'],
  ['investasi', 'investment', 'investing', 'invest'],
  ['nilai', 'value'],
  ['dividen', 'dividend', 'dividends'],
];

// Maximum number of word groups kept from one question (guide 6.1 step 5).
export const MAX_GROUPS = 8;
