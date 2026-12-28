// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { createHttpClient } from '../services/httpClient.js';
import { setupMockServer } from '../test/mockServer.js';
import { MOCK_USERS, listRegisteredUsers, resetAuthMock, setRegistrationResponseLost } from './auth/index.js';
import { MOCK_ONLY_SIGN_IN_PHRASE, MOCK_ONLY_VERIFICATION_CODE } from './auth/credentials.js';
import { resetScenario, setScenario } from './scenarios.js';

/** The stateful mock of POST /auth/register (Batch 18b), through a real HTTP client. It follows the OpenAPI; it is NOT the real backend. */
setupMockServer();
const client = createHttpClient({ baseUrl: 'http://localhost/api/v1' });
const fail = (promise) => promise.then(() => { throw new Error('should have failed'); }, (error) => error);
afterEach(() => { resetScenario(); resetAuthMock(); });

const PASSWORD = 'synthetic-test-password-one'; // 27 characters, made up
const good = { username: 'budi.sim_01', email: 'budi.sim@example.test', password: PASSWORD };
const register = (body = good) => client.post('/auth/register', body);

describe('201', () => {
  it('answers a CUSTOMER User with no token, no cookie and no password', async () => {
    const answer = await register();
    expect(answer.status).toBe(201);
    expect(answer.data).toEqual({ userId: 9, username: 'budi.sim_01', role: 'CUSTOMER', status: 'ACTIVE', email: 'budi.sim@example.test', emailVerified: false });
    expect(answer.headers.get('set-cookie')).toBeNull();
    expect(answer.headers.get('cache-control')).toBe('no-store');
    expect(JSON.stringify(answer.data)).not.toMatch(/token|password|accessToken/i);
  });
  it('lower-cases the name and the address like the backend, so a duplicate is found whatever the case', async () => {
    expect((await register({ ...good, username: '  Budi.Sim_01 ', email: ' Budi.SIM@Example.test ' })).data).toMatchObject({ username: 'budi.sim_01', email: 'budi.sim@example.test' });
    expect((await fail(register({ ...good, email: 'other@example.test' }))).code).toBe('USERNAME_TAKEN');
  });
  it('makes an identifiable user: the next one gets the next id, and the fixture users are unchanged', async () => {
    const before = structuredClone(MOCK_USERS);
    expect((await register()).data.userId).toBe(9);
    expect((await register({ ...good, username: 'second_user', email: 'second@example.test' })).data.userId).toBe(10);
    expect(listRegisteredUsers().map((user) => user.username)).toEqual(['budi.sim_01', 'second_user']);
    expect(MOCK_USERS).toEqual(before);
  });
});

describe('400', () => {
  it.each([
    ['an unknown field (a role)', { ...good, role: 'STAFF' }, 'UNKNOWN_FIELD:role'],
    ['a username that is too short', { ...good, username: 'ab' }, 'INVALID_FORMAT'],
    ['a username with a bad character', { ...good, username: 'budi-sim' }, 'INVALID_FORMAT'],
    ['an address that is not one', { ...good, email: 'nope' }, 'INVALID_FORMAT'],
    ['a missing address', { username: good.username, password: PASSWORD }, 'INVALID_TYPE'],
    ['a missing password', { username: good.username, email: good.email }, 'INVALID_TYPE'],
    ['a password that is too short (the DEFAULT minimum)', { ...good, password: 'short-one' }, 'TOO_SHORT'],
    ['a password over 72 bytes', { ...good, password: 'é'.repeat(37) }, 'TOO_LONG'],
  ])('refuses %s with VALIDATION_FAILED and creates nothing', async (_name, body, issue) => {
    const error = await fail(register(body));
    expect(error).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
    expect(error.details.fieldErrors.map((item) => item.issue)).toContain(issue);
    expect(listRegisteredUsers()).toEqual([]);
  });
  it('refuses a body that is not an object', async () => {
    expect((await fail(client.post('/auth/register', [good]))).status).toBe(400);
  });
});

describe('409', () => {
  it('USERNAME_TAKEN for a fixture user and for a registered one', async () => {
    expect((await fail(register({ ...good, username: 'raka_demo' }))).code).toBe('USERNAME_TAKEN');
    await register();
    expect((await fail(register({ ...good, email: 'another@example.test' }))).code).toBe('USERNAME_TAKEN');
  });
  it('EMAIL_TAKEN for a fixture address and for a registered one, whatever the case', async () => {
    expect((await fail(register({ ...good, email: 'Pengguna.Baru@example.test' }))).code).toBe('EMAIL_TAKEN');
    await register();
    expect((await fail(register({ ...good, username: 'second_user' }))).code).toBe('EMAIL_TAKEN');
    expect(listRegisteredUsers()).toHaveLength(1);
  });
});

describe('scenarios of the auth domain answer instead and create nothing', () => {
  it('429 with Retry-After', async () => {
    setScenario({ name: 'error', status: 429, retryAfterSeconds: 30, domains: ['auth'] });
    expect(await fail(register())).toMatchObject({ status: 429, retryAfterSeconds: 30 });
    expect(listRegisteredUsers()).toEqual([]);
    resetScenario();
    expect((await register()).status).toBe(201);
  });
  it('503', async () => {
    setScenario({ name: 'error', status: 503, domains: ['auth'] });
    expect((await fail(register())).status).toBe(503);
    expect(listRegisteredUsers()).toEqual([]);
  });
});

describe('response lost (a test hook)', () => {
  it('creates the account and then the answer never arrives: the client sees an uncertain failure, and the same name is taken', async () => {
    setRegistrationResponseLost(true);
    expect(await fail(register())).toMatchObject({ outcomeUncertain: true, status: null });
    expect(listRegisteredUsers()).toHaveLength(1);
    setRegistrationResponseLost(false);
    expect((await fail(register())).code).toBe('USERNAME_TAKEN');
  });
});

describe('signing in after registering (the rest of the mock authentication finds the user)', () => {
  const login = (username, password) => client.post('/auth/login', { username, password, clientType: 'WEB' });

  it('wants the password the user chose, 202 CODE_REQUIRED on this new device, then the code, then a session and GET /me', async () => {
    await register();
    const asked = await login('budi.sim_01', PASSWORD);
    expect(asked.status).toBe(202);
    expect(asked.data).toMatchObject({ status: 'CODE_REQUIRED', purpose: 'NEW_DEVICE_SIGN_IN', method: 'EMAIL' });
    expect(asked.data.sentTo).toBe('b***@e***.test');

    const verified = await client.post('/auth/login/verify', { challengeId: asked.data.challengeId, code: MOCK_ONLY_VERIFICATION_CODE });
    expect(verified.status).toBe(200);
    expect(verified.data.user).toMatchObject({ username: 'budi.sim_01', role: 'CUSTOMER', emailVerified: true });
    const me = await client.get('/me', { headers: { Authorization: `Bearer ${verified.data.accessToken}` } });
    expect(me.data).toMatchObject({ username: 'budi.sim_01', role: 'CUSTOMER', staffRoles: [], emailVerified: true });
  });
  it('refuses a wrong password, and the shared mock phrase (which belongs to the fixture users)', async () => {
    await register();
    expect((await fail(login('budi.sim_01', 'a-different-synthetic-password'))).code).toBe('INVALID_CREDENTIALS');
    expect((await fail(login('budi.sim_01', MOCK_ONLY_SIGN_IN_PHRASE))).code).toBe('INVALID_CREDENTIALS');
  });
  it('does not change how a fixture user signs in', async () => {
    expect((await login('raka_demo', MOCK_ONLY_SIGN_IN_PHRASE)).status).toBe(200);
    expect((await fail(login('raka_demo', PASSWORD))).code).toBe('INVALID_CREDENTIALS');
  });
  it('registering signs nobody in: no session exists after a registration', async () => {
    await register();
    expect((await fail(client.get('/me'))).status).toBe(401);
  });
});

describe('isolation', () => {
  it('resetAuthMock forgets every registered user (nothing leaks into the next test)', async () => {
    await register();
    expect(listRegisteredUsers()).toHaveLength(1);
    resetAuthMock();
    expect(listRegisteredUsers()).toEqual([]);
    expect((await register()).data.userId).toBe(9);
  });
});
