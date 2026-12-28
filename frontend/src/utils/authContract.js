import { isValidId } from './identifiers.js';
import { parseUtcInstant } from './dates.js';

/**
 * Pure helpers that turn untrusted authentication answers into the small, checked shapes the app keeps.
 * Source of the contract: backend/docs/openapi.yaml v0.11.0 (schemas User, Profile, TokenResponse, CodeRequired) and the
 * identity module of the backend (read only). Anything that is not in the contract is dropped, so the UI can not depend
 * on it, and nothing here keeps a password, a code or a refresh token.
 *
 * No React, no store, no network: the auth store (stores/useAuthStore.js) and the auth service (services/authApi.js)
 * both use these functions.
 */

/** `User.role` is the app a user signs in to. One user has exactly one role. */
export const ROLES = Object.freeze(['CUSTOMER', 'STAFF', 'SYSTEM']);
export const USER_STATUSES = Object.freeze(['ACTIVE', 'SUSPENDED', 'CLOSED']);
export const CHALLENGE_PURPOSES = Object.freeze(['NEW_DEVICE_SIGN_IN', 'STAFF_SIGN_IN']);

const CODE_PATTERN = /^[A-Z][A-Z0-9_]{1,40}$/;
const CHALLENGE_ID_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const MAX_TEXT = 400;
const MAX_ACCESS_TOKEN_CHARS = 8192;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function fail(message) {
  throw new TypeError(`Invalid authentication data: ${message}`);
}

function readInstant(value, name) {
  if (typeof value !== 'string' || parseUtcInstant(value) === null) fail(`${name} must be a UTC time ending in Z.`);
  return value;
}

/**
 * One staff grant: { code, expiresAt } (schema Profile.staffRoles). `expiresAt` is a UTC time or null (no end).
 * @returns {Readonly<{ code: string, expiresAt: string | null }>}
 */
export function normalizeStaffRole(raw) {
  if (!isObject(raw)) fail('a staff role must be an object { code, expiresAt }.');
  if (typeof raw.code !== 'string' || !CODE_PATTERN.test(raw.code)) fail('a staff role needs a code such as "SUPPORT".');
  const expiresAt = raw.expiresAt === undefined || raw.expiresAt === null ? null : readInstant(raw.expiresAt, 'staffRoles[].expiresAt');
  return Object.freeze({ code: raw.code, expiresAt });
}

/**
 * The user of schema User, plus the not-yet-known staff roles. Fields outside the contract are dropped.
 * Required: userId, username, role. `status` and `email` are kept only when valid (otherwise null), and
 * `emailVerified` is a real boolean (false when absent).
 * `staffRoles` is `null`: "not loaded yet". The login answer carries a User only; the staff roles come with GET /me.
 */
export function normalizeUser(raw) {
  if (!isObject(raw)) fail('user must be an object.');
  if (!isValidId(raw.userId)) fail('userId must be a positive whole number.');
  if (typeof raw.username !== 'string' || raw.username.length === 0 || raw.username.length > 50) fail('username must be a text of 1 to 50 characters.');
  if (!ROLES.includes(raw.role)) fail(`role must be one of ${ROLES.join(', ')}.`);
  return Object.freeze({
    userId: raw.userId,
    username: raw.username,
    role: raw.role,
    status: USER_STATUSES.includes(raw.status) ? raw.status : null,
    email: typeof raw.email === 'string' && raw.email.length <= MAX_TEXT ? raw.email : null,
    emailVerified: raw.emailVerified === true,
    staffRoles: null,
  });
}

/**
 * The signed-in user with permissions (schema Profile = User + staffRoles). `staffRoles` must be a list of
 * { code, expiresAt } objects. Staff grants only exist for role STAFF: for CUSTOMER and SYSTEM the list is kept empty,
 * whatever the server sent, so a grant can never open the staff area for somebody who is not staff.
 */
export function normalizeProfile(raw) {
  const user = normalizeUser(raw);
  if (!Array.isArray(raw.staffRoles)) fail('staffRoles must be a list.');
  const roles = raw.staffRoles.map(normalizeStaffRole);
  return Object.freeze({ ...user, staffRoles: Object.freeze(user.role === 'STAFF' ? roles : []) });
}

/**
 * Codes of the staff roles that are valid right now: no end, or an end in the future.
 * A role whose `expiresAt` is now or in the past is not active. Anything unexpected gives an empty list.
 * @param {{ staffRoles?: unknown } | null | undefined} user
 * @param {number} [now] milliseconds (replace in tests)
 * @returns {string[]}
 */
export function activeStaffRoleCodes(user, now = Date.now()) {
  if (!user || !Array.isArray(user.staffRoles)) return [];
  const codes = [];
  for (const role of user.staffRoles) {
    if (!isObject(role) || typeof role.code !== 'string') continue;
    if (role.expiresAt === null || role.expiresAt === undefined) {
      codes.push(role.code);
      continue;
    }
    const end = typeof role.expiresAt === 'string' ? parseUtcInstant(role.expiresAt) : null;
    if (end !== null && end.getTime() > now) codes.push(role.code);
  }
  return codes;
}

/**
 * The two end times of a session, checked: both must be UTC times ending in Z.
 * @param {{ accessTokenExpiresAt: unknown, sessionExpiresAt: unknown }} times
 * @returns {{ accessTokenExpiresAt: string, sessionExpiresAt: string }}
 */
export function parseSessionTimes({ accessTokenExpiresAt, sessionExpiresAt } = {}) {
  return {
    accessTokenExpiresAt: readInstant(accessTokenExpiresAt, 'accessTokenExpiresAt'),
    sessionExpiresAt: readInstant(sessionExpiresAt, 'sessionExpiresAt'),
  };
}

/**
 * The tokens of schema TokenResponse for a browser (WEB) client.
 * - `accessToken` and its end time are kept.
 * - `refreshTokenExpiresAt` is the END OF THE SESSION (absolute), kept as `sessionExpiresAt`.
 * - A `refreshToken` in the body (MOBILE only) is never kept: browsers hold it in an HttpOnly cookie.
 * - `tokenType` must be "Bearer".
 * The refresh response carries no verified user.
 */
export function normalizeRefreshResponse(raw) {
  if (!isObject(raw)) fail('the token response must be an object.');
  if (typeof raw.accessToken !== 'string' || raw.accessToken.trim() === '' || raw.accessToken.length > MAX_ACCESS_TOKEN_CHARS) fail('accessToken must be a non-empty text.');
  if (raw.tokenType !== undefined && raw.tokenType !== 'Bearer') fail('tokenType must be "Bearer".');
  return Object.freeze({
    accessToken: raw.accessToken,
    accessTokenExpiresAt: readInstant(raw.accessTokenExpiresAt, 'accessTokenExpiresAt'),
    sessionExpiresAt: readInstant(raw.refreshTokenExpiresAt, 'refreshTokenExpiresAt'),
  });
}

/** Login and verification must also identify the signed-in user. */
export function normalizeTokenResponse(raw) {
  return Object.freeze({ ...normalizeRefreshResponse(raw), user: normalizeUser(raw.user) });
}

/**
 * The challenge of schema CodeRequired ("a code was e-mailed"). It is context for the code screen, kept in memory only.
 * `sentTo` is the masked address from the server (for example "b***@e***.com").
 */
export function normalizeChallenge(raw) {
  if (!isObject(raw)) fail('the verification answer must be an object.');
  if (raw.status !== undefined && raw.status !== 'CODE_REQUIRED') fail('status must be "CODE_REQUIRED".');
  if (typeof raw.challengeId !== 'string' || !CHALLENGE_ID_PATTERN.test(raw.challengeId)) fail('challengeId must be 43 URL-safe characters.');
  if (!CHALLENGE_PURPOSES.includes(raw.purpose)) fail(`purpose must be one of ${CHALLENGE_PURPOSES.join(', ')}.`);
  if (raw.method !== undefined && raw.method !== 'EMAIL') fail('method must be "EMAIL".');
  if (!Number.isInteger(raw.attemptsLeft) || raw.attemptsLeft < 0 || raw.attemptsLeft > 20) fail('attemptsLeft must be a whole number from 0 to 20.');
  return Object.freeze({
    challengeId: raw.challengeId,
    purpose: raw.purpose,
    method: 'EMAIL',
    sentTo: typeof raw.sentTo === 'string' && raw.sentTo.length <= 200 ? raw.sentTo : null,
    expiresAt: readInstant(raw.expiresAt, 'expiresAt'),
    attemptsLeft: raw.attemptsLeft,
  });
}

/**
 * Whether the web app has any area for this verified profile: an ACTIVE customer, or an ACTIVE staff member with at least one
 * active staff role. SYSTEM users, suspended or closed users, and staff without an active role have none (the same rule as
 * canAccess in app/routePolicy.js, kept here so a service can decide before a session is installed).
 * @param {{ role?: string, status?: string | null, staffRoles?: unknown } | null | undefined} user
 * @param {number} [now] milliseconds (replace in tests)
 */
export function canOpenWebApp(user, now = Date.now()) {
  if (!isObject(user)) return false;
  if (user.status !== null && user.status !== undefined && user.status !== 'ACTIVE') return false;
  if (user.role === 'CUSTOMER') return true;
  return user.role === 'STAFF' && activeStaffRoleCodes(user, now).length > 0;
}
