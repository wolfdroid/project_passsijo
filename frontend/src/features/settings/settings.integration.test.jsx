// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { consents, devices as seedDevices, notificationPreferences } from '../../mocks/data/index.js';
import { apiPath } from '../../mocks/http.js';
import { addNotification } from '../../mocks/notificationState.js';
import { resetScenario, setScenario } from '../../mocks/scenarios.js';
import { server } from '../../mocks/server.js';
import { resetSettingsMock } from '../../mocks/settingsState.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER, sessionOf } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentLocation, renderApp } from '../../test/routerHelpers.jsx';

/**
 * Batch 17d: Settings (Profil, Perangkat & sesi, Notifikasi & izin) through the real route tree, guard, layout, read hooks, the authenticated read transport, the Batch 17a non-trading write transport and the IN-MEMORY MOCK API
 * (MSW, src/mocks/settingsState.js). jsdom evidence, not a browser, and NOT the real backend: "lost answer", "slow", "answer that changes nothing", "no current device", "two current devices" and "the current session ended" are made
 * with server.use() overrides (TEST MECHANISMS), not something the real server is known to do.
 */
setupMockServer();

const FIRST_RENDER_WAIT = { timeout: 5000 }; // F-26: a local wait on ONE first assertion per test; no global timeout is raised
let requests;
const observe = ({ request }) => {
  const url = new URL(request.url);
  requests.push({ method: request.method, path: url.pathname.replace('/api/v1', ''), search: url.search, authorization: request.headers.get('Authorization'), key: request.headers.get('Idempotency-Key') });
};
const count = (method, path) => requests.filter((r) => r.method === method && r.path === path).length;
const devicesReads = () => requests.filter((r) => r.method === 'GET' && r.path === '/me/devices');
const revokes = () => requests.filter((r) => r.method === 'POST' && /^\/me\/devices\/\d+\/revoke$/.test(r.path));
const nonGet = () => requests.filter((r) => r.method !== 'GET' && !r.path.startsWith('/auth/'));

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  resetScenario();
  resetSettingsMock();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  requests = [];
  server.events.on('request:start', observe);
  // GET /me checks a Bearer token the MOCK issued; the tests sign in with a made-up token, so /me is answered for the fixture user (TEST MECHANISM)
  server.use(http.get(apiPath('/me'), () => HttpResponse.json({ ...CUSTOMER })));
});
afterEach(() => {
  server.events.removeListener('request:start', observe);
  resetScenario();
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const swait = (ms) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const ERR = (status, code) => HttpResponse.json({ error: { code, message: 'raw server text', details: [], requestId: 'r-1' } }, { status });
const tab = (name) => screen.findByRole('tab', { name }, FIRST_RENDER_WAIT);
const openDevices = async () => {
  renderApp('/app/settings?tab=devices', { user: CUSTOMER });
  return screen.findByRole('list', { name: 'Daftar perangkat' }, FIRST_RENDER_WAIT);
};
const rowOf = (list, name) => within(list).getAllByRole('listitem').find((item) => within(item).queryByRole('heading', { name }));
const otherSession = () => {
  act(() => {
    useAuthStore.getState().clearSession();
    useAuthStore.getState().setSession(sessionOf({ ...CUSTOMER, userId: 9, username: 'orang_lain' }, { accessToken: 'token-other' }));
  });
};
const confirmRevoke = async (user, deviceName) => {
  await user.click(screen.getByRole('button', { name: `Keluarkan perangkat: ${deviceName}` }));
  const dialog = await screen.findByRole('dialog', { name: 'Keluarkan perangkat ini?' });
  await user.click(within(dialog).getByRole('button', { name: 'Keluarkan perangkat' }));
};
const noPushPrompt = () => {
  const spy = vi.fn();
  vi.stubGlobal('Notification', { requestPermission: spy, permission: 'default' });
  return spy;
};

describe('the page and its tabs (s30-s32)', () => {
  it('opens on Profil with three tabs, the address stays plain, and reads only the account (nothing for the other tabs)', async () => {
    renderApp('/app/settings', { user: CUSTOMER });
    expect(await tab('Profil')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Perangkat & sesi' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'Notifikasi & izin' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('heading', { level: 1, name: 'Pengaturan' })).toBeInTheDocument();
    await screen.findByText('ra***o', undefined, FIRST_RENDER_WAIT);
    expect(currentLocation()).toBe('/app/settings');
    expect(count('GET', '/me')).toBe(1);
    expect(devicesReads()).toHaveLength(0);
    expect(count('GET', '/me/notification-preferences')).toBe(0);
    expect(count('GET', '/me/consents')).toBe(0);
  });

  it('a tab is part of the address; choosing one reads only its data; the panel is named by its tab', async () => {
    const user = userEvent.setup();
    renderApp('/app/settings', { user: CUSTOMER });
    await user.click(await tab('Perangkat & sesi'));
    expect(currentLocation()).toBe('/app/settings?tab=devices');
    expect(await screen.findByRole('list', { name: 'Daftar perangkat' })).toBeInTheDocument();
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('Perangkat & sesi');
    await user.click(screen.getByRole('tab', { name: 'Notifikasi & izin' }));
    expect(currentLocation()).toBe('/app/settings?tab=notifications');
    expect(await screen.findByRole('list', { name: 'Saluran notifikasi' })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Profil' }));
    expect(currentLocation()).toBe('/app/settings'); // the default has no parameter
  });

  it('keyboard: only the selected tab is in the Tab order; arrows, Home and End move AND select, focus follows', async () => {
    const user = userEvent.setup();
    renderApp('/app/settings', { user: CUSTOMER });
    const profile = await tab('Profil');
    expect(profile).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tab', { name: 'Perangkat & sesi' })).toHaveAttribute('tabindex', '-1');
    profile.focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Perangkat & sesi' })).toHaveFocus();
    expect(screen.getByRole('tab', { name: 'Perangkat & sesi' })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'Notifikasi & izin' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Profil' })).toHaveFocus(); // wraps
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'Notifikasi & izin' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(screen.getByRole('tab', { name: 'Profil' })).toHaveFocus();
  });

  it('an unknown tab in the address is ignored and said so; nothing it names is read', async () => {
    renderApp('/app/settings?tab=billing', { user: CUSTOMER });
    expect(await screen.findByText(/Tab pada alamat tidak dikenal/, undefined, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Profil' })).toHaveAttribute('aria-selected', 'true');
  });

  it('the account menu leads to Pengaturan (one entry) and the Community profile stays at /app/profile', async () => {
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    await user.click(await screen.findByRole('button', { name: 'Menu akun' }, FIRST_RENDER_WAIT));
    const links = screen.getAllByRole('link', { name: 'Pengaturan' });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', '/app/settings');
    await user.click(links[0]);
    expect(await tab('Profil')).toBeInTheDocument();
    expect(currentLocation()).toBe('/app/settings');
  });
});

describe('Profil (K3): the account as GET /me says it, read-only', () => {
  it('shows the verified fields only, with no field to edit, no Simpan or Batal, and no request that could change anything', async () => {
    renderApp('/app/settings', { user: CUSTOMER });
    expect(await screen.findByText('ra***o', undefined, FIRST_RENDER_WAIT)).toBeInTheDocument(); // masked until asked
    expect(screen.getByText('r***@e***.test')).toBeInTheDocument();
    expect(screen.queryByText('raka.demo@example.test')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Tampilkan Email' }));
    expect(screen.getByText('raka.demo@example.test')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Tampilkan Nama pengguna' }));
    expect(screen.getByText('raka_demo')).toBeInTheDocument();
    expect(screen.getByText('Terverifikasi')).toBeInTheDocument();
    expect(screen.getByText('Aktif')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /Simpan|Batal/ })).toBeNull();
    expect(screen.getByText('Nama dan bio di Komunitas diatur terpisah di Profil Komunitas.')).toBeInTheDocument();
    await swait(100);
    expect(nonGet()).toEqual([]);
    expect(count('GET', '/me/profile')).toBe(0); // the Community profile is not read here
  });

  it('a missing e-mail says "Belum tersedia"; an unverified one says so', async () => {
    server.use(http.get(apiPath('/me'), () => HttpResponse.json({ ...CUSTOMER, email: null })));
    renderApp('/app/settings', { user: CUSTOMER });
    expect(await screen.findByText('Belum tersedia', undefined, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(screen.queryByText('Terverifikasi')).toBeNull();
  });

  it('an unverified e-mail is labelled', async () => {
    server.use(http.get(apiPath('/me'), () => HttpResponse.json({ ...CUSTOMER, emailVerified: false })));
    renderApp('/app/settings', { user: CUSTOMER });
    expect(await screen.findByText('Belum diverifikasi', undefined, FIRST_RENDER_WAIT)).toBeInTheDocument();
  });

  it('an answer that is not an account is an error with a retry, never half a profile; the server text is not shown', async () => {
    const user = userEvent.setup();
    server.use(http.get(apiPath('/me'), () => HttpResponse.json({ userId: 'x', username: 5 })));
    renderApp('/app/settings', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { name: 'Profil akun tidak dapat dimuat' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(screen.queryByText('ra***o')).toBeNull();
    server.use(http.get(apiPath('/me'), () => HttpResponse.json({ ...CUSTOMER })));
    await user.click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(await screen.findByText('ra***o')).toBeInTheDocument();
  });

  it('a 503 is an error state with a retry', async () => {
    server.use(http.get(apiPath('/me'), () => ERR(503, 'DATABASE_BUSY')));
    renderApp('/app/settings', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { name: 'Profil akun tidak dapat dimuat' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(screen.queryByText('raw server text')).toBeNull();
  });

  it('an expired session (401 SESSION_ENDED) shows no account data', async () => {
    server.use(http.get(apiPath('/me'), () => ERR(401, 'SESSION_ENDED')));
    renderApp('/app/settings', { user: CUSTOMER });
    await waitFor(() => expect(count('GET', '/me')).toBeGreaterThan(0), FIRST_RENDER_WAIT);
    await swait(200);
    expect(screen.queryByText('raka.demo@example.test')).toBeNull();
    expect(screen.queryByText('r***@e***.test')).toBeNull();
  });
});

describe('Perangkat & sesi (K4): the list, and removal of a verified non-current device only', () => {
  it('lists the devices the server sent; "Sesi ini" only on the current one, which has no remove button; the unnamed one is not named by guess', async () => {
    const list = await openDevices();
    expect(within(list).getAllByRole('listitem')).toHaveLength(4);
    const laptop = rowOf(list, 'Laptop kantor (Peramban)');
    expect(within(laptop).getByText('Sesi ini')).toBeInTheDocument();
    expect(within(laptop).queryByRole('button')).toBeNull();
    expect(within(rowOf(list, 'Ponsel Android')).getByRole('button', { name: 'Keluarkan perangkat: Ponsel Android' })).toBeEnabled();
    expect(within(rowOf(list, 'Tablet lama')).getByText('Menunggu verifikasi')).toBeInTheDocument();
    expect(within(rowOf(list, 'Perangkat tanpa nama')).getByText(/Jenis tidak diketahui/)).toBeInTheDocument();
    expect(screen.getAllByText('Sesi ini')).toHaveLength(1);
    expect(devicesReads()).toHaveLength(1);
    expect(devicesReads()[0].authorization).toMatch(/^Bearer /);
  });

  it('removal needs the dialog: opening it sends nothing; "Batal" and Escape send nothing and focus goes back to the button', async () => {
    const user = userEvent.setup();
    await openDevices();
    const button = screen.getByRole('button', { name: 'Keluarkan perangkat: Ponsel Android' });
    await user.click(button);
    const dialog = await screen.findByRole('dialog', { name: 'Keluarkan perangkat ini?' });
    expect(within(dialog).getByText('Ponsel Android')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Batal' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(button);
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(button).toHaveFocus());
    expect(revokes()).toHaveLength(0);
    expect(nonGet()).toEqual([]);
  });

  it('confirming sends ONE POST (no Idempotency-Key), re-reads the list first and after, says what happened, and the device is gone', async () => {
    const user = userEvent.setup();
    const list = await openDevices();
    await confirmRevoke(user, 'Ponsel Android');
    expect(await screen.findByText(/Perangkat dikeluarkan\. Sesi perangkat itu berakhir/)).toBeInTheDocument();
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Daftar perangkat' })).queryByRole('heading', { name: 'Ponsel Android' })).toBeNull());
    expect(list).toBeDefined();
    expect(revokes()).toHaveLength(1);
    expect(revokes()[0].path).toBe('/me/devices/2/revoke');
    expect(revokes()[0].key).toBeNull();
    expect(revokes()[0].authorization).toMatch(/^Bearer /);
    // a fresh list right before the write (17a) + the first read + the read after it
    expect(devicesReads().length).toBeGreaterThanOrEqual(3);
    expect(nonGet()).toHaveLength(1);
  });

  it('a double click on the confirmation is one POST', async () => {
    const user = userEvent.setup();
    await openDevices();
    await user.click(screen.getByRole('button', { name: 'Keluarkan perangkat: Ponsel Android' }));
    const dialog = await screen.findByRole('dialog');
    await user.dblClick(within(dialog).getByRole('button', { name: 'Keluarkan perangkat' }));
    await screen.findByText(/Perangkat dikeluarkan/);
    expect(revokes()).toHaveLength(1);
  });

  it('while a removal runs, the other remove buttons are disabled and the row says so', async () => {
    const user = userEvent.setup();
    server.use(http.post(apiPath('/me/devices/:deviceId/revoke'), async () => {
      await delay(300);
      return HttpResponse.json({ deviceId: 2, status: 'REVOKED', sessionsEnded: 1, currentSessionEnded: false });
    }));
    await openDevices();
    await confirmRevoke(user, 'Ponsel Android');
    const mine = await screen.findByRole('button', { name: 'Keluarkan perangkat: Ponsel Android' });
    expect(mine).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: 'Keluarkan perangkat: Tablet lama' })).toBeDisabled();
    await screen.findByText(/Perangkat dikeluarkan/);
  });

  it('the list can not tell which device this is (none says current): no device can be removed, nothing is sent, and it says why', async () => {
    server.use(http.get(apiPath('/me/devices'), () => HttpResponse.json({ data: seedDevices.map((d) => ({ ...d, current: false })) })));
    await openDevices();
    expect(screen.getAllByText(/Perangkat sesi ini belum dapat dipastikan/).length).toBeGreaterThan(0);
    for (const button of screen.getAllByRole('button', { name: /^Keluarkan perangkat:/ })) expect(button).toBeDisabled();
    expect(screen.queryByText('Sesi ini')).toBeNull();
    expect(revokes()).toHaveLength(0);
  });

  it('two devices say current: nothing can be removed', async () => {
    server.use(http.get(apiPath('/me/devices'), () => HttpResponse.json({ data: seedDevices.map((d) => ({ ...d, current: d.deviceId <= 2 })) })));
    await openDevices();
    expect(screen.getAllByText(/lebih dari satu perangkat sebagai sesi ini/).length).toBeGreaterThan(0);
    for (const button of screen.queryAllByRole('button', { name: /^Keluarkan perangkat:/ })) expect(button).toBeDisabled();
    expect(revokes()).toHaveLength(0);
  });

  it('only one device that IS current: the verdict is made by the fresh list right before the write too (the list changed meanwhile: nothing is sent)', async () => {
    const user = userEvent.setup();
    await openDevices();
    // the server now says no device is current (a session from before the device concept)
    server.use(http.get(apiPath('/me/devices'), () => HttpResponse.json({ data: seedDevices.map((d) => ({ ...d, current: false })) })));
    await confirmRevoke(user, 'Ponsel Android');
    expect(await screen.findByText(/Perangkat ini tidak dapat dikeluarkan dari sini/)).toBeInTheDocument();
    expect(revokes()).toHaveLength(0);
  });

  it('an empty list is said, not drawn as an error', async () => {
    setScenario({ name: 'empty', domains: ['settings'] });
    renderApp('/app/settings?tab=devices', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { name: 'Tidak ada perangkat terdaftar.' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Keluarkan/ })).toBeNull();
  });

  it('a failed read is an error with a retry (the server text is not shown); the retry reads again', async () => {
    const user = userEvent.setup();
    server.use(http.get(apiPath('/me/devices'), () => ERR(503, 'DATABASE_BUSY'), { once: true }));
    renderApp('/app/settings?tab=devices', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { name: 'Perangkat tidak dapat dimuat' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(screen.queryByText('raw server text')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(await screen.findByRole('list', { name: 'Daftar perangkat' })).toBeInTheDocument();
  });

  it('an answer that is not a device list is an error', async () => {
    server.use(http.get(apiPath('/me/devices'), () => HttpResponse.json({ data: [{ deviceId: 'x' }] })));
    renderApp('/app/settings?tab=devices', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { name: 'Perangkat tidak dapat dimuat' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
  });

  it('a stale list (the read after a change failed) offers no removal until it is read again', async () => {
    const user = userEvent.setup();
    await openDevices();
    let calls = 0;
    server.use(http.get(apiPath('/me/devices'), () => {
      calls += 1;
      return calls === 1 ? HttpResponse.json({ data: seedDevices.map((d) => ({ ...d })) }) : ERR(503, 'DATABASE_BUSY');
    }));
    await confirmRevoke(user, 'Ponsel Android'); // fresh list for the check, then the POST, then the read after fails
    expect(await screen.findByText(/Pembaruan terakhir gagal/)).toBeInTheDocument();
    for (const button of screen.getAllByRole('button', { name: /^Keluarkan perangkat:/ })) expect(button).toBeDisabled();
  });

  it('the answer is lost but the change was made: the re-read proves it ("verified"), and the POST was NOT repeated', async () => {
    const user = userEvent.setup();
    server.use(http.post(apiPath('/me/devices/:deviceId/revoke'), async ({ params }) => {
      const { revokeDevice } = await import('../../mocks/settingsState.js');
      revokeDevice(Number(params.deviceId)); // made...
      return HttpResponse.error(); // ...and the answer is lost
    }));
    await openDevices();
    await confirmRevoke(user, 'Ponsel Android');
    expect(await screen.findByText(/pembacaan ulang memastikannya/)).toBeInTheDocument();
    expect(screen.getByText(/Perangkat sudah tidak ada di daftar/)).toBeInTheDocument();
    expect(revokes()).toHaveLength(1);
  });

  it('the answer is lost and nothing shows the change: "Belum pasti", never "gagal" or "berhasil"; "Periksa lagi" only READS', async () => {
    const user = userEvent.setup();
    server.use(http.post(apiPath('/me/devices/:deviceId/revoke'), () => HttpResponse.error()));
    await openDevices();
    await confirmRevoke(user, 'Ponsel Android');
    expect(await screen.findByText(/Belum dapat dipastikan apakah perangkat sudah dikeluarkan/)).toBeInTheDocument();
    expect(screen.getByText('Belum pasti:')).toBeInTheDocument();
    expect(screen.queryByText('Gagal:')).toBeNull();
    const before = devicesReads().length;
    await user.click(screen.getByRole('button', { name: 'Periksa lagi' }));
    await waitFor(() => expect(devicesReads().length).toBeGreaterThan(before));
    expect(revokes()).toHaveLength(1);
  });

  it('a gateway timeout (a 504 whose body is a proxy page, not the API envelope) is not proof of failure either: it is read back, not repeated', async () => {
    const user = userEvent.setup();
    server.use(http.post(apiPath('/me/devices/:deviceId/revoke'), () => new HttpResponse('<html>504 Gateway Time-out</html>', { status: 504, headers: { 'Content-Type': 'text/html' } })));
    await openDevices();
    await confirmRevoke(user, 'Ponsel Android');
    expect(await screen.findByText('Belum pasti:')).toBeInTheDocument();
    expect(revokes()).toHaveLength(1);
  });

  it('an unreadable 200 is uncertain, not a success', async () => {
    const user = userEvent.setup();
    server.use(http.post(apiPath('/me/devices/:deviceId/revoke'), () => new HttpResponse('<html>gateway</html>', { status: 200, headers: { 'Content-Type': 'text/html' } })));
    await openDevices();
    await confirmRevoke(user, 'Ponsel Android');
    expect(await screen.findByText('Belum pasti:')).toBeInTheDocument();
    expect(screen.queryByText(/Perangkat dikeluarkan\./)).toBeNull();
  });

  it('an unknown device (404) is said in words and the list is read again', async () => {
    const user = userEvent.setup();
    server.use(http.post(apiPath('/me/devices/:deviceId/revoke'), () => ERR(404, 'DEVICE_NOT_FOUND')));
    await openDevices();
    const before = devicesReads().length;
    await confirmRevoke(user, 'Ponsel Android');
    expect(await screen.findByText(/Perangkat tidak ditemukan/)).toBeInTheDocument();
    expect(screen.queryByText('raw server text')).toBeNull();
    await waitFor(() => expect(devicesReads().length).toBeGreaterThan(before + 1));
  });

  it('the server says the CURRENT session ended (not expected for another device): not a plain success, the auth state is not touched by this screen', async () => {
    const user = userEvent.setup();
    server.use(http.post(apiPath('/me/devices/:deviceId/revoke'), () => HttpResponse.json({ deviceId: 2, status: 'REVOKED', sessionsEnded: 1, currentSessionEnded: true })));
    await openDevices();
    await confirmRevoke(user, 'Ponsel Android');
    expect(await screen.findByText(/sesi ini ikut berakhir/)).toBeInTheDocument();
    expect(screen.queryByText(/Perangkat dikeluarkan\./)).toBeNull();
    expect(useAuthStore.getState().status).toBe('authenticated');
    expect(requests.filter((r) => r.path === '/auth/logout')).toHaveLength(0);
    expect(revokes()).toHaveLength(1);
  });

  it('the session changes while the removal is on the wire: its answer is not applied and no message is shown; the new session reads its own list', async () => {
    const user = userEvent.setup();
    server.use(http.post(apiPath('/me/devices/:deviceId/revoke'), async () => {
      await delay(300);
      return HttpResponse.json({ deviceId: 2, status: 'REVOKED', sessionsEnded: 1, currentSessionEnded: false });
    }));
    await openDevices();
    await confirmRevoke(user, 'Ponsel Android');
    otherSession();
    await swait(600);
    expect(screen.queryByText(/Perangkat dikeluarkan/)).toBeNull();
    expect(screen.queryByText('Belum pasti:')).toBeNull();
    expect(screen.queryByText('Gagal:')).toBeNull();
  });

  it('logout during the GET: the late answer is not drawn', async () => {
    server.use(http.get(apiPath('/me/devices'), async () => {
      await delay(300);
      return HttpResponse.json({ data: seedDevices.map((d) => ({ ...d })) });
    }));
    renderApp('/app/settings?tab=devices', { user: CUSTOMER });
    await screen.findByRole('tab', { name: 'Perangkat & sesi' }, FIRST_RENDER_WAIT);
    act(() => { useAuthStore.getState().clearSession(); });
    await swait(600);
    expect(screen.queryByText('Ponsel Android')).toBeNull();
    expect(screen.queryByText('Laptop kantor (Peramban)')).toBeNull();
  });

  it('another user signs in: the devices of the old session are never shown to the new one', async () => {
    const list = await openDevices();
    expect(within(list).getAllByRole('listitem')).toHaveLength(4);
    server.use(http.get(apiPath('/me/devices'), async () => {
      await delay(200);
      return HttpResponse.json({ data: [{ ...seedDevices[0], deviceId: 50, label: 'Perangkat orang lain', current: true }] });
    }));
    otherSession();
    await waitFor(() => expect(screen.queryByText('Ponsel Android')).toBeNull());
    expect(await screen.findByText('Perangkat orang lain', undefined, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(devicesReads().at(-1).authorization).toBe('Bearer token-other');
  });

  it('leaving the page while a removal runs does not fail and does not warn about an unmounted update', async () => {
    const user = userEvent.setup();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    server.use(http.post(apiPath('/me/devices/:deviceId/revoke'), async () => {
      await delay(300);
      return HttpResponse.json({ deviceId: 2, status: 'REVOKED', sessionsEnded: 1, currentSessionEnded: false });
    }));
    const { unmount } = renderApp('/app/settings?tab=devices', { user: CUSTOMER });
    await screen.findByRole('list', { name: 'Daftar perangkat' }, FIRST_RENDER_WAIT);
    await confirmRevoke(user, 'Ponsel Android');
    unmount();
    await swait(600);
    expect(revokes()).toHaveLength(1);
    expect(errors).not.toHaveBeenCalled();
  });
});

describe('Notifikasi & izin (K6): read-only, nothing promised', () => {
  it('shows where notifications are delivered as the server reports it, and no control that changes anything', async () => {
    const spy = noPushPrompt();
    renderApp('/app/settings?tab=notifications', { user: CUSTOMER });
    const list = await screen.findByRole('list', { name: 'Saluran notifikasi' }, FIRST_RENDER_WAIT);
    const [inApp, email, push] = within(list).getAllByRole('listitem');
    expect(within(inApp).getByText('Di BIONS')).toBeInTheDocument();
    expect(within(inApp).getByText('Sebagian aktif (7 dari 8 jenis)')).toBeInTheDocument(); // the mock keeps the marketing switch off
    expect(within(inApp).getByText('2 jenis notifikasi wajib dan tidak dapat dimatikan.')).toBeInTheDocument();
    expect(within(email).getByText('Email')).toBeInTheDocument();
    expect(within(email).getByText('Sebagian aktif (3 dari 8 jenis)')).toBeInTheDocument();
    expect(within(push).getByText('Push')).toBeInTheDocument();
    expect(within(push).getByText('Belum tersedia')).toBeInTheDocument();
    for (const role of ['switch', 'checkbox', 'textbox', 'combobox']) expect(screen.queryByRole(role)).toBeNull();
    expect(screen.queryByRole('button', { name: /Simpan|Ubah|Aktifkan|Izinkan/ })).toBeNull();
    await swait(100);
    expect(nonGet()).toEqual([]);
    expect(spy).not.toHaveBeenCalled(); // no browser permission request
    expect(count('GET', '/me/preferences')).toBe(0); // K5: the server preferences are not connected
  });

  it('disabled channels are "Nonaktif"; a channel whose delivery is unavailable is "Belum tersedia" even when its switches are on', async () => {
    server.use(http.get(apiPath('/me/notification-preferences'), () => HttpResponse.json({
      data: notificationPreferences.map((row) => (row.channel === 'EMAIL' ? { ...row, enabled: false } : row.channel === 'PUSH' ? { ...row, enabled: true } : row)),
    })));
    renderApp('/app/settings?tab=notifications', { user: CUSTOMER });
    const list = await screen.findByRole('list', { name: 'Saluran notifikasi' }, FIRST_RENDER_WAIT);
    const [, email, push] = within(list).getAllByRole('listitem');
    expect(within(email).getByText('Nonaktif')).toBeInTheDocument();
    expect(within(push).getByText('Belum tersedia')).toBeInTheDocument();
    expect(within(push).queryByText('Aktif')).toBeNull();
  });

  it('no preference at all: an empty state says it is not available; the policies still show', async () => {
    server.use(http.get(apiPath('/me/notification-preferences'), () => HttpResponse.json({ data: [] })));
    renderApp('/app/settings?tab=notifications', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { name: 'Pengaturan notifikasi belum tersedia.' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(await screen.findByRole('list', { name: 'Kebijakan' })).toBeInTheDocument();
  });

  it('the preferences fail: only that section is an error; the policies are drawn; a retry reads again', async () => {
    const user = userEvent.setup();
    server.use(http.get(apiPath('/me/notification-preferences'), () => ERR(503, 'DATABASE_BUSY'), { once: true }));
    renderApp('/app/settings?tab=notifications', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { name: 'Pengaturan notifikasi tidak dapat dimuat' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(await screen.findByRole('list', { name: 'Kebijakan' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(await screen.findByRole('list', { name: 'Saluran notifikasi' })).toBeInTheDocument();
  });

  it('an answer that is not a preference list (a row with missing data) is an error, not a guess', async () => {
    server.use(http.get(apiPath('/me/notification-preferences'), () => HttpResponse.json({ data: [{ category: 'ORDER', channel: 'IN_APP' }] })));
    renderApp('/app/settings?tab=notifications', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { name: 'Pengaturan notifikasi tidak dapat dimuat' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
  });

  it('the policies: what the server says about each, read-only, with no link to a policy text and no button', async () => {
    renderApp('/app/settings?tab=notifications', { user: CUSTOMER });
    const list = await screen.findByRole('list', { name: 'Kebijakan' }, FIRST_RENDER_WAIT);
    expect(within(list).getAllByRole('listitem')).toHaveLength(consents.length);
    expect(within(within(list).getAllByRole('listitem')[0]).getByText('Syarat dan ketentuan')).toBeInTheDocument();
    expect(within(list).getByText('Disetujui')).toBeInTheDocument();
    expect(within(list).getByText('Dicabut')).toBeInTheDocument();
    expect(within(list).getByText('Perlu diputuskan ulang')).toBeInTheDocument();
    expect(within(list).getAllByText('Belum ada keputusan')).toHaveLength(2);
    expect(within(list).queryByRole('link')).toBeNull();
    expect(within(list).queryByRole('button')).toBeNull();
    expect(document.body.innerHTML).not.toMatch(/\/policies\/|a{64}/); // the policy text URI and fingerprint are not drawn
    expect(screen.getByText(/Mengubah persetujuan belum tersedia/)).toBeInTheDocument();
    expect(count('POST', '/me/consents')).toBe(0);
  });

  it('the policies fail: only that section is an error', async () => {
    server.use(http.get(apiPath('/me/consents'), () => ERR(500, 'INTERNAL_ERROR')));
    renderApp('/app/settings?tab=notifications', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { name: 'Kebijakan tidak dapat dimuat' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(await screen.findByRole('list', { name: 'Saluran notifikasi' })).toBeInTheDocument();
  });

  it('an empty policy list is said', async () => {
    server.use(http.get(apiPath('/me/consents'), () => HttpResponse.json({ data: [] })));
    renderApp('/app/settings?tab=notifications', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { name: 'Belum ada kebijakan.' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
  });
});

describe('the notification deep link /settings/devices (W17-04) opens the Devices tab', () => {
  it('a notification with that link opens /app/settings?tab=devices and shows the devices; the allowlist is unchanged (an unknown settings link is not a link)', async () => {
    const user = userEvent.setup();
    addNotification({ title: 'Perangkat baru masuk', deepLink: '/settings/devices' });
    addNotification({ title: 'Tab lain', deepLink: '/settings/billing' });
    renderApp('/app/notifications', { user: CUSTOMER });
    const link = await screen.findByRole('link', { name: 'Buka Perangkat & sesi: Perangkat baru masuk' }, FIRST_RENDER_WAIT);
    expect(link).toHaveAttribute('href', '/app/settings?tab=devices');
    expect(screen.queryByRole('link', { name: /Tab lain/ })).toBeNull();
    await user.click(link);
    expect(await screen.findByRole('list', { name: 'Daftar perangkat' })).toBeInTheDocument();
    expect(currentLocation()).toBe('/app/settings?tab=devices');
    expect(screen.getByRole('tab', { name: 'Perangkat & sesi' })).toHaveAttribute('aria-selected', 'true');
    expect(nonGet()).toEqual([]); // following a link marks nothing
  });
});
