// @vitest-environment jsdom
import { act, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../mocks/auth/index.js';
import { MOCK_ONLY_SIGN_IN_PHRASE, MOCK_ONLY_VERIFICATION_CODE } from '../mocks/auth/credentials.js';
import { server } from '../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../stores/useAuthStore.js';
import { CUSTOMER, STAFF, STAFF_EXPIRED_ROLE, SYSTEM_USER, sessionOf } from '../test/authFixtures.js';
import { createFakeLockManager, installLocks } from '../test/fakeLocks.js';
import { setupMockServer } from '../test/mockServer.js';
import { currentLocation, rememberedPage, renderApp } from '../test/routerHelpers.jsx';
import { bootstrapSession, retryBootstrapVerification } from './authRefreshSetup.js';
import { getAuthApi } from './authServices.js';
import { REFRESH_LOCK_NAME } from './refreshLock.js';
import { SIGN_OUT_MARKER_KEY } from './signOutMarker.js';

setupMockServer();

const refreshPath = '/api/v1/auth/refresh';
const mePath = '/api/v1/me';
const loginPath = '/api/v1/auth/login';
const store = () => useAuthStore.getState();
const credentials = { username: CUSTOMER.username, password: MOCK_ONLY_SIGN_IN_PHRASE };
const errorResponse = (code, status, headers) => HttpResponse.json({ error: { code, message: 'test error' } }, { status, headers });
const seedMarker = () => localStorage.setItem(SIGN_OUT_MARKER_KEY, JSON.stringify({ v: 1, at: new Date().toISOString() }));
const tokenResponse = () => ({
  accessToken: 'restored-test-token', tokenType: 'Bearer',
  accessTokenExpiresAt: new Date(Date.now() + 900_000).toISOString(),
  refreshTokenExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
});

let manager;
let restoreLocks;
let requests;
const observe = ({ request }) => {
  requests.push({
    path: new URL(request.url).pathname, method: request.method,
    authorization: request.headers.get('Authorization'), holder: manager.holder(REFRESH_LOCK_NAME),
  });
};
const hits = (path) => requests.filter((request) => request.path === path);

beforeEach(() => {
  resetAuthStoreForTests();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  localStorage.clear();
  manager = createFakeLockManager();
  restoreLocks = installLocks(manager);
  requests = [];
  server.events.on('request:start', observe);
});

afterEach(() => {
  server.events.removeListener('request:start', observe);
  store().clearSession();
  resetAuthStoreForTests();
  restoreLocks();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  localStorage.clear();
});

async function establishCookie(username = CUSTOMER.username) {
  const app = getAuthApi();
  const login = await app.login({ ...credentials, username });
  const session = login.kind === 'signedIn'
    ? login.session
    : await app.verifyCode({ challengeId: login.challenge.challengeId, code: MOCK_ONLY_VERIFICATION_CODE });
  requests.length = 0;
  return session;
}

function assertNoPrivateState() {
  expect(store()).toMatchObject({ accessToken: null, user: null, sessionNotice: null });
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: 'Navigasi utama' })).not.toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: 'Navigasi staf' })).not.toBeInTheDocument();
}

describe('initial session restore through the real auth composition', () => {
  it('rotates the cookie once and waits for a verified customer profile before exposing the page', async () => {
    renderApp('/app/simulasi-dan-akun-asli');
    const initial = await establishCookie();
    const original = mockAuth.readRefreshCookie();
    const meStarted = Promise.withResolvers();
    const pendingMe = Promise.withResolvers();
    server.use(http.get('*' + mePath, async () => {
      meStarted.resolve();
      await pendingMe.promise;
    }, { once: true }));

    let flight;
    const commits = [];
    const unsubscribe = useAuthStore.subscribe((state) => {
      if (state.status === 'authenticated') commits.push(manager.holder(REFRESH_LOCK_NAME));
    });
    try {
      await act(async () => {
        flight = bootstrapSession();
        expect(bootstrapSession()).toBe(flight);
        await meStarted.promise;
      });
      expect(store().status).toBe('checking');
      assertNoPrivateState();
      expect(currentLocation()).toBe('/app/simulasi-dan-akun-asli');
      expect(requests.map(({ path }) => path)).toEqual([refreshPath, mePath]);
      expect(requests[0].holder).not.toBeNull();
      expect(requests[1].holder).toBe(requests[0].holder);
      expect(requests[0].authorization).toBeNull();
      expect(requests[1].authorization).not.toBe('Bearer ' + initial.accessToken);
      expect(mockAuth.readRefreshCookie()).not.toBe(original);

      await act(async () => {
        pendingMe.resolve();
        expect(await flight).toEqual({ kind: 'restored' });
      });
      expect(store()).toMatchObject({ status: 'authenticated', user: CUSTOMER });
      expect(requests[1].authorization).toBe('Bearer ' + store().accessToken);
      expect(commits).toEqual([requests[0].holder]);
      expect(screen.getByRole('heading', { name: 'Simulasi dan akun asli' })).toBeInTheDocument();
      expect(await bootstrapSession()).toEqual({ kind: 'skipped', status: 'authenticated' });
      // refresh and the profile only: the layout's own read of the Pantauan (Batch 10d) is not part of the session restore, and it carries the restored token.
      expect(requests.filter(({ path }) => path !== '/api/v1/watchlists' && path !== '/api/v1/notifications')).toHaveLength(2); // the layout's own reads (Pantauan, Batch 10d; the bell's notifications, Batch 17c) come after the restore
      for (const request of requests.filter(({ path }) => path === '/api/v1/watchlists' || path === '/api/v1/notifications')) expect(request.authorization).toBe('Bearer ' + store().accessToken);
      expect(localStorage.length + sessionStorage.length).toBe(0);
    } finally {
      unsubscribe();
      pendingMe.resolve();
      await flight;
    }
  });

  it.each([
    [STAFF, '/staff/panduan', true], // a staff page of plain text: the Dashboard (/staff) makes its own reads since UX-1B.3, which this test of the restore does not model
    [STAFF_EXPIRED_ROLE, '/staff', false],
    [STAFF, '/app', false],
    [SYSTEM_USER, '/app', false],
    [SYSTEM_USER, '/staff', false],
  ])('uses the verified role %j and staff grant expiry for %s', async (user, path, allowed) => {
    renderApp(path);
    server.use(
      http.post('*' + refreshPath, () => HttpResponse.json(tokenResponse())),
      http.get('*' + mePath, () => HttpResponse.json(user)),
    );
    await act(async () => expect(await bootstrapSession()).toEqual({ kind: 'restored' }));
    expect(store()).toMatchObject({ status: 'authenticated', user });
    if (allowed) expect(screen.getByRole('navigation', { name: 'Navigasi staf' })).toBeInTheDocument();
    else expect(screen.getByText('Anda tidak memiliki akses')).toBeInTheDocument();
    expect(hits(refreshPath)).toHaveLength(1);
  });

  it('redirects to login without a session-ended notice when the backend has no cookie', async () => {
    renderApp('/app/simulasi-dan-akun-asli');
    expect(mockAuth.readRefreshCookie()).toBeNull();
    await act(async () => expect(await bootstrapSession()).toMatchObject({ kind: 'noSession', code: 'REFRESH_TOKEN_INVALID' }));
    expect(store().status).toBe('anonymous');
    assertNoPrivateState();
    expect(currentLocation()).toBe('/login');
    expect(rememberedPage()).toBe('/app/simulasi-dan-akun-asli');
    expect(requests.map(({ path }) => path)).toEqual([refreshPath]);
  });

  it('reads a marker another tab created before lock grant and skips the refresh', async () => {
    renderApp('/app');
    await establishCookie();
    const otherTab = Promise.withResolvers();
    const held = manager.request(REFRESH_LOCK_NAME, () => otherTab.promise);

    try {
      await act(async () => {
        const pending = bootstrapSession();
        await vi.waitFor(() => expect(manager.waiting(REFRESH_LOCK_NAME)).toBe(1));
        seedMarker();
        otherTab.resolve();
        expect(await pending).toEqual({ kind: 'markerBlocked', markerStatus: 'valid' });
      });
      expect(store().status).toBe('anonymous');
      assertNoPrivateState();
      expect(hits(refreshPath)).toHaveLength(0);
      expect(localStorage.getItem(SIGN_OUT_MARKER_KEY)).not.toBeNull();
    } finally {
      otherTab.resolve();
      await held;
    }
  });
});

describe('bootstrap failure and verification-only retry', () => {
  it.each([
    ['HTTP 500', () => errorResponse('INTERNAL_ERROR', 500), 'INTERNAL_ERROR'],
    ['HTTP 503', () => errorResponse('SERVICE_UNAVAILABLE', 503), 'SERVICE_UNAVAILABLE'],
    ['network failure', () => HttpResponse.error(), 'NETWORK_ERROR'],
    ['malformed refresh data', () => HttpResponse.json({ accessToken: 'missing-expiry' }), 'INVALID_RESPONSE'],
  ])('preserves the refresh hold after %s with no second POST', async (_label, respond, code) => {
    renderApp('/app/simulasi-dan-akun-asli');
    server.use(http.post('*' + refreshPath, respond));
    await act(async () => {
      expect(await bootstrapSession()).toMatchObject({ kind: 'sessionUnavailable', code });
    });
    expect(store().status).toBe('temporarilyUnavailable');
    assertNoPrivateState();
    expect(screen.getByRole('heading', { name: 'Layanan belum dapat dihubungi' })).toBeInTheDocument();
    expect(await bootstrapSession()).toEqual({ kind: 'skipped', status: 'temporarilyUnavailable' });
    expect(await retryBootstrapVerification()).toMatchObject({ kind: 'sessionUnavailable', code });
    expect(requests.map(({ path }) => path)).toEqual([refreshPath]);
  });

  it('distinguishes a refresh transport timeout and keeps its uncertain hold', async () => {
    renderApp('/app');
    const transport = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new DOMException('deadline', 'TimeoutError'));
    await act(async () => {
      expect(await bootstrapSession()).toMatchObject({ kind: 'sessionUnavailable', code: 'REQUEST_TIMEOUT', outcomeUncertain: true });
    });
    expect(await retryBootstrapVerification()).toMatchObject({ code: 'REQUEST_TIMEOUT', outcomeUncertain: true });
    expect(transport).toHaveBeenCalledExactlyOnceWith('/api/v1/auth/refresh', expect.objectContaining({ method: 'POST' }));
    assertNoPrivateState();
  });

  it('uses the R4 token after Retry-After without issuing another refresh', async () => {
    renderApp('/app');
    await establishCookie();
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    server.use(http.get('*' + mePath, () => errorResponse('SERVICE_UNAVAILABLE', 503, { 'Retry-After': '2' }), { once: true }));

    await act(async () => {
      expect(await bootstrapSession()).toMatchObject({ kind: 'sessionUnavailable', code: 'SERVICE_UNAVAILABLE', retryAfterSeconds: 2 });
    });
    expect(store().status).toBe('temporarilyUnavailable');
    assertNoPrivateState();
    expect(await bootstrapSession()).toEqual({ kind: 'skipped', status: 'temporarilyUnavailable' });
    await act(async () => expect(await retryBootstrapVerification()).toMatchObject({ code: 'VERIFICATION_DEFERRED', retryAfterSeconds: 2 }));
    expect(requests.map(({ path }) => path)).toEqual([refreshPath, mePath]);

    clock.mockReturnValue(now + 2_000);
    await act(async () => {
      const retry = retryBootstrapVerification();
      expect(retryBootstrapVerification()).toBe(retry);
      expect(await retry).toEqual({ kind: 'restored' });
    });
    expect(hits(refreshPath)).toHaveLength(1);
    expect(hits(mePath)).toHaveLength(2);
    expect(hits(mePath)[0].authorization).toBe(hits(mePath)[1].authorization);
    expect(hits(mePath)[0].holder).not.toBe(hits(mePath)[1].holder);
    expect(store()).toMatchObject({ status: 'authenticated', user: CUSTOMER });
  });

  it('exhausts verification without another POST and keeps the private route hidden', async () => {
    renderApp('/app');
    server.use(
      http.post('*' + refreshPath, () => HttpResponse.json(tokenResponse())),
      http.get('*' + mePath, () => errorResponse('INTERNAL_ERROR', 500)),
    );
    await act(async () => expect(await bootstrapSession()).toMatchObject({ code: 'INTERNAL_ERROR' }));
    expect(await retryBootstrapVerification()).toMatchObject({ code: 'INTERNAL_ERROR' });
    expect(await retryBootstrapVerification()).toMatchObject({ code: 'VERIFICATION_EXHAUSTED' });
    expect(await retryBootstrapVerification()).toMatchObject({ code: 'VERIFICATION_EXHAUSTED' });
    expect(hits(refreshPath)).toHaveLength(1);
    expect(hits(mePath)).toHaveLength(3);
    expect(store().status).toBe('temporarilyUnavailable');
    assertNoPrivateState();
  });

  it('discards an expired R4 token without contacting /me again or rotating the cookie', async () => {
    renderApp('/app');
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    server.use(
      http.post('*' + refreshPath, () => HttpResponse.json({ ...tokenResponse(), accessTokenExpiresAt: new Date(now + 1000).toISOString() })),
      http.get('*' + mePath, () => errorResponse('SERVICE_UNAVAILABLE', 503)),
    );
    await act(async () => expect(await bootstrapSession()).toMatchObject({ code: 'SERVICE_UNAVAILABLE' }));
    clock.mockReturnValue(now + 1000);
    expect(await retryBootstrapVerification()).toMatchObject({ kind: 'sessionUnavailable', code: 'TOKEN_EXPIRED' });
    expect(requests.map(({ path }) => path)).toEqual([refreshPath, mePath]);
    assertNoPrivateState();
  });

  it('checks the marker again before an explicit R4 verification', async () => {
    renderApp('/app');
    server.use(
      http.post('*' + refreshPath, () => HttpResponse.json(tokenResponse())),
      http.get('*' + mePath, () => errorResponse('SERVICE_UNAVAILABLE', 503)),
    );
    await act(async () => expect(await bootstrapSession()).toMatchObject({ kind: 'sessionUnavailable' }));
    seedMarker();
    await act(async () => expect(await retryBootstrapVerification()).toEqual({ kind: 'markerBlocked', markerStatus: 'valid' }));
    expect(requests.map(({ path }) => path)).toEqual([refreshPath, mePath]);
    expect(store().status).toBe('anonymous');
    assertNoPrivateState();
  });

  it.each([
    ['expired access token', () => errorResponse('TOKEN_EXPIRED', 401), 'noSession', 'anonymous'],
    ['malformed identity', () => HttpResponse.json({ ...CUSTOMER, staffRoles: null }), 'sessionUnavailable', 'temporarilyUnavailable'],
  ])('rejects %s from /me without accepting the token', async (_label, respond, kind, status) => {
    renderApp('/app');
    server.use(http.post('*' + refreshPath, () => HttpResponse.json(tokenResponse())), http.get('*' + mePath, respond));
    await act(async () => expect(await bootstrapSession()).toMatchObject({ kind }));
    expect(store().status).toBe(status);
    assertNoPrivateState();
    expect(requests.map(({ path }) => path)).toEqual([refreshPath, mePath]);
  });
});

describe('in-flight generation and login ordering', () => {
  it.each([refreshPath, mePath])('discards a result after account switch while %s is pending', async (blockedPath) => {
    const hold = Promise.withResolvers();
    const entered = Promise.withResolvers();
    server.use(
      http.post('*' + refreshPath, async () => {
        if (blockedPath === refreshPath) { entered.resolve(); await hold.promise; }
        return HttpResponse.json(tokenResponse());
      }),
      http.get('*' + mePath, async () => {
        if (blockedPath === mePath) { entered.resolve(); await hold.promise; }
        return HttpResponse.json(CUSTOMER);
      }),
    );
    const old = bootstrapSession();
    try {
      await entered.promise;
      store().setSession(sessionOf(STAFF, { accessToken: 'new-explicit-login' }));
      hold.resolve();
      expect(await old).toEqual({ kind: 'generationChanged' });
      expect(store()).toMatchObject({ accessToken: 'new-explicit-login', user: STAFF, sessionNotice: null });
      expect(requests.map(({ path }) => path)).toEqual(blockedPath === refreshPath ? [refreshPath] : [refreshPath, mePath]);
    } finally {
      hold.resolve();
      await old;
    }
  });

  it('does not allow login to dispatch while bootstrap is verifying under the same lock', async () => {
    await establishCookie();
    const checking = Promise.withResolvers();
    const response = Promise.withResolvers();
    server.use(http.get('*' + mePath, async () => { checking.resolve(); await response.promise; }));
    const restoring = bootstrapSession();

    try {
      await checking.promise;
      const signingIn = getAuthApi().login(credentials);
      await vi.waitFor(() => expect(manager.waiting(REFRESH_LOCK_NAME)).toBe(1));
      expect(hits(loginPath)).toHaveLength(0);
      response.resolve();
      expect(await restoring).toEqual({ kind: 'restored' });
      // This login was queued for the older bootstrap generation and cannot replace it.
      await expect(signingIn).rejects.toMatchObject({ code: 'REQUEST_ABORTED' });
      expect(hits(loginPath)).toHaveLength(0);
      expect(requests.map(({ path }) => path)).toEqual([refreshPath, mePath]);
    } finally {
      response.resolve();
      await restoring;
    }
  });
});
