/**
 * Rules for devices and one-time sign-in codes (slice E1). Pure functions, no database.
 *
 * - A device is identified by a random key that only the client keeps: the app in its secure
 *   storage (Keychain / Keystore), the browser in the HttpOnly `bions_device` cookie. The server
 *   stores only the SHA-256 of the key, so a database copy cannot be used to sign in.
 * - A customer needs a code only on a device that is not TRUSTED yet. Staff need a code at every
 *   sign-in (developer guide 10.2: staff OTP and customer new-device verification).
 * - The code is 6 digits, valid for a few minutes, with at most 5 tries. The server stores only a
 *   hash of the challenge id and the code together; the code itself exists only in the e-mail.
 */
import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { randomToken, sha256Hex } from '../../shared/crypto.js';
import { truncateToBytes } from '../../shared/text.js';

/** A device key is 32 random bytes in base64url (43 characters), made by the client or the server. */
export const DEVICE_KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Tries per code (the database CHECK allows 0 to 5). */
export const MAX_CODE_ATTEMPTS = 5;

/** Digits in a sign-in code. */
export const CODE_DIGITS = 6;

export const isDeviceKey = (value) => typeof value === 'string' && DEVICE_KEY_PATTERN.test(value);

/** A new random device key (for a browser that has no device cookie yet). */
export const newDeviceKey = () => randomToken(32);

/** What the database stores for a device key. */
export const hashDeviceKey = (deviceKey) => sha256Hex(deviceKey);

/**
 * Decides whether this sign-in needs a code, and why.
 * @param {{ role: string }} user
 * @param {{ status: string }} device
 * @returns {null | 'STAFF_SIGN_IN' | 'NEW_DEVICE_SIGN_IN'} null when the password is enough
 */
export function codePurpose(user, device) {
  if (user.role === 'STAFF') return 'STAFF_SIGN_IN';
  if (device.status !== 'TRUSTED') return 'NEW_DEVICE_SIGN_IN';
  return null;
}

/**
 * A new challenge: the id the client gets back, the code for the e-mail, and the two hashes the
 * database keeps. The code has leading zeros where needed ("004211").
 */
export function newChallenge() {
  const challengeId = randomToken(32);
  const code = String(randomInt(0, 10 ** CODE_DIGITS)).padStart(CODE_DIGITS, '0');
  return { challengeId, code, reference: hashChallengeId(challengeId), codeHash: hashCode(challengeId, code) };
}

/** What the database stores to find a challenge by its id. */
export const hashChallengeId = (challengeId) => sha256Hex(challengeId);

/** The stored hash of a code. The challenge id is part of it, so equal codes never give equal hashes. */
export const hashCode = (challengeId, code) => createHash('sha256').update(`${challengeId}:${code}`, 'utf8').digest('hex');

/** Compares a typed code with the stored hash in constant time. */
export function codeMatches(challengeId, code, storedHash) {
  const typed = Buffer.from(hashCode(challengeId, code), 'hex');
  const stored = Buffer.from(storedHash, 'hex');
  return typed.length === stored.length && timingSafeEqual(typed, stored);
}

/**
 * What happens after a wrong code.
 * @param {number} attemptsUsed attempts already used before this one
 * @returns {{ attemptCount: number, attemptsLeft: number, failed: boolean }}
 */
export function afterWrongCode(attemptsUsed) {
  const attemptCount = Math.min(attemptsUsed + 1, MAX_CODE_ATTEMPTS);
  return { attemptCount, attemptsLeft: MAX_CODE_ATTEMPTS - attemptCount, failed: attemptCount >= MAX_CODE_ATTEMPTS };
}

/**
 * Hides most of an e-mail address, so the sign-in answer says where the code went without
 * showing the whole address to a stranger who got past the first step. Example:
 * "budi.sim@example.com" becomes "b***@e***.com". Always three stars, so the length stays
 * hidden too; the same rule as the web and the phone app (utils/credentialMask.js).
 */
export function maskEmail(email) {
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  const [host, ...rest] = email.slice(at + 1).split('.');
  return [`${email[0]}***@${host.slice(0, 1)}***`, ...rest].join('.');
}

/** A device label as the user typed it, cleaned: no control characters, trimmed, at most 60 characters. */
export function cleanLabel(label) {
  if (label === undefined || label === null) return null;
  // eslint-disable-next-line no-control-regex
  const text = String(label).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').trim();
  // bns_device.label is VARCHAR2(60) BYTES: cut by bytes, without splitting an emoji in half.
  return truncateToBytes(text, 60).trim() || null;
}
