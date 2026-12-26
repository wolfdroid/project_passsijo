import { formatInstant } from '../../utils/dates.js';
import { checkDuration, checkReason, GRANTABLE_SCOPES, MODERATION_ACTIONS, RESTRICTION_SCOPES } from '../../utils/staffModerationContract.js';
import { consequenceOf } from '../../utils/staffModerationPermissions.js';

/** The words of Staff Moderation (Batch 21e), in Indonesian: statuses, reasons, decisions with what each one does, and the refusals. A code this file does not know is shown as the code in plain text, never as a guess. */

export const POST_STATUS_WORDS = Object.freeze({ PUBLISHED: 'Tampil', HELD_FOR_REVIEW: 'Ditahan untuk ditinjau', HIDDEN: 'Disembunyikan', REMOVED: 'Dihapus permanen' });
export const POST_STATUS_TONES = Object.freeze({ PUBLISHED: 'aktif', HELD_FOR_REVIEW: 'menunggu', HIDDEN: 'netral', REMOVED: 'turun' });
export const statusWord = (status) => POST_STATUS_WORDS[status] ?? `Status tidak dikenal (${status})`;
export const statusTone = (status) => POST_STATUS_TONES[status] ?? 'netral';

const REASON_WORDS = Object.freeze({
  MISLEADING: 'Menyesatkan',
  SPAM: 'Spam',
  GUARANTEED_PROFIT: 'Janji untung pasti',
  MANIPULATION: 'Manipulasi',
  SUSPECTED_INSIDER_INFORMATION: 'Dugaan informasi orang dalam',
  ABUSE: 'Kasar atau melecehkan',
  IMPERSONATION: 'Meniru orang lain',
  OTHER: 'Lainnya',
});
export const reasonWord = (code) => REASON_WORDS[code] ?? `Alasan lain (${code})`;

export const REPORT_STATUS_WORDS = Object.freeze({ OPEN: 'Terbuka', REVIEWING: 'Ditinjau', RESOLVED: 'Selesai ditindak', DISMISSED: 'Ditolak' });
export const reportStatusWord = (status) => REPORT_STATUS_WORDS[status] ?? `Status laporan tidak dikenal (${status})`;

export const SCOPE_WORDS = Object.freeze({ POSTING: 'Menulis postingan', COMMENTING: 'Membalas (komentar)', ACCOUNT_ACCESS: 'Akses akun' });
export const scopeWord = (scope) => SCOPE_WORDS[scope] ?? scope;
export const SCOPE_EFFECTS = Object.freeze({ POSTING: 'Pengguna tidak dapat menulis postingan baru atau menyunting postingannya.', COMMENTING: 'Pengguna tidak dapat membalas postingan atau menyunting balasannya.' });

export const DECIDER_WORDS = Object.freeze({ HUMAN: 'Moderator', SYSTEM: 'Penyaringan otomatis' });

export const ACTION_WORDS = Object.freeze({
  KEEP: { label: 'Pertahankan (KEEP)', short: 'Dipertahankan', confirm: 'Ya, pertahankan', about: 'Isi boleh tetap ada. Laporan pada revisi ini ditolak. Bila postingan ditahan atau disembunyikan, postingan tampil kembali (hanya untuk revisi terbaru).' },
  HIDE: { label: 'Sembunyikan (HIDE)', short: 'Disembunyikan', confirm: 'Ya, sembunyikan', about: 'Postingan keluar dari tampilan nasabah lain. Laporan terbuka pada seluruh revisi postingan ditutup.' },
  REMOVE: { label: 'Hapus permanen (REMOVE)', short: 'Dihapus', confirm: 'Ya, hapus permanen', about: 'Postingan dihapus untuk selamanya dan tidak menerima keputusan lagi. Laporan terbuka pada seluruh revisi ditutup. Tidak dapat dibatalkan dari sini.' },
  WARN: { label: 'Beri peringatan (WARN)', short: 'Diberi peringatan', confirm: 'Ya, beri peringatan', about: 'Postingan tetap seperti sekarang; penulis menerima peringatan. Laporan pada revisi ini ditutup.' },
  RESTRICT: { label: 'Batasi penulis (RESTRICT)', short: 'Penulis dibatasi', confirm: 'Ya, batasi penulis', about: 'Penulis dibatasi menulis atau membalas untuk jangka waktu yang Anda pilih, atas dasar keputusan ini. Postingan tetap seperti sekarang. Laporan pada revisi ini ditutup.' },
});
export const DESTRUCTIVE_ACTIONS = Object.freeze(['HIDE', 'REMOVE', 'RESTRICT']);

export const WHY_UNAVAILABLE = Object.freeze({
  POST_REMOVED: 'Postingan ini sudah dihapus permanen dan tidak menerima keputusan lagi.',
  REVISION_NOT_CURRENT: 'Penulis sudah menyunting postingan ini. Mempertahankan akan menampilkan teks terbaru, jadi hanya revisi terbaru yang dapat dipertahankan.',
  UNKNOWN_STATUS: 'Status postingan tidak dikenal, jadi tidak ada keputusan yang ditawarkan.',
});

export const flagEvidence = (evidence) => {
  const parts = [];
  if (evidence.field) parts.push(`bidang: ${evidence.field}`);
  if (evidence.phrase) parts.push(`frasa daftar: "${evidence.phrase}"`);
  if (evidence.linkHost) parts.push(`tautan: ${evidence.linkHost}`);
  return parts.length > 0 ? parts.join(', ') : 'Tidak ada bukti yang dapat dibaca.';
};

export const durationWords = (restriction) => (restriction.endsAt === null ? 'sampai dicabut' : `sampai ${formatInstant(restriction.endsAt)}`);
export const restrictionState = (restriction) => (restriction.revokedAt !== null ? 'Dicabut' : restriction.active ? 'Aktif' : 'Sudah berakhir');
export const isKnownScope = (scope) => RESTRICTION_SCOPES.includes(scope);

const ACCESS = {
  MFA_REQUIRED: 'Langkah verifikasi kode belum selesai untuk sesi ini. Masuk lagi untuk melanjutkan. Tidak ada yang diubah.',
  ROLE_REQUIRED: 'Peran Anda tidak mengizinkan tindakan ini: moderasi memerlukan peran Moderator (peran Admin saja tidak cukup, atau peran Anda baru berubah). Tidak ada yang diubah.',
  STAFF_ONLY: 'Akun ini tidak dapat memakai alat staf. Tidak ada yang diubah.',
};

/**
 * What a REFUSED write says to a person (status and code, and only the numbers the contract names, never the server's text). `refreshHelps`: reading again explains it. `currentRevisionNo`: the revision that is current now.
 * @param {unknown} error
 * @param {'decide' | 'grant' | 'revoke'} kind
 */
export function describeModerationRefusal(error, kind) {
  if (error?.status === 401) return { message: 'Sesi Anda berakhir. Masuk lagi untuk melanjutkan. Tidak ada yang diubah.' };
  if (error?.status === 403) return { message: ACCESS[error.code] ?? ACCESS.ROLE_REQUIRED };
  if (error?.status === 400 && error.code === 'REPORT_NOT_ON_REVISION') return { message: 'Laporan yang dipilih bukan laporan pada revisi ini. Muat ulang dan pilih lagi. Tidak ada yang diubah.', refreshHelps: true };
  if (error?.status === 400) return { message: 'Server menolak isian ini. Periksa alasan dan isiannya, lalu coba lagi. Tidak ada yang diubah.' };
  if (error?.status === 404) {
    const what = { decide: 'Revisi tidak ditemukan.', grant: 'Pengguna dengan ID itu tidak ditemukan.', revoke: 'Pembatasan tidak ditemukan.' }[kind];
    return { message: `${what} Tidak ada yang diubah.`, refreshHelps: kind !== 'grant' };
  }
  if (error?.status === 409) {
    if (error.code === 'REVISION_NOT_CURRENT') {
      const current = error.details?.values?.currentRevisionNo;
      return { message: `Penulis menyunting postingan ini${Number.isSafeInteger(current) ? `; revisi terbaru sekarang nomor ${current}` : ''}. Keputusan Anda TIDAK dikirim ke revisi lain dan tidak diubah apa pun. Muat ulang, tinjau revisi terbaru, lalu putuskan lagi dengan konfirmasi baru. Alasan Anda tetap ada.`, refreshHelps: true, stale: true };
    }
    if (error.code === 'POST_REMOVED') return { message: 'Postingan ini sudah dihapus (mungkin oleh moderator lain) dan tidak menerima keputusan lagi. Tidak ada yang diubah. Muat ulang untuk melihat keadaan terbaru.', refreshHelps: true, stale: true };
    if (error.code === 'NOT_A_CUSTOMER') return { message: 'ID itu bukan milik nasabah; pembatasan komunitas hanya untuk nasabah. Tidak ada yang diubah.' };
    if (error.code === 'ALREADY_REVOKED') return { message: 'Pembatasan ini sudah dicabut (mungkin oleh moderator lain). Tidak ada yang Anda ubah. Muat ulang untuk melihat keadaan terbaru.', refreshHelps: true, stale: true };
    if (error.code === 'RESTRICTION_NOT_ACTIVE') return { message: 'Pembatasan ini sudah berakhir dengan sendirinya, jadi tidak ada yang perlu dicabut. Tidak ada yang diubah. Muat ulang untuk melihat keadaan terbaru.', refreshHelps: true, stale: true };
    return { message: 'Keadaan sudah berubah sehingga permintaan ini ditolak. Tidak ada yang diubah. Muat ulang untuk melihat keadaan terbaru.', refreshHelps: true, stale: true };
  }
  return { message: 'Server menolak permintaan ini. Tidak ada yang diubah.' };
}

/** The words of an outcome that could not be established (never worded as done, never as failed). */
export const UNCERTAIN_WORDS = Object.freeze({
  decide: 'Hasil keputusan belum pasti: jawaban server tidak diterima atau tidak dapat dibaca, jadi tidak bisa dipastikan apakah keputusan ini sudah tercatat dan apakah penulis sudah diberi tahu. Aplikasi tidak mengirim ulang dan alasan Anda tetap ada. Muat ulang revisi (hanya baca). Status atau keputusan yang tampak sama di sana adalah petunjuk, bukan bukti bahwa permintaan ini penyebabnya (moderator lain bisa saja memutuskan hal yang sama). Mengirim lagi adalah keputusan baru yang memerlukan konfirmasi baru dan dapat tercatat dua kali.',
  grant: 'Hasil pembatasan belum pasti: jawaban server tidak diterima atau tidak dapat dibaca, jadi tidak bisa dipastikan apakah pembatasan sudah berlaku. Aplikasi tidak mengirim ulang dan isian Anda tetap ada. Muat ulang daftar (hanya baca). Pembatasan yang sama di daftar adalah petunjuk, bukan bukti pasti. Membuat lagi dapat menghasilkan dua pembatasan.',
  revoke: 'Hasil pencabutan belum pasti: jawaban server tidak diterima atau tidak dapat dibaca, jadi tidak bisa dipastikan apakah pembatasan sudah dicabut. Aplikasi tidak mengirim ulang dan alasan Anda tetap ada. Muat ulang daftar (hanya baca). Pembatasan yang tampak dicabut adalah petunjuk, bukan bukti bahwa permintaan ini penyebabnya.',
});

/** What a failed attachment download says. */
export function describeDownloadError(error) {
  if (error?.status === 401) return { text: 'Sesi Anda berakhir. Masuk lagi untuk mengunduh.' };
  if (error?.status === 403) return { text: 'Peran Anda tidak mengizinkan mengunduh lampiran ini.' };
  if (error?.status === 404) return { text: 'Lampiran tidak ditemukan atau berkasnya sudah tidak ada.', reload: true };
  if (error?.status === 409) return { text: 'Berkas ini belum atau tidak dapat diunduh (belum lolos pemindaian).', reload: true };
  if (error?.code === 'INVALID_RESPONSE') return { text: 'Berkas yang diterima tidak sesuai (jenis atau sidik jarinya) dan tidak disimpan.' };
  return { text: 'Lampiran tidak dapat diunduh. Coba lagi sebentar lagi.' };
}

/** How many invisible direction or zero-width characters a text holds (U+200B to U+200F, U+202A to U+202E, U+2060 to U+2064, U+2066 to U+2069, U+FEFF). */
export function countInvisibleCharacters(text) {
  let count = 0;
  for (const char of text) {
    const code = char.codePointAt(0);
    if ((code >= 0x200b && code <= 0x200f) || (code >= 0x202a && code <= 0x202e) || (code >= 0x2060 && code <= 0x2064) || (code >= 0x2066 && code <= 0x2069) || code === 0xfeff) count += 1;
  }
  return count;
}

/** The draft of a decision as the screen holds it (in memory only). */
export const EMPTY_DRAFT = Object.freeze({ action: null, reportId: '', scope: null, days: '', reason: '' });

/** What is wrong with a decision draft, field by field (the same checks the write makes before it sends anything). @returns {Record<string, string>} empty when it is fine */
export function checkDecisionDraft(draft) {
  const found = {};
  if (!MODERATION_ACTIONS.includes(draft.action)) found.action = 'Pilih satu keputusan.';
  const reason = checkReason(draft.reason);
  if (!reason.ok) found.reason = reason.problem;
  if (draft.action === 'RESTRICT') {
    if (!GRANTABLE_SCOPES.includes(draft.scope)) found.scope = 'Pilih apa yang dibatasi.';
    const days = checkDuration(draft.days);
    if (!days.ok) found.durationDays = days.problem;
  }
  return found;
}

/**
 * What a decision does to the post of THIS revision NOW, in one sentence for the list of choices (from its present status: the same plan that the confirmation shows). KEEP is never worded as "no action": on a held or hidden post (and only on
 * its latest revision, which the list already enforces) it brings the post back to "Tampil".
 */
export function describeDecisionEffect(action, revision) {
  const plan = consequenceOf(action, revision);
  const post = plan.postAfter === null ? 'Status postingan tidak berubah.' : `Status postingan: ${statusWord(revision.post.status)} → ${statusWord(plan.postAfter)}.`;
  const reports = plan.closes === 'post' ? 'Laporan terbuka pada semua revisi ditutup' : 'Laporan terbuka pada revisi ini ditutup';
  return `${post} ${reports} sebagai "${reportStatusWord(plan.reports)}".`;
}

/** The lines of a confirmation: what the decision does to the post, to the reports and to the author, in words. */
export function describeConsequences(draft, revision) {
  const plan = consequenceOf(draft.action, revision);
  const lines = [ACTION_WORDS[draft.action].about];
  lines.push(plan.postAfter === null ? 'Status postingan tidak berubah.' : `Status postingan: ${statusWord(revision.post.status)} → ${statusWord(plan.postAfter)}.`);
  lines.push(plan.closes === 'post' ? `Laporan terbuka pada SEMUA revisi postingan ini ditutup sebagai "${reportStatusWord(plan.reports)}".` : `Laporan terbuka pada revisi ini saja ditutup sebagai "${reportStatusWord(plan.reports)}".`);
  lines.push(plan.authorTold ? 'Penulis menerima notifikasi, dan alasan Anda dapat dibaca penulis bersama postingannya.' : 'Penulis tidak diberi tahu karena tidak ada yang berubah baginya.');
  if (plan.restricts) {
    const days = checkDuration(draft.days);
    lines.push(`Penulis dibatasi: ${scopeWord(draft.scope)} ${days.value === null ? 'sampai dicabut' : `selama ${days.value} hari`}. ${SCOPE_EFFECTS[draft.scope] ?? ''}`.trim());
  }
  return lines;
}

/** A short text that changes when what the moderator looked at changes (status, the current revision, the reports and the decisions): a confirmation that was opened on another stamp is not allowed to send. */
export const revisionStamp = (revision) => JSON.stringify([revision.postRevisionId, revision.post.status, revision.post.currentRevisionNo, revision.reports.map((report) => [report.reportId, report.status]), revision.actions.map((action) => action.actionId), revision.authorRestrictions.map((item) => [item.restrictionId, item.active])]);
