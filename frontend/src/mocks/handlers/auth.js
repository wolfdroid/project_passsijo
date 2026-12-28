import { HttpResponse, delay, http } from 'msw';
import {
  authClock,
  canIssueCode,
  cancelChallenge,
  clearRefreshCookie,
  codeMatches,
  codePurposeFor,
  createChallenge,
  createRegisteredUser,
  createSession,
  endOtherSessions,
  expireChallengeIfDue,
  findMockUserByEmail,
  findMockUserByUsername,
  getBrowserDevice,
  getChallenge,
  getDeviceStatus,
  getMockUser,
  getSession,
  hasOwnPassword,
  isAccountLocked,
  isCodeDeliveryFailing,
  isEmailTaken,
  isRegistrationResponseLost,
  isMockSignInPhrase,
  isoAfter,
  issueAccessToken,
  issueRefreshToken,
  markChallengeVerified,
  markEmailVerified,
  matchesOwnPassword,
  maskEmail,
  readRefreshCookie,
  recordFailedLogin,
  recordSuccessfulLogin,
  recordWrongCode,
  revokeSession,
  rotateRefreshToken,
  setOwnPassword,
  setRefreshCookie,
  toUserResponse,
  trustDevice,
  isUsernameTaken,
  CODE_TTL_SECONDS,
  MAX_CODE_ATTEMPTS,
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_LENGTH,
} from '../auth/index.js';
import { apiPath, errorResponse, jsonResponse, nextRequestId } from '../http.js';
import { authenticateBearer } from './bearer.js';
import { withScenario } from '../scenarios.js';

/**
 * Sign-in for a browser (clientType WEB), as the backend answers it (backend/docs/openapi.yaml and
 * backend/src/modules/identity, read only):
 *
 *   POST /api/v1/auth/login          200 TokenResponse | 202 CodeRequired | 400 | 401 | 403 | 429 | 503
 *   POST /api/v1/auth/login/verify   200 TokenResponse | 400 | 401 | 403
 *   POST /api/v1/auth/refresh        200 TokenResponse | 400 | 401 REFRESH_TOKEN_INVALID / _REUSED / SESSION_EXPIRED
 *   POST /api/v1/auth/logout         204 | 401 AUTH_REQUIRED / TOKEN_INVALID / TOKEN_EXPIRED / SESSION_ENDED
 *   POST /api/v1/auth/password       204 | 400 | 401 (as logout) | 403 CURRENT_PASSWORD_WRONG
 *   POST /api/v1/auth/password/forgot   202 (the same for every address) | 400 | 503
 *   POST /api/v1/auth/password/reset    204 | 400 | 401 (as login/verify)
 *
 * The state (users, sessions, tokens, the cookie jar, challenges, locks, the clock) lives in src/mocks/auth. This file
 * only decides the answer. Not here: GET /me (a later sub-batch), the MOBILE client, and the Origin check
 * (ORIGIN_NOT_ALLOWED): MSW can not see a browser's real Origin, so it is not simulated; use the scenario
 * { name: 'error', status: 403, code: 'ORIGIN_NOT_ALLOWED', domains: ['auth'] } to see the screen's reaction.
 *
 * What a browser answer never contains: a refresh token in the body (the backend keeps it in an HttpOnly cookie; the
 * mock keeps it in the in-memory cookie jar), a Set-Cookie header, or anything that was sent (password, code).
 * Nothing sent is ever logged.
 */

const NO_STORE = { 'Cache-Control': 'no-store' };
const USERNAME = /^[a-z0-9._]{3,50}$/;
const DEVICE_KEY = /^[A-Za-z0-9_-]{43}$/;
const CODE = /^[0-9]{6}$/;

// ---- request body: the checks of the backend's strict schemas (auth.schemas.js), in its words ---------------------

const issue = (field, code, message) => ({ location: 'body', field, issue: code, message });

/**
 * ASUMSI: the backend answers 400 VALIDATION_FAILED with details[].issue = the Zod issue code in capitals (for example
 * INVALID_TYPE, TOO_SMALL, INVALID_FORMAT) and "UNKNOWN_FIELD:name" for a field it does not know; the same names are used here.
 */
async function readJson(request) {
  const text = await request.text();
  if (text.trim() === '') return { body: {} };
  if (!(request.headers.get('content-type') ?? '').toLowerCase().includes('application/json')) {
    return { response: errorResponse({ status: 415, code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Send the request body as application/json.' }) };
  }
  try {
    return { body: JSON.parse(text) };
  } catch {
    return { response: errorResponse({ status: 400, code: 'MALFORMED_JSON', message: 'The request body is not valid JSON.' }) };
  }
}

function unknownFields(body, allowed) {
  const extra = Object.keys(body).filter((key) => !allowed.includes(key));
  return extra.length > 0 ? [issue(null, `UNKNOWN_FIELD:${extra.join(',')}`, `Unrecognized key: ${extra.join(', ')}`)] : [];
}

function textField(body, name, { min, max, pattern, trim = false, lower = false }, problems) {
  const raw = body[name];
  if (typeof raw !== 'string') {
    problems.push(issue(name, 'INVALID_TYPE', `${name} must be a text.`));
    return undefined;
  }
  let value = trim ? raw.trim() : raw;
  if (lower) value = value.toLowerCase();
  if (value.length < min) problems.push(issue(name, 'TOO_SMALL', `${name} is too short.`));
  else if (max && value.length > max) problems.push(issue(name, 'TOO_BIG', `${name} is too long.`));
  else if (pattern && !pattern.test(value)) problems.push(issue(name, 'INVALID_FORMAT', `${name} is not in the expected format.`));
  return value;
}

function checkLoginBody(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return { problems: [issue(null, 'INVALID_TYPE', 'The body must be an object.')] };
  const problems = unknownFields(body, ['username', 'password', 'clientType', 'deviceKey', 'deviceLabel']);
  const username = textField(body, 'username', { min: 1, pattern: USERNAME, trim: true, lower: true }, problems);
  const password = textField(body, 'password', { min: 1, max: 200 }, problems);
  const clientType = body.clientType ?? 'WEB';
  if (clientType !== 'WEB' && clientType !== 'MOBILE') problems.push(issue('clientType', 'INVALID_VALUE', 'clientType must be WEB or MOBILE.'));
  if (body.deviceKey !== undefined && (typeof body.deviceKey !== 'string' || !DEVICE_KEY.test(body.deviceKey))) {
    problems.push(issue('deviceKey', 'INVALID_FORMAT', 'deviceKey is not in the expected format.'));
  }
  if (body.deviceLabel !== undefined && (typeof body.deviceLabel !== 'string' || body.deviceLabel.trim().length < 1 || body.deviceLabel.trim().length > 60)) {
    problems.push(issue('deviceLabel', 'TOO_SMALL', 'deviceLabel must be 1 to 60 characters.'));
  }
  if (clientType === 'WEB' && body.deviceKey !== undefined) problems.push(issue('deviceKey', 'CUSTOM', 'Browsers keep the device key in a cookie; do not send it.'));
  if (clientType === 'MOBILE' && body.deviceKey === undefined) problems.push(issue('deviceKey', 'CUSTOM', 'The app must send its device key.'));
  // ASUMSI: the mock serves browsers only; a valid MOBILE request is refused here, not answered as the backend would.
  if (problems.length === 0 && clientType === 'MOBILE') problems.push(issue('clientType', 'UNSUPPORTED_BY_MOCK', 'The mock answers browser (WEB) sign-ins only.'));
  return { problems, username, password };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The backend's password policy. ASUMSI: the minimum length is the backend's DEFAULT (15); a deployment may configure another. */
function checkPasswordPolicy(name, password, problems) {
  if (password.length < PASSWORD_MIN_LENGTH) problems.push(issue(name, 'TOO_SHORT', `Use at least ${PASSWORD_MIN_LENGTH} characters.`));
  else if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) problems.push(issue(name, 'TOO_LONG', `Use at most ${PASSWORD_MAX_BYTES} bytes.`));
}

/** Everyone who chose a password has that one; every other mock user has the shared mock phrase. Always evaluated, whatever the account. */
const passwordMatches = (userId, password) => (hasOwnPassword(userId) ? matchesOwnPassword(userId, password) : isMockSignInPhrase(password));

/** POST /auth/register: the backend's registerBodySchema (strict) and then its password policy, in its order. */
function checkRegisterBody(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return { problems: [issue(null, 'INVALID_TYPE', 'The body must be an object.')] };
  const problems = unknownFields(body, ['username', 'password', 'email']);
  const username = textField(body, 'username', { min: 1, pattern: USERNAME, trim: true, lower: true }, problems);
  const password = textField(body, 'password', { min: 1, max: 200 }, problems);
  const email = textField(body, 'email', { min: 1, max: 400, pattern: EMAIL, trim: true, lower: true }, problems);
  if (problems.length === 0) checkPasswordPolicy('password', password, problems);
  return { problems, username, password, email };
}

function checkPasswordChangeBody(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return { problems: [issue(null, 'INVALID_TYPE', 'The body must be an object.')] };
  const problems = unknownFields(body, ['currentPassword', 'newPassword']);
  const currentPassword = textField(body, 'currentPassword', { min: 1, max: 200 }, problems);
  const newPassword = textField(body, 'newPassword', { min: 1, max: 200 }, problems);
  if (problems.length === 0) checkPasswordPolicy('newPassword', newPassword, problems);
  if (problems.length === 0 && newPassword === currentPassword) problems.push(issue('newPassword', 'SAME_AS_CURRENT', 'Choose a password that differs from the current one.'));
  return { problems, currentPassword, newPassword };
}

function checkVerifyBody(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return { problems: [issue(null, 'INVALID_TYPE', 'The body must be an object.')] };
  const problems = unknownFields(body, ['challengeId', 'code', 'deviceKey']);
  const challengeId = textField(body, 'challengeId', { min: 43, max: 43, pattern: DEVICE_KEY }, problems);
  const code = textField(body, 'code', { min: 6, max: 6, pattern: CODE }, problems);
  if (body.deviceKey !== undefined && (typeof body.deviceKey !== 'string' || !DEVICE_KEY.test(body.deviceKey))) {
    problems.push(issue('deviceKey', 'INVALID_FORMAT', 'deviceKey is not in the expected format.'));
  }
  return { problems, challengeId, code };
}

function checkForgotBody(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return { problems: [issue(null, 'INVALID_TYPE', 'The body must be an object.')] };
  const problems = unknownFields(body, ['email']);
  return { email: textField(body, 'email', { min: 1, max: 400, pattern: EMAIL, trim: true, lower: true }, problems), problems };
}

function checkResetBody(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return { problems: [issue(null, 'INVALID_TYPE', 'The body must be an object.')] };
  const problems = unknownFields(body, ['challengeId', 'code', 'newPassword']);
  const challengeId = textField(body, 'challengeId', { min: 43, max: 43, pattern: DEVICE_KEY }, problems);
  const code = textField(body, 'code', { min: 6, max: 6, pattern: CODE }, problems);
  const newPassword = textField(body, 'newPassword', { min: 1, max: 200 }, problems);
  if (problems.length === 0) checkPasswordPolicy('newPassword', newPassword, problems);
  return { problems, challengeId, code, newPassword };
}

/** The answer for a code that is not the right one, as the backend gives it; null when it is right. `again` says what to do next. */
function refuseCode(challengeId, code, again) {
  if (codeMatches(code)) return null;
  const wrong = recordWrongCode(challengeId);
  if (wrong.failed) return challengeError('TOO_MANY_ATTEMPTS', `The code was wrong too many times. ${again}`);
  return errorResponse({ status: 401, code: 'CODE_INVALID', message: 'The code is not correct.', details: { attemptsLeft: wrong.attemptsLeft } });
}

/** Browsers send no body: the cookie is the credential. A body with a token is the MOBILE form, which the mock does not serve. */
function checkRefreshBody(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return [issue(null, 'INVALID_TYPE', 'The body must be an object.')];
  const problems = unknownFields(body, ['refreshToken']);
  if (body.refreshToken !== undefined) problems.push(issue('refreshToken', 'UNSUPPORTED_BY_MOCK', 'The mock answers browser (cookie) refreshes only.'));
  return problems;
}

const validationFailed = (problems) =>
  errorResponse({ status: 400, code: 'VALIDATION_FAILED', message: 'Please check the highlighted fields.', details: problems });

// ---- answers -------------------------------------------------------------------------------------------------------

const invalidCredentials = () => errorResponse({ status: 401, code: 'INVALID_CREDENTIALS', message: 'The username or password is not correct.' });
const deviceRevoked = () => errorResponse({ status: 403, code: 'DEVICE_REVOKED', message: 'This device was removed from your account. Sign in again from a new device.' });
const challengeError = (code, message) => errorResponse({ status: 401, code, message });

/**
 * A session starts: session, access token, refresh token. The refresh token goes into the in-memory cookie jar (the
 * stand-in for the HttpOnly cookie) and NOT into the body. Schema TokenResponse for a browser.
 */
function startSession(user, { mfaVerified }) {
  const session = createSession({ userId: user.userId, mfaVerified });
  const access = issueAccessToken(session.sessionId);
  setRefreshCookie(issueRefreshToken(session.sessionId));
  return jsonResponse(
    {
      accessToken: access.token,
      tokenType: 'Bearer',
      accessTokenExpiresAt: access.expiresAt,
      refreshTokenExpiresAt: session.expiresAt, // the end of the SESSION, as in the contract
      user: toUserResponse(getMockUser(user.userId)),
    },
    { headers: NO_STORE },
  );
}

// ---- handlers ------------------------------------------------------------------------------------------------------

export const authHandlers = [
  http.post(
    apiPath('/auth/login'),
    withScenario('auth', async ({ request }) => {
      const read = await readJson(request);
      if (read.response) return read.response;
      const { problems, username, password } = checkLoginBody(read.body);
      if (problems.length > 0) return validationFailed(problems);

      // 1. The password. Every failure is the same 401: unknown name, wrong phrase, locked, suspended, SYSTEM.
      const user = findMockUserByUsername(username);
      const locked = user !== null && isAccountLocked(user.userId);
      const canSignIn = user !== null && user.status === 'ACTIVE' && user.role !== 'SYSTEM' && !locked;
      const phraseMatches = passwordMatches(user?.userId, password);
      if (!canSignIn || !phraseMatches) {
        if (user !== null && canSignIn) recordFailedLogin(user.userId); // a real account, wrong password: count it, maybe lock
        return invalidCredentials();
      }
      recordSuccessfulLogin(user.userId);

      // 2. The device, then the code.
      if (getDeviceStatus(user.userId) === 'REVOKED') return deviceRevoked();
      const purpose = codePurposeFor(user.userId);
      if (purpose === null) return startSession(user, { mfaVerified: false });

      if (user.email === null) {
        return errorResponse({ status: 403, code: 'VERIFICATION_UNAVAILABLE', message: 'We need an e-mail address to send a sign-in code. Please contact support.' });
      }
      if (!canIssueCode(user.userId)) {
        return errorResponse({ status: 429, code: 'TOO_MANY_CODES', message: 'Too many sign-in codes were sent. Please wait 15 minutes and try again.' });
      }
      const challenge = createChallenge({ userId: user.userId, purpose });
      if (isCodeDeliveryFailing()) {
        cancelChallenge(challenge.challengeId); // the backend cancels a challenge whose code could not be sent
        return errorResponse({ status: 503, code: 'CODE_NOT_SENT', message: 'The sign-in code could not be sent. Please try again in a moment.' });
      }
      return jsonResponse(
        {
          status: 'CODE_REQUIRED',
          challengeId: challenge.challengeId,
          purpose: challenge.purpose,
          method: 'EMAIL',
          sentTo: maskEmail(user.email),
          expiresAt: challenge.expiresAt,
          attemptsLeft: MAX_CODE_ATTEMPTS,
        },
        { status: 202, headers: NO_STORE },
      );
    }),
  ),

  /**
   * Registration (Batch 18b): creates a CUSTOMER that the rest of the mock authentication finds (sign-in, the 202 code, GET /me). Public: no token in, and NO token
   * out (a registration signs nobody in). 400 for a body or password the backend refuses, 409 USERNAME_TAKEN then EMAIL_TAKEN. A scenario of the `auth` domain
   * (429, 500, 503...) answers instead and creates nothing. ASUMSI: the rate limit of the backend (per IP, shared with sign-in) is only reached through a scenario.
   */
  http.post(
    apiPath('/auth/register'),
    withScenario('auth', async ({ request }) => {
      const read = await readJson(request);
      if (read.response) return read.response;
      const { problems, username, password, email } = checkRegisterBody(read.body);
      if (problems.length > 0) return validationFailed(problems);
      if (isUsernameTaken(username)) return errorResponse({ status: 409, code: 'USERNAME_TAKEN', message: 'This username is already used.' });
      if (isEmailTaken(email)) return errorResponse({ status: 409, code: 'EMAIL_TAKEN', message: 'This e-mail address is already used.' });

      const user = createRegisteredUser({ username, email, password });
      if (isRegistrationResponseLost()) return HttpResponse.error(); // the account exists; the answer never arrives
      return jsonResponse(toUserResponse(getMockUser(user.userId)), { status: 201, headers: NO_STORE });
    }),
  ),

  http.post(
    apiPath('/auth/login/verify'),
    withScenario('auth', async ({ request }) => {
      const read = await readJson(request);
      if (read.response) return read.response;
      const { problems, challengeId, code } = checkVerifyBody(read.body);
      if (problems.length > 0) return validationFailed(problems);

      // The backend's checks, in its order.
      const challenge = getChallenge(challengeId);
      // Unknown, or asked for by another device: the same answer, so a code alone is never enough.
      if (challenge === null || challenge.purpose === 'RECOVERY' || challenge.deviceId !== getBrowserDevice()) {
        return challengeError('CODE_CHALLENGE_INVALID', 'This sign-in attempt is not known. Please sign in again.');
      }
      if (expireChallengeIfDue(challengeId)) return challengeError('CODE_EXPIRED', 'The sign-in code has expired. Please sign in again.');
      if (getChallenge(challengeId).status !== 'PENDING') return challengeError('CODE_CHALLENGE_ENDED', 'This sign-in code can no longer be used. Please sign in again.');

      const user = getMockUser(challenge.userId);
      if (user.status !== 'ACTIVE' || user.role === 'SYSTEM') {
        cancelChallenge(challengeId);
        return challengeError('CODE_CHALLENGE_ENDED', 'This sign-in code can no longer be used. Please sign in again.');
      }
      if (getDeviceStatus(user.userId) === 'REVOKED') {
        cancelChallenge(challengeId);
        return deviceRevoked();
      }

      const refused = refuseCode(challengeId, code, 'Please sign in again.');
      if (refused) return refused;

      // The right code: the challenge is used up, the device is trusted, the address is confirmed, the session starts
      // (for staff this is also their verification step).
      markChallengeVerified(challengeId);
      trustDevice(user.userId);
      markEmailVerified(user.userId);
      return startSession(user, { mfaVerified: true });
    }),
  ),

  /**
   * Refresh for a browser: no body, the credential is the cookie (here: the in-memory cookie jar).
   * Like the backend, a refresh that fails also clears the cookie. The jar is read at the very START, before anything
   * is awaited, and the decision is taken one macrotask later (delay(0)): so two refreshes that start together both
   * carry the same cookie, the first one rotates it and the second one finds it already used. That is exactly what the
   * backend does with two concurrent requests; no lock is involved.
   */
  http.post(
    apiPath('/auth/refresh'),
    withScenario('auth', async ({ request, refreshServiceError }) => {
      const sentCookie = readRefreshCookie(); // what the browser sends with this request

      const read = await readJson(request);
      if (read.response) return read.response;
      const problems = checkRefreshBody(read.body);
      if (problems.length > 0) return validationFailed(problems); // a bad request does not touch the cookie

      await delay(0);

      const fail = (code, message) => {
        clearRefreshCookie(); // a refused browser refresh removes the cookie that is of no use any more
        return errorResponse({ status: 401, code, message });
      };
      if (refreshServiceError) {
        clearRefreshCookie();
        const { status, code, retryAfterSeconds } = refreshServiceError;
        return errorResponse({ status, code, retryAfterSeconds, message: 'Refresh service failed.' });
      }
      if (sentCookie === null) return fail('REFRESH_TOKEN_INVALID', 'Please sign in again.');
      const outcome = rotateRefreshToken(sentCookie);
      if (outcome.kind === 'INVALID') return fail('REFRESH_TOKEN_INVALID', 'Please sign in again.');
      if (outcome.kind === 'REUSED') return fail('REFRESH_TOKEN_REUSED', 'For your safety this session was ended. Please sign in again.');
      if (outcome.kind === 'EXPIRED') return fail('SESSION_EXPIRED', 'Your session has ended. Please sign in again.');

      setRefreshCookie(outcome.refreshToken); // the new token replaces the cookie; never in the body
      const session = getSession(outcome.sessionId);
      const access = issueAccessToken(outcome.sessionId);
      return jsonResponse(
        {
          accessToken: access.token,
          tokenType: 'Bearer',
          accessTokenExpiresAt: access.expiresAt,
          refreshTokenExpiresAt: session.expiresAt, // unchanged: the end of the session is absolute
        },
        { headers: NO_STORE },
      );
    }),
  ),

  /**
   * Logout: needs a Bearer token, as the backend's authenticate does, with its distinctions:
   * no header AUTH_REQUIRED, never issued TOKEN_INVALID, ended TOKEN_EXPIRED, session over SESSION_ENDED.
   */
  http.post(
    apiPath('/auth/logout'),
    withScenario('auth', async ({ request }) => {
      const caller = authenticateBearer(request);
      if (caller.response) return caller.response;
      const { sessionId } = caller;

      revokeSession(sessionId, 'LOGOUT'); // the session and all its refresh tokens
      clearRefreshCookie();
      return new Response(null, { status: 204, headers: { 'X-Request-Id': nextRequestId(), ...NO_STORE } });
    }),
  ),

  /** The signed-in user replaces their own password: every other session of theirs ends, this one goes on. ASUMSI: as at the sign-in, a 429 is only reached through a scenario. */
  http.post(
    apiPath('/auth/password'),
    withScenario('auth', async ({ request }) => {
      const caller = authenticateBearer(request);
      if (caller.response) return caller.response;
      const read = await readJson(request);
      if (read.response) return read.response;
      const { problems, currentPassword, newPassword } = checkPasswordChangeBody(read.body);
      if (problems.length > 0) return validationFailed(problems);
      if (!passwordMatches(caller.userId, currentPassword)) return errorResponse({ status: 403, code: 'CURRENT_PASSWORD_WRONG', message: 'The current password is not correct.' });

      setOwnPassword(caller.userId, newPassword);
      endOtherSessions(caller.userId, caller.sessionId);
      return new Response(null, { status: 204, headers: { 'X-Request-Id': nextRequestId(), ...NO_STORE } });
    }),
  ),
  /** The code for a forgotten password: customers only, and the same answer for everybody else. ASUMSI: the limit of 3 codes an hour is not simulated. */
  http.post(
    apiPath('/auth/password/forgot'),
    withScenario('auth', async ({ request }) => {
      const read = await readJson(request);
      if (read.response) return read.response;
      const { problems, email } = checkForgotBody(read.body);
      if (problems.length > 0) return validationFailed(problems);
      const user = findMockUserByEmail(email);
      const challengeId = user?.status === 'ACTIVE' && user.role === 'CUSTOMER' ? createChallenge({ userId: user.userId, purpose: 'RECOVERY' }).challengeId : 'mock-challenge-of-nobody'.padEnd(43, 'x');
      return jsonResponse({ challengeId, expiresAt: isoAfter(authClock.now(), CODE_TTL_SECONDS) }, { status: 202, headers: NO_STORE });
    }),
  ),

  /** That code and a new password: every session of the user ends, and nobody is signed in. */
  http.post(
    apiPath('/auth/password/reset'),
    withScenario('auth', async ({ request }) => {
      const read = await readJson(request);
      if (read.response) return read.response;
      const { problems, challengeId, code, newPassword } = checkResetBody(read.body);
      if (problems.length > 0) return validationFailed(problems);
      const again = 'Please ask for a new code.';
      const challenge = getChallenge(challengeId);
      if (challenge?.purpose !== 'RECOVERY') return challengeError('CODE_CHALLENGE_INVALID', `This attempt is not known. ${again}`);
      if (expireChallengeIfDue(challengeId)) return challengeError('CODE_EXPIRED', `The code has expired. ${again}`);
      if (getChallenge(challengeId).status !== 'PENDING') return challengeError('CODE_CHALLENGE_ENDED', `This code can no longer be used. ${again}`);
      const refused = refuseCode(challengeId, code, again);
      if (refused) return refused;
      markChallengeVerified(challengeId);
      markEmailVerified(challenge.userId);
      recordSuccessfulLogin(challenge.userId); // ends a lock
      setOwnPassword(challenge.userId, newPassword);
      endOtherSessions(challenge.userId, null);
      return new Response(null, { status: 204, headers: { 'X-Request-Id': nextRequestId(), ...NO_STORE } });
    }),
  ),
];
