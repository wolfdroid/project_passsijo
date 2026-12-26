/**
 * Small HTTP fixes from the fourth check of the code against the developer guide (sections 4.4,
 * 8 and 11.3): bad URLs, the upload path, text limits in bytes and Retry-After on the sign-in limit.
 */
import { jest } from '@jest/globals';
import request from 'supertest';
import { buildTestApp, DEMO_PASSWORD } from '../helpers/buildTestApp.js';
import { signIn as fullSignIn } from '../helpers/signIn.js';

const signIn = async (app, username) => ({ Authorization: `Bearer ${(await fullSignIn(app, { username, password: DEMO_PASSWORD })).body.accessToken}` });

describe('requests the router cannot read', () => {
  test('a malformed %-escape in the URL is a 400, not a 500', async () => {
    const { app } = await buildTestApp();
    const res = await request(app).get('/api/v1/posts/%E0%A4%A').expect(400);
    expect(res.body.error.code).toBe('MALFORMED_URL');
  });

  test('the upload path with a trailing slash or other capitals still takes a raw file', async () => {
    // Before: the JSON-only check matched the path exactly, so these got 415 although the router
    // sends them to the upload route. Now they reach it (and need a sign-in).
    const { app } = await buildTestApp();
    for (const path of ['/api/v1/uploads/', '/API/V1/UPLOADS']) {
      const res = await request(app).post(path).set('Content-Type', 'application/pdf').send(Buffer.from('%PDF-1.4')).expect(401);
      expect(res.body.error.code).toBe('AUTH_REQUIRED');
    }
  });
});

describe('text limits count bytes, as the Oracle columns do', () => {
  test('a watchlist name of 41 "é" (82 bytes) is a 400 (the column holds 80 bytes)', async () => {
    const { app } = await buildTestApp();
    const auth = await signIn(app, 'budi');
    const tooLong = await request(app).post('/api/v1/watchlists').set(auth).send({ name: 'é'.repeat(41) }).expect(400);
    expect(tooLong.body.error.details[0]).toMatchObject({ field: 'name', message: expect.stringContaining('80 bytes') });
  });
});

describe('Retry-After on the sign-in limit', () => {
  afterEach(() => jest.restoreAllMocks());

  test('says how long is left in the window, not always 900 seconds', async () => {
    const { app } = await buildTestApp({ configOverrides: { LOGIN_RATE_LIMIT_PER_15_MIN: '1' } });
    const wrongSignIn = { username: 'nobody', password: 'x'.repeat(16) }; // an unknown user
    const start = Date.now();
    await request(app).post('/api/v1/auth/login').send(wrongSignIn).expect(401);
    jest.spyOn(Date, 'now').mockReturnValue(start + 14 * 60 * 1000); // 14 of the 15 minutes later
    const res = await request(app).post('/api/v1/auth/login').send(wrongSignIn).expect(429);
    expect(Number(res.headers['retry-after'])).toBeLessThanOrEqual(61);
  });

  test('counts only failed attempts, so a room on one Wi-Fi can still sign in', async () => {
    const { app } = await buildTestApp({ configOverrides: { LOGIN_RATE_LIMIT_PER_15_MIN: '1' } });
    await signIn(app, 'budi'); // sign-in and code step: two successful requests, none counted
    await signIn(app, 'budi');
    const wrongSignIn = { username: 'nobody', password: 'x'.repeat(16) };
    await request(app).post('/api/v1/auth/login').send(wrongSignIn).expect(401);
    await request(app).post('/api/v1/auth/login').send(wrongSignIn).expect(429);
  });

  test('still counts every registration, so one address cannot create accounts without end', async () => {
    const { app } = await buildTestApp({ configOverrides: { LOGIN_RATE_LIMIT_PER_15_MIN: '1' } });
    const register = (name) => request(app).post('/api/v1/auth/register').send({ username: name, email: `${name}@example.test`, password: 'a-long-enough-passphrase' });
    await register('first_user').expect(201);
    await register('second_user').expect(429);
    await signIn(app, 'budi'); // its own counter: signing in still works
  });
});

describe('answers of a signed-in user', () => {
  test('are never kept in a cache, not even an error', async () => {
    const { app } = await buildTestApp();
    const auth = await signIn(app, 'budi');
    expect((await request(app).get('/api/v1/me').set(auth).expect(200)).headers['cache-control']).toBe('no-store');
    expect((await request(app).get('/api/v1/me').expect(401)).headers['cache-control']).toBe('no-store');
  });
});

describe('dates Oracle cannot store', () => {
  test('bars from the year 0000 are a 400, not a 500', async () => {
    const { app } = await buildTestApp();
    const auth = await signIn(app, 'budi');
    const res = await request(app).get('/api/v1/instruments/1/bars?from=0000-01-01&to=0000-01-31').set(auth).expect(400);
    expect(res.body.error.details[0]).toMatchObject({ field: 'from' });
  });
});

describe('service logs carry the request id', () => {
  test('the service-switch log line has the same id as the response header', async () => {
    const lines = [];
    const { createLogger } = await import('../../src/shared/logger.js');
    const { app } = await buildTestApp({ logger: createLogger({ write: (line) => lines.push(JSON.parse(line)) }) });
    const res = await request(app)
      .put('/api/v1/staff/ops/service-controls/AI')
      .set(await signIn(app, 'admin'))
      .send({ action: 'DISABLE', reason: 'Test: request id in logs' })
      .expect(200);
    const changed = lines.find((line) => line.event === 'service_control_changed');
    expect(changed).toMatchObject({ requestId: res.headers['x-request-id'], serviceCode: 'AI' });
  });
});
