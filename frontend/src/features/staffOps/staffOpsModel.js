import { formatInstant } from '../../utils/dates.js';
import { OUTBOX_STATUSES, SERVICE_CODES } from '../../utils/staffOpsContract.js';
import { canReadDeadOutbox, canReadOpsStatus, canReadServiceControls, canReplayOutbox, switchableServices } from '../../utils/staffOpsPermissions.js';
import { describeGrant, readStaffGrants } from '../../utils/staffPermissions.js';

/** What each of the six switches is, in words (FigCraft s60-s62), and what the SERVER does while it is off, as far as the backend code says (backend/src/modules/ops/serviceControls.service.js and its callers, read only). Nothing is promised that the code does not show. */
export const SERVICE_INFO = Object.freeze({
  ORDER_SUBMISSION: { label: 'Pengiriman order', about: 'Order baru dari pelanggan simulasi.', effect: 'Selama mati, order BARU ditolak server. Pembatalan, pencocokan, dan penyelesaian order yang sudah ada tetap berjalan (menurut dokumentasi server).' },
  SIMULATED_TRANSFERS: { label: 'Transfer simulasi', about: 'Transfer dana simulasi masuk dan keluar.', effect: 'Selama mati, transfer simulasi baru ditolak server dengan pesan layanan sedang dijeda.' },
  AI: { label: 'Asisten AI', about: 'Fitur asisten AI untuk pelanggan.', effect: 'Dampak saklar ini belum dapat dipastikan dari kode server yang tersedia. Pastikan dengan tim AI sebelum mengubahnya.' },
  COMMUNITY_POSTING: { label: 'Posting komunitas', about: 'Membuat dan mengubah postingan komunitas.', effect: 'Selama mati, aksi posting komunitas yang diperiksa server ditolak dengan pesan layanan sedang dijeda.' },
  UPLOADS: { label: 'Unggahan berkas', about: 'Unggahan dokumen dan berkas.', effect: 'Selama mati, unggahan baru ditolak server dengan pesan layanan sedang dijeda.' },
  MARKET_DATA: { label: 'Data pasar', about: 'Pembaruan harga simulasi.', effect: 'Pembaruan data pasar simulasi mengikuti saklar ini: selama mati, harga berhenti diperbarui.' },
});

export const ACTION_WORDS = Object.freeze({ ENABLE: { verb: 'Nyalakan', done: 'dinyalakan', state: 'menyala' }, DISABLE: { verb: 'Matikan', done: 'dimatikan', state: 'mati' } });

export const OUTBOX_STATUS_WORDS = Object.freeze({ PENDING: 'Menunggu', PROCESSING: 'Diproses', RETRY: 'Dicoba ulang', PUBLISHED: 'Terkirim', DEAD: 'Gagal permanen' });

const KNOWN_CATEGORY_WORDS = Object.freeze({ HANDLER_FAILED: 'Penangan gagal', LEASE_EXPIRED: 'Waktu proses pekerja habis' });
/** The error category of the server in words when it is known, else the category itself as plain text (never a guess about what it means). */
export const describeErrorCategory = (code) => (code === null ? 'Tidak ada' : (KNOWN_CATEGORY_WORDS[code] ?? code));

/** The grants that matter in Operations, in the order of the menu. */
const OPS_GRANTS = Object.freeze(['TRADING_OPS', 'AI_OPS', 'SECURITY_OPS', 'ADMIN']);

/**
 * "Peran Anda: …" (FigCraft Ops): what THIS session may do in Operations, said in words. It is built from the permission helpers (the same functions that decide which button is a button), never from a table of its own, so the sentence can
 * not promise what the buttons do not offer. The server stays the authority.
 * @returns {string}
 */
export function describeOpsRole(user, now = Date.now()) {
  const roles = readStaffGrants(user, now).known.filter((code) => OPS_GRANTS.includes(code)).map(describeGrant);
  const switchable = switchableServices(user, now);
  const can = [];
  if (canReadOpsStatus(user, now)) can.push('melihat status layanan');
  if (canReadDeadOutbox(user, now)) can.push('melihat tugas yang gagal');
  if (canReplayOutbox(user, now)) can.push('mengirim ulang tugas yang gagal');
  if (canReadServiceControls(user, now)) can.push('melihat saklar layanan');
  if (switchable.length === SERVICE_CODES.length) can.push('mengubah keenam layanan');
  else if (switchable.length > 0) can.push(`mengubah ${switchable.map((code) => SERVICE_INFO[code].label).join(', ')}`);
  const notes = [];
  if (canReadDeadOutbox(user, now) && !canReplayOutbox(user, now)) notes.push('Mengirim ulang tugas hanya untuk Operasi trading dan Admin.');
  if (switchable.length > 0 && switchable.length < SERVICE_CODES.length) notes.push('Layanan lain hanya bisa dilihat.');
  if (canReadServiceControls(user, now) && !canReadOpsStatus(user, now)) notes.push('Status layanan dan tugas yang gagal tidak tersedia untuk peran ini.');
  return `Peran Anda: ${roles.length > 0 ? roles.join(', ') : 'tanpa peran Operasi'}. ${can.length > 0 ? `Anda dapat ${can.join(', ')}.` : 'Anda tidak dapat melakukan apa pun di Operasi.'} ${notes.join(' ')}`.trim();
}

export function describeAge(seconds) {
  if (seconds === null || seconds === undefined) return null;
  if (seconds < 60) return `${seconds} detik`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} menit`;
  return `${Math.floor(seconds / 3600)} jam ${Math.floor((seconds % 3600) / 60)} menit`;
}

/** The sentence about the latest change of a switch, from what the server says (never an invented history). */
export function describeLastChange(lastChange) {
  if (lastChange === null) return 'Belum pernah diubah.';
  const when = formatInstant(lastChange.effectiveAt);
  const ending = lastChange.expiresAt === null ? '' : ` Berakhir otomatis ${formatInstant(lastChange.expiresAt)}.`;
  return `${lastChange.action === 'DISABLE' ? 'Dimatikan' : 'Dinyalakan'} sejak ${when}.${ending}`;
}

/**
 * Was a failed write REFUSED (the server said no, nothing was done) or is its outcome UNCERTAIN? Only a status the contract documents for the operation is a refusal: the transport marks everything else as `outcomeUncertain`
 * (a timeout, a lost connection, a 5xx, a success that could not be read, a session that changed while it was on the wire). A failure with no HTTP status and no mark that was never sent (the call was refused before it left) is `not-sent`.
 * @returns {'rejected' | 'uncertain' | 'not-sent'}
 */
export function classifyWriteFailure(error) {
  if (error?.outcomeUncertain === true) return 'uncertain';
  if (error?.code === 'INVALID_REQUEST' || error?.code === 'REQUEST_ABORTED') return 'not-sent';
  if (typeof error?.status === 'number') return 'rejected';
  return 'uncertain'; // an error this screen does not know: it can not be said that nothing was done
}

const ISSUE_FIELD = Object.freeze({ ONLY_FOR_DISABLE: 'expiresAt', NOT_IN_FUTURE: 'expiresAt' });
const fieldProblems = (error) => {
  const out = {};
  for (const item of error?.details?.fieldErrors ?? []) {
    const field = ISSUE_FIELD[item.issue] ?? (item.field === 'reason' || item.field === 'expiresAt' ? item.field : null);
    if (field && out[field] === undefined) out[field] = field === 'reason' ? 'Alasan tidak diterima server. Periksa panjangnya (10 sampai 400 karakter).' : 'Waktu berakhir tidak diterima server. Pilih waktu di masa depan, hanya untuk mematikan layanan.';
  }
  return out;
};

const ACCESS = {
  MFA_REQUIRED: 'Langkah verifikasi kode belum selesai untuk sesi ini. Masuk lagi untuk melanjutkan. Tidak ada yang diubah.',
  ROLE_REQUIRED: 'Peran Anda tidak mengizinkan tindakan ini (peran mungkin baru berubah). Tidak ada yang diubah.',
  STAFF_ONLY: 'Akun ini tidak dapat memakai alat staf. Tidak ada yang diubah.',
};

/** What a REFUSED write says to a person, from the status and the code only (never the text of the server), and the problems of the fields it names. */
export function describeRefusal(error, { kind }) {
  const fields = fieldProblems(error);
  if (error?.status === 401) return { message: 'Sesi Anda berakhir. Masuk lagi untuk melanjutkan. Tidak ada yang diubah.', fields };
  if (error?.status === 403) return { message: ACCESS[error.code] ?? ACCESS.ROLE_REQUIRED, fields };
  if (error?.status === 400) return { message: 'Server menolak isian ini. Periksa alasan dan waktu berakhir, lalu coba lagi. Tidak ada yang diubah.', fields };
  if (kind === 'replay' && error?.status === 404) return { message: 'Pekerjaan ini tidak ditemukan lagi. Tidak ada yang diubah. Muat ulang daftar untuk melihat keadaan terbaru.', fields, refreshHelps: true };
  if (kind === 'replay' && error?.status === 409) {
    const now = error.details?.values?.status;
    const word = typeof now === 'string' && OUTBOX_STATUSES.includes(now) ? OUTBOX_STATUS_WORDS[now] : null;
    return { message: `Pekerjaan ini sudah bukan "gagal permanen"${word ? ` (status sekarang: ${word})` : ''}, mungkin sudah dikirim ulang oleh operator lain. Tidak ada yang diubah oleh Anda. Muat ulang daftar untuk melihat keadaan terbaru.`, fields, refreshHelps: true };
  }
  return { message: 'Server menolak permintaan ini. Tidak ada yang diubah.', fields };
}

/** The words of an outcome that could not be established (FE guide: never worded as done, never as failed). */
export const UNCERTAIN_SERVICE_TEXT = (label, action) => `Hasil "${ACTION_WORDS[action].verb} ${label}" belum pasti: jawaban server tidak diterima atau tidak dapat dibaca, jadi tidak bisa dipastikan apakah perubahannya terjadi. Aplikasi tidak mengirim ulang. Muat ulang status (hanya baca) untuk melihat keadaan sekarang. Status yang sama dengan yang Anda maksud belum membuktikan bahwa permintaan ini penyebabnya (operator lain bisa saja mengubahnya). Untuk mencoba lagi, ambil keputusan baru dan mulai dari awal.`;
export const UNCERTAIN_REPLAY_TEXT = (id) => `Hasil pengiriman ulang pekerjaan #${id} belum pasti: jawaban server tidak diterima atau tidak dapat dibaca, jadi tidak bisa dipastikan apakah pekerjaan itu sudah dikembalikan ke antrean. Aplikasi tidak mengirim ulang. Pekerjaan yang masih ada di daftar belum membuktikan bahwa kirim ulang gagal, dan pekerjaan yang hilang dari daftar belum membuktikan bahwa kirim ulang berhasil karena operator lain bisa saja memprosesnya. Pekerjaan ini mungkin sudah menghasilkan efek sebelumnya; mengirim ulang dua kali dapat menyebabkan efek berulang. Muat ulang daftar (hanya baca) untuk memeriksa.`;
export const REPLAY_WARNING = 'Pekerjaan ini mungkin sudah menghasilkan efek sebelumnya. Mengirim ulang dapat menyebabkan efek berulang.';
