/**
 * Sign-in flows. Matches acceptance cases AUTH-01 (bad tokens), AUTH-02 (logout / revoked
 * session) and AUTH-04 (refresh reuse), plus registration, account lock-out and changing the password.
 */
import request from 'supertest';
import { serviceUnavailable } from '../../src/shared/errors.js';
import { buildTestApp, DEMO_PASSWORD } from '../helpers/buildTestApp.js';
import { signIn, startSignIn, testDeviceKey } from '../helpers/signIn.js';

/** A full sign-in (with the e-mailed code when the device is new). Browser by default. */
const login = (app, username = 'budi', { clientType = 'WEB' } = {}) => signIn(app, { username, password: DEMO_PASSWORD, clientType });

/** Only step 1 (POST /auth/login), for answers that never reach the code step. */
const loginStep = (app, username = 'budi') => startSignIn(app, { username, password: DEMO_PASSWORD, clientType: 'WEB' });

/** The "name=value" part of the Set-Cookie header with this name. */
const cookieNamed = (res, name) => (res.headers['set-cookie'] ?? []).find((c) => c.startsWith(`${name}=`));

const bearer = (token) => ({ Authorization: `Bearer ${token}` });

describe('register', () => {
  test('creates a CUSTOMER and never returns the password hash', async () => {
    const { app, store } = await buildTestApp();
    const res = await request(app).post('/api/v1/auth/register').send({ username: 'New.User', password: 'a-long-enough-passphrase', email: 'NEW@example.com' }).expect(201);
    expect(res.body).toEqual({ userId: expect.any(Number), username: 'new.user', role: 'CUSTOMER', status: 'ACTIVE', email: 'new@example.com', emailVerified: false });
    expect(JSON.stringify(res.body)).not.toMatch(/\$2b\$/);
    expect(store.data.users.find((u) => u.username === 'new.user').passwordHash).toMatch(/^\$2b\$/);
  });

  test('rejects a short password and a taken username', async () => {
    const { app } = await buildTestApp();
    const short = await request(app).post('/api/v1/auth/register').send({ username: 'someone', password: 'short', email: 'someone@example.com' }).expect(400);
    expect(short.body.error.details[0]).toMatchObject({ field: 'password', issue: 'TOO_SHORT' });
    const taken = await request(app).post('/api/v1/auth/register').send({ username: 'budi', password: 'a-long-enough-passphrase', email: 'budi.two@example.com' }).expect(409);
    expect(taken.body.error.code).toBe('USERNAME_TAKEN');
  });

  test('needs an e-mail address, because sign-in codes are sent there', async () => {
    const { app } = await buildTestApp();
    const res = await request(app).post('/api/v1/auth/register').send({ username: 'someone', password: 'a-long-enough-passphrase' }).expect(400);
    expect(res.body.error.details[0]).toMatchObject({ field: 'email' });
  });
});

describe('login', () => {
  test('MOBILE gets the refresh token in the body', async () => {
    const { app } = await buildTestApp();
    const res = await login(app, 'budi', { clientType: 'MOBILE' });
    expect(res.body).toMatchObject({ tokenType: 'Bearer', accessToken: expect.any(String), refreshToken: expect.any(String), user: { username: 'budi', role: 'CUSTOMER' } });
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  test('WEB gets an HttpOnly, SameSite=Strict cookie and no token in the body', async () => {
    const { app } = await buildTestApp();
    const res = await login(app);
    expect(res.body.refreshToken).toBeUndefined();
    const cookie = cookieNamed(res, 'bions_refresh');
    expect(cookie).toMatch(/^bions_refresh=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
  });

  test('every failure gives the same answer', async () => {
    const { app, store } = await buildTestApp();
    store.data.users.find((u) => u.username === 'sari').status = 'SUSPENDED';
    const cases = [
      { username: 'budi', password: 'a-wrong-password-here' },
      { username: 'nobody', password: DEMO_PASSWORD },
      { username: 'sari', password: DEMO_PASSWORD },
      { username: 'system', password: DEMO_PASSWORD },
    ];
    for (const body of cases) {
      const res = await request(app).post('/api/v1/auth/login').send(body).expect(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    }
  });

  test('locks the account after too many wrong passwords, then unlocks after the lock time', async () => {
    const { app, clock, store } = await buildTestApp(); // LOGIN_MAX_FAILED_ATTEMPTS=3, LOGIN_LOCK_SECONDS=600
    for (let i = 0; i < 3; i += 1) {
      await request(app).post('/api/v1/auth/login').send({ username: 'budi', password: 'a-wrong-password-here' }).expect(401);
    }
    // Only the failure that locks the account is audited, without the password.
    expect(store.data.auditEvents).toEqual([expect.objectContaining({ action: 'ACCOUNT_LOCKED', resourceType: 'app_user', resourceKey: 1, actorUserId: null })]);
    expect(JSON.stringify(store.data.auditEvents)).not.toContain('a-wrong-password-here');
    // Locked: even the right password is refused.
    await loginStep(app).expect(401);
    clock.advance(601 * 1000);
    await login(app);
  });
});

describe('protected routes (AUTH-01)', () => {
  test('missing, malformed or expired tokens are refused', async () => {
    const { app, clock } = await buildTestApp();
    expect((await request(app).get('/api/v1/me').expect(401)).body.error.code).toBe('AUTH_REQUIRED');
    expect((await request(app).get('/api/v1/me').set(bearer('not-a-jwt')).expect(401)).body.error.code).toBe('TOKEN_INVALID');

    const { body } = await login(app);
    await request(app).get('/api/v1/me').set(bearer(body.accessToken)).expect(200);
    clock.advance(16 * 60 * 1000); // access tokens live 15 minutes
    expect((await request(app).get('/api/v1/me').set(bearer(body.accessToken)).expect(401)).body.error.code).toBe('TOKEN_EXPIRED');
  });

  test('GET /me returns the profile with active staff roles', async () => {
    const { app } = await buildTestApp();
    const { body } = await login(app, 'admin');
    const me = await request(app).get('/api/v1/me').set(bearer(body.accessToken)).expect(200);
    expect(me.body).toMatchObject({ username: 'admin', role: 'STAFF', staffRoles: [{ code: 'ADMIN', expiresAt: null }] });
  });
});

describe('refresh and logout (AUTH-02, AUTH-04)', () => {
  test('refresh rotates the token; reusing the old one ends the session', async () => {
    const { app, store } = await buildTestApp();
    const first = (await login(app, 'budi', { clientType: 'MOBILE' })).body;

    const second = (await request(app).post('/api/v1/auth/refresh').send({ refreshToken: first.refreshToken }).expect(200)).body;
    expect(second.refreshToken).not.toBe(first.refreshToken);
    await request(app).get('/api/v1/me').set(bearer(second.accessToken)).expect(200);

    const reuse = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: first.refreshToken }).expect(401);
    expect(reuse.body.error.code).toBe('REFRESH_TOKEN_REUSED');

    // The whole session is now revoked: the newest tokens stop working too.
    expect((await request(app).get('/api/v1/me').set(bearer(second.accessToken)).expect(401)).body.error.code).toBe('SESSION_ENDED');
    await request(app).post('/api/v1/auth/refresh').send({ refreshToken: second.refreshToken }).expect(401);
    expect(store.data.sessions[0]).toMatchObject({ status: 'REVOKED', revokeReason: 'REFRESH_REUSE' });
    expect(store.data.refreshTokens.filter((t) => t.status === 'ACTIVE')).toHaveLength(0);
    // Security staff see it once, not again for every later try.
    expect(store.data.auditEvents.filter((e) => e.action === 'REFRESH_TOKEN_REUSED')).toEqual([
      expect.objectContaining({ actorUserId: null, resourceType: 'auth_session', resourceKey: store.data.sessions[0].sessionId, correlationId: reuse.headers['x-request-id'], metadata: { userId: 1 } }),
    ]);
  });

  test('a flood of refused tokens is stopped; asking without a token never counts', async () => {
    const { app } = await buildTestApp();
    const refresh = (body) => request(app).post('/api/v1/auth/refresh').send(body);
    const good = (await login(app, 'budi', { clientType: 'MOBILE' })).body;
    await refresh(undefined).expect(401); // the web app at every page load
    const next = (await refresh({ refreshToken: good.refreshToken }).expect(200)).body; // a good token does not count either
    for (let i = 0; i < 300; i += 1) await refresh({ refreshToken: 'x'.repeat(43) }).expect(401);
    const stopped = await refresh({ refreshToken: next.refreshToken }).expect(429);
    expect(stopped.body.error.code).toBe('TOO_MANY_REQUESTS');
    expect(Number(stopped.headers['retry-after'])).toBeGreaterThan(0);
    await refresh(undefined).expect(401);
  });

  test('the web app gets error statuses in a header, so its console stays empty; the sign-in limit still counts them', async () => {
    const { app } = await buildTestApp();
    const refresh = (body) => request(app).post('/api/v1/auth/refresh').set('X-Error-Status', 'header').send(body);
    const refused = await refresh({ refreshToken: 'x'.repeat(43) }).expect(200).expect('X-Error-Status', '401');
    expect(refused.body.error.code).toBe('REFRESH_TOKEN_INVALID');
    for (let i = 0; i < 299; i += 1) await refresh({ refreshToken: 'x'.repeat(43) });
    await refresh({ refreshToken: 'x'.repeat(43) }).expect(200).expect('X-Error-Status', '429');
    const fine = await signIn(app, { username: 'sari', password: DEMO_PASSWORD, clientType: 'WEB' });
    expect(fine.headers).not.toHaveProperty('x-error-status');
  });

  test('WEB refresh uses the cookie and checks the Origin header', async () => {
    const { app } = await buildTestApp();
    const loginRes = await login(app);
    const cookie = cookieNamed(loginRes, 'bions_refresh').split(';')[0];

    const blocked = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie).set('Origin', 'https://evil.example').expect(403);
    expect(blocked.body.error.code).toBe('ORIGIN_NOT_ALLOWED');

    const ok = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie).set('Origin', 'http://localhost:5173').expect(200);
    expect(ok.body.refreshToken).toBeUndefined();
    expect(ok.headers['set-cookie'][0]).toMatch(/^bions_refresh=/);
  });

  test('WEB refresh: a refused token removes the cookie, a temporary failure keeps it', async () => {
    const { app, db } = await buildTestApp();
    const cookie = cookieNamed(await login(app), 'bions_refresh').split(';')[0];
    const refresh = (value) => request(app).post('/api/v1/auth/refresh').set('Cookie', value).set('Origin', 'http://localhost:5173');

    const { withTransaction } = db;
    db.withTransaction = async () => { throw serviceUnavailable('SERVICE_UNAVAILABLE', 'The service is temporarily unavailable.'); };
    const failed = await refresh(cookie).expect(503);
    expect(cookieNamed(failed, 'bions_refresh')).toBeUndefined();
    db.withTransaction = withTransaction;

    await refresh(cookie).expect(200); // the same cookie still works once the service is back

    const refused = await refresh(`bions_refresh=${'x'.repeat(43)}`).expect(401);
    expect(cookieNamed(refused, 'bions_refresh')).toMatch(/^bions_refresh=;/);
  });

  test('refresh after the session lifetime -> SESSION_EXPIRED', async () => {
    const { app, clock } = await buildTestApp();
    const { body } = await login(app, 'budi', { clientType: 'MOBILE' });
    clock.advance(8 * 24 * 60 * 60 * 1000);
    const res = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: body.refreshToken }).expect(401);
    expect(res.body.error.code).toBe('SESSION_EXPIRED');
  });

  test('unknown refresh token -> REFRESH_TOKEN_INVALID', async () => {
    const { app } = await buildTestApp();
    const res = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: 'x'.repeat(43) }).expect(401);
    expect(res.body.error.code).toBe('REFRESH_TOKEN_INVALID');
  });

  test('logout ends the session at once, even though the access token has time left', async () => {
    const { app } = await buildTestApp();
    const { body } = await login(app, 'budi', { clientType: 'MOBILE' });
    const extra = await request(app).post('/api/v1/auth/logout').set(bearer(body.accessToken)).send({ everywhere: true }).expect(400);
    expect(extra.body.error.details[0]).toMatchObject({ issue: 'UNKNOWN_FIELD:everywhere' });
    await request(app).post('/api/v1/auth/logout').set(bearer(body.accessToken)).expect(204);
    expect((await request(app).get('/api/v1/me').set(bearer(body.accessToken)).expect(401)).body.error.code).toBe('SESSION_ENDED');
    await request(app).post('/api/v1/auth/refresh').send({ refreshToken: body.refreshToken }).expect(401);
  });

  test('a suspended user is signed out on the next request', async () => {
    const { app, store } = await buildTestApp();
    const { body } = await login(app);
    store.data.users.find((u) => u.username === 'budi').status = 'SUSPENDED';
    await request(app).get('/api/v1/me').set(bearer(body.accessToken)).expect(401);
  });
});

describe('change my password', () => {
  const NEW_PASSWORD = 'another-long-passphrase';
  const change = (app, token, body) => request(app).post('/api/v1/auth/password').set(bearer(token)).send(body);
  const both = (currentPassword, newPassword = NEW_PASSWORD) => ({ currentPassword, newPassword });

  test.each(['budi', 'admin'])('%s: the new password works, the old one and every other session do not', async (username) => {
    const { app, store, mailer } = await buildTestApp();
    const here = (await login(app, username, { clientType: 'MOBILE' })).body;
    const other = (await login(app, username)).body;
    const stranger = (await login(app, 'sari')).body;

    const res = await change(app, here.accessToken, both(DEMO_PASSWORD)).expect(204);
    expect(res.body).toEqual({});

    expect((await request(app).get('/api/v1/me').set(bearer(other.accessToken)).expect(401)).body.error.code).toBe('SESSION_ENDED');
    await request(app).get('/api/v1/me').set(bearer(here.accessToken)).expect(200);
    await request(app).post('/api/v1/auth/refresh').send({ refreshToken: here.refreshToken }).expect(200);
    await request(app).get('/api/v1/me').set(bearer(stranger.accessToken)).expect(200); // another user

    expect((await loginStep(app, username).expect(401)).body.error.code).toBe('INVALID_CREDENTIALS');
    await signIn(app, { username, password: NEW_PASSWORD });

    const { userId } = here.user;
    const audit = store.data.auditEvents.filter((e) => e.action === 'PASSWORD_CHANGED');
    expect(audit).toEqual([expect.objectContaining({ actorUserId: userId, resourceType: 'app_user', resourceKey: userId, correlationId: res.headers['x-request-id'], metadata: { sessionsEnded: 1 } })]);
    expect(store.data.sessions.filter((s) => s.status === 'REVOKED')).toEqual([expect.objectContaining({ userId, revokeReason: 'PASSWORD_CHANGED' })]);
    // The owner is told; neither password is in the message.
    const notices = mailer.sent.filter((m) => m.subject === '[SIMULASI] Kata sandi BIONS diganti');
    expect(notices).toEqual([expect.objectContaining({ to: `${username}@bions.test` })]);
    expect(notices[0].text).not.toMatch(new RegExp(`${NEW_PASSWORD}|${DEMO_PASSWORD}`));
  });

  test('a wrong current password is a 403 and changes nothing; the session goes on', async () => {
    const { app, store } = await buildTestApp();
    const { accessToken } = (await login(app)).body;
    const res = await change(app, accessToken, both('a-wrong-password-here')).expect(403);
    expect(res.body.error.code).toBe('CURRENT_PASSWORD_WRONG');
    expect(store.data.auditEvents.filter((e) => e.action === 'PASSWORD_CHANGED')).toEqual([]);
    await request(app).get('/api/v1/me').set(bearer(accessToken)).expect(200);
    await login(app); // the old password still works
  });

  test('the new password follows the rules of registration and differs from the current one', async () => {
    const { app } = await buildTestApp();
    const { accessToken } = (await login(app)).body;
    for (const [newPassword, issue] of [['short', 'TOO_SHORT'], ['é'.repeat(40), 'TOO_LONG'], [DEMO_PASSWORD, 'SAME_AS_CURRENT']]) {
      const res = await change(app, accessToken, both(DEMO_PASSWORD, newPassword)).expect(400);
      expect(res.body.error).toMatchObject({ code: 'VALIDATION_FAILED', details: [{ field: 'newPassword', issue }] });
    }
    await change(app, accessToken, { ...both(DEMO_PASSWORD), userId: 2 }).expect(400);
    await change(app, accessToken, { newPassword: NEW_PASSWORD }).expect(400);
  });

  test('needs a sign-in and an allowed origin', async () => {
    const { app } = await buildTestApp();
    const { accessToken } = (await login(app)).body;
    await request(app).post('/api/v1/auth/password').send(both(DEMO_PASSWORD)).expect(401);
    const res = await change(app, accessToken, both(DEMO_PASSWORD)).set('Origin', 'https://evil.example').expect(403);
    expect(res.body.error.code).toBe('ORIGIN_NOT_ALLOWED');
  });

  test('too many wrong tries are a 429, for this user only', async () => {
    const { app } = await buildTestApp({ configOverrides: { LOGIN_RATE_LIMIT_PER_15_MIN: '2' } });
    const budi = (await login(app)).body.accessToken;
    const sari = (await login(app, 'sari')).body.accessToken;
    await change(app, budi, both('a-wrong-password-here')).expect(403);
    await change(app, budi, both('a-wrong-password-here')).expect(403);
    const res = await change(app, budi, both(DEMO_PASSWORD)).expect(429);
    expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    await change(app, sari, both(DEMO_PASSWORD)).expect(204);
  });

  test('a sign-in code that was waiting no longer lets anybody in with the old password', async () => {
    const { app, mailer } = await buildTestApp();
    const { accessToken } = (await login(app)).body;
    const deviceKey = testDeviceKey('a stolen password on another phone');
    const waiting = await startSignIn(app, { username: 'budi', password: DEMO_PASSWORD, deviceKey }).expect(202);
    const code = mailer.codeFor('budi');
    await change(app, accessToken, both(DEMO_PASSWORD)).expect(204);
    const res = await request(app).post('/api/v1/auth/login/verify').send({ challengeId: waiting.body.challengeId, code, deviceKey }).expect(401);
    expect(res.body.error.code).toBe('CODE_CHALLENGE_ENDED');
  });

  test('a sign-in that checked the old password just before the change is refused', async () => {
    const { app, services, store } = await buildTestApp();
    await login(app); // the browser is trusted now: no code needed
    const { verify } = services.passwords;
    services.passwords.verify = async (...args) => {
      const matches = await verify(...args);
      store.data.users.find((u) => u.username === 'budi').passwordHash = 'changed meanwhile';
      return matches;
    };
    expect((await loginStep(app).expect(401)).body.error.code).toBe('INVALID_CREDENTIALS');
    expect(store.data.sessions).toHaveLength(1);
  });
});

describe('forgotten password', () => {
  const NEW_PASSWORD = 'another-long-passphrase';
  const forgot = (app, email = 'budi@bions.test') => request(app).post('/api/v1/auth/password/forgot').send({ email });
  const reset = (app, body) => request(app).post('/api/v1/auth/password/reset').send({ newPassword: NEW_PASSWORD, ...body });
  const errorCode = async (response) => (await response.expect(401)).body.error.code;
  const recoveryMails = (mailer) => mailer.sent.filter((m) => m.subject === '[SIMULASI] Kode atur ulang sandi BIONS');

  test('the e-mailed code sets a new password, ends a lock and every session, and works once', async () => {
    const { app, store, mailer } = await buildTestApp();
    const old = (await login(app, 'budi', { clientType: 'MOBILE' })).body;
    const budi = store.data.users.find((u) => u.username === 'budi');
    budi.lockedUntil = '2099-01-01T00:00:00.000Z';

    const asked = await forgot(app, 'Budi@BIONS.test').expect(202);
    expect(asked.headers['cache-control']).toBe('no-store');
    const { challengeId } = asked.body;
    const code = mailer.codeFor('budi');
    const res = await reset(app, { challengeId, code }).expect(204);

    expect(budi).toMatchObject({ lockedUntil: null, emailVerifiedAt: expect.any(String) });
    await request(app).get('/api/v1/me').set(bearer(old.accessToken)).expect(401);
    expect((await loginStep(app).expect(401)).body.error.code).toBe('INVALID_CREDENTIALS');
    await signIn(app, { username: 'budi', password: NEW_PASSWORD });
    expect(await errorCode(reset(app, { challengeId, code }))).toBe('CODE_CHALLENGE_ENDED');
    expect(store.data.auditEvents.filter((e) => e.action === 'PASSWORD_CHANGED')).toEqual([
      expect.objectContaining({ actorUserId: 1, resourceKey: 1, correlationId: res.headers['x-request-id'], metadata: { reason: 'FORGOTTEN', sessionsEnded: 1 } }),
    ]);
    expect(mailer.sent.filter((m) => m.subject === '[SIMULASI] Kata sandi BIONS diganti')).toEqual([expect.objectContaining({ to: 'budi@bions.test' })]);
  });

  test('an unknown address, staff and a blocked user get the same answer, and no mail', async () => {
    const { app, store, mailer } = await buildTestApp();
    store.data.users.find((u) => u.username === 'sari').status = 'SUSPENDED';
    const known = (await forgot(app).expect(202)).body;
    for (const email of ['nobody@bions.test', 'admin@bions.test', 'sari@bions.test']) {
      const { body } = await forgot(app, email).expect(202);
      expect(Object.keys(body)).toEqual(Object.keys(known));
      expect(body.expiresAt).toBe(known.expiresAt);
      expect(await errorCode(reset(app, { challengeId: body.challengeId, code: '000000' }))).toBe('CODE_CHALLENGE_INVALID');
    }
    expect(recoveryMails(mailer).map((m) => m.to)).toEqual(['budi@bions.test']);
  });

  test('five wrong codes end the attempt, and an old code expires', async () => {
    const { app, mailer, clock } = await buildTestApp();
    const { challengeId } = (await forgot(app).expect(202)).body;
    const code = mailer.codeFor('budi');
    const wrong = code === '000000' ? '000001' : '000000';
    const first = await reset(app, { challengeId, code: wrong }).expect(401);
    expect(first.body.error).toMatchObject({ code: 'CODE_INVALID', details: { attemptsLeft: 4 } });
    for (let i = 0; i < 3; i += 1) expect(await errorCode(reset(app, { challengeId, code: wrong }))).toBe('CODE_INVALID');
    expect(await errorCode(reset(app, { challengeId, code: wrong }))).toBe('TOO_MANY_ATTEMPTS');
    expect(await errorCode(reset(app, { challengeId, code }))).toBe('CODE_CHALLENGE_ENDED');

    const second = (await forgot(app).expect(202)).body;
    clock.advance(601_000);
    expect(await errorCode(reset(app, { challengeId: second.challengeId, code: mailer.codeFor('budi') }))).toBe('CODE_EXPIRED');
    await login(app); // the old password still works
  });

  test('the two kinds of codes do not mix, and requests of a stranger do not use up the sign-in codes', async () => {
    const { app, mailer } = await buildTestApp({ configOverrides: { SIGN_IN_CODES_PER_15_MIN: '1' } });
    const deviceKey = testDeviceKey('a new phone');
    const recovery = (await forgot(app).expect(202)).body;
    const recoveryCode = mailer.codeFor('budi');
    for (let i = 0; i < 4; i += 1) await forgot(app).expect(202);
    expect(recoveryMails(mailer)).toHaveLength(3); // the limit of an hour

    const signInStep = await startSignIn(app, { username: 'budi', password: DEMO_PASSWORD, deviceKey }).expect(202);
    const verify = (body) => request(app).post('/api/v1/auth/login/verify').send({ deviceKey, ...body });
    expect(await errorCode(verify({ challengeId: recovery.challengeId, code: recoveryCode }))).toBe('CODE_CHALLENGE_INVALID');
    expect(await errorCode(reset(app, { challengeId: signInStep.body.challengeId, code: mailer.codeFor('budi') }))).toBe('CODE_CHALLENGE_INVALID');
  });

  test('the new password follows the rules, extra fields are refused, and requests are limited per address', async () => {
    const { app, mailer } = await buildTestApp({ configOverrides: { LOGIN_RATE_LIMIT_PER_15_MIN: '3' } });
    const { challengeId } = (await forgot(app).expect(202)).body;
    const code = mailer.codeFor('budi');
    const res = await reset(app, { challengeId, code, newPassword: 'short' }).expect(400);
    expect(res.body.error.details).toEqual([expect.objectContaining({ field: 'newPassword', issue: 'TOO_SHORT' })]);
    await request(app).post('/api/v1/auth/password/forgot').send({ email: 'budi@bions.test', username: 'budi' }).expect(400);
    await forgot(app, 'nobody@bions.test').expect(202);
    await forgot(app, 'nobody@bions.test').expect(429);
    await reset(app, { challengeId, code }).expect(204); // the short password did not use the code up
  });

  test('a mail server that is down changes nothing in the answer; without e-mail nobody can ask', async () => {
    const { app } = await buildTestApp({ mailer: { send: async () => { throw new Error('down'); } } });
    await forgot(app).expect(202);
    const off = await buildTestApp({ mailer: null });
    for (const email of ['budi@bions.test', 'nobody@bions.test']) expect((await forgot(off.app, email).expect(503)).body.error.code).toBe('CODE_NOT_SENT');
  });
});
