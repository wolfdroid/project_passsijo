// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError, ERROR_CODES } from '../services/appError.js';
import { createAuthApi } from '../services/authApi.js';
import { describeAuthError } from '../services/authErrors.js';
import { createHttpClient } from '../services/httpClient.js';
import { setupMockServer } from '../test/mockServer.js';
import * as auth from './auth/index.js';
import { MOCK_ONLY_SIGN_IN_PHRASE, MOCK_ONLY_VERIFICATION_CODE } from './auth/credentials.js';
import { setScenario } from './scenarios.js';

// The two sign-in steps, through MSW and the real HTTP client of Batch 4 and the auth service of Batch 8a.
setupMockServer();
const client = createHttpClient({ baseUrl: '/api/v1' });
const api = createAuthApi(client);

const START = '2026-12-14T08:00:00Z';
beforeEach(() => auth.resetAuthMock({ now: START }));

const settle = (promise) => promise.then((result) => result, (error) => error);
const post = (path, body) => settle(client.post(path, body));
const login = (username, password = MOCK_ONLY_SIGN_IN_PHRASE, extra = {}) => post('/auth/login', { username, password, clientType: 'WEB', ...extra });
const verify = (challengeId, code = MOCK_ONLY_VERIFICATION_CODE) => post('/auth/login/verify', { challengeId, code });
const raw = (path, body, headers = { 'Content-Type': 'application/json' }) => fetch(`/api/v1${path}`, { method: 'POST', headers, body });

const RAKA = 1;
const PENGGUNA_BARU = 2;
const SINTA = 3;

/** Sign in as a user who needs a code, and give back the challenge of the 202 answer. */
async function challengeOf(username) {
  const answer = await login(username);
  expect(answer.status, `login of ${username}`).toBe(202);
  return answer.data;
}

describe('POST /auth/login: 200 for a customer on a trusted device', () => {
  it('answers a TokenResponse of the contract, and nothing else', async () => {
    const answer = await login('raka_demo');
    expect(answer.status).toBe(200);
    expect(Object.keys(answer.data).sort()).toEqual(['accessToken', 'accessTokenExpiresAt', 'refreshTokenExpiresAt', 'tokenType', 'user']);
    expect(answer.data).toMatchObject({
      tokenType: 'Bearer',
      accessTokenExpiresAt: '2026-12-14T08:15:00Z',
      refreshTokenExpiresAt: '2026-12-21T08:00:00Z',
      user: { userId: RAKA, username: 'raka_demo', role: 'CUSTOMER', status: 'ACTIVE', email: 'raka.demo@example.test', emailVerified: true },
    });
    expect(Object.keys(answer.data.user).sort()).toEqual(['email', 'emailVerified', 'role', 'status', 'userId', 'username']);
    expect(answer.requestId).toMatch(/^mock-req-/);
  });

  it('never puts the refresh token in the body or a cookie in the headers (a browser keeps it in a cookie)', async () => {
    const response = await raw('/auth/login', JSON.stringify({ username: 'raka_demo', password: MOCK_ONLY_SIGN_IN_PHRASE }));
    const text = await response.text();
    expect(response.status).toBe(200);
    expect(text).not.toMatch(/"refreshToken"|mock-refresh/);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(document.cookie).toBe('');
  });

  it('starts a session, an access token, and puts a refresh token into the in-memory cookie jar', async () => {
    const answer = await login('raka_demo');
    expect(auth.listSessions()).toHaveLength(1);
    expect(auth.getSession(1)).toMatchObject({ userId: RAKA, status: 'ACTIVE', mfaVerified: false });
    expect(auth.lookupAccessToken(answer.data.accessToken)).toMatchObject({ status: 'VALID', record: { sessionId: 1 } });
    const cookie = auth.readRefreshCookie();
    expect(cookie).toMatch(/^mock-refresh\./);
    expect(auth.lookupRefreshToken(cookie)).toMatchObject({ status: 'ACTIVE', sessionId: 1 });
  });

  it('the name is trimmed and read in lower case, and clientType defaults to WEB', async () => {
    expect((await post('/auth/login', { username: '  RAKA_Demo ', password: MOCK_ONLY_SIGN_IN_PHRASE })).status).toBe(200);
  });

  it('a second sign-in is a new session; the cookie holds the newest token; the first session is not ended', async () => {
    await login('raka_demo');
    const first = auth.readRefreshCookie();
    await login('raka_demo');
    expect(auth.listSessions()).toHaveLength(2);
    expect(auth.readRefreshCookie()).not.toBe(first);
    expect(auth.getSession(1).status).toBe('ACTIVE');
  });

  it('is understood by the auth service and its normalizer (Batch 8a)', async () => {
    const result = await api.login({ username: 'raka_demo', password: MOCK_ONLY_SIGN_IN_PHRASE });
    expect(result.kind).toBe('signedIn');
    expect(result.session).toMatchObject({ accessTokenExpiresAt: '2026-12-14T08:15:00Z', sessionExpiresAt: '2026-12-21T08:00:00Z', user: { username: 'raka_demo', staffRoles: null } });
  });

  it('a failed sign-in earlier is forgotten by a right password', async () => {
    await login('raka_demo', 'wrong');
    await login('raka_demo', 'wrong');
    expect(auth.failedLoginCount(RAKA)).toBe(2);
    await login('raka_demo');
    expect(auth.failedLoginCount(RAKA)).toBe(0);
  });
});

describe('POST /auth/login: 202 when a code is needed', () => {
  it('a customer on a new device: CodeRequired of the contract, with the address masked', async () => {
    const answer = await login('pengguna_baru');
    expect(answer.status).toBe(202);
    expect(Object.keys(answer.data).sort()).toEqual(['attemptsLeft', 'challengeId', 'expiresAt', 'method', 'purpose', 'sentTo', 'status']);
    expect(answer.data).toMatchObject({ status: 'CODE_REQUIRED', purpose: 'NEW_DEVICE_SIGN_IN', method: 'EMAIL', attemptsLeft: 5, expiresAt: '2026-12-14T08:10:00Z' });
    expect(answer.data.challengeId).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(answer.data.sentTo).toBe(auth.maskEmail('pengguna.baru@example.test'));
    expect(answer.data.sentTo).toBe('p***@e***.test');
    expect(JSON.stringify(answer.data)).not.toContain('pengguna.baru@example.test');
  });

  it('starts no session and sets no cookie, only a pending challenge', async () => {
    const { challengeId } = (await login('pengguna_baru')).data;
    expect(auth.listSessions()).toEqual([]);
    expect(auth.readRefreshCookie()).toBeNull();
    expect(auth.getChallenge(challengeId)).toMatchObject({ status: 'PENDING', userId: PENGGUNA_BARU, purpose: 'NEW_DEVICE_SIGN_IN' });
  });

  it('every staff member: STAFF_SIGN_IN, even on a trusted device', async () => {
    expect((await login('sinta_ops')).data).toMatchObject({ purpose: 'STAFF_SIGN_IN', status: 'CODE_REQUIRED' });
    auth.trustDevice(SINTA);
    expect((await login('sinta_ops')).status).toBe(202);
    expect((await login('staf_kedaluwarsa')).data.purpose).toBe('STAFF_SIGN_IN');
  });

  it('the answer is not cached, and carries no cookie', async () => {
    const response = await raw('/auth/login', JSON.stringify({ username: 'sinta_ops', password: MOCK_ONLY_SIGN_IN_PHRASE }));
    expect(response.status).toBe(202);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('a new code replaces the older one of the same user', async () => {
    const first = (await challengeOf('pengguna_baru')).challengeId;
    const second = (await challengeOf('pengguna_baru')).challengeId;
    expect(second).not.toBe(first);
    expect(auth.getChallenge(first).status).toBe('CANCELED');
    expect(auth.getChallenge(second).status).toBe('PENDING');
  });

  it('is understood by the auth service and its normalizer (Batch 8a)', async () => {
    const result = await api.login({ username: 'sinta_ops', password: MOCK_ONLY_SIGN_IN_PHRASE });
    expect(result.kind).toBe('verificationRequired');
    expect(result.challenge).toMatchObject({ purpose: 'STAFF_SIGN_IN', method: 'EMAIL', attemptsLeft: 5, expiresAt: '2026-12-14T08:10:00Z' });
  });
});

describe('POST /auth/login: errors', () => {
  it.each([
    ['a wrong password', 'raka_demo', 'not-the-phrase'],
    ['an unknown account', 'nobody_here', MOCK_ONLY_SIGN_IN_PHRASE],
    ['a suspended account', 'akun_tersuspensi', MOCK_ONLY_SIGN_IN_PHRASE],
    ['an internal (SYSTEM) account', 'sistem_internal', MOCK_ONLY_SIGN_IN_PHRASE],
  ])('%s: 401 INVALID_CREDENTIALS', async (_label, username, password) => {
    const failure = await login(username, password);
    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    expect(describeAuthError(failure).message).toBe('Nama pengguna atau sandi tidak cocok');
  });

  it('all of them look alike: nobody can tell which account exists, is suspended or is internal', async () => {
    const answers = [
      await login('raka_demo', 'wrong'),
      await login('nobody_here'),
      await login('akun_tersuspensi'),
      await login('sistem_internal'),
    ];
    const shape = (e) => JSON.stringify({ status: e.status, code: e.code, message: e.message, details: e.details });
    expect(new Set(answers.map(shape)).size).toBe(1);
  });

  it('the right phrase for an account that may not sign in is refused, and the failure is not counted', async () => {
    await login('akun_tersuspensi');
    await login('sistem_internal');
    await login('nobody_here');
    expect(auth.failedLoginCount(7)).toBe(0);
    expect(auth.failedLoginCount(8)).toBe(0);
  });

  it('the fifth wrong password locks the account; then even the right password gets the same 401', async () => {
    for (let i = 0; i < 5; i += 1) await login('raka_demo', `wrong-${i}`);
    expect(auth.isAccountLocked(RAKA)).toBe(true);
    const locked = await login('raka_demo');
    expect(locked).toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    expect(auth.listSessions()).toEqual([]);
  });

  it('the lock ends by itself, tested with the mock clock', async () => {
    for (let i = 0; i < 5; i += 1) await login('raka_demo', 'wrong');
    auth.authClock.advance(15 * 60 * 1000 - 1);
    expect((await login('raka_demo')).code).toBe('INVALID_CREDENTIALS');
    auth.authClock.advance(1);
    expect((await login('raka_demo')).status).toBe(200);
  });

  it('while locked, more wrong passwords do not extend the lock', async () => {
    for (let i = 0; i < 5; i += 1) await login('raka_demo', 'wrong');
    auth.authClock.advance(10 * 60 * 1000);
    await login('raka_demo', 'wrong');
    auth.authClock.advance(5 * 60 * 1000);
    expect((await login('raka_demo')).status).toBe(200);
  });

  it('one account locked does not lock another', async () => {
    for (let i = 0; i < 5; i += 1) await login('raka_demo', 'wrong');
    expect((await login('pengguna_baru')).status).toBe(202);
  });

  it('a removed device: 403 DEVICE_REVOKED (after the password is right)', async () => {
    expect(await login('perangkat_dihapus')).toMatchObject({ status: 403, code: 'DEVICE_REVOKED' });
    expect((await login('perangkat_dihapus', 'wrong')).status).toBe(401); // the password is checked first
    expect(auth.listSessions()).toEqual([]);
  });

  it('no e-mail address for the code: 403 VERIFICATION_UNAVAILABLE, and no code is created', async () => {
    const failure = await login('tanpa_email');
    expect(failure).toMatchObject({ status: 403, code: 'VERIFICATION_UNAVAILABLE' });
    expect(describeAuthError(failure).kind).toBe('verificationUnavailable');
    expect(auth.codesIssuedInWindow(6)).toBe(0);
  });

  it('the sixth code within 15 minutes: 429 TOO_MANY_CODES, without a Retry-After header (the backend sets none)', async () => {
    for (let i = 0; i < 5; i += 1) expect((await login('pengguna_baru')).status).toBe(202);
    const response = await raw('/auth/login', JSON.stringify({ username: 'pengguna_baru', password: MOCK_ONLY_SIGN_IN_PHRASE }));
    expect(response.status).toBe(429);
    expect((await response.json()).error.code).toBe('TOO_MANY_CODES');
    expect(response.headers.get('retry-after')).toBeNull();
    expect(describeAuthError(await login('pengguna_baru')).kind).toBe('tooManyCodes');
  });

  it('the window moves on with the clock, so codes may be sent again', async () => {
    for (let i = 0; i < 5; i += 1) await login('pengguna_baru');
    auth.authClock.advance(15 * 60 * 1000);
    expect((await login('pengguna_baru')).status).toBe(202);
  });

  it('a code that could not be sent: 503 CODE_NOT_SENT, and that challenge can never be used', async () => {
    auth.setCodeDeliveryFailing(true);
    const failure = await login('pengguna_baru');
    expect(failure).toMatchObject({ status: 503, code: 'CODE_NOT_SENT' });
    expect(describeAuthError(failure)).toMatchObject({ kind: 'codeNotSent', restartLogin: true });
    expect(auth.getChallenge('mock-challenge-000001'.padEnd(43, 'x')).status).toBe('CANCELED');
    auth.setCodeDeliveryFailing(false);
    expect((await login('pengguna_baru')).status).toBe(202);
  });
});

describe('POST /auth/login: the request is checked like the backend does', () => {
  const issues = (failure) => failure.details.fieldErrors.map((item) => `${item.field}:${item.issue}`);

  it('missing fields: 400 VALIDATION_FAILED, field by field', async () => {
    const failure = await post('/auth/login', {});
    expect(failure).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
    expect(issues(failure).sort()).toEqual(['password:INVALID_TYPE', 'username:INVALID_TYPE']);
  });

  it.each([
    ['an e-mail address is not a username', { username: 'raka.demo@example.test', password: 'x' }, ['username:INVALID_FORMAT']],
    ['a username that is too short', { username: 'ab', password: 'x' }, ['username:INVALID_FORMAT']],
    ['an empty password', { username: 'raka_demo', password: '' }, ['password:TOO_SMALL']],
    ['a password that is too long', { username: 'raka_demo', password: 'x'.repeat(201) }, ['password:TOO_BIG']],
    ['a name that is not text', { username: 42, password: 'x' }, ['username:INVALID_TYPE']],
    ['an unknown field (a client can never choose its own role)', { username: 'raka_demo', password: 'x', role: 'STAFF' }, ['null:UNKNOWN_FIELD:role']],
    ['a clientType that does not exist', { username: 'raka_demo', password: 'x', clientType: 'TV' }, ['clientType:INVALID_VALUE']],
    ['a device key from a browser', { username: 'raka_demo', password: 'x', clientType: 'WEB', deviceKey: 'A'.repeat(43) }, ['deviceKey:CUSTOM']],
    ['a mobile client without a device key', { username: 'raka_demo', password: 'x', clientType: 'MOBILE' }, ['deviceKey:CUSTOM']],
    ['a mobile client (the mock answers browsers only)', { username: 'raka_demo', password: 'x', clientType: 'MOBILE', deviceKey: 'A'.repeat(43) }, ['clientType:UNSUPPORTED_BY_MOCK']],
  ])('%s', async (_label, body, expected) => {
    const failure = await post('/auth/login', body);
    expect(failure).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
    expect(issues(failure)).toEqual(expected);
  });

  it('a body that is not an object, not JSON, or not declared as JSON', async () => {
    expect((await post('/auth/login', [1, 2])).code).toBe('VALIDATION_FAILED');
    const broken = await raw('/auth/login', '{"username": ');
    expect(broken.status).toBe(400);
    expect((await broken.json()).error.code).toBe('MALFORMED_JSON');
    const wrongType = await raw('/auth/login', 'username=raka_demo', { 'Content-Type': 'text/plain' });
    expect(wrongType.status).toBe(415);
    expect((await wrongType.json()).error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('an invalid request never counts as a failed sign-in and never touches state', async () => {
    await post('/auth/login', { username: 'raka_demo', password: '' });
    expect(auth.failedLoginCount(RAKA)).toBe(0);
    expect(auth.listSessions()).toEqual([]);
  });

  it('the error envelope is the contract\'s, with a request id', async () => {
    const response = await raw('/auth/login', JSON.stringify({}));
    const body = await response.json();
    expect(body.error).toMatchObject({ code: 'VALIDATION_FAILED', requestId: response.headers.get('x-request-id') });
    expect(Array.isArray(body.error.details)).toBe(true);
  });
});

describe('POST /auth/login/verify: the right code', () => {
  it('a new device: 200, the session starts, the device becomes trusted, the e-mail is confirmed', async () => {
    const { challengeId } = await challengeOf('pengguna_baru');
    const answer = await verify(challengeId);
    expect(answer.status).toBe(200);
    expect(Object.keys(answer.data).sort()).toEqual(['accessToken', 'accessTokenExpiresAt', 'refreshTokenExpiresAt', 'tokenType', 'user']);
    expect(answer.data.user).toMatchObject({ userId: PENGGUNA_BARU, username: 'pengguna_baru', role: 'CUSTOMER', emailVerified: true });
    expect(auth.getChallenge(challengeId).status).toBe('VERIFIED');
    expect(auth.getDeviceStatus(PENGGUNA_BARU)).toBe('TRUSTED');
    expect(auth.getSession(1)).toMatchObject({ userId: PENGGUNA_BARU, status: 'ACTIVE', mfaVerified: true });
    expect(auth.lookupRefreshToken(auth.readRefreshCookie())).toMatchObject({ status: 'ACTIVE', sessionId: 1 });
    expect(auth.lookupAccessToken(answer.data.accessToken).status).toBe('VALID');
  });

  it('the answer holds no refresh token, no Set-Cookie and is not cached', async () => {
    const { challengeId } = await challengeOf('pengguna_baru');
    const response = await raw('/auth/login/verify', JSON.stringify({ challengeId, code: MOCK_ONLY_VERIFICATION_CODE }));
    expect(response.status).toBe(200);
    expect(await response.text()).not.toMatch(/"refreshToken"|mock-refresh/);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('from then on the same device signs in without a code', async () => {
    await verify((await challengeOf('pengguna_baru')).challengeId);
    expect((await login('pengguna_baru')).status).toBe(200);
  });

  it('staff: 200 with a User (the staff roles come with GET /me, not here), and the next sign-in asks for a code again', async () => {
    const answer = await verify((await challengeOf('sinta_ops')).challengeId);
    expect(answer.status).toBe(200);
    expect(answer.data.user).toMatchObject({ userId: SINTA, role: 'STAFF' });
    expect(answer.data.user).not.toHaveProperty('staffRoles');
    expect(auth.getSession(1).mfaVerified).toBe(true);
    expect((await login('sinta_ops')).status).toBe(202);
  });

  it('is understood by the auth service and its normalizer (Batch 8a)', async () => {
    const { challengeId } = await challengeOf('sinta_ops');
    const session = await api.verifyCode({ challengeId, code: MOCK_ONLY_VERIFICATION_CODE });
    expect(session).toMatchObject({ user: { username: 'sinta_ops', role: 'STAFF', staffRoles: null }, accessTokenExpiresAt: '2026-12-14T08:15:00Z' });
  });

  it('works up to the last second of the code, by the mock clock', async () => {
    const { challengeId } = await challengeOf('pengguna_baru');
    auth.authClock.advance(600_000 - 1);
    expect((await verify(challengeId)).status).toBe(200);
  });

  it('after a few wrong codes the right one still works', async () => {
    const { challengeId } = await challengeOf('pengguna_baru');
    await verify(challengeId, '000000');
    await verify(challengeId, '000001');
    expect((await verify(challengeId)).status).toBe(200);
  });
});

describe('POST /auth/login/verify: a wrong code', () => {
  it('401 CODE_INVALID with attemptsLeft, counting down', async () => {
    const { challengeId } = await challengeOf('pengguna_baru');
    const left = [];
    for (let i = 0; i < 4; i += 1) {
      const failure = await verify(challengeId, '000000');
      expect(failure).toMatchObject({ status: 401, code: 'CODE_INVALID' });
      left.push(failure.details.values.attemptsLeft);
    }
    expect(left).toEqual([4, 3, 2, 1]);
  });

  it('the auth service reads the attempts that are left', async () => {
    const { challengeId } = await challengeOf('pengguna_baru');
    const failure = await verify(challengeId, '123456');
    expect(describeAuthError(failure)).toMatchObject({ kind: 'codeInvalid', attemptsLeft: 4, restartLogin: false });
  });

  it('the last attempt: 401 TOO_MANY_ATTEMPTS, and the challenge is over (even the right code is refused)', async () => {
    const { challengeId } = await challengeOf('pengguna_baru');
    for (let i = 0; i < 4; i += 1) await verify(challengeId, '000000');
    const last = await verify(challengeId, '000000');
    expect(last).toMatchObject({ status: 401, code: 'TOO_MANY_ATTEMPTS' });
    expect(describeAuthError(last)).toMatchObject({ kind: 'tooManyAttempts', restartLogin: true });
    expect(await verify(challengeId)).toMatchObject({ status: 401, code: 'CODE_CHALLENGE_ENDED' });
    expect(auth.listSessions()).toEqual([]);
    expect(auth.getDeviceStatus(PENGGUNA_BARU)).toBe('NEW');
  });

  it('a wrong code starts no session and sets no cookie', async () => {
    const { challengeId } = await challengeOf('pengguna_baru');
    await verify(challengeId, '000000');
    expect(auth.listSessions()).toEqual([]);
    expect(auth.readRefreshCookie()).toBeNull();
  });

  it('wrong codes of one challenge do not use up the attempts of another user\'s challenge', async () => {
    const mine = (await challengeOf('pengguna_baru')).challengeId;
    const staff = (await challengeOf('sinta_ops')).challengeId;
    for (let i = 0; i < 3; i += 1) await verify(mine, '000000');
    expect(auth.getChallenge(staff).attemptsLeft).toBe(5);
  });
});

describe('POST /auth/login/verify: a challenge that can not be used', () => {
  it('an expired code: 401 CODE_EXPIRED, and after that it is simply over', async () => {
    const { challengeId } = await challengeOf('pengguna_baru');
    auth.authClock.advance(600_000);
    const expired = await verify(challengeId);
    expect(expired).toMatchObject({ status: 401, code: 'CODE_EXPIRED' });
    expect(describeAuthError(expired).restartLogin).toBe(true);
    expect(await verify(challengeId)).toMatchObject({ status: 401, code: 'CODE_CHALLENGE_ENDED' });
    expect(auth.listSessions()).toEqual([]);
  });

  it('an unknown challenge: 401 CODE_CHALLENGE_INVALID', async () => {
    const failure = await verify('Q'.repeat(43));
    expect(failure).toMatchObject({ status: 401, code: 'CODE_CHALLENGE_INVALID' });
    expect(describeAuthError(failure)).toMatchObject({ kind: 'challengeEnded', restartLogin: true });
  });

  it('a challenge of another device is treated as unknown, and its attempts are not used', async () => {
    const { challengeId } = await challengeOf('pengguna_baru');
    auth.setBrowserDevice('another-browser');
    expect(await verify(challengeId)).toMatchObject({ status: 401, code: 'CODE_CHALLENGE_INVALID' });
    expect(await verify(challengeId, '000000')).toMatchObject({ code: 'CODE_CHALLENGE_INVALID' });
    expect(auth.getChallenge(challengeId).attemptsLeft).toBe(5);
    auth.setBrowserDevice('mock-browser-1');
    expect((await verify(challengeId)).status).toBe(200);
  });

  it('a challenge that was used can not be used again: 401 CODE_CHALLENGE_ENDED', async () => {
    const { challengeId } = await challengeOf('pengguna_baru');
    expect((await verify(challengeId)).status).toBe(200);
    expect(await verify(challengeId)).toMatchObject({ status: 401, code: 'CODE_CHALLENGE_ENDED' });
    expect(auth.listSessions()).toHaveLength(1); // no second session
  });

  it('an older challenge can not be used once a new one was issued: 401 CODE_CHALLENGE_ENDED', async () => {
    const old = (await challengeOf('pengguna_baru')).challengeId;
    const fresh = (await challengeOf('pengguna_baru')).challengeId;
    expect(await verify(old)).toMatchObject({ status: 401, code: 'CODE_CHALLENGE_ENDED' });
    expect((await verify(fresh)).status).toBe(200);
  });

  it('a device removed in the meantime: 403 DEVICE_REVOKED, and the challenge ends', async () => {
    const { challengeId } = await challengeOf('pengguna_baru');
    auth.revokeDevice(PENGGUNA_BARU);
    expect(await verify(challengeId)).toMatchObject({ status: 403, code: 'DEVICE_REVOKED' });
    expect(await verify(challengeId)).toMatchObject({ status: 401, code: 'CODE_CHALLENGE_ENDED' });
    expect(auth.listSessions()).toEqual([]);
  });
});

describe('POST /auth/login/verify: the request is checked', () => {
  const issues = (failure) => failure.details.fieldErrors.map((item) => `${item.field}:${item.issue}`);
  const ID = 'A'.repeat(43);

  it.each([
    ['nothing', {}, ['challengeId:INVALID_TYPE', 'code:INVALID_TYPE']],
    ['a challenge id of the wrong shape', { challengeId: 'short', code: '123456' }, ['challengeId:TOO_SMALL']],
    ['a code with five digits', { challengeId: ID, code: '12345' }, ['code:TOO_SMALL']],
    ['a code with seven digits', { challengeId: ID, code: '1234567' }, ['code:TOO_BIG']],
    ['a code with letters', { challengeId: ID, code: '12a456' }, ['code:INVALID_FORMAT']],
    ['a code that is a number', { challengeId: ID, code: 123456 }, ['code:INVALID_TYPE']],
    ['an unknown field', { challengeId: ID, code: '123456', extra: 1 }, ['null:UNKNOWN_FIELD:extra']],
  ])('%s: 400 VALIDATION_FAILED', async (_label, body, expected) => {
    const failure = await post('/auth/login/verify', body);
    expect(failure).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
    expect(issues(failure)).toEqual(expected);
  });

  it('an invalid request uses up no attempt', async () => {
    const { challengeId } = await challengeOf('pengguna_baru');
    await post('/auth/login/verify', { challengeId, code: '12' });
    expect(auth.getChallenge(challengeId).attemptsLeft).toBe(5);
  });
});

describe('nothing secret is returned or logged', () => {
  it('no answer ever repeats the password phrase or the code', async () => {
    const texts = [];
    for (const [path, body] of [
      ['/auth/login', { username: 'raka_demo', password: MOCK_ONLY_SIGN_IN_PHRASE }],
      ['/auth/login', { username: 'raka_demo', password: 'a-wrong-password-to-search-for' }],
      ['/auth/login', { username: 'pengguna_baru', password: MOCK_ONLY_SIGN_IN_PHRASE }],
      ['/auth/login', { username: 'nobody', password: 'unknown-user-password-to-search-for' }],
      ['/auth/login/verify', { challengeId: 'Z'.repeat(43), code: '135790' }],
    ]) {
      texts.push(await (await raw(path, JSON.stringify(body))).text());
    }
    const { challengeId } = (await login('sinta_ops')).data;
    texts.push(await (await raw('/auth/login/verify', JSON.stringify({ challengeId, code: '111111' }))).text());
    texts.push(await (await raw('/auth/login/verify', JSON.stringify({ challengeId, code: MOCK_ONLY_VERIFICATION_CODE }))).text());
    const all = texts.join('\n');
    for (const secret of [MOCK_ONLY_SIGN_IN_PHRASE, MOCK_ONLY_VERIFICATION_CODE, 'a-wrong-password-to-search-for', 'unknown-user-password-to-search-for', '135790', '111111']) {
      expect(all).not.toContain(secret);
    }
  });

  it('nothing is logged to the console, and nothing is written to browser storage', async () => {
    const spies = ['log', 'info', 'warn', 'error', 'debug'].map((name) => vi.spyOn(console, name).mockImplementation(() => {}));
    await login('raka_demo', 'wrong');
    const { challengeId } = await challengeOf('pengguna_baru');
    await verify(challengeId, '000000');
    await verify(challengeId);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});

describe('scenarios and boundaries', () => {
  it('the error scenario applies to the sign-in steps, scoped to the "auth" domain', async () => {
    setScenario({ name: 'error', status: 503, domains: ['auth'] });
    const failure = await login('raka_demo');
    expect(failure).toMatchObject({ status: 503, code: 'DATABASE_BUSY', retryAfterSeconds: 2 });
    expect(describeAuthError(failure)).toMatchObject({ kind: 'unavailable', retryAfterSeconds: 2 });
    expect((await verify('Z'.repeat(43))).status).toBe(503);
    expect((await client.get('/accounts')).status).toBe(200); // other domains are not touched
    expect(auth.listSessions()).toEqual([]);
  });

  it('a 429 scenario carries Retry-After, and a 403 scenario is available', async () => {
    setScenario({ name: 'error', status: 429, domains: ['auth'] });
    expect(await login('raka_demo')).toMatchObject({ status: 429, retryAfterSeconds: 30 });
    setScenario({ name: 'error', status: 403, domains: ['auth'] });
    expect(await login('raka_demo')).toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });

  it('a failed network is the client\'s NETWORK_ERROR, not an invented answer', async () => {
    const { server } = await import('./server.js');
    const { http, HttpResponse } = await import('msw');
    server.use(http.post('*/api/v1/auth/login', () => HttpResponse.error()));
    const failure = await login('raka_demo');
    expect(failure.code).toBe(ERROR_CODES.NETWORK_ERROR);
  });

  it('GET /me needs a Bearer token since Batch 8b-4 (its tests are in authMe.test.js)', async () => {
    expect(await settle(client.get('/me'))).toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
  });

  it('a business POST other than placing, cancelling an order or starting a new run is not mocked', async () => {
    expect((await post('/orders/8/replace', {})).code).toBe(ERROR_CODES.NETWORK_ERROR);
  });
});
