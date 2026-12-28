import { normalizeUser } from './authContract.js';

/**
 * The contract of POST /auth/register (backend/docs/openapi.yaml, read only), as pure functions: what a registration may contain
 * and how its answer is read. No React, no network, no store.
 *
 *   request   { username, password, email }  (additionalProperties: false)
 *     username  ^[a-z0-9._]{3,50}$           (the server trims and lower-cases first; the form does the same while the user types: tidyUsername)
 *     email     an e-mail address, at most 400 characters (the server trims and lower-cases)
 *     password  1..200 characters and at most 72 bytes (bcrypt); the MINIMUM LENGTH is the server's (PASSWORD_MIN_LENGTH, 15 by default),
 *               so this client does not repeat it (decision D-02): a too-short password is answered by the server
 *   answer    201 User (no token: registering never signs anybody in), 400, 409 USERNAME_TAKEN | EMAIL_TAKEN, 429
 */

export const USERNAME_PATTERN = /^[a-z0-9._]{3,50}$/;
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 50;
export const EMAIL_MAX = 400;
export const PASSWORD_MAX_CHARACTERS = 200;
export const PASSWORD_MAX_BYTES = 72;

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Bytes of a text in UTF-8 (the server's limit is in bytes). */
export const byteLength = (text) => new TextEncoder().encode(text).length;

/** A username while it is typed: small letters, no spaces at its ends. The same as the server makes of it, and as the phone app does. */
export const tidyUsername = (text) => text.toLowerCase().trim();

/**
 * What is wrong with a username: `null` when it is fine, else 'required' | 'pattern'. Nothing is changed here (tidyUsername does that).
 * @param {unknown} value
 */
export function usernameProblem(value) {
  if (typeof value !== 'string' || value === '') return 'required';
  return USERNAME_PATTERN.test(value) ? null : 'pattern';
}

/** @param {unknown} value @returns {null | 'required' | 'format' | 'tooLong'} */
export function emailProblem(value) {
  if (typeof value !== 'string' || value === '') return 'required';
  if (value.length > EMAIL_MAX) return 'tooLong';
  return EMAIL_SHAPE.test(value) ? null : 'format';
}

/** @param {unknown} value @returns {null | 'required' | 'tooLong'} */
export function passwordProblem(value) {
  if (typeof value !== 'string' || value === '') return 'required';
  if (value.length > PASSWORD_MAX_CHARACTERS || byteLength(value) > PASSWORD_MAX_BYTES) return 'tooLong';
  return null;
}

/**
 * The problems of a whole registration, by field. An empty object means the client has nothing against it (the server may still).
 * @param {{ username?: unknown, email?: unknown, password?: unknown }} input
 * @returns {{ username?: string, email?: string, password?: string }}
 */
export function registrationProblems(input) {
  const source = input !== null && typeof input === 'object' ? input : {};
  const problems = {};
  const username = usernameProblem(source.username);
  const email = emailProblem(source.email);
  const password = passwordProblem(source.password);
  if (username) problems.username = username;
  if (email) problems.email = email;
  if (password) problems.password = password;
  return problems;
}

/** True when `body` is exactly { username, email, password } and each passes the checks above. */
export function isRegistrationBody(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return false;
  const keys = Object.keys(body);
  if (keys.length !== 3 || !['username', 'email', 'password'].every((key) => keys.includes(key))) return false;
  return Object.keys(registrationProblems(body)).length === 0;
}

/**
 * Reads the 201 answer (schema User). A registered account is always a CUSTOMER; anything else is refused. The answer must be about
 * what was sent: the same username, and the same address (the server lower-cases it, so the comparison ignores case).
 * Throws a TypeError for anything else; the caller turns that into an answer of uncertain meaning.
 * @param {unknown} data
 * @param {{ username: string, email: string }} sent
 */
export function normalizeRegisteredUser(data, sent) {
  const user = normalizeUser(data);
  if (user.role !== 'CUSTOMER') throw new TypeError('A registration creates a CUSTOMER.');
  if (user.username !== sent.username) throw new TypeError('The answer is about another username.');
  if (typeof user.email !== 'string' || user.email.toLowerCase() !== sent.email.toLowerCase()) throw new TypeError('The answer is about another address.');
  return Object.freeze({ userId: user.userId, username: user.username, email: user.email, status: user.status, emailVerified: user.emailVerified });
}
