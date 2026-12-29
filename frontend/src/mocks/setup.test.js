// @vitest-environment jsdom
import { getResponse, http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { createHttpClient } from '../services/httpClient.js';
import { setupMockServer } from '../test/mockServer.js';
import { signInForBearer } from '../test/mockSignIn.js';
import { errorStatusHandler, startMockWorker } from './browser.js';
import { getScenario, resetScenario } from './scenarios.js';
import { isApiRequest, onUnhandledFrame } from './unhandled.js';

const server = setupMockServer();
const client = createHttpClient({ baseUrl: '/api/v1' });
const fail = async (promise) =>
  promise.then(
    () => {
      throw new Error('expected a rejection');
    },
    (error) => error,
  );

describe('the test server', () => {
  it('answers a request through the real Batch 4 HTTP client', async () => {
    const { headers } = await signInForBearer(client);
    const result = await client.get('/me', { headers });
    expect(result.status).toBe(200);
    expect(result.data.username).toBe('raka_demo');
  });

  it('also matches an absolute base URL', async () => {
    const absolute = createHttpClient({ baseUrl: 'http://localhost:3000/api/v1' });
    expect((await absolute.get('/accounts')).status).toBe(200);
  });

  it('a runtime override applies in this test...', async () => {
    server.use(http.get('*/api/v1/me', () => HttpResponse.json({ userId: 42 })));
    expect((await client.get('/me')).data).toEqual({ userId: 42 });
  });

  it('...and is gone in the next one (handlers are reset between tests)', async () => {
    const { headers } = await signInForBearer(client);
    expect((await client.get('/me', { headers })).data.userId).toBe(1);
  });
});

describe('an API request without a handler never reaches a real backend', () => {
  it('fails as NETWORK_ERROR and is reported as unhandled', async () => {
    const unhandled = [];
    const listener = ({ request }) => unhandled.push(new URL(request.url).pathname);
    server.events.on('request:unhandled', listener);
    const error = await fail(client.get('/not-in-the-contract'));
    server.events.removeListener('request:unhandled', listener);
    expect(error).toMatchObject({ name: 'AppError', code: 'NETWORK_ERROR' });
    expect(unhandled).toEqual(['/api/v1/not-in-the-contract']);
  });

  it('a base path that is not /api/v1 is not mocked either', async () => {
    const other = createHttpClient({ baseUrl: '/other/v2' });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await fail(other.get('/me'));
    // The request was not answered by a handler: nothing in the mock layer serves /other/v2.
    expect(fetchSpy).toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('isApiRequest recognises only /api paths', () => {
    expect(isApiRequest('http://localhost:5173/api/v1/me')).toBe(true);
    expect(isApiRequest('/api/v1/me')).toBe(true);
    expect(isApiRequest('/api')).toBe(true);
    expect(isApiRequest('/apiary')).toBe(false);
    expect(isApiRequest('/src/main.jsx')).toBe(false);
    expect(isApiRequest('http://localhost/assets/api/x.js')).toBe(false);
    expect(isApiRequest('')).toBe(false);
  });

  it('onUnhandledFrame errors for an API request, and lets everything else pass', () => {
    const defaults = { error: vi.fn(), warn: vi.fn() };
    const frame = (url, protocol = 'http') => ({ protocol, data: { request: { url } } });
    expect(() => onUnhandledFrame({ frame: frame('http://localhost/api/v1/x'), defaults })).toThrow(expect.objectContaining({ type: 'error' })); // printing alone would let it through
    expect(defaults.error).toHaveBeenCalledTimes(1);
    onUnhandledFrame({ frame: frame('http://localhost/src/App.jsx'), defaults });
    onUnhandledFrame({ frame: frame('http://localhost/api/v1/x', 'ws'), defaults });
    onUnhandledFrame({ frame: { protocol: 'http', data: {} }, defaults });
    expect(defaults.error).toHaveBeenCalledTimes(1);
    expect(defaults.warn).not.toHaveBeenCalled();
  });
});

describe('the browser prints nothing for an error of the demo', () => {
  const answer = (path) => getResponse([errorStatusHandler], new Request(`http://localhost/api/v1${path}`));

  it('an error goes out as 200, and the HTTP client reads its status and code from it', async () => {
    const response = await answer('/me');
    expect(response.status).toBe(200);
    const demo = createHttpClient({ baseUrl: '/api/v1', fetch: async () => response });
    expect(await fail(demo.get('/me'))).toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
  });

  it('a good answer stays as it is, and a request nobody answers is still unhandled', async () => {
    const good = await answer('/legal');
    expect(good.status).toBe(200);
    expect(good.headers.has('X-Error-Status')).toBe(false);
    expect(await answer('/not-in-the-contract')).toBeUndefined();
  });
});

describe('startMockWorker', () => {
  const fakeWorker = () => ({ start: vi.fn().mockResolvedValue(undefined) });

  it('starts the worker quiet (no MSW lines in the console), with the unhandled-request rule and the service worker file under the base path', async () => {
    const mockWorker = fakeWorker();
    await startMockWorker({ baseUrl: '/app/', search: '', target: {}, mockWorker });
    expect(mockWorker.start).toHaveBeenCalledWith({ quiet: true, onUnhandledFrame, serviceWorker: { url: '/app/mockServiceWorker.js' } });
  });

  it('installs frozen developer controls on the window', async () => {
    const target = {};
    await startMockWorker({ baseUrl: '/', search: '', target, mockWorker: fakeWorker() });
    expect(Object.isFrozen(target.bionsMock)).toBe(true);
    expect(target.bionsMock.scenarios).toEqual(['success', 'slow', 'error', 'empty', 'refreshServiceError']);
    target.bionsMock.setScenario('empty');
    expect(getScenario().name).toBe('empty');
    target.bionsMock.resetScenario();
    expect(getScenario().name).toBe('success');
  });

  it('exposes resetAuth on the window, and nothing that reveals a token, a cookie or a credential', async () => {
    const { createSession, issueAccessToken, readRefreshCookie, setRefreshCookie } = await import('./auth/index.js');
    const target = {};
    await startMockWorker({ baseUrl: '/', search: '', target, mockWorker: fakeWorker() });
    expect(Object.keys(target.bionsMock).sort()).toEqual(['getScenario', 'resetAuth', 'resetCommunity', 'resetNotifications', 'resetOrderPlacement', 'resetOrderSimulation', 'resetScenario', 'resetSettings', 'resetWatchlists', 'scenarios', 'setScenario']);
    createSession({ userId: 1 });
    issueAccessToken(1);
    setRefreshCookie('mock-refresh.1.1');
    target.bionsMock.resetAuth();
    expect(readRefreshCookie()).toBeNull();
    expect(JSON.stringify(Object.keys(target))).not.toMatch(/token|cookie|credential|phrase/i);
  });

  it('starting the mock worker forgets any earlier mock session', async () => {
    const { createSession, listSessions } = await import('./auth/index.js');
    createSession({ userId: 1 });
    await startMockWorker({ baseUrl: '/', search: '', target: {}, mockWorker: fakeWorker() });
    expect(listSessions()).toEqual([]);
  });

  it('reads ?mockScenario= from the address', async () => {
    await startMockWorker({ baseUrl: '/', search: '?mockScenario=slow', target: {}, mockWorker: fakeWorker() });
    expect(getScenario().name).toBe('slow');
    resetScenario();
  });

  it('ignores an unknown ?mockScenario= with a warning instead of crashing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await startMockWorker({ baseUrl: '/', search: '?mockScenario=chaos', target: {}, mockWorker: fakeWorker() });
    expect(getScenario().name).toBe('success');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('does not touch the window when there is none', async () => {
    await expect(startMockWorker({ baseUrl: '/', search: '', target: undefined, mockWorker: fakeWorker() })).resolves.toBeDefined();
  });
});

describe('Batch 4 HTTP client against the mock', () => {
  it('turns an error envelope into an AppError with code, status, request id and details', async () => {
    const error = await fail(client.get('/orders', { query: { accountId: 1, status: 'NOPE' } }));
    expect(error).toMatchObject({ name: 'AppError', status: 400, code: 'VALIDATION_FAILED' });
    expect(error.requestId).toBe('mock-req-000001');
  });

  it('never retries on its own: a 503 is one request', async () => {
    let hits = 0;
    server.use(
      http.get('*/api/v1/me', () => {
        hits += 1;
        return HttpResponse.json({ error: { code: 'DATABASE_BUSY', message: 'busy', details: [], requestId: 'r1' } }, { status: 503, headers: { 'Retry-After': '2' } });
      }),
    );
    const error = await fail(client.get('/me'));
    expect(error).toMatchObject({ status: 503, code: 'DATABASE_BUSY', retryAfterSeconds: 2 });
    expect(hits).toBe(1);
  });

  it('keeps money as strings end to end', async () => {
    const { data } = await client.get('/accounts/1/cash');
    expect(typeof data.buyingPower).toBe('string');
    expect(data.buyingPower).toBe('3427155.50');
  });
});
