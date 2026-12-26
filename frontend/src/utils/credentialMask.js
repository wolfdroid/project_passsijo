/**
 * Masking of sign-in data on screen, and redaction of secrets before anything is printed.
 *
 *   maskEmail       "raka.demo@example.test" -> "r***@e***.test"  (the first letter of the name and of the host, then the rest of the domain)
 *   maskUsername    "raka_demo"              -> "ra***o"          (two letters, the last one; a short name keeps only its first letter)
 *   redactSecrets   any text -> the same text with Bearer tokens, JWTs and token fields replaced by "[REDACTED]"
 *
 * The number of stars is always three, so the mask does not tell the length of what it hides. These masks are for a person's OWN
 * data on the screen (somebody looking over a shoulder, a screen share); they are not a security boundary: the full value is still in memory.
 * What staff see of a customer is masked by the server with the same rule (backend/src/shared/text.js).
 * Pure functions, no React, no state.
 */

const STARS = '***';

/** First visible character, Unicode-safe (an emoji or an accented letter is not cut in half). */
const first = (text) => [...text][0] ?? '';

/**
 * @param {unknown} email
 * @returns {string} the masked address; '' for a value that is not a text
 */
export function maskEmail(email) {
  if (typeof email !== 'string' || email.trim() === '') return '';
  const text = email.trim();
  const at = text.lastIndexOf('@');
  if (at < 1 || at === text.length - 1) return `${first(text)}${STARS}`; // not an address: hide it like a name
  const local = text.slice(0, at);
  const domain = text.slice(at + 1);
  const dot = domain.indexOf('.');
  const host = dot > 0 ? domain.slice(0, dot) : domain;
  const rest = dot > 0 ? domain.slice(dot) : '';
  return `${first(local)}${STARS}@${first(host)}${STARS}${rest}`;
}

/**
 * @param {unknown} username
 * @returns {string} the masked name; '' for a value that is not a text
 */
export function maskUsername(username) {
  if (typeof username !== 'string' || username.trim() === '') return '';
  const chars = [...username.trim()];
  if (chars.length <= 3) return `${chars[0]}${STARS}`;
  return `${chars[0]}${chars[1]}${STARS}${chars[chars.length - 1]}`;
}

/** @type {Readonly<Record<'email' | 'username', (value: unknown) => string>>} */
export const MASKS = Object.freeze({ email: maskEmail, username: maskUsername });

const BEARER = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const JWT = /\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]*/g;
const TOKEN_FIELD = /(["']?(?:access|refresh|id)_?token["']?\s*[:=]\s*["']?)[^"'\s,;}&]+/gi;

/**
 * Remove secrets from a text before it is printed (the development console, an error report).
 * @param {unknown} value
 * @returns {string}
 */
export function redactSecrets(value) {
  const text = typeof value === 'string' ? value : String(value ?? '');
  return text.replace(BEARER, 'Bearer [REDACTED]').replace(JWT, '[REDACTED]').replace(TOKEN_FIELD, '$1[REDACTED]');
}
