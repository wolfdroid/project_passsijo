import { texts } from '../i18n/texts';

/** PASSWORD_MIN_LENGTH bawaan backend (OpenAPI /auth/register: minimal 15 karakter, maksimal 72 byte). */
export const PASSWORD_MIN = 15;
const PASSWORD_MAX_BYTES = 72;
const USERNAME = /^[a-z0-9._]{3,50}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Huruf besar/kecil dibaca dari perubahan hurufnya, karena \p{Lu} belum tentu didukung Hermes. */
const isUpper = (char) => char !== char.toLowerCase();
const isLower = (char) => char !== char.toUpperCase();

/**
 * Syarat kata sandi kuat, sama dengan daftar di web. Panjangnya dari server; tiga lainnya lebih ketat dari server.
 * @param {string} password
 * @returns {Array<{ id: 'length'|'case'|'number'|'symbol', isMet: boolean }>}
 */
export function passwordRules(password) {
  const chars = Array.from(password);
  return [
    { id: 'length', isMet: chars.length >= PASSWORD_MIN },
    { id: 'case', isMet: chars.some(isUpper) && chars.some(isLower) },
    { id: 'number', isMet: /\d/.test(password) },
    { id: 'symbol', isMet: chars.some((char) => !isUpper(char) && !isLower(char) && !/[\d\s]/.test(char)) },
  ];
}

/** Panjang UTF-8 tanpa TextEncoder (belum tentu ada di semua versi Hermes). */
export function utf8Length(text) {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0);
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/** Nama pengguna saat diketik: huruf kecil tanpa spasi di ujungnya, sama dengan yang disimpan server. */
export const tidyUsername = (text) => text.toLowerCase().trim();

/** @returns {string|undefined} Pesan bila sandi baru belum memenuhi syarat, untuk daftar dan ganti sandi. */
function passwordIssue(password) {
  if (utf8Length(password) > PASSWORD_MAX_BYTES) return texts.registerPasswordLong;
  return passwordRules(password).some((rule) => !rule.isMet) ? texts.registerPasswordWeak : undefined;
}

/**
 * Pemeriksaan isian daftar sebelum dikirim (server tetap memeriksa ulang).
 * @param {{ username: string, email: string, password: string }} input username sudah huruf kecil.
 * @returns {{ username?: string, email?: string, password?: string }}
 */
export function checkRegister({ username, email, password }) {
  const issues = {};
  if (!USERNAME.test(username)) issues.username = texts.registerUsernameRule;
  if (!EMAIL.test(email)) issues.email = texts.registerEmailRule;
  const weak = passwordIssue(password);
  if (weak) issues.password = weak;
  return issues;
}

/**
 * Penolakan server (400) yang menyebut isiannya, mis. alamat email yang lolos pola longgar di atas.
 * @param {{ code?: string, details?: Array<{ field?: string }> }} error
 * @returns {{ username?: string, email?: string, password?: string }} Kosong bila isiannya tidak disebut.
 */
export function refusedFields(error) {
  if (error?.code !== 'VALIDATION_FAILED' || !Array.isArray(error.details)) return {};
  const rules = {
    username: texts.registerUsernameRule,
    email: texts.registerEmailRule,
    password: texts.registerPasswordWeak,
  };
  const names = error.details.map((item) => item?.field).filter((field) => Object.hasOwn(rules, field ?? ''));
  return Object.fromEntries(names.map((field) => [field, rules[field]]));
}

/**
 * Pemeriksaan isian ganti sandi sebelum dikirim (server tetap memeriksa ulang).
 * @param {{ currentPassword: string, newPassword: string }} input
 * @returns {{ currentPassword?: string, newPassword?: string }}
 */
export function checkPasswordChange({ currentPassword, newPassword }) {
  const issues = {};
  if (!currentPassword) issues.currentPassword = texts.passwordCurrentRequired;
  const weak = passwordIssue(newPassword) ?? (newPassword === currentPassword ? texts.passwordSame : undefined);
  if (weak) issues.newPassword = weak;
  return issues;
}

/**
 * Kebijakan di langkah 1 onboarding (frame A3): semua syarat dan pemberitahuan (wajib), lalu email
 * ringkasan riset/info (opsional). Persetujuan fitur yang tidak ada di app tidak ditampilkan.
 * @param {import('../services/meService').Consent[]} consents
 */
export function onboardingConsents(consents) {
  const required = consents.filter((item) => item.policyKind !== 'CONSENT');
  const optional = consents.filter((item) => item.purposeCode === 'MARKETING_COMMUNICATIONS');
  return [...required, ...optional];
}

/** Label profil risiko (frame A5 "Moderat"). */
export function riskBandLabel(band) {
  return texts.riskBands[band] ?? band ?? '';
}
