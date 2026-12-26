/** Teks Asisten belajar AI, dengan kalimat yang sama seperti di web. Digabung di app.js. */
export const assistantTexts = {
  assistantTitle: 'Asisten belajar AI',
  assistantText: 'Tanya dasar investasi dan aturan simulator. Jawabannya lengkap dengan sumber.',
  assistantOpen: 'Tanya asisten',
  assistantLead:
    'Hai! Tanya saja soal simulator BIONS dan materi belajar kami. AI hanya menjawab dari materi yang sudah disetujui, lengkap dengan sumbernya.',
  assistantQuestion: 'Pertanyaan Anda',
  assistantPrivacy:
    'Jangan tulis sandi, nomor rekening, atau data pribadi. Percakapan ini diproses oleh layanan AI Google (Gemini).',
  assistantTooShort: 'Tulis minimal 2 karakter.',
  assistantAsk: 'Tanya',
  assistantAsking: 'Mencari jawaban…',
  assistantSamplesTitle: 'Pertanyaan contoh',
  assistantSamples: [
    'Apa itu 1 lot?',
    'Kenapa order saya masih antre?',
    'Kapan saham yang baru saya beli bisa dijual?',
    'Berapa biaya transaksinya?',
  ],
  assistantSources: 'Sumber jawaban',
  assistantSourceVersion: (title, version) => `${title}, versi ${version}`,
  assistantPublisher: (name) => `Penerbit: ${name}`,
  assistantOpenSource: 'Buka sumber asli',
  assistantLimit: 'Anda sudah mencapai batas pertanyaan hari ini. Anda bisa bertanya lagi mulai pukul 00.00 WIB.',
  assistantPaused: 'Asisten sedang dihentikan sementara. Coba lagi nanti.',
  assistantFailed:
    'Asisten belum dapat menjawab. Pertanyaan Anda masih ada di kolom isian; coba lagi sebentar lagi.',
};
