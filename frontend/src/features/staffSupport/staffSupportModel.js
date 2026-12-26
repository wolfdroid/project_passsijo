import { CASE_STATUSES } from '../../utils/staffSupportContract.js';

export const STATUS_WORDS = Object.freeze({ OPEN: 'Menunggu di antrean', ASSIGNED: 'Ditugaskan', RESOLVED: 'Selesai', CLOSED: 'Ditutup' });
export const STATUS_TONES = Object.freeze({ OPEN: 'menunggu', ASSIGNED: 'aktif', RESOLVED: 'netral', CLOSED: 'netral' });
export const PRIORITY_WORDS = Object.freeze({ LOW: 'Rendah', NORMAL: 'Normal', HIGH: 'Tinggi', URGENT: 'Mendesak' });
export const CATEGORY_WORDS = Object.freeze({ ACCOUNT: 'Akun', TRADING: 'Trading', FUNDING: 'Pendanaan', TECHNICAL: 'Teknis', AI: 'AI', COMMUNITY: 'Komunitas', APPEAL: 'Banding', OTHER: 'Lainnya' });
/** The two tabs of the queue (UX-1B.4, FigCraft "Kasus saya" and "Antrean"). Each is ONE scope of the server; there is no merged "Semua" list. */
export const TABS = Object.freeze(['mine', 'queue']);
export const TAB_WORDS = Object.freeze({
  mine: { label: 'Kasus saya', metric: 'Kasus saya', about: 'Kasus yang ditugaskan kepada Anda dan masih berjalan.' },
  queue: { label: 'Antrean', metric: 'Kasus dalam antrean', about: 'Kasus baru yang belum diambil siapa pun. Urutan dari server: yang paling mendesak lebih dulu.' },
});

export const INTERNAL_LABEL = 'Internal — Tidak terlihat oleh nasabah';
export const INTERNAL_NOTE_TEXT = 'Catatan ini hanya dapat dilihat petugas yang berwenang.';
export const CUSTOMER_REPLY_TEXT = 'Nasabah akan melihat pesan ini dan menerima notifikasi bahwa ada balasan (isi pesan tidak ada di notifikasi).';

/** What a staff member is told about a case they can read but not work on. */
export const READ_ONLY_WORDS = Object.freeze({
  other: 'Kasus ini ditugaskan kepada petugas lain. Anda hanya dapat membacanya. Hanya petugas yang ditugaskan yang dapat membalas atau menyelesaikannya.',
  resolved: 'Kasus ini sudah selesai. Tidak ada balasan atau penyelesaian lagi. Nasabah membuka kasus baru bila perlu.',
  closed: 'Kasus ini sudah ditutup. Tidak ada tindakan lagi.',
});

const ACCESS = {
  MFA_REQUIRED: 'Langkah verifikasi kode belum selesai untuk sesi ini. Masuk lagi untuk melanjutkan. Tidak ada yang diubah.',
  ROLE_REQUIRED: 'Peran Anda tidak mengizinkan tindakan ini (peran mungkin baru berubah). Tidak ada yang diubah.',
  STAFF_ONLY: 'Akun ini tidak dapat memakai alat staf. Tidak ada yang diubah.',
};
const statusWord = (error) => {
  const now = error?.details?.values?.status;
  return typeof now === 'string' && CASE_STATUSES.includes(now) ? STATUS_WORDS[now] : null;
};

/** What a REFUSED write says to a person (status and code only, never the server's text). `refreshHelps`: reading the case again explains it. */
export function describeSupportRefusal(error) {
  if (error?.status === 401) return { message: 'Sesi Anda berakhir. Masuk lagi untuk melanjutkan. Tidak ada yang diubah.' };
  if (error?.status === 403) return { message: ACCESS[error.code] ?? ACCESS.ROLE_REQUIRED };
  if (error?.status === 400) return { message: 'Server menolak isian ini. Periksa teksnya (panjang dan isi), lalu coba lagi. Tidak ada yang diubah.' };
  if (error?.status === 404) return { message: 'Kasus tidak ditemukan atau tidak lagi dapat Anda buka. Tidak ada yang diubah.', refreshHelps: true };
  if (error?.status === 409 && error.code === 'CASE_NOT_ASSIGNABLE') {
    const word = statusWord(error);
    return { message: `Kasus ini sudah diambil petugas lain atau sudah bukan antrean${word ? ` (status sekarang: ${word})` : ''}. Tidak ada yang Anda ubah. Muat ulang untuk melihat keadaan terbaru.`, refreshHelps: true };
  }
  if (error?.status === 409) {
    const word = statusWord(error);
    return { message: `Kasus ini bukan kasus Anda yang berstatus Ditugaskan${word ? ` (status sekarang: ${word})` : ''}. Hanya petugas yang ditugaskan yang dapat membalas atau menyelesaikannya. Tidak ada yang diubah. Muat ulang untuk melihat keadaan terbaru.`, refreshHelps: true };
  }
  return { message: 'Server menolak permintaan ini. Tidak ada yang diubah.' };
}

/** The words of an outcome that could not be established (never worded as done, never as failed). */
export const UNCERTAIN_WORDS = Object.freeze({
  assign: 'Hasil pengambilan kasus belum pasti: jawaban server tidak diterima atau tidak dapat dibaca, jadi tidak bisa dipastikan apakah kasus ini sudah menjadi milik Anda. Aplikasi tidak mengirim ulang. Muat ulang kasus (hanya baca). Bila kasus tampak ditugaskan kepada Anda, itu petunjuk, belum bukti bahwa permintaan ini penyebabnya (tab atau perangkat lain bisa saja mengambilnya).',
  messageCustomer: 'Hasil pengiriman balasan belum pasti: jawaban server tidak diterima atau tidak dapat dibaca, jadi tidak bisa dipastikan apakah nasabah sudah menerimanya. Aplikasi tidak mengirim ulang dan draf Anda tetap ada. Muat ulang kasus (hanya baca) dan lihat percakapan. Pesan yang sama di sana adalah petunjuk, bukan bukti pasti. Mengirim lagi adalah keputusan Anda dan dapat membuat nasabah menerima pesan ganda.',
  messageInternal: 'Hasil penyimpanan catatan internal belum pasti: jawaban server tidak diterima atau tidak dapat dibaca. Aplikasi tidak mengirim ulang dan draf Anda tetap ada. Muat ulang kasus (hanya baca). Catatan yang sama di percakapan adalah petunjuk, bukan bukti pasti. Menyimpan lagi dapat membuat catatan ganda.',
  resolve: 'Hasil penyelesaian kasus belum pasti: jawaban server tidak diterima atau tidak dapat dibaca, jadi tidak bisa dipastikan apakah kasus sudah selesai dan nasabah sudah menerima catatannya. Aplikasi tidak mengirim ulang dan catatan Anda tetap ada. Muat ulang kasus (hanya baca). Status Selesai belum membuktikan bahwa permintaan ini penyebabnya (petugas lain, termasuk Anda dari tab lain, bisa saja menyelesaikannya).',
});
