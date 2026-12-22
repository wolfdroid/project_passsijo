import { formatDateTimeWib, formatDateWib } from './datetime';
import { texts } from './texts';

/** Batas karakter isi postingan/balasan di app (frame C2b/C4: "62 / 1.000 karakter"). API membolehkan 3.000. */
export const POST_MAX_CHARS = 1000;
/** Batas pengungkapan kepentingan (PostRequest.conflictDisclosure maxLength 500). */
export const DISCLOSURE_MAX_CHARS = 500;
/** Maksimal saham yang ditautkan (PostRequest.symbols maxItems 5). */
export const MAX_SYMBOLS = 5;

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/**
 * Jumlah karakter seperti yang dihitung server (code point, bukan unit UTF-16), supaya emoji dihitung satu.
 * @param {string} text
 * @returns {number}
 */
export function countChars(text) {
  return Array.from(text ?? '').length;
}

/**
 * Waktu relatif baris feed (frame C1): "Baru saja", "45 menit lalu", "2 jam lalu", lalu tanggal.
 * @param {string|null|undefined} isoUtc
 * @param {number} [now=Date.now()]
 * @returns {string}
 */
export function relativeTime(isoUtc, now = Date.now()) {
  const millis = Date.parse(isoUtc ?? '');
  if (Number.isNaN(millis)) return '';
  const age = now - millis;
  if (age < MINUTE) return texts.timeJustNow;
  if (age < HOUR) return texts.timeMinutesAgo(Math.floor(age / MINUTE));
  if (age < 24 * HOUR) return texts.timeHoursAgo(Math.floor(age / HOUR));
  return formatDateWib(isoUtc);
}

/**
 * Baris waktu kartu feed: "2 jam lalu" atau "5 jam lalu, diedit".
 * @param {{ publishedAt: string|null, updatedAt: string, edited: boolean }} post
 * @param {number} [now]
 */
export function postTimeLine(post, now = Date.now()) {
  const when = relativeTime(post.publishedAt ?? post.updatedAt, now);
  return post.edited ? texts.postEditedShort(when) : when;
}

/**
 * Baris waktu detail (frame C2): "10 Des 2026, 12.05 WIB, diedit". Nomor versi tidak ditampilkan:
 * bagi pembaca cukup tahu bahwa tulisan pernah diubah.
 * @param {{ publishedAt: string|null, updatedAt: string, edited: boolean }} post
 */
export function postDetailLine(post) {
  const when = formatDateTimeWib(post.publishedAt ?? post.updatedAt);
  return post.edited ? texts.postEditedShort(when) : when;
}

/** Label tombol suka: "Suka (12)" atau "Disukai (8)" bila saya sudah menyukai. */
export function likeLabel(post) {
  const count = post.reactions?.LIKE ?? 0;
  return post.myReaction === 'LIKE' ? texts.postLiked(count) : texts.postLike(count);
}

/**
 * Alasan laporan (frame C3). Empat pertama sesuai desain; "Membagikan data pribadi" tidak punya kode
 * sendiri di API, jadi dikirim sebagai OTHER dengan keterangan.
 */
export const REPORT_REASONS = [
  { key: 'spam', code: 'SPAM', label: 'Spam atau iklan' },
  { key: 'profit', code: 'GUARANTEED_PROFIT', label: 'Menjanjikan untung pasti' },
  { key: 'abuse', code: 'ABUSE', label: 'Menyerang pribadi' },
  { key: 'privacy', code: 'OTHER', label: 'Membagikan data pribadi', detail: 'Membagikan data pribadi' },
  { key: 'misleading', code: 'MISLEADING', label: 'Informasi menyesatkan' },
  { key: 'manipulation', code: 'MANIPULATION', label: 'Ajakan menggoreng saham' },
];

/**
 * Status yang perlu keterangan untuk penulisnya. Orang lain hanya pernah melihat PUBLISHED.
 * @param {{ status: string }} post
 * @returns {'review'|'hidden'|null}
 */
export function postModerationState(post) {
  if (post.status === 'HELD_FOR_REVIEW') return 'review';
  if (post.status === 'HIDDEN' || post.status === 'REMOVED') return 'hidden';
  return null;
}

/**
 * Pemeriksaan isian sebelum kirim (server tetap memeriksa ulang).
 * @param {{ body: string, disclosure: string }} input
 * @returns {{ body?: string, disclosure?: string }} Pesan per kolom; kosong bila boleh dikirim.
 */
export function checkCompose({ body, disclosure }) {
  const issues = {};
  const bodyLength = countChars(body.trim());
  if (bodyLength === 0) issues.body = texts.composeBodyRequired;
  else if (bodyLength > POST_MAX_CHARS) issues.body = texts.composeBodyTooLong(POST_MAX_CHARS);
  const disclosureLength = countChars(disclosure.trim());
  if (disclosureLength === 0) issues.disclosure = texts.composeDisclosureRequired;
  else if (disclosureLength > DISCLOSURE_MAX_CHARS) issues.disclosure = texts.composeBodyTooLong(DISCLOSURE_MAX_CHARS);
  return issues;
}

const HANDLE = /^[a-z0-9_]{3,30}$/;
/** Kata yang ditolak server karena mirip akun resmi (PUT /me/profile). */
const RESERVED = ['bions', 'bni', 'admin', 'official', 'resmi', 'moderator', 'support', 'staff', 'system', 'sistem'];

/**
 * @param {{ handle: string, displayName: string }} input handle sudah huruf kecil.
 * @returns {{ handle?: string, displayName?: string }}
 */
export function checkProfile({ handle, displayName }) {
  const issues = {};
  if (!HANDLE.test(handle)) issues.handle = texts.profileHandleRule;
  else if (RESERVED.some((word) => handle.includes(word))) issues.handle = texts.profileHandleReserved;
  const name = displayName.trim();
  if (!name) issues.displayName = texts.profileNameRequired;
  else if (countChars(name) > 80) issues.displayName = texts.composeBodyTooLong(80);
  return issues;
}

/** Saran handle dari nama pengguna login: huruf kecil, karakter lain jadi "_". */
export function suggestHandle(username) {
  return (username ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .slice(0, 30);
}
