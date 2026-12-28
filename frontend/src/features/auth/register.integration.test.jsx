// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { MOCK_ONLY_VERIFICATION_CODE } from '../../mocks/auth/credentials.js';
import { resetScenario, setScenario } from '../../mocks/scenarios.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { CUSTOMER } from '../../test/authFixtures.js';
import { createFakeLockManager, installLocks } from '../../test/fakeLocks.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentLocation, renderApp } from '../../test/routerHelpers.jsx';

/**
 * Registration (Batch 18b) through the real screen, the real service and transport and the stateful mock. It proves how the app behaves against the MOCK;
 * it is not proof of the real backend. The password below is made up.
 */
setupMockServer();

const registerPath = '/api/v1/auth/register';
const PASSWORD = 'Synthetic-test-password-1'; // meets the strong-password checklist (passwordRules.js)
const store = () => useAuthStore.getState();
// The first assertion of a test waits for the lazy screen and the module graph of a cold worker (the F-26 pattern of earlier batches: one local wait per test).
const FIRST_RENDER_WAIT = { timeout: 5000 };

let restoreLocks;
let requests;
const observe = ({ request }) => {
  requests.push({ path: new URL(request.url).pathname, method: request.method, headers: Object.fromEntries(request.headers.entries()) });
};
const registerRequests = () => requests.filter((request) => request.path === registerPath);

beforeEach(() => {
  resetAuthStoreForTests();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  localStorage.clear();
  sessionStorage.clear();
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
  resetScenario();
  localStorage.clear();
  sessionStorage.clear();
});

const username = () => screen.getByLabelText(/^Nama pengguna/);
const email = () => screen.getByLabelText(/^Email/);
const password = () => screen.getByLabelText(/^Sandi/);
const submitButton = () => screen.getByRole('button', { name: /^(Buat akun|Coba buat akun lagi)$/ });
const agree = () => screen.getByRole('checkbox', { name: /Saya menyetujui/ });
/** The window that says the account is ready: its button goes on to the sign-in page. */
async function continueToLogin(user) {
  const dialog = await screen.findByRole('dialog', { name: 'Akun Anda sudah siap' });
  await user.click(within(dialog).getByRole('button', { name: 'Lanjut ke halaman masuk' }));
}

async function openRegister() {
  renderApp('/register', { status: 'anonymous' });
  await screen.findByRole('heading', { level: 1, name: 'Buat akun' }, FIRST_RENDER_WAIT);
}

async function fill(user, { name = 'budi.sim_01', mail = 'budi.sim@example.test', secret = PASSWORD, tick = true } = {}) {
  await user.type(username(), name);
  await user.type(email(), mail);
  await user.type(password(), secret);
  if (tick) await user.click(agree());
}

describe('the screen', () => {
  it('has username, email, password with its checklist, a show/hide button, the agreement tick, and NO display name', async () => {
    await openRegister();
    expect(username()).toHaveAttribute('autocomplete', 'username');
    expect(email()).toHaveAttribute('type', 'email');
    expect(email()).toHaveAttribute('autocomplete', 'email');
    expect(password()).toHaveAttribute('type', 'password');
    expect(password()).toHaveAttribute('autocomplete', 'new-password');
    expect(screen.queryByLabelText(/Nama tampilan/i)).not.toBeInTheDocument();
    expect(agree()).not.toBeChecked();
    expect(screen.getByText('Sandi yang kuat berisi:')).toBeInTheDocument();
    for (const rule of ['Minimal 15 karakter', 'Huruf besar dan kecil', 'Satu angka', 'Satu simbol (! @ #)']) expect(screen.getByText(rule)).toBeInTheDocument();
    expect(password().getAttribute('aria-describedby')).toBeTruthy();
    // the old hints and notes are gone: the rules show up when they are needed
    expect(screen.queryByText(/3–50 karakter/)).not.toBeInTheDocument();
    expect(screen.queryByText(/dikirim ke alamat ini|Setelah akun dibuat|belum mencatat persetujuan/)).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: '' })).not.toBeInTheDocument();
  });

  it('shows the sign-in illustration, and the agreement links the terms and privacy pages in a new tab', async () => {
    await openRegister();
    expect(screen.getByText('Latihan investasi saham dengan uang virtual')).toBeInTheDocument();
    expect(agree()).toBeInTheDocument();
    const terms = screen.getByRole('link', { name: /^Ketentuan Layanan/ });
    const privacy = screen.getByRole('link', { name: /^Kebijakan Privasi/ });
    expect(terms).toHaveAttribute('href', '/terms');
    expect(privacy).toHaveAttribute('href', '/privacy');
    for (const link of [terms, privacy]) {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      expect(link).toHaveAccessibleName(/membuka tab baru/);
    }
  });

  it.each([['/terms', 'Ketentuan Layanan (draf)'], ['/privacy', 'Kebijakan Privasi (draf)']])('%s is a public page that shows a marked draft in the demo (D-04)', async (path, title) => {
    renderApp(path, { status: 'anonymous' });
    expect(await screen.findByRole('heading', { level: 1, name: title }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(screen.getByText(/belum diperiksa atau disetujui tim hukum/)).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).length).toBeGreaterThan(4);
  });

  it.each([['/terms', 'Ketentuan Layanan'], ['/privacy', 'Kebijakan Privasi']])('%s holds no legal text with a real backend until one is approved (D-04)', async (path, title) => {
    vi.stubEnv('VITE_API_MODE', 'real');
    vi.stubEnv('VITE_API_BASE_URL', '/api/v1');
    server.use(http.get('*/api/v1/legal', () => HttpResponse.json({ error: { code: 'LEGAL_TEXT_NOT_PUBLISHED', message: 'x', details: [], requestId: 'r-1' } }, { status: 404 })));
    renderApp(path, { status: 'anonymous' });
    expect(await screen.findByRole('heading', { level: 1, name: title }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(await screen.findByText(/belum diterbitkan/)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('shows and hides the password with a button that says its state', async () => {
    const user = userEvent.setup();
    await openRegister();
    await user.type(password(), PASSWORD);
    const toggle = screen.getByRole('button', { name: 'Tampilkan sandi' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await user.click(toggle);
    expect(password()).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Sembunyikan sandi' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Sembunyikan sandi' }));
    expect(password()).toHaveAttribute('type', 'password');
    expect(password()).toHaveValue(PASSWORD);
  });

  it('links to the sign-in page from the header', async () => {
    await openRegister();
    expect(screen.getByRole('link', { name: 'Masuk' })).toHaveAttribute('href', '/login');
  });

  it('a signed-in user does not see it', async () => {
    renderApp('/register', { user: CUSTOMER });
    await waitFor(() => expect(currentLocation()).toBe('/app'), FIRST_RENDER_WAIT);
  });
});

describe('validation before anything is sent', () => {
  it('"Buat akun" stays off until every field passes and the agreement is ticked, and Enter sends nothing before that', async () => {
    const user = userEvent.setup();
    await openRegister();
    expect(submitButton()).toBeDisabled();
    await fill(user, { tick: false });
    expect(submitButton()).toBeDisabled(); // not ticked yet
    await user.click(agree());
    expect(submitButton()).toBeEnabled();
    await user.click(agree());
    expect(submitButton()).toBeDisabled();
    await user.click(password());
    await user.keyboard('{Enter}');
    expect(registerRequests()).toHaveLength(0);
  });

  it('the password checklist ticks each rule as it is met, and the button waits for all four', async () => {
    const user = userEvent.setup();
    await openRegister();
    const rule = (name) => screen.getByText(name).closest('li');
    await fill(user, { secret: 'kata sandi panjang' });
    expect(rule('Minimal 15 karakter')).toHaveTextContent('(terpenuhi)');
    expect(rule('Huruf besar dan kecil')).toHaveTextContent('(belum terpenuhi)');
    expect(rule('Satu angka')).toHaveTextContent('(belum terpenuhi)');
    expect(submitButton()).toBeDisabled();
    await user.type(password(), 'K9!');
    for (const name of ['Huruf besar dan kecil', 'Satu angka', 'Satu simbol (! @ #)']) expect(rule(name)).toHaveTextContent('(terpenuhi)');
    expect(submitButton()).toBeEnabled();
  });

  it('a wrong username or email shows its rule in a bubble while typing, an error once left; capitals and outer spaces are tidied as typed', async () => {
    const user = userEvent.setup();
    await openRegister();
    await user.type(username(), 'Budi-Sim ');
    const tip = screen.getByText('3–50 karakter: huruf kecil, angka, titik, atau garis bawah. Contoh: raka.d');
    expect(username()).toHaveAttribute('aria-invalid', 'true');
    expect(username().getAttribute('aria-describedby')).toBe(tip.closest('[role=status]').id);
    await user.type(email(), 'budi sim@example.test');
    expect(screen.queryByText(/^3–50 karakter/)).not.toBeInTheDocument(); // the bubble left with the focus
    expect(screen.getByText(/hanya berisi huruf kecil, angka, titik, atau garis bawah/)).toBeInTheDocument();
    expect(screen.getByText(/alamat email yang lengkap/)).toBeInTheDocument(); // the email's bubble
    expect(username()).toHaveValue('budi-sim');
    await user.clear(username());
    await user.type(username(), 'Budi.Sim');
    expect(username()).toHaveValue('budi.sim');
    expect(screen.queryByText(/hanya berisi huruf kecil/)).not.toBeInTheDocument();
    expect(submitButton()).toBeDisabled();
    expect(registerRequests()).toHaveLength(0);
  });

  it('a password over 72 bytes is refused here, even when every rule is met', async () => {
    const user = userEvent.setup();
    await openRegister();
    await fill(user, { secret: `Aa1!${'x'.repeat(70)}` });
    expect(screen.getByText(/Maksimal 72 byte/)).toBeInTheDocument();
    expect(submitButton()).toBeDisabled();
    expect(registerRequests()).toHaveLength(0);
  });
});

describe('201: the account is created, nobody is signed in', () => {
  it('sends ONE public POST with exactly the three fields (the tick is not sent), says where codes go, then goes to /login with the name filled in', async () => {
    const user = userEvent.setup();
    await openRegister();
    await fill(user);
    await user.click(submitButton());

    const dialog = await screen.findByRole('dialog', { name: 'Akun Anda sudah siap' });
    expect(dialog).toHaveTextContent('Kode masuk untuk perangkat baru akan dikirim ke budi.sim@example.test');
    expect(password()).toHaveValue('');
    expect(currentLocation()).toBe('/register');
    await continueToLogin(user);
    await waitFor(() => expect(currentLocation()).toBe('/login'));
    expect(registerRequests()).toHaveLength(1);
    const [sent] = registerRequests();
    expect(sent.method).toBe('POST');
    expect(sent.headers.authorization).toBeUndefined();
    expect(sent.headers['idempotency-key']).toBeUndefined();
    expect(sent.headers['content-type']).toMatch(/application\/json/);
    expect(mockAuth.listRegisteredUsers()).toHaveLength(1);
    expect(mockAuth.listRegisteredUsers()).toMatchObject([{ username: 'budi.sim_01', email: 'budi.sim@example.test', role: 'CUSTOMER' }]);

    expect(await screen.findByRole('heading', { level: 1, name: 'Masuk' })).toBeInTheDocument();
    expect(screen.getByText('Akun Anda sudah dibuat')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Nama pengguna/)).toHaveValue('budi.sim_01');
    expect(screen.getByLabelText(/^Sandi/)).toHaveValue('');
  });

  it('does not sign in, and the password goes nowhere: not the store, not the address, not any storage', async () => {
    const user = userEvent.setup();
    await openRegister();
    await fill(user);
    await user.click(submitButton());
    await continueToLogin(user);
    await waitFor(() => expect(currentLocation()).toBe('/login'));

    expect(store()).toMatchObject({ status: 'anonymous', user: null, accessToken: null, challenge: null });
    expect(currentLocation()).not.toContain(PASSWORD);
    expect(currentLocation()).not.toContain('?');
    expect(localStorage.length + sessionStorage.length).toBe(0);
    expect(JSON.stringify(store())).not.toContain(PASSWORD);
    expect(requests.map(({ path }) => path).filter((path) => /\/auth\/(login|refresh)|\/me$/.test(path))).toEqual([]);
  });
});

describe('after registering: the existing sign-in and device verification', () => {
  it('signs in with the chosen password, gets the 202 code screen, and the right code opens the session of the NEW user', async () => {
    const user = userEvent.setup();
    await openRegister();
    await fill(user);
    await user.click(submitButton());
    await continueToLogin(user);
    await screen.findByText('Akun Anda sudah dibuat');

    await user.type(screen.getByLabelText(/^Sandi/), PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Masuk' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Masukkan kode dari email' })).toBeInTheDocument();
    expect(currentLocation()).toBe('/verify-device');
    expect(store()).toMatchObject({ status: 'verificationRequired', user: null, accessToken: null });
    expect(store().challenge).toMatchObject({ purpose: 'NEW_DEVICE_SIGN_IN' });

    await user.click(screen.getAllByLabelText(/^Digit \d dari 6$/)[0]);
    await user.paste(MOCK_ONLY_VERIFICATION_CODE);
    await user.click(screen.getByRole('button', { name: 'Verifikasi' }));
    await waitFor(() => expect(store().status).toBe('authenticated'));
    expect(store().user).toMatchObject({ username: 'budi.sim_01', role: 'CUSTOMER', emailVerified: true });
    await waitFor(() => expect(currentLocation()).toBe('/app'));
  });
});

describe('refusals of the server', () => {
  it('409 USERNAME_TAKEN: the message is at the username, the form stays, the password is kept, no navigation', async () => {
    const user = userEvent.setup();
    await openRegister();
    await fill(user, { name: 'raka_demo' });
    await user.click(submitButton());
    expect(await screen.findByText(/Nama pengguna ini sudah dipakai\. Pilih nama lain\./)).toBeInTheDocument();
    expect(username()).toHaveFocus();
    expect(username()).toHaveAttribute('aria-invalid', 'true');
    expect(password()).toHaveValue(PASSWORD);
    expect(currentLocation()).toBe('/register');
    expect(registerRequests()).toHaveLength(1);
    expect(mockAuth.listRegisteredUsers()).toEqual([]);
    expect(store().status).toBe('anonymous');
  });

  it('409 EMAIL_TAKEN: the message is at the email, and nothing about the other fields', async () => {
    const user = userEvent.setup();
    await openRegister();
    await fill(user, { mail: 'pengguna.baru@example.test' });
    await user.click(submitButton());
    expect(await screen.findByText(/Email ini sudah terdaftar/)).toBeInTheDocument();
    expect(email()).toHaveFocus();
    expect(username()).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('400 password too short (a server set to a longer minimum): the server rule is shown without inventing a number', async () => {
    const user = userEvent.setup();
    server.use(http.post('*' + registerPath, () => HttpResponse.json({ error: { code: 'VALIDATION_FAILED', message: 'x', details: [{ location: 'body', field: 'password', issue: 'TOO_SHORT', message: 'x' }] } }, { status: 400 })));
    await openRegister();
    await fill(user);
    await user.click(submitButton());
    const message = await screen.findByText(/Sandi terlalu pendek\. Gunakan sandi yang lebih panjang\./);
    expect(message).toBeInTheDocument();
    expect(message.textContent).not.toMatch(/\d/);
    expect(password()).toHaveFocus();
    expect(registerRequests()).toHaveLength(1);
  });

  it('429 with a wait: says the time, and a click before then sends nothing', async () => {
    const user = userEvent.setup();
    await openRegister();
    await fill(user);
    setScenario({ name: 'error', status: 429, retryAfterSeconds: 120, domains: ['auth'] });
    await user.click(submitButton());
    expect(await screen.findByText(/Terlalu banyak percobaan\. Anda bisa mencoba lagi pukul \d\d\.\d\d WIB\./)).toBeInTheDocument();
    expect(registerRequests()).toHaveLength(1);
    resetScenario();
    await user.click(submitButton());
    await user.click(submitButton());
    expect(registerRequests()).toHaveLength(1); // the wait is not over: still one request
    expect(mockAuth.listRegisteredUsers()).toEqual([]);
  });

  it('a 5xx with its own envelope is NOT "not created": it is uncertain, one request, and the first choice is to sign in (REG-08)', async () => {
    const user = userEvent.setup();
    await openRegister();
    await fill(user);
    setScenario({ name: 'error', status: 503, domains: ['auth'] });
    await user.click(submitButton());
    expect(await screen.findByText(/Status pendaftaran belum dapat dipastikan/)).toBeInTheDocument();
    expect(screen.queryByText(/belum dibuat/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Buka halaman masuk' })).toBeInTheDocument();
    expect(submitButton()).toHaveTextContent('Coba buat akun lagi');
    expect(password()).toHaveValue('');
    expect(registerRequests()).toHaveLength(1);
  });

  it('never shows the server text', async () => {
    const user = userEvent.setup();
    server.use(http.post('*' + registerPath, () => HttpResponse.json({ error: { code: 'VALIDATION_FAILED', message: 'SERVER-ONLY-TEXT', details: [{ location: 'body', field: 'username', issue: 'X', message: 'SERVER-DETAIL' }] } }, { status: 400 })));
    await openRegister();
    await fill(user);
    await user.click(submitButton());
    await screen.findByText(/hanya berisi huruf kecil/);
    expect(document.body.textContent).not.toMatch(/SERVER-ONLY-TEXT|SERVER-DETAIL/);
  });
});

describe('uncertain outcomes (the account may exist)', () => {
  it('a lost answer: says so honestly, clears the password, sends nothing again, and offers to sign in first', async () => {
    const user = userEvent.setup();
    await openRegister();
    await fill(user);
    mockAuth.setRegistrationResponseLost(true);
    await user.click(submitButton());

    expect(await screen.findByText(/Status pendaftaran belum dapat dipastikan/)).toBeInTheDocument();
    expect(screen.getByText(/Belum pasti:/)).toBeInTheDocument();
    expect(password()).toHaveValue('');
    expect(username()).toHaveValue('budi.sim_01'); // nothing is changed for the user
    expect(email()).toHaveValue('budi.sim@example.test');
    expect(registerRequests()).toHaveLength(1);
    expect(mockAuth.listRegisteredUsers()).toHaveLength(1); // the account does exist, as the notice allowed
    // The first recovery action is signing in; the second try is quieter.
    expect(screen.getByRole('button', { name: 'Buka halaman masuk' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Coba buat akun lagi' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Buat akun' })).not.toBeInTheDocument();
    expect(currentLocation()).toBe('/register');
  });

  it('"Buka halaman masuk" goes to /login with the name filled in and a warning, and the account can be signed in to', async () => {
    const user = userEvent.setup();
    await openRegister();
    await fill(user);
    mockAuth.setRegistrationResponseLost(true);
    await user.click(submitButton());
    await user.click(await screen.findByRole('button', { name: 'Buka halaman masuk' }));

    await waitFor(() => expect(currentLocation()).toBe('/login'));
    expect(screen.getByText('Status pendaftaran belum dapat dipastikan')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Nama pengguna/)).toHaveValue('budi.sim_01');
    await user.type(screen.getByLabelText(/^Sandi/), PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Masuk' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Masukkan kode dari email' })).toBeInTheDocument();
    expect(registerRequests()).toHaveLength(1);
  });

  it('a gateway page (504 with HTML) is uncertain too, and is not sent again by itself', async () => {
    const user = userEvent.setup();
    server.use(http.post('*' + registerPath, () => new HttpResponse('<html>504 Gateway Time-out</html>', { status: 504, headers: { 'Content-Type': 'text/html' } })));
    await openRegister();
    await fill(user);
    await user.click(submitButton());
    expect(await screen.findByText(/Status pendaftaran belum dapat dipastikan/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Gateway Time-out/);
    expect(registerRequests()).toHaveLength(1);
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    expect(registerRequests()).toHaveLength(1);
  });

  it('a 201 that cannot be read is uncertain (the account was made)', async () => {
    const user = userEvent.setup();
    server.use(http.post('*' + registerPath, () => HttpResponse.json({ ok: true }, { status: 201 })));
    await openRegister();
    await fill(user);
    await user.click(submitButton());
    expect(await screen.findByText(/Status pendaftaran belum dapat dipastikan/)).toBeInTheDocument();
    expect(currentLocation()).toBe('/register');
  });

  it('a second try is the user\'s own act: it sends one more request, and the mock says the name is taken (the account was made)', async () => {
    const user = userEvent.setup();
    await openRegister();
    await fill(user);
    mockAuth.setRegistrationResponseLost(true);
    await user.click(submitButton());
    await screen.findByText(/Status pendaftaran belum dapat dipastikan/);
    mockAuth.setRegistrationResponseLost(false);
    await user.type(password(), PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Coba buat akun lagi' }));
    expect(await screen.findByText(/Nama pengguna ini sudah dipakai/)).toBeInTheDocument();
    expect(registerRequests()).toHaveLength(2);
  });
});

describe('one request at a time', () => {
  it('a double click while the request is on the wire sends ONE request', async () => {
    const user = userEvent.setup();
    const started = Promise.withResolvers();
    const gate = Promise.withResolvers();
    server.use(http.post('*' + registerPath, async () => {
      started.resolve();
      await gate.promise;
      return HttpResponse.json({ userId: 9, username: 'budi.sim_01', role: 'CUSTOMER', status: 'ACTIVE', email: 'budi.sim@example.test', emailVerified: false }, { status: 201 });
    }));
    await openRegister();
    await fill(user);
    await user.click(submitButton());
    await started.promise;
    expect(screen.getByRole('button', { name: /Membuat akun/ })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText(/jangan kirim lagi/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Membuat akun/ }));
    await user.keyboard('{Enter}');
    expect(registerRequests()).toHaveLength(1);
    gate.resolve();
    await continueToLogin(user);
    await waitFor(() => expect(currentLocation()).toBe('/login'));
    expect(registerRequests()).toHaveLength(1);
  });

  it('leaving the page while the request is on the wire shows nothing afterwards and starts nothing', async () => {
    const user = userEvent.setup();
    const started = Promise.withResolvers();
    const gate = Promise.withResolvers();
    server.use(http.post('*' + registerPath, async () => {
      started.resolve();
      await gate.promise;
      return HttpResponse.json({ error: { code: 'INTERNAL_ERROR', message: 'x' } }, { status: 500 });
    }));
    await openRegister();
    await fill(user);
    await user.click(submitButton());
    await started.promise;
    await user.click(screen.getByRole('link', { name: 'Masuk' }));
    expect(currentLocation()).toBe('/login');
    gate.resolve();
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    expect(registerRequests()).toHaveLength(1);
    expect(screen.queryByText(/Akun Anda belum dibuat/)).not.toBeInTheDocument();
  });
});

describe('what the screen offers while it is working', () => {
  it('announces the state in words and keeps the focus order of a form', async () => {
    const user = userEvent.setup();
    await openRegister();
    await user.click(username());
    await user.tab();
    expect(email()).toHaveFocus();
    await user.tab();
    expect(password()).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Tampilkan sandi' })).toHaveFocus();
    await user.tab();
    expect(agree()).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('link', { name: /^Ketentuan Layanan/ })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('link', { name: /^Kebijakan Privasi/ })).toHaveFocus();
    await user.type(password(), PASSWORD);
    await user.type(username(), 'budi.sim');
    await user.type(email(), 'budi.sim@example.test');
    await user.click(agree());
    await user.tab(); // the terms link
    await user.tab(); // the privacy link
    await user.tab();
    expect(submitButton()).toHaveFocus();
  });
});
