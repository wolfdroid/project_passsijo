// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { MOCK_ONLY_VERIFICATION_CODE } from '../../mocks/auth/credentials.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentLocation, renderApp } from '../../test/routerHelpers.jsx';

/** "Lupa sandi?" through the real screen and service and the stateful mock. The password is made up. */
setupMockServer();
const NEW_PASSWORD = 'Synthetic-test-password-2';
const FORGOT = '/api/v1/auth/password/forgot';
const RESET = '/api/v1/auth/password/reset';
let requests;
const observe = async ({ request }) => {
  const copy = request.clone();
  requests.push({ path: new URL(copy.url).pathname, authorization: copy.headers.get('authorization'), body: await copy.json().catch(() => null) });
};

beforeEach(() => {
  resetAuthStoreForTests();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  requests = [];
  server.events.on('request:start', observe);
});
afterEach(() => {
  server.events.removeListener('request:start', observe);
  resetAuthStoreForTests();
  vi.unstubAllEnvs();
});

const customer = () => mockAuth.findMockUserByUsername('raka_demo');
const button = (name) => screen.getByRole('button', { name });
const code = () => screen.getByLabelText(/^Kode verifikasi/);
const password = () => screen.getByLabelText(/^Sandi baru/);

async function askFor(user, address) {
  renderApp('/forgot-password', { status: 'anonymous' });
  await user.type(await screen.findByLabelText(/^Email/, {}, { timeout: 5000 }), address);
  await user.click(button('Kirim kode'));
  await screen.findByRole('heading', { level: 1, name: 'Buat sandi baru' });
}
async function save(user, digits) {
  await user.type(code(), digits);
  await user.type(password(), NEW_PASSWORD);
  await user.click(button('Simpan sandi baru'));
}

describe('"Lupa sandi?"', () => {
  it('asks for the e-mail, takes the code and a new password, and leads to the sign-in page without signing in', async () => {
    const user = userEvent.setup();
    const { email, userId } = customer();
    await askFor(user, ` ${email}`);
    expect(screen.getByText(`Jika ${email} terdaftar, kode 6 digit dan nama pengguna Anda sudah dikirim ke sana`)).toBeInTheDocument();
    expect(code()).toHaveFocus();
    expect(button('Simpan sandi baru')).toBeDisabled();
    await save(user, `${MOCK_ONLY_VERIFICATION_CODE} 99`); // spaces and more digits are dropped

    await screen.findByRole('heading', { level: 1, name: 'Sandi sudah diganti' });
    expect(mockAuth.matchesOwnPassword(userId, NEW_PASSWORD)).toBe(true);
    expect(useAuthStore.getState().status).toBe('anonymous');
    expect(currentLocation()).toBe('/forgot-password'); // nothing in the address
    const sent = requests.filter((request) => request.path.startsWith('/api/v1/auth/password'));
    expect(sent).toEqual([
      { path: FORGOT, authorization: null, body: { email } },
      { path: RESET, authorization: null, body: { challengeId: expect.any(String), code: MOCK_ONLY_VERIFICATION_CODE, newPassword: NEW_PASSWORD } },
    ]);
    await user.click(screen.getAllByRole('link', { name: 'Masuk' }).at(-1));
    expect(currentLocation()).toBe('/login');
  });

  it('does not tell whether an address has an account', async () => {
    const user = userEvent.setup();
    await askFor(user, 'siapa@example.com');
    expect(screen.getByText(/^Jika siapa@example\.com terdaftar/)).toBeInTheDocument();
    await save(user, MOCK_ONLY_VERIFICATION_CODE);
    expect(await screen.findByText('Kode tidak dapat dipakai lagi. Minta kode baru.')).toBeInTheDocument();
  });

  it('a wrong code is said at the field and keeps the password; the fifth one goes back to asking', async () => {
    const user = userEvent.setup();
    await askFor(user, customer().email);
    await save(user, '000000');
    await waitFor(() => expect(code()).toHaveAccessibleDescription(expect.stringContaining('Kode salah')));
    expect(password()).toHaveValue(NEW_PASSWORD);
    for (let i = 0; i < 4; i += 1) {
      await waitFor(() => expect(button('Simpan sandi baru')).toBeEnabled());
      await user.click(button('Simpan sandi baru'));
    }
    expect(await screen.findByText('Kode tidak dapat dipakai lagi. Minta kode baru.')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Email/)).toHaveValue(customer().email);
  });

  it('says so when no code could be sent, and when the outcome of the change is not known', async () => {
    const user = userEvent.setup();
    server.use(http.post(FORGOT, () => HttpResponse.json({ error: { code: 'CODE_NOT_SENT', message: 'x' } }, { status: 503 }), { once: true }));
    renderApp('/forgot-password', { status: 'anonymous' });
    await user.type(await screen.findByLabelText(/^Email/), customer().email);
    await user.click(button('Kirim kode'));
    expect(await screen.findByText('Kode belum dapat dikirim. Coba lagi sebentar lagi.')).toBeInTheDocument();
    await user.click(button('Kirim kode'));
    await screen.findByRole('heading', { level: 1, name: 'Buat sandi baru' });
    server.use(http.post(RESET, () => HttpResponse.error()));
    await save(user, MOCK_ONLY_VERIFICATION_CODE);
    expect(await screen.findByText(/Kami belum dapat memastikan hasilnya\. Coba masuk dengan sandi baru Anda\./)).toBeInTheDocument();
  });
});
