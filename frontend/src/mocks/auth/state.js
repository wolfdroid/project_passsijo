import { ACCESS_TOKEN_TTL_SECONDS, CODES_PER_WINDOW, CODE_TTL_SECONDS, CODE_WINDOW_SECONDS, LOGIN_LOCK_SECONDS, LOGIN_MAX_FAILED_ATTEMPTS, MAX_CODE_ATTEMPTS, SESSION_TTL_SECONDS } from './constants.js';
import { authClock, isoAfter } from './clock.js';
import { isMockVerificationCode } from './credentials.js';
import { MOCK_USERS, findMockUserById, resetRegisteredUsers } from './users.js';

/**
 * The memory of the mock authentication: who has a session, which tokens exist and in which state, what the simulated
 * browser's cookies hold, which devices are trusted, which codes are waiting, and who is locked out.
 *
 * It copies the BEHAVIOUR of the backend (backend/src/modules/identity, read only), not its cryptography:
 * tokens are opaque, obviously fake texts, and nothing here is secret.
 *
 * Rules of this module
 * - Memory only: no localStorage, no sessionStorage, no real cookie, no Set-Cookie header, nothing on `window`.
 * - Time comes from the mock clock (clock.js), so every expiry can be reached by a test.
 * - It only changes state and answers questions. The HTTP answers (200, 202, 401, ...) are built by the handlers
 *   of the next sub-batches.
 * - Everything returned is a copy: changing it does not change the state.
 * - The functions marked TEST HOOK exist so tests (and a developer) can play the other tab or an attacker. They are
 *   exported from this module only; they are not on `window`.
 */

const sessions = new Map(); //        sessionId -> session
const accessTokens = new Map(); //    token -> { token, sessionId, userId, issuedAt, expiresAt }
const refreshTokens = new Map(); //   token -> { token, sessionId, status, issuedAt, expiresAt, parentToken }
const challenges = new Map(); //      challengeId -> challenge
const deviceStatuses = new Map(); //  userId -> TRUSTED | NEW | REVOKED (the simulated browser's device cookie)
const failedLogins = new Map(); //    userId -> { count, lockedUntilMs }
const codesIssued = new Map(); //     userId -> [ms, ...] when codes were sent
const cookieJar = { refreshToken: null }; // the simulated HttpOnly cookie "bions_refresh"
const verifiedEmails = new Set(); //   userIds whose e-mail address was confirmed by a right code
const browser = { deviceId: 'mock-browser-1', mailFailing: false, registrationResponseLost: false }; // the one simulated browser, and the (simulated) mail service
const counters = { session: 0, access: 0, refresh: 0, challenge: 0 };

const msOf = (isoText) => Date.parse(isoText);
const copy = (record) => (record === null || record === undefined ? null : { ...record });

/**
 * Forget everything and start again: sessions, tokens, cookies, device trust (back to what the users declare),
 * challenges, lock-outs and the clock.
 * @param {{ now?: number | string }} [options] freeze the clock at a moment (tests); by default the real time is used
 */
export function resetAuthMock({ now } = {}) {
  sessions.clear();
  accessTokens.clear();
  refreshTokens.clear();
  challenges.clear();
  deviceStatuses.clear();
  failedLogins.clear();
  codesIssued.clear();
  cookieJar.refreshToken = null;
  verifiedEmails.clear();
  browser.deviceId = 'mock-browser-1';
  browser.mailFailing = false;
  browser.registrationResponseLost = false;
  resetRegisteredUsers();
  counters.session = 0;
  counters.access = 0;
  counters.refresh = 0;
  counters.challenge = 0;
  for (const user of MOCK_USERS) deviceStatuses.set(user.userId, user.device);
  authClock.reset();
  if (now !== undefined) authClock.set(now);
}

resetAuthMock();

// ---------------------------------------------------------------------------------------------- users as they stand now

/**
 * A mock user as they stand NOW: the fixture, with `emailVerified` true once a right code confirmed the address
 * (the backend marks the e-mail verified at that moment). The fixture itself is never changed.
 */
export function getMockUser(userId) {
  const user = findMockUserById(userId);
  return user === null ? null : { ...user, emailVerified: user.emailVerified || verifiedEmails.has(userId) };
}

export const markEmailVerified = (userId) => {
  if (findMockUserById(userId) !== null) verifiedEmails.add(userId);
};

// ---------------------------------------------------------------------------------------------- the simulated browser and mail

/**
 * Which device the simulated browser is (the backend's device key in the "bions_device" cookie). A challenge belongs to
 * the device that asked for it; a code typed on ANOTHER device is refused as an unknown challenge.
 * TEST HOOK: change it to play another device. (Trust per user stays as it is: one browser, see getDeviceStatus.)
 */
export const getBrowserDevice = () => browser.deviceId;
export function setBrowserDevice(deviceId) {
  if (typeof deviceId !== 'string' || deviceId === '') throw new TypeError('A device is a non-empty text.');
  browser.deviceId = deviceId;
}

/** TEST HOOK: the mail service is down, so a code can not be delivered (the backend answers 503 CODE_NOT_SENT). */
export const setCodeDeliveryFailing = (failing) => {
  browser.mailFailing = failing === true;
};
export const isCodeDeliveryFailing = () => browser.mailFailing;

/**
 * TEST HOOK (Batch 18b): the NEXT registration is made, but its answer never arrives (the connection drops). It plays the "response lost" case: the account exists
 * and the client does not know. It stays on until it is turned off or the mock is reset.
 */
export const setRegistrationResponseLost = (lost) => {
  browser.registrationResponseLost = lost === true;
};
export const isRegistrationResponseLost = () => browser.registrationResponseLost;

// ---------------------------------------------------------------------------------------------- sessions

/**
 * @param {{ userId: number, mfaVerified?: boolean }} input mfaVerified: the e-mailed code step was done (every staff session)
 * @returns {object} the new session { sessionId, userId, status: 'ACTIVE', createdAt, expiresAt, mfaVerified, revokedReason }
 */
export function createSession({ userId, mfaVerified = false }) {
  if (findMockUserById(userId) === null) throw new RangeError(`Unknown mock user ${String(userId)}.`);
  counters.session += 1;
  const createdMs = authClock.now();
  const session = {
    sessionId: counters.session,
    userId,
    status: 'ACTIVE',
    createdAt: isoAfter(createdMs, 0),
    expiresAt: isoAfter(createdMs, SESSION_TTL_SECONDS), // absolute: a refresh never extends it
    mfaVerified: mfaVerified === true,
    revokedReason: null,
  };
  sessions.set(session.sessionId, session);
  return copy(session);
}

/** The session as it stands NOW: an ACTIVE session whose end has passed is reported as EXPIRED. */
export function getSession(sessionId) {
  const session = sessions.get(sessionId);
  if (!session) return null;
  const status = session.status === 'ACTIVE' && msOf(session.expiresAt) <= authClock.now() ? 'EXPIRED' : session.status;
  return { ...session, status };
}

/**
 * Whether a session may still be used: it is ACTIVE, has not ended, and its user is ACTIVE.
 * (The same three checks as the backend's resolveSession.)
 */
export function isSessionUsable(sessionId) {
  const session = getSession(sessionId);
  if (!session || session.status !== 'ACTIVE') return false;
  return findMockUserById(session.userId)?.status === 'ACTIVE';
}

/**
 * End a session: it becomes REVOKED, and so does every active refresh token of it. Safe to call twice.
 * @returns {boolean} whether the session was changed
 */
export function revokeSession(sessionId, reason = 'LOGOUT') {
  const session = sessions.get(sessionId);
  if (!session) return false;
  for (const token of refreshTokens.values()) {
    if (token.sessionId === sessionId && token.status === 'ACTIVE') token.status = 'REVOKED';
  }
  if (session.status === 'REVOKED') return false;
  session.status = 'REVOKED';
  session.revokedReason = reason;
  return true;
}

/** After a new password: every other session of the user ends, and a sign-in that still waits for its code can not be finished. */
export function endOtherSessions(userId, keptSessionId) {
  for (const session of sessions.values()) if (session.userId === userId && session.sessionId !== keptSessionId) revokeSession(session.sessionId, 'PASSWORD_CHANGED');
  for (const challenge of challenges.values()) if (challenge.userId === userId) cancelChallenge(challenge.challengeId);
}

export const listSessions = () => [...sessions.values()].map((session) => getSession(session.sessionId));

// ---------------------------------------------------------------------------------------------- access tokens

/** A new access token for a usable session: valid for ACCESS_TOKEN_TTL_SECONDS. @returns {{ token: string, expiresAt: string }} */
export function issueAccessToken(sessionId) {
  const session = getSession(sessionId);
  if (!session) throw new RangeError(`Unknown mock session ${String(sessionId)}.`);
  counters.access += 1;
  const issuedMs = authClock.now();
  const record = {
    token: `mock-access.${sessionId}.${counters.access}`,
    sessionId,
    userId: session.userId,
    issuedAt: isoAfter(issuedMs, 0),
    expiresAt: isoAfter(issuedMs, ACCESS_TOKEN_TTL_SECONDS),
  };
  accessTokens.set(record.token, record);
  return { token: record.token, expiresAt: record.expiresAt };
}

/**
 * What the backend's JWT check decides: UNKNOWN (never issued: TOKEN_INVALID), EXPIRED (TOKEN_EXPIRED) or VALID.
 * A VALID token still needs a usable session (isSessionUsable): after logout it is SESSION_ENDED.
 * @returns {{ status: 'UNKNOWN' | 'EXPIRED' | 'VALID', record: object | null }}
 */
export function lookupAccessToken(token) {
  const record = typeof token === 'string' ? accessTokens.get(token) : undefined;
  if (!record) return { status: 'UNKNOWN', record: null };
  return { status: msOf(record.expiresAt) <= authClock.now() ? 'EXPIRED' : 'VALID', record: copy(record) };
}

// ---------------------------------------------------------------------------------------------- refresh tokens

/**
 * A new refresh token (ACTIVE). It never outlives its session (the backend does the same).
 * @returns {string} the token. The caller puts it in the cookie jar; it is never put in a response body for a browser.
 */
export function issueRefreshToken(sessionId, parentToken = null) {
  const session = getSession(sessionId);
  if (!session) throw new RangeError(`Unknown mock session ${String(sessionId)}.`);
  counters.refresh += 1;
  const record = {
    token: `mock-refresh.${sessionId}.${counters.refresh}`,
    sessionId,
    status: 'ACTIVE',
    issuedAt: authClock.nowIso(),
    expiresAt: session.expiresAt,
    parentToken,
  };
  refreshTokens.set(record.token, record);
  return record.token;
}

/** @returns {{ token, sessionId, status: 'ACTIVE' | 'ROTATED' | 'REVOKED', issuedAt, expiresAt, parentToken } | null} */
export function lookupRefreshToken(token) {
  return copy(typeof token === 'string' ? refreshTokens.get(token) : undefined);
}

/**
 * Exchange a refresh token for the next one ("rotation"), with the backend's decisions in the backend's order:
 *   INVALID  the token is unknown                                      (REFRESH_TOKEN_INVALID)
 *   REUSED   the token was already used or revoked: the WHOLE SESSION is revoked   (REFRESH_TOKEN_REUSED)
 *   EXPIRED  the token or the session ended, or the user is not active (SESSION_EXPIRED)
 *   ROTATED  the old token becomes ROTATED and a new ACTIVE token is returned
 * This changes state only; it does not touch the cookie jar and builds no answer.
 * @returns {{ kind: 'INVALID' } | { kind: 'REUSED', sessionId: number } | { kind: 'EXPIRED', sessionId: number } | { kind: 'ROTATED', sessionId: number, userId: number, refreshToken: string }}
 */
export function rotateRefreshToken(token) {
  const stored = typeof token === 'string' ? refreshTokens.get(token) : undefined;
  if (!stored) return { kind: 'INVALID' };

  if (stored.status === 'ROTATED' || stored.status === 'REVOKED') {
    revokeSession(stored.sessionId, 'REFRESH_REUSE');
    return { kind: 'REUSED', sessionId: stored.sessionId };
  }

  const session = getSession(stored.sessionId);
  const tokenEnded = msOf(stored.expiresAt) <= authClock.now();
  if (!session || session.status !== 'ACTIVE' || tokenEnded || findMockUserById(session.userId)?.status !== 'ACTIVE') {
    if (session && session.status === 'EXPIRED') sessions.get(stored.sessionId).status = 'EXPIRED';
    return { kind: 'EXPIRED', sessionId: stored.sessionId };
  }

  stored.status = 'ROTATED';
  return { kind: 'ROTATED', sessionId: session.sessionId, userId: session.userId, refreshToken: issueRefreshToken(session.sessionId, stored.token) };
}

// ---------------------------------------------------------------------------------------------- the simulated cookie jar

/**
 * The refresh cookie of the simulated browser (the backend's HttpOnly "bions_refresh"). It is a variable in memory:
 * no real cookie and no Set-Cookie header is ever used, so the value can not be read by the page under test.
 * TEST HOOK: set it to play another tab, an old copy of the cookie, or an attacker.
 */
export const readRefreshCookie = () => cookieJar.refreshToken;
export function setRefreshCookie(value) {
  if (value !== null && typeof value !== 'string') throw new TypeError('The refresh cookie is a text, or null for "no cookie".');
  cookieJar.refreshToken = value;
}
export const clearRefreshCookie = () => setRefreshCookie(null);

// ---------------------------------------------------------------------------------------------- devices

/** TRUSTED, NEW or REVOKED: the simulated browser's standing with this account (the backend's device cookie). */
export const getDeviceStatus = (userId) => deviceStatuses.get(userId) ?? 'NEW';
export const trustDevice = (userId) => {
  if (deviceStatuses.get(userId) !== 'REVOKED') deviceStatuses.set(userId, 'TRUSTED');
};
/** TEST HOOK: the owner removed the device ("this is not my device"). */
export const revokeDevice = (userId) => deviceStatuses.set(userId, 'REVOKED');

/**
 * Why a code is needed after the right password, or null when none is: every staff sign-in (their MFA step) and every
 * device the account has not used before. A removed device is refused before this is asked.
 * @returns {'STAFF_SIGN_IN' | 'NEW_DEVICE_SIGN_IN' | null}
 */
export function codePurposeFor(userId) {
  const user = findMockUserById(userId);
  if (!user) return null;
  if (user.role === 'STAFF') return 'STAFF_SIGN_IN';
  return getDeviceStatus(userId) === 'TRUSTED' ? null : 'NEW_DEVICE_SIGN_IN';
}

// ---------------------------------------------------------------------------------------------- verification codes

function challengeView(challenge) {
  const ended = challenge.status === 'PENDING' && msOf(challenge.expiresAt) <= authClock.now();
  return { ...challenge, status: ended ? 'EXPIRED' : challenge.status, attemptsLeft: MAX_CODE_ATTEMPTS - challenge.attemptCount };
}

/** Codes sent to this user within the last CODE_WINDOW_SECONDS. */
export function codesIssuedInWindow(userId) {
  const since = authClock.now() - CODE_WINDOW_SECONDS * 1000;
  return (codesIssued.get(userId) ?? []).filter((sentAt) => sentAt > since).length;
}

/** Whether another code may be sent now (at most CODES_PER_WINDOW per window; the backend answers 429 TOO_MANY_CODES). */
export const canIssueCode = (userId) => codesIssuedInWindow(userId) < CODES_PER_WINDOW;

/**
 * A code was e-mailed: a new PENDING challenge. An older pending challenge of the same user is CANCELED (the backend
 * lets a new code replace the older one). The code itself is the one mock code (credentials.js): it is not stored here.
 * @returns {{ challengeId: string, userId, purpose, status: 'PENDING', createdAt, expiresAt, attemptCount: 0, attemptsLeft: 5 }}
 */
export function createChallenge({ userId, purpose }) {
  if (findMockUserById(userId) === null) throw new RangeError(`Unknown mock user ${String(userId)}.`);
  if (!['NEW_DEVICE_SIGN_IN', 'STAFF_SIGN_IN', 'RECOVERY'].includes(purpose)) throw new RangeError('purpose must be NEW_DEVICE_SIGN_IN, STAFF_SIGN_IN or RECOVERY.');
  for (const older of challenges.values()) if (older.userId === userId && older.status === 'PENDING') older.status = 'CANCELED';
  counters.challenge += 1;
  const nowMs = authClock.now();
  const challenge = {
    challengeId: `mock-challenge-${String(counters.challenge).padStart(6, '0')}`.padEnd(43, 'x'), // 43 URL-safe characters, like the contract
    userId,
    purpose,
    deviceId: browser.deviceId,
    status: 'PENDING',
    createdAt: isoAfter(nowMs, 0),
    expiresAt: isoAfter(nowMs, CODE_TTL_SECONDS),
    attemptCount: 0,
  };
  challenges.set(challenge.challengeId, challenge);
  if (purpose !== 'RECOVERY') codesIssued.set(userId, [...(codesIssued.get(userId) ?? []), nowMs]); // counted apart, as in the backend
  return challengeView(challenge);
}

/** The challenge as it stands NOW (a PENDING one whose time has passed is EXPIRED), or null when unknown. */
export function getChallenge(challengeId) {
  const challenge = typeof challengeId === 'string' ? challenges.get(challengeId) : undefined;
  return challenge ? challengeView(challenge) : null;
}

/**
 * The backend finds out that a code ran out of time only when it is used: a PENDING challenge past its end becomes
 * EXPIRED at that moment. @returns {boolean} true when it has JUST become expired (later asks find it EXPIRED: "ended")
 */
export function expireChallengeIfDue(challengeId) {
  const challenge = typeof challengeId === 'string' ? challenges.get(challengeId) : undefined;
  if (!challenge || challenge.status !== 'PENDING' || msOf(challenge.expiresAt) > authClock.now()) return false;
  challenge.status = 'EXPIRED';
  return true;
}

/** The challenge can no longer be used (CANCELED): the code could not be sent, or the user or device became unusable. */
export function cancelChallenge(challengeId) {
  const challenge = typeof challengeId === 'string' ? challenges.get(challengeId) : undefined;
  if (!challenge || challenge.status !== 'PENDING') return false;
  challenge.status = 'CANCELED';
  return true;
}

/** Whether a typed code is the mock code. */
export const codeMatches = (code) => isMockVerificationCode(code);

/**
 * A wrong code: one more attempt used. The fifth wrong code ends the challenge (FAILED).
 * @returns {{ attemptCount: number, attemptsLeft: number, failed: boolean } | null} null for an unknown challenge
 */
export function recordWrongCode(challengeId) {
  const challenge = challenges.get(challengeId);
  if (!challenge) return null;
  challenge.attemptCount = Math.min(challenge.attemptCount + 1, MAX_CODE_ATTEMPTS);
  const failed = challenge.attemptCount >= MAX_CODE_ATTEMPTS;
  if (failed) challenge.status = 'FAILED';
  return { attemptCount: challenge.attemptCount, attemptsLeft: MAX_CODE_ATTEMPTS - challenge.attemptCount, failed };
}

/** The right code: the challenge is used up. @returns {boolean} false when it is unknown */
export function markChallengeVerified(challengeId) {
  const challenge = challenges.get(challengeId);
  if (!challenge) return false;
  challenge.attemptCount = Math.min(challenge.attemptCount + 1, MAX_CODE_ATTEMPTS);
  challenge.status = 'VERIFIED';
  return true;
}

// ---------------------------------------------------------------------------------------------- failed sign-ins and the lock

/** Whether the account is locked now. A lock that has ended is forgotten (the counter starts again). */
export function isAccountLocked(userId) {
  const entry = failedLogins.get(userId);
  if (!entry || entry.lockedUntilMs === null) return false;
  if (entry.lockedUntilMs > authClock.now()) return true;
  failedLogins.delete(userId);
  return false;
}

/**
 * A wrong password for a real, allowed account. The LOGIN_MAX_FAILED_ATTEMPTS-th one locks the account for
 * LOGIN_LOCK_SECONDS. (The answer to the user stays the same 401 INVALID_CREDENTIALS: this is only the memory.)
 * @returns {{ count: number, locked: boolean, lockedUntil: string | null }}
 */
export function recordFailedLogin(userId) {
  isAccountLocked(userId); // forget a lock that already ended
  const entry = failedLogins.get(userId) ?? { count: 0, lockedUntilMs: null };
  entry.count += 1;
  if (entry.count >= LOGIN_MAX_FAILED_ATTEMPTS) entry.lockedUntilMs = authClock.now() + LOGIN_LOCK_SECONDS * 1000;
  failedLogins.set(userId, entry);
  return { count: entry.count, locked: entry.lockedUntilMs !== null, lockedUntil: entry.lockedUntilMs === null ? null : isoAfter(entry.lockedUntilMs, 0) };
}

export const failedLoginCount = (userId) => failedLogins.get(userId)?.count ?? 0;

/** A right password resets the counter. */
export const recordSuccessfulLogin = (userId) => {
  failedLogins.delete(userId);
};
