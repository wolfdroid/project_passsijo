// @vitest-environment jsdom
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { MOCK_ONLY_SIGN_IN_PHRASE, MOCK_ONLY_VERIFICATION_CODE } from '../../mocks/auth/credentials.js';
import { server } from '../../mocks/server.js';
import { getSignInFlow } from '../../services/authServices.js';
import { SIGN_OUT_MARKER_KEY } from '../../services/signOutMarker.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { STAFF, sessionOf } from '../../test/authFixtures.js';
import { createFakeLockManager, installLocks } from '../../test/fakeLocks.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentLocation, rememberedPage, renderApp } from '../../test/routerHelpers.jsx';

setupMockServer();

const paths = { refresh: '/api/v1/auth/refresh', me: '/api/v1/me', logout: '/api/v1/auth/logout' };
const store = () => useAuthStore.getState();
const errorResponse = (code, status) => HttpResponse.json({ error: { code, message: 'server text that must not be shown' } }, { status });
const ORDERS_NOTE = 'Order yang sudah dikirim tetap berjalan. Statusnya bisa dicek saat Anda masuk lagi.';

let restoreLocks;
let requests;
const observe = ({ request }) => {
  requests.push({ path: new URL(request.url).pathname, method: request.method, authorization: request.headers.get('Authorization') });
};
const hits = (path) => requests.filter((request) => request.path === path);
// The Beranda (Batch 9b) makes its own reads while it is on screen; these tests are about the requests of signing out.
const isAuthRequest = (path) => /\/api\/v1\/(auth\/|me$)/.test(path);
const sequence = () => requests.map(({ path }) => path).filter(isAuthRequest);

beforeEach(() => {
  resetAuthStoreForTests();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  localStorage.clear();
  restoreLocks = installLocks(createFakeLockManager());
  requests = [];
  server.events.on('request:start', observe);
});

afterEach(() => {
  server.events.removeListener('request:start', observe);
  resetAuthStoreForTests();
  restoreLocks();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  localStorage.clear();
});

/** A real session through the real sign-in flow and the mock API (so a real refresh cookie exists in the mock), then the private page. */
async function establish(username, home) {
  renderApp('/login', { status: 'anonymous' });
  await act(async () => {
    const flow = getSignInFlow();
    const outcome = await flow.signIn({ username, password: MOCK_ONLY_SIGN_IN_PHRASE });
    if (outcome.kind === 'verificationRequired') {
      await flow.verifyDevice({ challengeId: store().challenge.challengeId, code: MOCK_ONLY_VERIFICATION_CODE });
    }
  });
  await waitFor(() => expect(currentLocation()).toBe(home));
  requests.length = 0;
}

const exitCustomer = async (user) => {
  await user.click(screen.getByRole('button', { name: 'Menu akun' }));
  await user.click(screen.getByRole('button', { name: 'Keluar' }));
};
const exitStaff = (user) => user.click(screen.getByRole('button', { name: 'Keluar' }));

/** What was sent besides the profile card, which reads the profile each time the account panel opens. Signing out must add nothing to it. */
const sentForTheExit = () => requests.filter((request) => !/\/(me\/profile|profiles\/[a-z0-9_]+)$/.test(request.path));

/** The message of the exit. The Beranda's cards may show alerts of their own (a failed read), so it is found by its words. */
const exitAlert = () => waitFor(() => {
  const found = screen.getAllByRole('alert').find((element) => /Anda masih masuk/.test(element.textContent));
  expect(found).toBeDefined();
  return found;
}).then(() => screen.getAllByRole('alert').find((element) => /Anda masih masuk/.test(element.textContent)));

const noPrivateDom = () => {
  expect(screen.queryByRole('navigation', { name: 'Navigasi utama' })).not.toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: 'Navigasi staf' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Menu akun' })).not.toBeInTheDocument();
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
};

describe('a confirmed exit (HTTP 204)', () => {
  it('customer: the service runs (fresh refresh, /me, one logout), the user lands on /login with the s33 notice, and nothing private is left', async () => {
    const user = userEvent.setup();
    await establish('raka_demo', '/app');
    await exitCustomer(user);
    expect(await screen.findByRole('heading', { level: 1, name: 'Masuk' })).toBeInTheDocument();
    expect(sequence()).toEqual([paths.refresh, paths.me, paths.logout]);
    expect(hits(paths.logout)[0].authorization).toMatch(/^Bearer /);
    expect(currentLocation()).toBe('/login');
    expect(rememberedPage()).toBeNull(); // the next person at this browser does not see or get the last page
    const notice = screen.getByText('Anda sudah keluar.').closest('[role="status"]');
    expect(notice).toHaveTextContent(ORDERS_NOTE);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(); // not an expired session
    noPrivateDom();
    expect(store()).toMatchObject({ status: 'anonymous', user: null, accessToken: null, sessionNotice: { kind: 'signedOut', reason: 'SIGNED_OUT' } });
    expect(localStorage.getItem(SIGN_OUT_MARKER_KEY)).toBeNull(); // removed after a confirmed exit
    expect(sessionStorage.length).toBe(0);
  });

  it('staff: same, from the sidebar, back to /login', async () => {
    const user = userEvent.setup();
    await establish('sinta_ops', '/staff');
    await exitStaff(user);
    expect(await screen.findByRole('heading', { level: 1, name: 'Masuk' })).toBeInTheDocument();
    expect(sequence()).toEqual([paths.refresh, paths.me, paths.logout]);
    expect(screen.getByText('Anda sudah keluar.')).toBeInTheDocument();
    noPrivateDom();
    expect(store().status).toBe('anonymous');
  });

  it('there is no redirect loop: the location is stable and nothing else is requested', async () => {
    const user = userEvent.setup();
    await establish('raka_demo', '/app');
    await exitCustomer(user);
    await screen.findByRole('heading', { level: 1, name: 'Masuk' });
    const where = currentLocation();
    const count = requests.length;
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 80)); });
    expect(currentLocation()).toBe(where);
    expect(requests).toHaveLength(count);
  });

  it('the user can sign in again afterwards (the notice goes away with the new session)', async () => {
    const user = userEvent.setup();
    await establish('raka_demo', '/app');
    await exitCustomer(user);
    await screen.findByRole('heading', { level: 1, name: 'Masuk' });
    await user.type(screen.getByLabelText(/Nama pengguna/), 'raka_demo');
    await user.type(screen.getByLabelText(/^Sandi/), MOCK_ONLY_SIGN_IN_PHRASE);
    await user.click(screen.getByRole('button', { name: 'Masuk' }));
    await waitFor(() => expect(currentLocation()).toBe('/app'));
    expect(store()).toMatchObject({ status: 'authenticated', sessionNotice: null });
  });

  it('never calls the raw logout of authApi from the screen (one POST /auth/logout, through the lock, after the marker was written)', async () => {
    const user = userEvent.setup();
    await establish('raka_demo', '/app');
    let markerAtLogout = 'not seen';
    server.use(http.post('*' + paths.logout, () => {
      markerAtLogout = localStorage.getItem(SIGN_OUT_MARKER_KEY);
      return new HttpResponse(null, { status: 204 });
    }, { once: true }));
    await exitCustomer(user);
    await screen.findByRole('heading', { level: 1, name: 'Masuk' });
    expect(JSON.parse(markerAtLogout)).toMatchObject({ v: 1 }); // written BEFORE the request, as the policy requires
    expect(hits(paths.logout)).toHaveLength(1);
  });
});

describe('an exit the server did not simply confirm', () => {
  it('SESSION_ENDED: the server says the session had already ended; local end, plain notice, no dialog, no second logout, marker kept', async () => {
    const user = userEvent.setup();
    await establish('raka_demo', '/app');
    server.use(http.post('*' + paths.logout, () => errorResponse('SESSION_ENDED', 401), { once: true }));
    await exitCustomer(user);
    await screen.findByRole('heading', { level: 1, name: 'Masuk' });
    expect(screen.getByText('Sesi Anda berakhir. Masuk lagi untuk melanjutkan.')).toBeInTheDocument();
    expect(screen.queryByText(ORDERS_NOTE)).not.toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(hits(paths.logout)).toHaveLength(1);
    expect(localStorage.getItem(SIGN_OUT_MARKER_KEY)).not.toBeNull(); // retained by policy
    expect(store().status).toBe('anonymous');
  });

  it.each([
    ['HTTP 500', () => errorResponse('INTERNAL_ERROR', 500)],
    ['HTTP 503', () => errorResponse('SERVICE_UNAVAILABLE', 503)],
    ['a network failure after the request was sent', () => HttpResponse.error()],
  ])('%s: the local session ends, the page says the server has not confirmed, nothing is retried, the marker stays', async (_name, reply) => {
    const user = userEvent.setup();
    await establish('raka_demo', '/app');
    server.use(http.post('*' + paths.logout, reply));
    await exitCustomer(user);
    await screen.findByRole('heading', { level: 1, name: 'Masuk' });
    const notice = screen.getByText(/Server belum mengonfirmasi bahwa sesi telah berakhir/).closest('[role="status"]');
    expect(notice).toHaveTextContent('Anda sudah keluar dari aplikasi.');
    expect(screen.queryByText('Anda sudah keluar.')).not.toBeInTheDocument();
    expect(store()).toMatchObject({ status: 'anonymous', accessToken: null, sessionNotice: { kind: 'signOutUnconfirmed' } });
    expect(hits(paths.logout)).toHaveLength(1);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 60)); });
    expect(hits(paths.logout)).toHaveLength(1); // no automatic retry
    expect(hits(paths.refresh)).toHaveLength(1); // no bootstrap to bring the session back
    expect(localStorage.getItem(SIGN_OUT_MARKER_KEY)).not.toBeNull();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    noPrivateDom();
  });

  it('after an unconfirmed exit, signing in again removes the marker through the approved sign-in path (not by hand)', async () => {
    const user = userEvent.setup();
    await establish('raka_demo', '/app');
    server.use(http.post('*' + paths.logout, () => errorResponse('SERVICE_UNAVAILABLE', 503), { once: true }));
    await exitCustomer(user);
    await screen.findByRole('heading', { level: 1, name: 'Masuk' });
    expect(localStorage.getItem(SIGN_OUT_MARKER_KEY)).not.toBeNull();
    await user.type(screen.getByLabelText(/Nama pengguna/), 'raka_demo');
    await user.type(screen.getByLabelText(/^Sandi/), MOCK_ONLY_SIGN_IN_PHRASE);
    await user.click(screen.getByRole('button', { name: 'Masuk' }));
    await waitFor(() => expect(store().status).toBe('authenticated'));
    expect(localStorage.getItem(SIGN_OUT_MARKER_KEY)).toBeNull();
  });
});

describe('an exit that could not start: the user stays signed in on the same page', () => {
  const stillThere = (where) => {
    expect(store()).toMatchObject({ status: 'authenticated', sessionNotice: null });
    expect(store().accessToken).not.toBeNull();
    expect(currentLocation()).toBe(where);
    expect(screen.getByRole('button', { name: 'Menu akun' })).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  };

  it('the refresh before the exit fails (503): nothing is sent, no local fallback, no marker left, a clear message', async () => {
    const user = userEvent.setup();
    await establish('raka_demo', '/app');
    server.use(http.post('*' + paths.refresh, () => errorResponse('SERVICE_UNAVAILABLE', 503)));
    await exitCustomer(user);
    const alert = await exitAlert();
    expect(alert).toHaveTextContent('Keluar belum berhasil dijalankan. Anda masih masuk.');
    expect(alert).not.toHaveTextContent(/server text|503|token|cookie/i);
    expect(hits(paths.logout)).toHaveLength(0);
    expect(localStorage.getItem(SIGN_OUT_MARKER_KEY)).toBeNull();
    stillThere('/app');
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 60)); });
    expect(hits(paths.refresh)).toHaveLength(1); // no automatic retry
  });

  it('the identity check before the exit fails: nothing is sent', async () => {
    const user = userEvent.setup();
    await establish('raka_demo', '/app');
    server.use(http.get('*' + paths.me, () => errorResponse('SERVICE_UNAVAILABLE', 503), { once: true }));
    await exitCustomer(user);
    expect(await exitAlert()).toHaveTextContent('Anda masih masuk.');
    expect(hits(paths.logout)).toHaveLength(0);
    stillThere('/app');
  });

  it('the marker can not be read: stops before any request', async () => {
    const user = userEvent.setup();
    await establish('raka_demo', '/app');
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('denied', 'SecurityError'); });
    await exitCustomer(user);
    expect(await exitAlert()).toHaveTextContent(/tidak mengizinkan penyimpanan.*Anda masih masuk/);
    expect(sentForTheExit()).toEqual([]);
    stillThere('/app');
  });

  it('a marker of an earlier exit blocks the new one: nothing is sent, the user is told to reload', async () => {
    const user = userEvent.setup();
    await establish('raka_demo', '/app');
    localStorage.setItem(SIGN_OUT_MARKER_KEY, JSON.stringify({ v: 1, at: new Date().toISOString() }));
    await exitCustomer(user);
    expect(await exitAlert()).toHaveTextContent(/proses keluar sebelumnya belum selesai.*Muat ulang/);
    expect(sentForTheExit()).toEqual([]);
    expect(localStorage.getItem(SIGN_OUT_MARKER_KEY)).not.toBeNull(); // the screen does not remove it
    stillThere('/app');
  });

  it('the marker can not be written: refresh and identity ran, but the logout was not sent', async () => {
    const user = userEvent.setup();
    await establish('raka_demo', '/app');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('quota', 'QuotaExceededError'); });
    await exitCustomer(user);
    expect(await exitAlert()).toHaveTextContent(/tidak mengizinkan penyimpanan.*Anda masih masuk/);
    expect(sequence()).toEqual([paths.refresh, paths.me]);
    stillThere('/app');
  });

  it('Web Locks are not available: the exit is not run without the lock (no fallback)', async () => {
    const user = userEvent.setup();
    await establish('raka_demo', '/app');
    restoreLocks();
    restoreLocks = installLocks(undefined);
    await exitCustomer(user);
    expect(await exitAlert()).toHaveTextContent(/tidak dapat dijalankan dengan aman.*Anda masih masuk/);
    expect(sentForTheExit()).toEqual([]);
    stillThere('/app');
  });

  it('the staff sidebar shows the same message', async () => {
    const user = userEvent.setup();
    await establish('sinta_ops', '/staff');
    server.use(http.post('*' + paths.refresh, () => HttpResponse.error()));
    await exitStaff(user);
    expect(await exitAlert()).toHaveTextContent('Anda masih masuk.');
    expect(store().status).toBe('authenticated');
    expect(currentLocation()).toBe('/staff');
    expect(screen.getByRole('navigation', { name: 'Navigasi staf' })).toBeInTheDocument();
  });

  it('the user can press again after the failure: a new exit, not a hidden retry', async () => {
    const user = userEvent.setup();
    await establish('raka_demo', '/app');
    server.use(http.post('*' + paths.refresh, () => errorResponse('SERVICE_UNAVAILABLE', 503), { once: true }));
    await exitCustomer(user);
    await exitAlert();
    await user.click(screen.getByRole('button', { name: 'Keluar' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Masuk' })).toBeInTheDocument();
    expect(hits(paths.logout)).toHaveLength(1);
  });
});

describe('the cookie belongs to another user', () => {
  it('nothing is sent; the local session ends as a session problem (the approved dialog), not as a confirmed exit', async () => {
    const user = userEvent.setup();
    await establish('raka_demo', '/app');
    server.use(http.get('*' + paths.me, () => HttpResponse.json({ ...STAFF, userId: 99, staffRoles: [] }), { once: true }));
    await exitCustomer(user);
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    expect(hits(paths.logout)).toHaveLength(0);
    expect(store()).toMatchObject({ status: 'anonymous', user: null, accessToken: null });
    expect(screen.queryByRole('navigation', { name: 'Navigasi utama' })).not.toBeInTheDocument();
  });
});

describe('concurrency', () => {
  it('two presses send one logout', async () => {
    const user = userEvent.setup();
    await establish('raka_demo', '/app');
    const gate = Promise.withResolvers();
    const started = Promise.withResolvers();
    server.use(http.post('*' + paths.logout, async () => {
      started.resolve();
      await gate.promise;
      return new HttpResponse(null, { status: 204 });
    }));
    await user.click(screen.getByRole('button', { name: 'Menu akun' }));
    await user.click(screen.getByRole('button', { name: 'Keluar' }));
    await started.promise;
    await user.click(screen.getByRole('button', { name: /Sedang keluar/ }));
    expect(screen.getByRole('button', { name: /Sedang keluar/ })).toHaveAttribute('aria-busy', 'true');
    gate.resolve();
    await screen.findByRole('heading', { level: 1, name: 'Masuk' });
    expect(hits(paths.logout)).toHaveLength(1);
    expect(hits(paths.refresh)).toHaveLength(1);
  });

  it('an old answer never ends a newer session: the new user stays signed in, and nothing is shown about the old exit', async () => {
    const user = userEvent.setup();
    await establish('raka_demo', '/app');
    const gate = Promise.withResolvers();
    const started = Promise.withResolvers();
    server.use(http.post('*' + paths.logout, async () => {
      started.resolve();
      await gate.promise;
      return new HttpResponse(null, { status: 204 });
    }));
    await user.click(screen.getByRole('button', { name: 'Menu akun' }));
    await user.click(screen.getByRole('button', { name: 'Keluar' }));
    await started.promise;
    act(() => { store().setSession(sessionOf(STAFF, { accessToken: 'token-of-the-new-session' })); });
    gate.resolve();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 80)); });
    expect(store()).toMatchObject({ status: 'authenticated', accessToken: 'token-of-the-new-session', user: { userId: STAFF.userId }, sessionNotice: null });
    expect(screen.queryByText(/Keluar belum|Anda masih masuk/)).not.toBeInTheDocument(); // (the role guard's own "no access" screen is about the new user)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.queryByText('Anda sudah keluar.')).not.toBeInTheDocument();
  });

  it('a session that ends while the exit is waiting for the lock: no request, no message, no navigation by the screen', async () => {
    const user = userEvent.setup();
    await establish('raka_demo', '/app');
    const holder = Promise.withResolvers();
    const lockHeld = Promise.withResolvers();
    navigator.locks.request('bions:auth:refresh', async () => { lockHeld.resolve(); await holder.promise; });
    await lockHeld.promise;
    await user.click(screen.getByRole('button', { name: 'Menu akun' }));
    await user.click(screen.getByRole('button', { name: 'Keluar' }));
    expect(screen.getByRole('button', { name: /Sedang keluar/ })).toBeInTheDocument();
    act(() => { store().clearSession(); });
    holder.resolve();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 60)); });
    expect(sentForTheExit()).toEqual([]);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(store().status).toBe('anonymous');
  });
});
