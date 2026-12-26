/**
 * Fixed notices, per status and language. NOT_FOUND and OUT_OF_SCOPE stand alone, for when there is no
 * checked reply to show; under a reply that is not an answer the CHAT notice is used.
 */
export const NOTICES = Object.freeze({
  CHAT: Object.freeze({
    id: 'Aku asisten AI. Aku hanya menjawab dari materi edukasi yang sudah disetujui BIONS dan tidak memberi saran investasi.',
    en: 'I am an AI assistant. I only answer from education material approved by BIONS, and I do not give investment advice.',
  }),
  ANSWERED: Object.freeze({
    id: 'Jawaban ini diambil dari materi edukasi BIONS. Ini bukan saran investasi dan tidak memakai data akunmu.',
    en: 'This answer comes from BIONS education material. It is not investment advice and does not use your account data.',
  }),
  NOT_FOUND: Object.freeze({
    id: 'Aku belum menemukan jawabannya di materi edukasi. Coba pakai kata lain, atau pilih salah satu pertanyaan contoh.',
    en: 'I could not find an answer in the education material. Try different words, or pick one of the sample questions.',
  }),
  OUT_OF_SCOPE: Object.freeze({
    id: 'Aku tidak bisa memprediksi harga, merekomendasikan saham, atau menilai penyebab pergerakan satu saham. Aku bisa bantu menjelaskan konsep investasi dan cara kerja simulator.',
    en: 'I cannot predict prices, recommend stocks, or explain why one stock moved. I can help explain investing concepts and how the simulator works.',
  }),
});
