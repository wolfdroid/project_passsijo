/**
 * Slice E1 over HTTP with fake repositories: sign-in codes for new devices and for staff, the
 * device list, removing a device, push tokens and the deep-link check.
 */
import request from 'supertest';
import { buildTestApp, DEMO_PASSWORD } from '../helpers/buildTestApp.js';
import { deviceCookie, signIn, startSignIn, testDeviceKey } from '../helpers/signIn.js';

const bearer = (token) => ({ Authorization: `Bearer ${token}` });
const PHONE = testDeviceKey('budi-phone');
const TABLET = testDeviceKey('budi-tablet');
const FCM_TOKEN = 'fcm:APA91b'.padEnd(120, 'x');

/** Step 1 only, as the app on a given device. */
const loginOn = (app, deviceKey, username = 'budi') => startSignIn(app, { username, password: DEMO_PASSWORD, clientType: 'MOBILE', deviceKey });

/** Step 2: the code for a challenge. */
const verify = (app, body) => request(app).post('/api/v1/auth/login/verify').send(body);

describe('new-device sign-in', () => {
  test('a new phone gets 202 and a code by e-mail; the code signs in and trusts the phone', async () => {
    const { app, mailer, store } = await buildTestApp();
    const first = await loginOn(app, PHONE).expect(202);
    expect(first.body).toEqual({
      status: 'CODE_REQUIRED',
      challengeId: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      purpose: 'NEW_DEVICE_SIGN_IN',
      method: 'EMAIL',
      sentTo: 'b***@b***.test',
      expiresAt: '2026-12-02T03:10:10.000Z',
      attemptsLeft: 5,
    });
    expect(first.body.accessToken).toBeUndefined();
    expect(first.headers['cache-control']).toBe('no-store');

    // One e-mail, to the user's address; the code is in the text, never in the subject.
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]).toMatchObject({ to: 'budi@bions.test', subject: '[SIMULASI] Kode masuk BIONS' });
    const code = mailer.codeFor('budi');
    expect(mailer.sent[0].subject).not.toContain(code);
    // Only hashes are stored.
    expect(JSON.stringify(store.data.verifications)).not.toContain(code);
    expect(JSON.stringify(store.data.devices)).not.toContain(PHONE);

    const done = await verify(app, { challengeId: first.body.challengeId, code, deviceKey: PHONE }).expect(200);
    expect(done.body).toMatchObject({ accessToken: expect.any(String), refreshToken: expect.any(String), user: { username: 'budi', emailVerified: true } });
    expect(store.data.devices[0]).toMatchObject({ status: 'TRUSTED', clientType: 'MOBILE' });

    // The owner is told on every channel (the worker turns this into NEW_DEVICE_SIGN_IN).
    expect(store.data.outboxEvents).toEqual([expect.objectContaining({ eventType: 'security.new_device', aggregateType: 'device', payload: { deviceId: store.data.devices[0].deviceId, userId: 1 } })]);
    expect(store.data.auditEvents).toEqual([expect.objectContaining({ action: 'DEVICE_TRUSTED', actorUserId: 1 })]);

    // The same phone signs in with the password alone from now on.
    await loginOn(app, PHONE).expect(200);
    expect(mailer.sent).toHaveLength(1);
    expect(store.data.outboxEvents).toHaveLength(1);
  });

  test('a browser gets its device key in an HttpOnly cookie and sends it back', async () => {
    const { app, mailer } = await buildTestApp();
    const first = await request(app).post('/api/v1/auth/login').send({ username: 'budi', password: DEMO_PASSWORD, clientType: 'WEB' }).expect(202);
    const cookie = first.headers['set-cookie'].find((c) => c.startsWith('bions_device='));
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
    const deviceKey = cookie.split(';')[0].slice('bions_device='.length);

    // Without the cookie the challenge does not belong to this browser.
    const code = mailer.codeFor('budi');
    const stranger = await verify(app, { challengeId: first.body.challengeId, code }).expect(401);
    expect(stranger.body.error.code).toBe('CODE_CHALLENGE_INVALID');

    const done = await request(app).post('/api/v1/auth/login/verify').set('Cookie', deviceCookie(deviceKey)).send({ challengeId: first.body.challengeId, code }).expect(200);
    expect(done.body.refreshToken).toBeUndefined();
    expect(done.headers['set-cookie'].some((c) => c.startsWith('bions_refresh='))).toBe(true);

    const again = await request(app).post('/api/v1/auth/login').set('Cookie', deviceCookie(deviceKey)).send({ username: 'budi', password: DEMO_PASSWORD, clientType: 'WEB' }).expect(200);
    expect(again.body.accessToken).toEqual(expect.any(String));
  });

  test('the app must send its device key; a browser must not', async () => {
    const { app } = await buildTestApp();
    const noKey = await request(app).post('/api/v1/auth/login').send({ username: 'budi', password: DEMO_PASSWORD, clientType: 'MOBILE' }).expect(400);
    expect(noKey.body.error.details[0]).toMatchObject({ field: 'deviceKey' });
    await request(app).post('/api/v1/auth/login').send({ username: 'budi', password: DEMO_PASSWORD, clientType: 'WEB', deviceKey: PHONE }).expect(400);
  });

  test('a wrong password never reaches the code step', async () => {
    const { app, mailer } = await buildTestApp();
    await startSignIn(app, { username: 'budi', password: 'a-wrong-password-here', deviceKey: PHONE }).expect(401);
    expect(mailer.sent).toHaveLength(0);
  });
});

describe('wrong, old and expired codes', () => {
  test('a wrong code says how many tries are left; the fifth ends the challenge', async () => {
    const { app, mailer, store } = await buildTestApp();
    const { body } = await loginOn(app, PHONE).expect(202);
    const right = mailer.codeFor('budi');
    const wrong = right === '000000' ? '111111' : '000000';

    const first = await verify(app, { challengeId: body.challengeId, code: wrong, deviceKey: PHONE }).expect(401);
    expect(first.body.error).toMatchObject({ code: 'CODE_INVALID', details: { attemptsLeft: 4 } });
    for (let i = 0; i < 3; i += 1) await verify(app, { challengeId: body.challengeId, code: wrong, deviceKey: PHONE }).expect(401);
    const last = await verify(app, { challengeId: body.challengeId, code: wrong, deviceKey: PHONE }).expect(401);
    expect(last.body.error.code).toBe('TOO_MANY_ATTEMPTS');
    expect(store.data.auditEvents).toEqual([expect.objectContaining({ action: 'SIGN_IN_CODE_FAILED', metadata: expect.objectContaining({ attempts: 5 }) })]);

    // Even the right code is useless now.
    const late = await verify(app, { challengeId: body.challengeId, code: right, deviceKey: PHONE }).expect(401);
    expect(late.body.error.code).toBe('CODE_CHALLENGE_ENDED');
    expect(store.data.sessions).toHaveLength(0);
  });

  test('another device cannot use the challenge, even with the right code', async () => {
    const { app, mailer } = await buildTestApp();
    const { body } = await loginOn(app, PHONE).expect(202);
    const res = await verify(app, { challengeId: body.challengeId, code: mailer.codeFor('budi'), deviceKey: TABLET }).expect(401);
    expect(res.body.error.code).toBe('CODE_CHALLENGE_INVALID');
  });

  test('a code expires after SIGN_IN_CODE_TTL_SECONDS', async () => {
    const { app, mailer, clock } = await buildTestApp();
    const { body } = await loginOn(app, PHONE).expect(202);
    clock.advance(601 * 1000);
    const res = await verify(app, { challengeId: body.challengeId, code: mailer.codeFor('budi'), deviceKey: PHONE }).expect(401);
    expect(res.body.error.code).toBe('CODE_EXPIRED');
  });

  test('a new sign-in replaces the older code of the same device', async () => {
    const { app, mailer } = await buildTestApp();
    const old = await loginOn(app, PHONE).expect(202);
    const oldCode = mailer.codeFor('budi');
    await loginOn(app, PHONE).expect(202);
    const res = await verify(app, { challengeId: old.body.challengeId, code: oldCode, deviceKey: PHONE }).expect(401);
    expect(res.body.error.code).toBe('CODE_CHALLENGE_ENDED');
  });

  test('at most SIGN_IN_CODES_PER_15_MIN codes per user', async () => {
    const { app, clock, store } = await buildTestApp({ configOverrides: { SIGN_IN_CODES_PER_15_MIN: '2' } });
    await loginOn(app, PHONE).expect(202);
    await loginOn(app, TABLET).expect(202);
    const res = await loginOn(app, PHONE).expect(429);
    expect(res.body.error.code).toBe('TOO_MANY_CODES');
    expect(res.headers['retry-after']).toBe('900'); // the 15-minute window
    // Security staff can see it in the audit log.
    expect(store.data.auditEvents).toEqual([
      expect.objectContaining({ action: 'SIGN_IN_CODE_LIMIT_REACHED', actorUserId: null, resourceType: 'app_user', resourceKey: 1, metadata: { purpose: 'NEW_DEVICE_SIGN_IN', codesPer15Min: 2 } }),
    ]);
    clock.advance(15 * 60 * 1000 + 1000);
    await loginOn(app, PHONE).expect(202);
  });
});

describe('when the code cannot be sent', () => {
  test('a user without an e-mail address cannot verify a new device', async () => {
    const { app, store, mailer } = await buildTestApp();
    store.data.users.find((u) => u.username === 'budi').email = null;
    const res = await loginOn(app, PHONE).expect(403);
    expect(res.body.error.code).toBe('VERIFICATION_UNAVAILABLE');
    expect(mailer.sent).toHaveLength(0);
  });

  test('an SMTP failure answers 503 and cancels the challenge', async () => {
    const { app, mailer, store } = await buildTestApp();
    mailer.failNext();
    const res = await loginOn(app, PHONE).expect(503);
    expect(res.body.error.code).toBe('CODE_NOT_SENT');
    expect(store.data.verifications).toEqual([expect.objectContaining({ status: 'CANCELED' })]);
    // Trying again works.
    await loginOn(app, PHONE).expect(202);
  });
});

describe('staff sign-in', () => {
  test('staff need a code at every sign-in, also on a trusted device', async () => {
    const { app, store } = await buildTestApp();
    const first = await signIn(app, { username: 'admin', password: DEMO_PASSWORD });
    expect(first.codeRequired).toBe(true);
    const second = await signIn(app, { username: 'admin', password: DEMO_PASSWORD });
    expect(second.codeRequired).toBe(true);
    expect(store.data.verifications.map((v) => v.purpose)).toEqual(['STAFF_SIGN_IN', 'STAFF_SIGN_IN']);
    // Only the first sign-in on the device is a "new device" notice.
    expect(store.data.outboxEvents).toHaveLength(1);
    // The session remembers the finished code step, which staff routes check.
    expect(store.data.sessions.every((s) => s.mfaVerifiedAt)).toBe(true);
    await request(app).get('/api/v1/staff/ops/service-controls').set(bearer(second.body.accessToken)).expect(200);
  });
});

describe('my devices', () => {
  async function twoDevices() {
    const t = await buildTestApp();
    const phone = await signIn(t.app, { username: 'budi', password: DEMO_PASSWORD, deviceKey: PHONE, deviceLabel: 'Pixel 8' });
    const tablet = await signIn(t.app, { username: 'budi', password: DEMO_PASSWORD, deviceKey: TABLET });
    return { ...t, phone: phone.body, tablet: tablet.body };
  }

  test('lists my devices with the current one marked; others never see them', async () => {
    const { app, phone } = await twoDevices();
    const res = await request(app).get('/api/v1/me/devices').set(bearer(phone.accessToken)).expect(200);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.data.find((d) => d.current)).toMatchObject({ label: 'Pixel 8', clientType: 'MOBILE', status: 'TRUSTED', pushRegistered: false });
    expect(JSON.stringify(res.body)).not.toMatch(/keyHash|deviceKey/);

    const sari = await signIn(app, { username: 'sari', password: DEMO_PASSWORD });
    const other = await request(app).get('/api/v1/me/devices').set(bearer(sari.body.accessToken)).expect(200);
    expect(other.body.data).toHaveLength(1);
  });

  test('rename cleans the label; another user\'s device is 404', async () => {
    const { app, phone, store } = await twoDevices();
    const tabletId = store.data.devices.find((d) => d.label === null).deviceId;
    const res = await request(app).patch(`/api/v1/me/devices/${tabletId}`).set(bearer(phone.accessToken)).send({ label: '  Tab S9  ' }).expect(200);
    expect(res.body).toMatchObject({ deviceId: tabletId, label: 'Tab S9', current: false });

    const sari = await signIn(app, { username: 'sari', password: DEMO_PASSWORD });
    const foreign = await request(app).patch(`/api/v1/me/devices/${tabletId}`).set(bearer(sari.body.accessToken)).send({ label: 'mine' }).expect(404);
    expect(foreign.body.error.code).toBe('DEVICE_NOT_FOUND');
  });

  test('removing a device ends its sessions and push token, and it can no longer sign in', async () => {
    const { app, phone, tablet, store } = await twoDevices();
    await request(app).put('/api/v1/me/push-registration').set(bearer(tablet.accessToken)).send({ provider: 'FCM', platform: 'ANDROID', token: FCM_TOKEN }).expect(201);
    const tabletId = store.data.devices.find((d) => d.label === null).deviceId;

    const res = await request(app).post(`/api/v1/me/devices/${tabletId}/revoke`).set(bearer(phone.accessToken)).send({}).expect(200);
    expect(res.body).toMatchObject({ deviceId: tabletId, status: 'REVOKED', sessionsEnded: 1, currentSessionEnded: false });
    expect((await request(app).get('/api/v1/me').set(bearer(tablet.accessToken)).expect(401)).body.error.code).toBe('SESSION_ENDED');
    await request(app).post('/api/v1/auth/refresh').send({ refreshToken: tablet.refreshToken }).expect(401);
    expect(store.data.pushRegistrations[0]).toMatchObject({ status: 'REVOKED', revokeReason: 'DEVICE_REVOKED' });
    expect(store.data.auditEvents.at(-1)).toMatchObject({ action: 'DEVICE_REVOKED', actorUserId: 1, resourceKey: tabletId });

    const again = await loginOn(app, TABLET).expect(403);
    expect(again.body.error.code).toBe('DEVICE_REVOKED');
    // The phone still works, and the removed device is no longer listed.
    const list = await request(app).get('/api/v1/me/devices').set(bearer(phone.accessToken)).expect(200);
    expect(list.body.data.map((d) => d.deviceId)).not.toContain(tabletId);
  });

  test('a browser whose device was removed loses its device cookie', async () => {
    const { app, store } = await buildTestApp();
    const key = testDeviceKey('budi-laptop');
    await signIn(app, { username: 'budi', password: DEMO_PASSWORD, clientType: 'WEB', deviceKey: key });
    store.data.devices[0].status = 'REVOKED';
    const res = await request(app).post('/api/v1/auth/login').set('Cookie', deviceCookie(key)).send({ username: 'budi', password: DEMO_PASSWORD, clientType: 'WEB' }).expect(403);
    expect(res.headers['set-cookie'].find((c) => c.startsWith('bions_device='))).toMatch(/Expires=Thu, 01 Jan 1970/);
  });
});

describe('push registration', () => {
  test('register, read, register again, remove', async () => {
    const { app } = await buildTestApp();
    const { body } = await signIn(app, { username: 'budi', password: DEMO_PASSWORD });
    const auth = bearer(body.accessToken);
    expect((await request(app).get('/api/v1/me/push-registration').set(auth).expect(404)).body.error.code).toBe('PUSH_NOT_REGISTERED');

    const created = await request(app).put('/api/v1/me/push-registration').set(auth).send({ provider: 'FCM', platform: 'ANDROID', token: FCM_TOKEN }).expect(201);
    expect(created.body).toMatchObject({ provider: 'FCM', platform: 'ANDROID', tokenEnding: FCM_TOKEN.slice(-6) });
    expect(JSON.stringify(created.body)).not.toContain(FCM_TOKEN);
    await request(app).put('/api/v1/me/push-registration').set(auth).send({ provider: 'FCM', platform: 'ANDROID', token: FCM_TOKEN }).expect(200);
    await request(app).get('/api/v1/me/push-registration').set(auth).expect(200);

    await request(app).delete('/api/v1/me/push-registration').set(auth).expect(204);
    await request(app).get('/api/v1/me/push-registration').set(auth).expect(404);
    await request(app).delete('/api/v1/me/push-registration').set(auth).expect(204);
  });

  test('a token moves to the device that registers it last; bad tokens are refused', async () => {
    const { app, store } = await buildTestApp();
    const phone = await signIn(app, { username: 'budi', password: DEMO_PASSWORD, deviceKey: PHONE });
    const tablet = await signIn(app, { username: 'budi', password: DEMO_PASSWORD, deviceKey: TABLET });
    await request(app).put('/api/v1/me/push-registration').set(bearer(phone.body.accessToken)).send({ provider: 'FCM', platform: 'ANDROID', token: FCM_TOKEN }).expect(201);
    await request(app).put('/api/v1/me/push-registration').set(bearer(tablet.body.accessToken)).send({ provider: 'FCM', platform: 'ANDROID', token: FCM_TOKEN }).expect(201);
    expect(store.data.pushRegistrations.map((p) => [p.status, p.revokeReason])).toEqual([['REVOKED', 'REPLACED'], ['ACTIVE', null]]);

    for (const token of ['short', 'has spaces in it and is long enough to pass', `${'a'.repeat(40)}<script>`]) {
      await request(app).put('/api/v1/me/push-registration').set(bearer(phone.body.accessToken)).send({ provider: 'FCM', platform: 'ANDROID', token }).expect(400);
    }
    await request(app).put('/api/v1/me/push-registration').set(bearer(phone.body.accessToken)).send({ provider: 'APNS', platform: 'IOS', token: FCM_TOKEN }).expect(400);
  });

  test('logout ends the push token of that device', async () => {
    const { app, store } = await buildTestApp();
    const { body } = await signIn(app, { username: 'budi', password: DEMO_PASSWORD });
    await request(app).put('/api/v1/me/push-registration').set(bearer(body.accessToken)).send({ provider: 'FCM', platform: 'ANDROID', token: FCM_TOKEN }).expect(201);
    await request(app).post('/api/v1/auth/logout').set(bearer(body.accessToken)).expect(204);
    expect(store.data.pushRegistrations[0]).toMatchObject({ status: 'REVOKED', revokeReason: 'LOGOUT' });
  });
});

describe('deep-link check', () => {
  test('allowed links say whether this user may open them; others are 400', async () => {
    const { app } = await buildTestApp();
    const { body } = await signIn(app, { username: 'budi', password: DEMO_PASSWORD });
    const check = (link) => request(app).post('/api/v1/me/deep-links/check').set(bearer(body.accessToken)).send({ link });

    expect((await check('/accounts/11').expect(200)).body).toEqual({ link: '/accounts/11', route: 'account', params: { accountId: 11 }, allowed: true });
    expect((await check('/accounts/22').expect(200)).body.allowed).toBe(false); // sari's account
    expect((await check('/settings/devices').expect(200)).body).toMatchObject({ route: 'devices', allowed: true });
    for (const link of ['https://evil.example/home', '/staff/ops/status', '/accounts/11?x=1']) {
      expect((await check(link).expect(400)).body.error.code).toBe('DEEP_LINK_NOT_ALLOWED');
    }
    await request(app).post('/api/v1/me/deep-links/check').send({ link: '/home' }).expect(401);
  });
});
