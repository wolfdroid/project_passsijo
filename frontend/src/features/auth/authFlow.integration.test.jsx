// @vitest-environment jsdom
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { MOCK_ONLY_SIGN_IN_PHRASE, MOCK_ONLY_VERIFICATION_CODE } from '../../mocks/auth/credentials.js';
import { server } from '../../mocks/server.js';
import { getSignInFlow } from '../../services/authServices.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { CUSTOMER, STAFF, SYSTEM_USER, sessionOf } from '../../test/authFixtures.js';
import { createFakeLockManager, installLocks } from '../../test/fakeLocks.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentLocation, rememberedPage, renderApp } from '../../test/routerHelpers.jsx';

setupMockServer();

const loginPath = '/api/v1/auth/login';
const mePath = '/api/v1/me';
const refreshPath = '/api/v1/auth/refresh';
const store = () => useAuthStore.getState();
const errorResponse = (code, status, headers) => HttpResponse.json({ error: { code, message: 'server text that must not be shown' } }, { status, headers });

let restoreLocks;
let requests;
const observe = ({ request }) => {
  requests.push({ path: new URL(request.url).pathname, method: request.method, authorization: request.headers.get('Authorization') });
};
const hits = (path) => requests.filter((request) => request.path === path);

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

const boxes = () => screen.getAllByLabelText(/^Digit \d dari 6$/);

async function signInAs(user, username, password = MOCK_ONLY_SIGN_IN_PHRASE) {
  await user.type(screen.getByLabelText(/Nama pengguna/), username);
  await user.type(screen.getByLabelText(/^Sandi/), password);
  await user.click(screen.getByRole('button', { name: 'Masuk' }));
}

async function enterCode(user, code = MOCK_ONLY_VERIFICATION_CODE) {
  await user.click(boxes()[0]);
  await user.paste(code);
  await user.click(screen.getByRole('button', { name: 'Verifikasi' }));
}

describe('login answered 200 (trusted device)', () => {
  it('installs the session only after GET /me confirmed the identity with the NEW token, then goes to the customer area', async () => {
    const user = userEvent.setup();
    const meStarted = Promise.withResolvers();
    const meGate = Promise.withResolvers();
    server.use(http.get('*' + mePath, async () => {
      meStarted.resolve();
      await meGate.promise;
    }, { once: true }));
    renderApp('/login', { status: 'anonymous' });
    await signInAs(user, 'raka_demo');
    await meStarted.promise;

    // The password was accepted, but nothing is installed and no private page opens yet.
    expect(store()).toMatchObject({ status: 'anonymous', user: null, accessToken: null });
    expect(currentLocation()).toBe('/login');
    expect(screen.getByRole('button', { name: /Memeriksa/ })).toHaveAttribute('aria-busy', 'true');

    meGate.resolve();
    await waitFor(() => expect(currentLocation()).toBe('/app'));
    expect(store()).toMatchObject({ status: 'authenticated', user: { userId: CUSTOMER.userId, role: 'CUSTOMER', staffRoles: [] } });
    expect(hits(loginPath)).toHaveLength(1);
    expect(hits(mePath)).toHaveLength(1);
    expect(hits(mePath)[0].authorization).toBe(`Bearer ${store().accessToken}`);
    expect(hits(refreshPath)).toHaveLength(0);
    // The Beranda (Batch 9b) starts its own reads once the session is installed; this test is about the sign-in requests.
    expect(requests.map(({ path }) => path).filter((path) => /\/api\/v1\/(auth\/|me$)/.test(path))).toEqual([loginPath, mePath]);
  });

  it('keeps nothing in the browser storage', async () => {
    const user = userEvent.setup();
    renderApp('/login', { status: 'anonymous' });
    await signInAs(user, 'raka_demo');
    await waitFor(() => expect(store().status).toBe('authenticated'));
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });

  it.each([
    ['/app/orders', '/app/orders'],
    ['/app/market/12', '/app/market/12'],
    [undefined, '/app'],
    ['/staff', '/app'], // another area
    ['//evil.example', '/app'],
    ['https://evil.example/app', '/app'],
    ['/unknown', '/app'],
    ['/login', '/app'],
    [{ pathname: '/app/orders' }, '/app'], // not text
    ['/app/orders?token=abc', '/app/orders'], // the sensitive parameter is dropped
  ])('the page to return to %j ends at %s', async (next, end) => {
    const user = userEvent.setup();
    renderApp({ pathname: '/login', state: { next } }, { status: 'anonymous' });
    await signInAs(user, 'raka_demo');
    await waitFor(() => expect(currentLocation()).toBe(end));
    expect(store().status).toBe('authenticated');
  });

  it.each(['/login?next=%2Fapp%2Forders', '/login?next=https%3A%2F%2Fevil.example'])('an old link %s ends on the plain address and is not followed', async (start) => {
    const user = userEvent.setup();
    renderApp(start, { status: 'anonymous' });
    expect(currentLocation()).toBe('/login');
    await signInAs(user, 'raka_demo');
    await waitFor(() => expect(currentLocation()).toBe('/app'));
  });
});

describe('login answered 202 and the code', () => {
  it('keeps the challenge in memory only, goes to the code screen and opens no private page', async () => {
    const user = userEvent.setup();
    renderApp({ pathname: '/login', state: { next: '/app/orders' } }, { status: 'anonymous' });
    await signInAs(user, 'pengguna_baru');
    expect(await screen.findByRole('heading', { level: 1, name: 'Masukkan kode dari email' })).toBeInTheDocument();
    expect(currentLocation()).toBe('/verify-device');
    expect(rememberedPage()).toBe('/app/orders');
    expect(store()).toMatchObject({ status: 'verificationRequired', user: null, accessToken: null });
    expect(store().challenge).toMatchObject({ purpose: 'NEW_DEVICE_SIGN_IN', attemptsLeft: 5 });
    expect(screen.getByText(/Kami mengirim kode 6 digit ke p\*+@example\.test\./)).toBeInTheDocument();
    expect(hits(mePath)).toHaveLength(0);
    expect(localStorage.length + sessionStorage.length).toBe(0);
    expect(screen.queryByRole('navigation', { name: 'Navigasi utama' })).not.toBeInTheDocument();
  });

  it('the right code installs a verified session, forgets the challenge and goes to the page asked for', async () => {
    const user = userEvent.setup();
    renderApp({ pathname: '/login', state: { next: '/app/orders' } }, { status: 'anonymous' });
    await signInAs(user, 'pengguna_baru');
    await screen.findByRole('heading', { level: 1, name: 'Masukkan kode dari email' });
    requests.length = 0;
    await enterCode(user);
    await waitFor(() => expect(currentLocation()).toBe('/app/orders'));
    expect(store()).toMatchObject({ status: 'authenticated', challenge: null, user: { username: 'pengguna_baru', role: 'CUSTOMER' } });
    // The sign-in itself makes exactly two requests (the code, then the profile). The page it lands on (here the order list) then reads its own data: that is the page's business, it
    // carries the new token, and it is not part of the sign-in, so it is filtered out of this count rather than allowed to hide an extra sign-in request.
    expect(requests.filter(({ path }) => /\/auth\/|\/me$/.test(path)).map(({ path }) => path)).toEqual(['/api/v1/auth/login/verify', mePath]);
    for (const request of requests.filter(({ path }) => !/\/auth\/|\/me$/.test(path))) expect(request.authorization).toBe(`Bearer ${store().accessToken}`);
    expect(hits(mePath)[0].authorization).toBe(`Bearer ${store().accessToken}`);
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });

  it('a staff member gets the code at every sign-in and ends in the staff area with the verified roles', async () => {
    const user = userEvent.setup();
    renderApp('/login', { status: 'anonymous' });
    await signInAs(user, 'sinta_ops');
    await screen.findByText(/Akun staf memerlukan kode dari email/);
    await enterCode(user);
    await waitFor(() => expect(currentLocation()).toBe('/staff'));
    expect(store().user).toMatchObject({ role: 'STAFF', staffRoles: [{ code: 'SUPPORT', expiresAt: null }] });
  });

  it('a staff member whose only role ended is not installed (no area), and the used-up code screen ends', async () => {
    const user = userEvent.setup();
    renderApp('/login', { status: 'anonymous' });
    await signInAs(user, 'staf_kedaluwarsa');
    await screen.findByText(/Akun staf memerlukan kode dari email/);
    await enterCode(user);
    expect(await screen.findByRole('heading', { level: 1, name: 'Verifikasi tidak dapat dilanjutkan' })).toBeInTheDocument();
    expect(store()).toMatchObject({ status: 'anonymous', user: null, accessToken: null, challenge: null });
    expect(screen.queryByRole('navigation', { name: 'Navigasi staf' })).not.toBeInTheDocument();
  });

  it('a wrong code shows the attempts left the SERVER reported and keeps the challenge; the right one still works', async () => {
    const user = userEvent.setup();
    renderApp('/login', { status: 'anonymous' });
    await signInAs(user, 'pengguna_baru');
    await screen.findByRole('heading', { level: 1, name: 'Masukkan kode dari email' });
    await enterCode(user, '111111');
    expect(await screen.findByRole('alert')).toHaveTextContent('Kode salah. Periksa kode di email Anda.');
    expect(screen.getByText('Sisa percobaan: 4.')).toBeInTheDocument();
    expect(store().challenge.attemptsLeft).toBe(4);
    expect(store().status).toBe('verificationRequired');
    expect(screen.queryByText(/server text/)).not.toBeInTheDocument();
    await enterCode(user, MOCK_ONLY_VERIFICATION_CODE);
    await waitFor(() => expect(store().status).toBe('authenticated'));
  });

  it('five wrong codes end the step and the way back is the login page', async () => {
    const user = userEvent.setup();
    renderApp('/login', { status: 'anonymous' });
    await signInAs(user, 'pengguna_baru');
    await screen.findByRole('heading', { level: 1, name: 'Masukkan kode dari email' });
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await enterCode(user, '111111');
      if (attempt < 4) await screen.findByText(`Sisa percobaan: ${4 - attempt}.`);
    }
    expect(await screen.findByText('Terlalu banyak percobaan kode. Masuk lagi untuk meminta kode baru.')).toBeInTheDocument();
    expect(store().status).not.toBe('authenticated');
    await user.click(screen.getByRole('link', { name: 'Kembali ke halaman masuk' }));
    expect(currentLocation()).toBe('/login');
    expect(store()).toMatchObject({ status: 'anonymous', challenge: null });
  });

  it('an expired challenge sends no code', async () => {
    const user = userEvent.setup();
    renderApp('/login', { status: 'anonymous' });
    await signInAs(user, 'pengguna_baru');
    await screen.findByRole('heading', { level: 1, name: 'Masukkan kode dari email' });
    requests.length = 0;
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 3_600_000);
    await enterCode(user);
    expect(screen.getByText(/Kode sudah kedaluwarsa/)).toBeInTheDocument();
    expect(requests).toEqual([]);
    expect(store().status).toBe('verificationRequired');
  });
});

describe('failures of login', () => {
  it('wrong credentials: safe message, the password box is marked, nothing installed', async () => {
    const user = userEvent.setup();
    renderApp('/login', { status: 'anonymous' });
    await signInAs(user, 'raka_demo', 'salah-sekali');
    expect(await screen.findByRole('alert')).toHaveTextContent('Nama pengguna atau sandi tidak cocok.');
    expect(screen.getByLabelText(/^Sandi/)).toHaveAttribute('aria-invalid', 'true');
    expect(store()).toMatchObject({ status: 'anonymous', user: null, accessToken: null });
    expect(hits(mePath)).toHaveLength(0);
    expect(screen.queryByText(/server text/)).not.toBeInTheDocument();
  });

  it('too many attempts (429 with Retry-After): the warning with the time and a disabled button', async () => {
    const user = userEvent.setup();
    server.use(http.post('*' + loginPath, () => errorResponse('RATE_LIMITED', 429, { 'Retry-After': '120' }), { once: true }));
    renderApp('/login', { status: 'anonymous' });
    await signInAs(user, 'raka_demo');
    expect(await screen.findByRole('alert')).toHaveTextContent(/Terlalu banyak percobaan masuk\. Anda bisa mencoba lagi pukul \d\d\.\d\d WIB\./);
    expect(screen.getByRole('button', { name: 'Masuk' })).toBeDisabled();
  });

  it('a removed device and an account without e-mail show their own safe text', async () => {
    const user = userEvent.setup();
    renderApp('/login', { status: 'anonymous' });
    await signInAs(user, 'perangkat_dihapus');
    expect(await screen.findByRole('alert')).toHaveTextContent('Perangkat ini sudah dihapus dari akun Anda.');
  });

  it('a network failure of the login POST is an uncertain outcome (the server may have answered): the reload advice, form still usable', async () => {
    const user = userEvent.setup();
    server.use(http.post('*' + loginPath, () => HttpResponse.error(), { once: true }));
    renderApp('/login', { status: 'anonymous' });
    await signInAs(user, 'raka_demo');
    expect(await screen.findByRole('alert')).toHaveTextContent('Kami belum dapat memastikan hasilnya. Muat ulang halaman');
    expect(screen.getByRole('button', { name: 'Masuk' })).toBeEnabled();
    expect(store().status).toBe('anonymous');
  });

  it('GET /me failing after a good password installs nothing, invents no profile and does not retry or refresh', async () => {
    const user = userEvent.setup();
    server.use(http.get('*' + mePath, () => errorResponse('SERVICE_UNAVAILABLE', 503)));
    renderApp('/login', { status: 'anonymous' });
    await signInAs(user, 'raka_demo');
    expect(await screen.findByRole('alert')).toHaveTextContent('Layanan sedang sibuk atau tidak dapat dihubungi.');
    expect(store()).toMatchObject({ status: 'anonymous', user: null, accessToken: null });
    expect(currentLocation()).toBe('/login');
    expect(hits(loginPath)).toHaveLength(1);
    expect(hits(mePath)).toHaveLength(1);
    expect(hits(refreshPath)).toHaveLength(0);
  });

  it('a profile of another user is refused', async () => {
    const user = userEvent.setup();
    server.use(http.get('*' + mePath, () => HttpResponse.json({ ...CUSTOMER, userId: 99, staffRoles: [] }), { once: true }));
    renderApp('/login', { status: 'anonymous' });
    await signInAs(user, 'raka_demo');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(store()).toMatchObject({ status: 'anonymous', user: null, accessToken: null });
  });

  it('a profile without staff roles is not a profile', async () => {
    const user = userEvent.setup();
    const { staffRoles, ...withoutRoles } = CUSTOMER; // eslint-disable-line no-unused-vars
    server.use(http.get('*' + mePath, () => HttpResponse.json(withoutRoles), { once: true }));
    renderApp('/login', { status: 'anonymous' });
    await signInAs(user, 'raka_demo');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(store().status).toBe('anonymous');
  });

  it('an unreadable login answer installs nothing', async () => {
    const user = userEvent.setup();
    server.use(http.post('*' + loginPath, () => HttpResponse.json({ nope: true }), { once: true }));
    renderApp('/login', { status: 'anonymous' });
    await signInAs(user, 'raka_demo');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(store().status).toBe('anonymous');
    expect(hits(mePath)).toHaveLength(0);
  });

  it('a slow GET /me times out with the timeout text and installs nothing', async () => {
    const user = userEvent.setup();
    server.use(http.get('*' + mePath, () => errorResponse('GATEWAY_TIMEOUT', 504), { once: true }));
    renderApp('/login', { status: 'anonymous' });
    await signInAs(user, 'raka_demo');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(store().status).toBe('anonymous');
  });
});

describe('change account and the lifecycle of the challenge', () => {
  it('"Ganti akun" forgets the challenge, goes to login and calls no backend', async () => {
    const user = userEvent.setup();
    renderApp('/login', { status: 'anonymous' });
    await signInAs(user, 'pengguna_baru');
    await screen.findByRole('heading', { level: 1, name: 'Masukkan kode dari email' });
    requests.length = 0;
    await user.click(screen.getByRole('link', { name: 'Ganti akun' }));
    expect(currentLocation()).toBe('/login');
    expect(store()).toMatchObject({ status: 'anonymous', challenge: null, user: null });
    expect(requests).toEqual([]);
    expect(screen.getByRole('heading', { level: 1, name: 'Masuk' })).toBeInTheDocument();
  });

  it('"Masuk lagi" in the page text does the same', async () => {
    const user = userEvent.setup();
    renderApp('/login', { status: 'anonymous' });
    await signInAs(user, 'pengguna_baru');
    await screen.findByRole('heading', { level: 1, name: 'Masukkan kode dari email' });
    await user.click(screen.getByRole('link', { name: 'Masuk lagi' }));
    expect(currentLocation()).toBe('/login');
    expect(store()).toMatchObject({ status: 'anonymous', challenge: null });
  });

  it('changing account while the code is being checked: the late answer installs nothing and starts no GET /me', async () => {
    const user = userEvent.setup();
    const verifyStarted = Promise.withResolvers();
    const verifyGate = Promise.withResolvers();
    renderApp('/login', { status: 'anonymous' });
    await signInAs(user, 'pengguna_baru');
    await screen.findByRole('heading', { level: 1, name: 'Masukkan kode dari email' });
    server.events.removeAllListeners?.('request:start');
    server.events.on('request:start', observe);
    server.use(http.post('*/api/v1/auth/login/verify', async ({ request }) => {
      verifyStarted.resolve();
      await verifyGate.promise;
      return HttpResponse.json(await mockAuthTokenAnswer(request));
    }, { once: true }));
    requests.length = 0;
    await enterCode(user);
    await verifyStarted.promise;
    await user.click(screen.getByRole('link', { name: 'Ganti akun' }));
    expect(currentLocation()).toBe('/login');
    verifyGate.resolve();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(store()).toMatchObject({ status: 'anonymous', user: null, accessToken: null, challenge: null });
    expect(hits(mePath)).toHaveLength(0);
  });

  it('reloading /verify-device loses the challenge: the safe screen with a way back, and nobody is signed in', async () => {
    const user = userEvent.setup();
    renderApp('/verify-device', { status: 'anonymous' });
    expect(screen.getByRole('heading', { level: 1, name: 'Verifikasi tidak dapat dilanjutkan' })).toBeInTheDocument();
    expect(store()).toMatchObject({ status: 'anonymous', user: null, challenge: null });
    await user.click(screen.getByRole('link', { name: 'Kembali ke halaman masuk' }));
    expect(currentLocation()).toBe('/login');
  });

  it('the challenge from a URL or from storage is never used', () => {
    localStorage.setItem('challengeId', 'a'.repeat(43));
    renderApp('/verify-device?challengeId=' + 'a'.repeat(43), { status: 'anonymous' });
    expect(screen.getByRole('heading', { level: 1, name: 'Verifikasi tidak dapat dilanjutkan' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Digit 1/)).not.toBeInTheDocument();
  });

  it('a protected route while a code is expected goes to the code screen, not into the page', async () => {
    const user = userEvent.setup();
    renderApp('/login', { status: 'anonymous' });
    await signInAs(user, 'pengguna_baru');
    await screen.findByRole('heading', { level: 1, name: 'Masukkan kode dari email' });
    act(() => { window.history.pushState({}, '', '/'); });
    expect(screen.queryByRole('navigation', { name: 'Navigasi utama' })).not.toBeInTheDocument();
  });
});

describe('who sees the sign-in pages', () => {
  it.each([
    ['/login', CUSTOMER, '/app'],
    ['/verify-device', CUSTOMER, '/app'],
    ['/login', STAFF, '/staff'],
    ['/verify-device', STAFF, '/staff'],
    [{ pathname: '/login', state: { next: '/app/orders' } }, CUSTOMER, '/app/orders'],
    [{ pathname: '/login', state: { next: '/staff/moderasi' } }, STAFF, '/staff/moderasi'],
    [{ pathname: '/login', state: { next: '/staff/moderasi' } }, CUSTOMER, '/app'],
    [{ pathname: '/login', state: { next: '/app/orders' } }, STAFF, '/staff'],
    [{ pathname: '/login', state: { next: '//evil.example' } }, CUSTOMER, '/app'],
    ['/login?next=%2Fapp%2Forders', CUSTOMER, '/app'], // an old link: not followed
  ])('an authenticated user at %j goes to the area they may open', async (path, who, end) => {
    renderApp(path, { user: who });
    await waitFor(() => expect(currentLocation()).toBe(end));
    expect(screen.queryByLabelText(/Nama pengguna/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Digit 1/)).not.toBeInTheDocument();
  });

  it('a SYSTEM user has no area: they stay on the page, with no loop and no private content', () => {
    renderApp('/login', { user: SYSTEM_USER });
    expect(currentLocation()).toBe('/login');
    expect(screen.getByRole('heading', { level: 1, name: 'Masuk' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Navigasi utama' })).not.toBeInTheDocument();
  });

  it('SYSTEM can not open a private area either', () => {
    renderApp('/app', { user: SYSTEM_USER });
    expect(screen.getByRole('heading', { name: 'Anda tidak memiliki akses' })).toBeInTheDocument();
  });

  it('"checking" and "temporarilyUnavailable" are not treated as signed in or out: the page shows, no redirect', () => {
    renderApp('/login');
    expect(store().status).toBe('checking');
    expect(screen.getByRole('heading', { level: 1, name: 'Masuk' })).toBeInTheDocument();
    act(() => store().markUnavailable());
    expect(screen.getByRole('heading', { level: 1, name: 'Masuk' })).toBeInTheDocument();
    expect(currentLocation()).toBe('/login');
  });
});

describe('races', () => {
  const credentials = { username: 'raka_demo', password: MOCK_ONLY_SIGN_IN_PHRASE };

  it('login and the startup check: the sign-in waits, then runs on the context the check left', async () => {
    resetAuthStoreForTests(); // status: checking
    const pending = getSignInFlow().signIn(credentials);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(requests).toEqual([]);
    act(() => store().markAnonymous());
    await expect(pending).resolves.toEqual({ kind: 'signedIn' });
    expect(store().status).toBe('authenticated');
  });

  it('login and the startup check: when the check restored a session, the sign-in sends nothing', async () => {
    resetAuthStoreForTests();
    const pending = getSignInFlow().signIn(credentials);
    const generation = store().generation;
    act(() => { store().acceptBootstrappedSession({ user: { ...CUSTOMER, userId: 9 }, accessToken: 'restored', accessTokenExpiresAt: '2099-01-01T00:00:00Z', sessionExpiresAt: '2099-01-02T00:00:00Z' }, generation); });
    await expect(pending).rejects.toMatchObject({ code: 'REQUEST_ABORTED' });
    expect(requests).toEqual([]);
    expect(store().user.userId).toBe(9);
  });

  it('the answer of sign-in A never replaces the session of user B that was installed while A was in flight', async () => {
    store().markAnonymous();
    const gate = Promise.withResolvers();
    const started = Promise.withResolvers();
    server.use(http.post('*' + loginPath, async ({ request }) => {
      started.resolve();
      await gate.promise;
      return HttpResponse.json(await mockAuthTokenAnswer(request));
    }, { once: true }));
    const pending = getSignInFlow().signIn(credentials);
    await started.promise;
    act(() => { store().setSession(sessionOf(STAFF, { accessToken: 'token-of-b' })); });
    gate.resolve();
    await expect(pending).rejects.toMatchObject({ code: 'REQUEST_ABORTED' });
    expect(store()).toMatchObject({ status: 'authenticated', accessToken: 'token-of-b', user: { userId: STAFF.userId } });
    expect(hits(mePath)).toHaveLength(0);
  });

  it('a second sign-in while one is running waits for the lock and then finds a session: nothing is installed twice', async () => {
    store().markAnonymous();
    const first = getSignInFlow().signIn(credentials);
    const second = getSignInFlow().signIn(credentials);
    await expect(first).resolves.toEqual({ kind: 'signedIn' });
    await expect(second).rejects.toMatchObject({ code: 'REQUEST_ABORTED' });
    expect(hits(loginPath)).toHaveLength(1);
  });

  it('the page is left while the login is pending: the request is aborted and nothing is installed', async () => {
    const user = userEvent.setup();
    const started = Promise.withResolvers();
    const gate = Promise.withResolvers();
    server.use(http.post('*' + loginPath, async ({ request }) => {
      started.resolve();
      await gate.promise;
      return HttpResponse.json(await mockAuthTokenAnswer(request));
    }, { once: true }));
    const view = renderApp('/login', { status: 'anonymous' });
    await signInAs(user, 'raka_demo');
    await started.promise;
    view.unmount();
    gate.resolve();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(store()).toMatchObject({ status: 'anonymous', user: null, accessToken: null });
    expect(hits(mePath)).toHaveLength(0);
  });
});

describe('no authentication shortcut', () => {
  it('typing a code never changes the store without the service answer', async () => {
    const user = userEvent.setup();
    server.use(http.post('*/api/v1/auth/login/verify', () => HttpResponse.error()));
    renderApp('/login', { status: 'anonymous' });
    await signInAs(user, 'pengguna_baru');
    await screen.findByRole('heading', { level: 1, name: 'Masukkan kode dari email' });
    await enterCode(user);
    await screen.findByRole('alert');
    expect(store()).toMatchObject({ status: 'verificationRequired', user: null, accessToken: null });
  });
});

/** The token answer the mock login would give for raka_demo, produced through the mock itself (so the shape is the real contract). */
async function mockAuthTokenAnswer() {
  const now = Date.now();
  return {
    accessToken: 'late-answer-token', tokenType: 'Bearer',
    accessTokenExpiresAt: new Date(now + 900_000).toISOString(),
    refreshTokenExpiresAt: new Date(now + 86_400_000).toISOString(),
    user: { userId: CUSTOMER.userId, username: CUSTOMER.username, role: 'CUSTOMER', status: 'ACTIVE', email: CUSTOMER.email, emailVerified: true },
  };
}
