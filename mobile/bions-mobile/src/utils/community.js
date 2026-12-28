import { texts } from '../i18n/texts';
import { formatDateTimeWib, formatDateWib } from './datetime';
import { utf8Length } from './onboarding';

/** Batas isi postingan dan balasan, sama dengan server dan web. Frame C2b/C4 menulis 1.000; pemilik memilih 3.000 (28 Des 2026). */
export const POST_MAX_CHARS = 3000;
const POST_MAX_BYTES = 4000;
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
 * Baris waktu detail (frame C2): "10 Des 2026, 12.05 WIB. Diedit, versi 2".
 * @param {{ publishedAt: string|null, updatedAt: string, edited: boolean, revisionNo: number }} post
 */
export function postDetailLine(post) {
  const when = formatDateTimeWib(post.publishedAt ?? post.updatedAt);
  return post.edited ? texts.postEditedLong(when, post.revisionNo) : when;
}

/** Bagian postingan yang ditampilkan terpisah dari isinya, dengan urutan yang sama seperti di web. */
const SECTIONS = ['thesis', 'evidenceText', 'riskStatement', 'investmentHorizon', 'conflictDisclosure'];

/**
 * Tesis, bukti, risiko, jangka waktu, dan kepentingan penulis yang diisi.
 * @param {{ content: import('../services/communityService').PostContent }} post
 * @returns {Array<{ key: string, label: string, text: string }>}
 */
export function postSections(post) {
  return SECTIONS.filter((key) => post.content[key]).map((key) => ({
    key,
    label: texts.postSection[key],
    text: post.content[key],
  }));
}

/**
 * Label postingan bersponsor. Selalu ditampilkan bila ada, juga di Beranda.
 * @param {{ sponsorship?: { sponsored: boolean, sponsorName: string|null } }} post
 * @returns {string|null}
 */
export function sponsorLabel(post) {
  if (!post.sponsorship?.sponsored) return null;
  return post.sponsorship.sponsorName ? texts.postSponsoredBy(post.sponsorship.sponsorName) : texts.postSponsored;
}

/** Label penulis resmi atau analis; null untuk anggota biasa. */
export function authorBadge(post) {
  return texts.postAuthorBadge[post.author.badge] ?? null;
}

/**
 * Gambar yang ditampilkan (paling banyak satu, seperti di web) dan jumlah lampiran lainnya.
 * @param {{ attachments?: import('../services/communityService').PostAttachment[] }} post
 * @returns {{ picture: import('../services/communityService').PostAttachment|null, otherFiles: number }}
 */
export function postFiles(post) {
  const files = (post.attachments ?? []).filter((file) => file.status !== 'DELETED');
  const picture = files.find((file) => file.type?.startsWith('image/')) ?? null;
  return { picture, otherFiles: files.length - (picture ? 1 : 0) };
}

/**
 * Keadaan gambar. Hanya penulisnya yang pernah melihat 'scanning' dan 'refused'.
 * @param {{ status?: string }} picture
 * @returns {'ready'|'scanning'|'refused'}
 */
export function pictureState(picture) {
  if (picture.status === undefined || picture.status === 'CLEAN') return 'ready';
  return picture.status === 'PENDING' ? 'scanning' : 'refused';
}

/** Baris penulis untuk pembaca layar: nama, label, waktu, dan sponsor. */
export function authorSpokenLabel(post, name, when) {
  return [name, authorBadge(post), when, sponsorLabel(post)].filter(Boolean).join(', ');
}

/**
 * Isi postingan untuk pembaca layar: di feed seluruh isi kartu adalah satu tombol, di bawah baris penulis.
 * @param {import('../services/communityService').CommunityPost} post
 */
export function postSpokenLabel(post) {
  const sections = postSections(post).map((section) => `${section.label}: ${section.text}`);
  return [post.content.title, post.content.body, ...sections]
    .filter(Boolean)
    .map((part) => (/[.!?]$/.test(part) ? part : `${part}.`))
    .join(' ');
}

/** Label tombol suka: "Suka (12)" atau "Disukai (8)" bila saya sudah menyukai. */
export function likeLabel(post) {
  const count = post.reactions?.LIKE ?? 0;
  return post.myReaction === 'LIKE' ? texts.postLiked(count) : texts.postLike(count);
}

/**
 * Alasan laporan (frame C3). Empat pertama sesuai desain; "Membagikan data pribadi" tidak punya kode
 * sendiri di API, jadi dikirim sebagai OTHER dengan keterangan. `detail` dibaca moderator, jadi tetap Indonesia.
 * Labelnya di `texts.reportReasons`.
 */
export const REPORT_REASONS = [
  { key: 'spam', code: 'SPAM' },
  { key: 'profit', code: 'GUARANTEED_PROFIT' },
  { key: 'abuse', code: 'ABUSE' },
  { key: 'privacy', code: 'OTHER', detail: 'Membagikan data pribadi' },
  { key: 'misleading', code: 'MISLEADING' },
  { key: 'manipulation', code: 'MANIPULATION' },
  { key: 'insider', code: 'SUSPECTED_INSIDER_INFORMATION' },
  { key: 'impersonation', code: 'IMPERSONATION' },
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
  const isBodyLong = bodyLength > POST_MAX_CHARS || utf8Length(body.trim()) > POST_MAX_BYTES;
  if (bodyLength === 0) issues.body = texts.composeBodyRequired;
  else if (isBodyLong) issues.body = texts.composeBodyTooLong(POST_MAX_CHARS);
  const disclosureLength = countChars(disclosure.trim());
  if (disclosureLength === 0) issues.disclosure = texts.composeDisclosureRequired;
  else if (disclosureLength > DISCLOSURE_MAX_CHARS) issues.disclosure = texts.composeBodyTooLong(DISCLOSURE_MAX_CHARS);
  return issues;
}

const HANDLE = /^[a-z0-9_]{3,30}$/;
/** Kata yang ditolak server karena mirip akun resmi (PUT /me/profile). */
const RESERVED = ['bions', 'bni', 'admin', 'official', 'resmi', 'moderator', 'support', 'staff', 'system', 'sistem'];

/**
 * Isian nama komunitas seperti yang disimpan server: tanpa "@" di depan, huruf kecil.
 * @param {string} text
 */
export const tidyHandle = (text) => text.trim().replace(/^@/, '').toLowerCase();

const NAME_MAX = 80;
const BIO_MAX = 500;

/**
 * Batas nama juga dihitung server dalam byte: 21 emoji sudah lebih dari 80 byte.
 * @param {{ handle: string, displayName: string, bio?: string }} input handle dari tidyHandle.
 * @returns {{ handle?: string, displayName?: string, bio?: string }}
 */
export function checkProfile({ handle, displayName, bio = '' }) {
  const issues = {};
  if (!HANDLE.test(handle)) issues.handle = texts.profileHandleRule;
  else if (RESERVED.some((word) => handle.includes(word))) issues.handle = texts.profileHandleReserved;
  const name = displayName.trim();
  if (!name) issues.displayName = texts.profileNameRequired;
  else if (countChars(name) > NAME_MAX || utf8Length(name) > NAME_MAX) issues.displayName = texts.composeBodyTooLong(NAME_MAX);
  if (countChars(bio.trim()) > BIO_MAX) issues.bio = texts.composeBodyTooLong(BIO_MAX);
  return issues;
}
