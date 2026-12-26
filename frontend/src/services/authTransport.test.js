// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAuthApi } from './authApi.js';
import { isAbortError } from './appError.js';
import { createAuthTransport } from './authTransport.js';
import { readAuthSnapshot } from './authTransportSetup.js';
import { createHttpClient } from './httpClient.js';
import { resetAuthStoreForTests, useAuthStore } from '../stores/useAuthStore.js';
import { readRequestContext } from '../hooks/requestContext.js';
import { CUSTOMER, STAFF, sessionOf } from '../test/authFixtures.js';
import { setupMockServer } from '../test/mockServer.js';
import * as mockAuth from '../mocks/auth/index.js';
import { MOCK_ONLY_SIGN_IN_PHRASE } from '../mocks/auth/credentials.js';
import { setScenario } from '../mocks/scenarios.js';
import { server } from '../mocks/server.js';
import { http, HttpResponse } from 'msw';

const store = () => useAuthStore.getState();
const settle = (promise) => promise.then((r) => r, (e) => e);
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** A transport on a fake fetch: the tests read exactly what the HTTP client sent. */
function fakeTransport({ answer = () => json({ ok: true }) } = {}) {
  const sent = [];
  const fetch = vi.fn(async (url, init) => {
    sent.push({ url, headers: new Headers(init.headers), init });
    return answer(url, init);
  });
  const client = createHttpClient({ baseUrl: '/api/v1', fetch });
  return { transport: createAuthTransport({ client, getAuth: readAuthSnapshot }), sent, fetch };
}

const authorizationOf = (request) => request.headers.get('Authorization');
const signIn = (user = CUSTOMER, token = 'token-one') => store().setSession(sessionOf(user, { accessToken: token }));

beforeEach(() => resetAuthStoreForTests());

describe('Bearer injection', () => {
  it('an authenticated request gets the token of the auth store', async () => {
    const { transport, sent } = fakeTransport();
    signIn(CUSTOMER, 'token-one');
    await transport.get('/orders', { auth: 'bearer', query: { accountId: 1 } });
    expect(authorizationOf(sent[0])).toBe('Bearer token-one');
    expect(sent[0].url).toBe('/api/v1/orders?accountId=1');
  });

  it('every method of the client is covered', async () => {
    const { transport, sent } = fakeTransport();
    signIn();
    await transport.get('/a', { auth: 'bearer' });
    await transport.post('/b', { x: 1 }, { auth: 'bearer' });
    await transport.put('/c', { x: 1 }, { auth: 'bearer' });
    await transport.patch('/d', { x: 1 }, { auth: 'bearer' });
    await transport.delete('/e', { auth: 'bearer' });
    await transport.request('GET', '/f', { auth: 'bearer' });
    expect(sent.map(authorizationOf)).toEqual(Array(6).fill('Bearer token-one'));
    expect(sent.map((request) => request.init.method)).toEqual(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'GET']);
    expect(sent[1].init.body).toBe('{"x":1}');
  });

  it('the newest token is used by the next request (the token is read on every call, never kept)', async () => {
    const { transport, sent } = fakeTransport();
    signIn(CUSTOMER, 'token-one');
    await transport.get('/a', { auth: 'bearer' });
    expect(store().acceptRefreshedToken('token-two', store().generation)).toBe(true);
    await transport.get('/a', { auth: 'bearer' });
    expect(sent.map(authorizationOf)).toEqual(['Bearer token-one', 'Bearer token-two']);
  });

  it('a public request never gets a Bearer token, even when someone is signed in', async () => {
    const { transport, sent } = fakeTransport();
    signIn();
    await transport.post('/auth/login', { username: 'x' }, { auth: 'none' });
    await transport.get('/anything', { auth: 'none' });
    expect(sent.map(authorizationOf)).toEqual([null, null]);
  });

  it('an Authorization header set by the caller is not replaced (any spelling, plain object or Headers)', async () => {
    const { transport, sent } = fakeTransport();
    signIn(CUSTOMER, 'token-one');
    await transport.get('/a', { auth: 'bearer', headers: { Authorization: 'Bearer chosen-by-caller' } });
    await transport.get('/a', { auth: 'bearer', headers: { authorization: 'Bearer lower-case' } });
    await transport.get('/a', { auth: 'bearer', headers: new Headers({ AUTHORIZATION: 'Bearer from-headers' }) });
    await transport.get('/a', { auth: 'none', headers: { Authorization: 'Bearer public-but-explicit' } });
    expect(sent.map(authorizationOf)).toEqual(['Bearer chosen-by-caller', 'Bearer lower-case', 'Bearer from-headers', 'Bearer public-but-explicit']);
  });

  it('the caller\'s other headers and options pass through unchanged, and the caller\'s objects are not modified', async () => {
    const { transport, sent } = fakeTransport();
    signIn();
    const options = Object.freeze({ auth: 'bearer', headers: Object.freeze({ 'Idempotency-Key': 'k-1' }), query: Object.freeze({ a: 1 }) });
    await transport.post('/orders', { qty: 1 }, options);
    expect(sent[0].headers.get('Idempotency-Key')).toBe('k-1');
    expect(sent[0].headers.get('Content-Type')).toBe('application/json');
    expect(sent[0].headers.get('Accept')).toBe('application/json');
    expect(options.headers).toEqual({ 'Idempotency-Key': 'k-1' });
  });

  it('the token is only ever in the Authorization header: not in the URL, the body or another header', async () => {
    const { transport, sent } = fakeTransport();
    signIn(CUSTOMER, 'secret-token-value');
    await transport.post('/orders', { qty: 1 }, { auth: 'bearer', query: { a: 1 } });
    const [request] = sent;
    expect(request.url).not.toContain('secret-token-value');
    expect(request.init.body).not.toContain('secret-token-value');
    for (const [name, value] of request.headers.entries()) if (name !== 'authorization') expect(value).not.toContain('secret-token-value');
  });

  it('a token with characters that a header cannot carry is not attached', async () => {
    const { transport, sent } = fakeTransport();
    useAuthStore.setState({ status: 'authenticated', accessToken: 'bad token\nline', generation: 5 });
    await transport.get('/a', { auth: 'bearer' });
    expect(authorizationOf(sent[0])).toBeNull();
  });
});

describe('the authentication status decides', () => {
  it.each([
    ['checking (the initial state)', () => {}],
    ['anonymous', () => store().markAnonymous()],
    ['verificationRequired', () => store().requireVerification({ status: 'CODE_REQUIRED', challengeId: 'A'.repeat(43), purpose: 'NEW_DEVICE_SIGN_IN', method: 'EMAIL', sentTo: 'r***@example.test', expiresAt: '2026-12-14T08:10:00Z', attemptsLeft: 5 })],
    ['temporarilyUnavailable', () => store().markUnavailable()],
  ])('%s: an authenticated request carries no Bearer token', async (_label, arrange) => {
    const { transport, sent } = fakeTransport();
    arrange();
    await transport.get('/me', { auth: 'bearer' });
    expect(authorizationOf(sent[0])).toBeNull();
  });

  it('the token of an old session is never used after the session was cleared or could not be checked', async () => {
    const { transport, sent } = fakeTransport();
    signIn(CUSTOMER, 'old-token');
    store().clearSession();
    await transport.get('/me', { auth: 'bearer' });
    signIn(CUSTOMER, 'old-token');
    store().markUnavailable();
    await transport.get('/me', { auth: 'bearer' });
    expect(sent.map(authorizationOf)).toEqual([null, null]);
  });

  it('a state that is not "authenticated" gives no token even if a token is somehow left in it', async () => {
    const { transport, sent } = fakeTransport();
    useAuthStore.setState({ status: 'checking', accessToken: 'leftover', generation: 9 });
    await transport.get('/me', { auth: 'bearer' });
    expect(authorizationOf(sent[0])).toBeNull();
  });

  it('a successful request does not change the authentication state, and neither does a failed one', async () => {
    const { transport } = fakeTransport({ answer: () => json({ error: { code: 'TOKEN_EXPIRED', message: 'x', details: [], requestId: 'r' } }, 401) });
    signIn();
    const before = { ...store() };
    expect((await settle(transport.get('/me', { auth: 'bearer' }))).code).toBe('TOKEN_EXPIRED');
    const after = store();
    for (const key of ['status', 'accessToken', 'accessTokenExpiresAt', 'generation', 'user', 'sessionExpiresAt']) expect(after[key], key).toBe(before[key]);
  });
});

describe('generation protection', () => {
  it('a request keeps the token it started with, even when the session changes while it is on the wire', async () => {
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    const { transport, sent } = fakeTransport({ answer: async () => (await gate, json({ who: 'old' })) });
    signIn(CUSTOMER, 'token-of-user-1');
    const first = transport.get('/orders', { auth: 'bearer' });
    expect(sent).toHaveLength(1); // the request has left, with the first token

    store().clearSession();
    signIn(STAFF, 'token-of-user-2');
    release();
    await first;
    await transport.get('/orders', { auth: 'bearer' });
    expect(sent.map(authorizationOf)).toEqual(['Bearer token-of-user-1', 'Bearer token-of-user-2']);
  });

  it('the late answer of an old request changes nothing in the new session', async () => {
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    const { transport } = fakeTransport({ answer: async () => (await gate, json({ who: 'old' })) });
    signIn(CUSTOMER, 'token-of-user-1');
    const first = transport.get('/orders', { auth: 'bearer' });
    store().clearSession();
    signIn(STAFF, 'token-of-user-2');
    const snapshot = { ...store() };
    release();
    expect((await first).data).toEqual({ who: 'old' });
    expect(store()).toMatchObject({ status: 'authenticated', accessToken: 'token-of-user-2', generation: snapshot.generation });
    expect(store().user.username).toBe('sinta_ops');
  });

  it('a caller can tell the transport which generation it started under: another one is not sent', async () => {
    const { transport, sent, fetch } = fakeTransport();
    signIn(CUSTOMER, 'token-of-user-1');
    const started = store().generation;
    await transport.get('/orders', { auth: 'bearer', generation: started });
    store().clearSession();
    signIn(STAFF, 'token-of-user-2');
    const failure = await settle(transport.get('/orders', { auth: 'bearer', generation: started }));
    expect(isAbortError(failure)).toBe(true);
    expect(failure.code).toBe('REQUEST_ABORTED');
    expect(failure.outcomeUncertain).toBe(false); // it never left
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sent.map(authorizationOf)).toEqual(['Bearer token-of-user-1']);
    await transport.post('/orders', {}, { auth: 'bearer', generation: store().generation });
    expect(authorizationOf(sent[1])).toBe('Bearer token-of-user-2');
  });

  it('with the generation of "nobody is signed in", a later sign-in is refused too', async () => {
    const { transport, fetch } = fakeTransport();
    const started = store().generation;
    signIn();
    expect((await settle(transport.get('/me', { auth: 'bearer', generation: started }))).code).toBe('REQUEST_ABORTED');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('the request context of Batch 6 still tells a stale answer apart (the transport adds no second mechanism)', async () => {
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    const { transport } = fakeTransport({ answer: async () => (await gate, json({ ok: true })) });
    signIn();
    const contextAtStart = readRequestContext();
    const pending = transport.get('/orders', { auth: 'bearer' });
    store().clearSession();
    release();
    await pending;
    expect(readRequestContext()).not.toBe(contextAtStart);
  });

  it('"generation" is checked: only for authenticated requests, and only a whole number', async () => {
    const { transport, fetch } = fakeTransport();
    for (const options of [{ auth: 'none', generation: 1 }, { auth: 'bearer', generation: '1' }, { auth: 'bearer', generation: 1.5 }, { auth: 'bearer', generation: -1 }]) {
      expect((await settle(transport.get('/a', options))).code, JSON.stringify(options)).toBe('INVALID_REQUEST');
    }
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('what the call must say', () => {
  it('has no default: a call without a valid "auth" is INVALID_REQUEST and nothing is sent', async () => {
    const { transport, fetch } = fakeTransport();
    signIn();
    for (const call of [
      () => transport.get('/a'),
      () => transport.get('/a', {}),
      () => transport.get('/a', { auth: 'Bearer' }),
      () => transport.get('/a', { auth: true }),
      () => transport.get('/a', { auth: undefined }),
      () => transport.post('/a', { x: 1 }),
      () => transport.request('GET', '/a', null),
      () => transport.get('/a', 'bearer'),
      () => transport.get('/a', ['bearer']),
    ]) {
      const failure = await settle(call());
      expect(failure.code).toBe('INVALID_REQUEST');
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('is never guessed from the URL: the same path can be public or authenticated as the caller says', async () => {
    const { transport, sent } = fakeTransport();
    signIn();
    await transport.get('/auth/login', { auth: 'bearer' });
    await transport.get('/orders', { auth: 'none' });
    expect(sent.map(authorizationOf)).toEqual(['Bearer token-one', null]);
  });

  it('a wrong header type is rejected by the HTTP client, with its own message and no token in it', async () => {
    const { transport, fetch } = fakeTransport();
    signIn(CUSTOMER, 'secret-token-value');
    const failure = await settle(transport.get('/a', { auth: 'bearer', headers: 'nope' }));
    expect(failure.code).toBe('INVALID_REQUEST');
    expect(String(failure.message)).not.toContain('secret-token-value');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('needs a client and a getAuth function', () => {
    const client = createHttpClient({ baseUrl: '/api/v1', fetch: vi.fn() });
    for (const bad of [undefined, {}, { client: {}, getAuth: () => ({}) }, { client, getAuth: 'no' }, { client }]) expect(() => createAuthTransport(bad)).toThrow(TypeError);
  });

  it('is frozen and offers the six calls of the HTTP client', () => {
    const { transport } = fakeTransport();
    expect(Object.isFrozen(transport)).toBe(true);
    expect(Object.keys(transport).sort()).toEqual(['delete', 'get', 'patch', 'post', 'put', 'request']);
  });
});

describe('request handling stays that of the HTTP client', () => {
  it('a success is returned unchanged (data, status, headers, requestId)', async () => {
    const { transport } = fakeTransport({ answer: () => new Response(JSON.stringify({ a: 1 }), { status: 200, headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req-1' } }) });
    signIn();
    const result = await transport.get('/a', { auth: 'bearer' });
    expect(result).toMatchObject({ data: { a: 1 }, status: 200, requestId: 'req-1' });
    expect(result.headers.get('content-type')).toBe('application/json');
    expect(Object.keys(result).sort()).toEqual(['data', 'headers', 'requestId', 'status']);
  });

  it('a 204 has no body', async () => {
    const { transport } = fakeTransport({ answer: () => new Response(null, { status: 204 }) });
    signIn();
    expect(await transport.post('/auth/logout', undefined, { auth: 'bearer' })).toMatchObject({ data: null, status: 204 });
  });

  it('an HTTP error is the same AppError as without the transport', async () => {
    const body = { error: { code: 'FORBIDDEN', message: 'no', details: [], requestId: 'req-9' } };
    const answer = () => json(body, 403);
    const direct = await settle(createHttpClient({ baseUrl: '/api/v1', fetch: async () => answer() }).get('/a'));
    const { transport } = fakeTransport({ answer });
    signIn();
    const viaTransport = await settle(transport.get('/a', { auth: 'bearer' }));
    for (const key of ['name', 'code', 'status', 'message', 'requestId', 'outcomeUncertain', 'retryAfterSeconds']) expect(viaTransport[key], key).toEqual(direct[key]);
    expect(viaTransport.code).toBe('FORBIDDEN');
  });

  it('a 401 is just an error: no refresh, no retry, one request', async () => {
    const { transport, fetch } = fakeTransport({ answer: () => json({ error: { code: 'TOKEN_EXPIRED', message: 'x', details: [], requestId: 'r' } }, 401) });
    signIn();
    expect((await settle(transport.get('/me', { auth: 'bearer' }))).code).toBe('TOKEN_EXPIRED');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(store().status).toBe('authenticated');
  });

  it('a network failure is NETWORK_ERROR', async () => {
    const { transport } = fakeTransport({ answer: () => Promise.reject(new TypeError('Failed to fetch')) });
    signIn();
    expect((await settle(transport.get('/a', { auth: 'bearer' }))).code).toBe('NETWORK_ERROR');
  });

  it('an AbortSignal that is already aborted never reaches the network', async () => {
    const { transport, fetch } = fakeTransport();
    signIn();
    const controller = new AbortController();
    controller.abort();
    const failure = await settle(transport.get('/a', { auth: 'bearer', signal: controller.signal }));
    expect(failure.code).toBe('REQUEST_ABORTED');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('an AbortSignal that fires while the request runs aborts it', async () => {
    const { transport } = fakeTransport({
      answer: (_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true })),
    });
    signIn();
    const controller = new AbortController();
    const pending = settle(transport.get('/a', { auth: 'bearer', signal: controller.signal }));
    controller.abort();
    expect((await pending).code).toBe('REQUEST_ABORTED');
  });

  it('the timeout of the client still applies', async () => {
    const { transport } = fakeTransport({
      answer: (_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true })),
    });
    signIn();
    expect((await settle(transport.get('/a', { auth: 'bearer', timeoutMs: 20 }))).code).toBe('REQUEST_TIMEOUT');
  });

  it('a write that fails keeps its outcomeUncertain flag', async () => {
    const { transport } = fakeTransport({ answer: () => Promise.reject(new TypeError('Failed to fetch')) });
    signIn();
    const failure = await settle(transport.post('/orders', { x: 1 }, { auth: 'bearer' }));
    expect(failure.code).toBe('NETWORK_ERROR');
    expect(failure.outcomeUncertain).toBe(true);
  });
});

describe('secrets stay in memory', () => {
  it('no console output, no browser storage, no cookie, nothing on window', async () => {
    const spies = ['log', 'info', 'warn', 'error', 'debug'].map((name) => vi.spyOn(console, name).mockImplementation(() => {}));
    const before = Object.keys(window);
    const { transport } = fakeTransport({ answer: () => json({ error: { code: 'FORBIDDEN', message: 'no', details: [], requestId: 'r' } }, 403) });
    signIn(CUSTOMER, 'secret-token-value');
    await settle(transport.get('/a', { auth: 'bearer' }));
    await settle(transport.get('/a', { auth: 'none' }));
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    expect(localStorage.length + sessionStorage.length).toBe(0);
    expect(document.cookie).toBe('');
    expect(Object.keys(window)).toEqual(before);
  });

  it('an error never carries the token', async () => {
    const { transport } = fakeTransport({ answer: () => json({ error: { code: 'FORBIDDEN', message: 'no', details: [], requestId: 'r' } }, 403) });
    signIn(CUSTOMER, 'secret-token-value');
    const failure = await settle(transport.get('/a', { auth: 'bearer' }));
    expect(JSON.stringify({ message: failure.message, code: failure.code, details: failure.details, requestId: failure.requestId })).not.toContain('secret-token-value');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The real thing: the HTTP client, the mock API (MSW), the mock authentication and the auth store of the app.
describe('with the mock API, the real HTTP client and the real auth store', () => {
  setupMockServer();
  const client = createHttpClient({ baseUrl: '/api/v1' });
  const transport = createAuthTransport({ client, getAuth: readAuthSnapshot });
  const api = createAuthApi(transport);
  beforeEach(() => mockAuth.resetAuthMock({ now: '2026-12-14T08:00:00Z' }));

  /** Sign in through the service on the transport and record the answer in the store, like the later auth flow will. */
  async function signInThroughTransport(username = 'raka_demo') {
    const result = await api.login({ username, password: MOCK_ONLY_SIGN_IN_PHRASE });
    expect(result.kind).toBe('signedIn');
    store().setSession(result.session);
    return result.session;
  }

  it('login is public (no Bearer); /me is authenticated and gets the token of the store', async () => {
    const seen = [];
    const listener = ({ request }) => seen.push({ path: new URL(request.url).pathname, authorization: request.headers.get('authorization') });
    server.events.on('request:start', listener);
    try {
      const session = await signInThroughTransport();
      const profile = await api.me();
      expect(profile).toMatchObject({ username: 'raka_demo', role: 'CUSTOMER' });
      expect(seen).toEqual([
        { path: '/api/v1/auth/login', authorization: null },
        { path: '/api/v1/me', authorization: `Bearer ${session.accessToken}` },
      ]);
    } finally {
      server.events.removeListener('request:start', listener);
    }
  });

  it('verify and refresh are public; logout is authenticated', async () => {
    const seen = [];
    const listener = ({ request }) => seen.push({ path: new URL(request.url).pathname, authorization: request.headers.get('authorization') });
    server.events.on('request:start', listener);
    try {
      const challenge = await api.login({ username: 'pengguna_baru', password: MOCK_ONLY_SIGN_IN_PHRASE });
      expect(challenge.kind).toBe('verificationRequired');
      const verified = await api.verifyCode({ challengeId: challenge.challenge.challengeId, code: '424242' });
      store().setSession(verified);
      const renewed = await api.refresh();
      expect(renewed.accessToken).not.toBe(verified.accessToken);
      await api.logout();
      expect(seen.map((entry) => [entry.path, entry.authorization !== null])).toEqual([
        ['/api/v1/auth/login', false],
        ['/api/v1/auth/login/verify', false],
        ['/api/v1/auth/refresh', false],
        ['/api/v1/auth/logout', true],
      ]);
      expect(seen[3].authorization).toBe(`Bearer ${verified.accessToken}`); // the store still holds the first token: no refresh orchestration yet
    } finally {
      server.events.removeListener('request:start', listener);
    }
  });

  it('the errors of the mock reach the caller unchanged: anonymous gets AUTH_REQUIRED from the server', async () => {
    const failure = await settle(api.me());
    expect(failure).toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
    expect(store().status).toBe('checking'); // the transport changes no state
  });

  it('a business request is authenticated too (the mock does not enforce it yet, but the header is there)', async () => {
    const session = await signInThroughTransport();
    let authorization = null;
    server.use(
      http.get('*/api/v1/accounts', ({ request }) => {
        authorization = request.headers.get('authorization');
        return HttpResponse.json({ data: [] });
      }),
    );
    await transport.get('/accounts', { auth: 'bearer' });
    expect(authorization).toBe(`Bearer ${session.accessToken}`);
  });

  it('an expired token: the server says TOKEN_EXPIRED and the transport does nothing about it', async () => {
    await signInThroughTransport();
    mockAuth.authClock.advance(900_000);
    const seen = [];
    const listener = ({ request }) => seen.push(request.url);
    server.events.on('request:start', listener);
    try {
      expect(await settle(api.me())).toMatchObject({ status: 401, code: 'TOKEN_EXPIRED' });
    } finally {
      server.events.removeListener('request:start', listener);
    }
    expect(seen).toHaveLength(1); // no refresh, no replay
    expect(store().status).toBe('authenticated');
  });

  it('after a sign-out the next /me has no token and the server refuses it', async () => {
    await signInThroughTransport();
    store().clearSession();
    expect(await settle(api.me())).toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
  });

  it('a second user signs in: requests carry the second token, and the first user\'s token is gone from the requests', async () => {
    const first = await signInThroughTransport('raka_demo');
    store().clearSession();
    const challenge = await api.login({ username: 'sinta_ops', password: MOCK_ONLY_SIGN_IN_PHRASE });
    store().setSession(await api.verifyCode({ challengeId: challenge.challenge.challengeId, code: '424242' }));
    const profile = await api.me();
    expect(profile.username).toBe('sinta_ops');
    expect(store().accessToken).not.toBe(first.accessToken);
  });

  it('scenario errors, a network failure and "slow" pass through the transport like through the client', async () => {
    await signInThroughTransport();
    setScenario({ name: 'error', status: 503, domains: ['auth'] });
    expect(await settle(api.me())).toMatchObject({ status: 503, code: 'DATABASE_BUSY', retryAfterSeconds: 2 });
    server.use(http.get('*/api/v1/me', () => HttpResponse.error()));
    expect((await settle(api.me())).code).toBe('NETWORK_ERROR');
  });

  it('an aborted authenticated request through MSW is REQUEST_ABORTED', async () => {
    await signInThroughTransport();
    const controller = new AbortController();
    controller.abort();
    expect((await settle(api.me({ signal: controller.signal }))).code).toBe('REQUEST_ABORTED');
  });

  it('the caller may still give the header itself (the service keeps accepting it)', async () => {
    const session = await signInThroughTransport();
    store().clearSession();
    const profile = await api.me({ headers: { Authorization: `Bearer ${session.accessToken}` } });
    expect(profile.username).toBe('raka_demo');
  });
});

describe('how the services classify their calls (read from what the service really sends)', () => {
  it('login, verify and refresh are "none"; logout and me are "bearer"', async () => {
    const calls = [];
    const spy = {
      get: async (path, options) => (calls.push(['GET', path, options.auth]), { data: { userId: 1, username: 'raka_demo', role: 'CUSTOMER', status: 'ACTIVE', email: null, emailVerified: false, staffRoles: [] }, status: 200 }),
      post: async (path, _body, options) => (calls.push(['POST', path, options.auth]), { data: null, status: 204 }),
    };
    const api = createAuthApi(spy);
    await settle(api.login({ username: 'raka_demo', password: 'x' }));
    await settle(api.verifyCode({ challengeId: 'A'.repeat(43), code: '123456' }));
    await settle(api.refresh());
    await api.logout();
    await api.me();
    expect(calls).toEqual([
      ['POST', '/auth/login', 'none'],
      ['POST', '/auth/login/verify', 'none'],
      ['POST', '/auth/refresh', 'none'],
      ['POST', '/auth/logout', 'bearer'],
      ['GET', '/me', 'bearer'],
    ]);
  });
});
