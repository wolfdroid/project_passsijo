// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { apiPath } from '../../mocks/http.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER, sessionOf } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentLocation, renderApp } from '../../test/routerHelpers.jsx';
import { STAFF_ALL, STAFF_USERS } from '../../test/staffFixtures.js';

/**
 * Batch 21b: the staff foundation through the real route tree, the guards, the layout and the staff mock behind them: the menu and the pages follow the grants of the session, the landing page, the "Peran dan akses" page and the
 * unavailable "Log audit" page, the one read (what needs attention), a grant that changes, a session that is not fully verified, and sessions that change. The behaviour of the MOCK (not of the real backend).
 */
setupMockServer();
let calls;
const observe = ({ request }) => calls.push({ method: request.method, path: new URL(request.url).pathname.replace('/api/v1', '') });
const staffCalls = () => calls.filter((call) => call.path.startsWith('/staff'));
const FIRST = { timeout: 4000 };
/** A complete answer of GET /staff/ops/status (the dashboard reads the whole status now, not only the attention list). */
const statusBody = (attention = [], asOf = '2026-12-13T03:15:00Z') => ({
  asOf, attention, attentionAfterSeconds: null,
  outbox: { due: 0, oldestDueAt: null, oldestDueAgeSeconds: null, expiredClaims: 0, dead: 0 },
  settlements: { overdue: 0, oldestDueAt: null, oldestDueAgeSeconds: null },
  unknownOrders: { count: 0, oldestSince: null, oldestAgeSeconds: null },
  market: { newestQuoteAt: null, newestQuoteAgeSeconds: null },
  validation: { violations: 0 },
  databasePool: { open: 1, inUse: 0, max: 10 },
});
const statusCalls = () => staffCalls().filter((call) => call.path === '/staff/ops/status');

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  calls = [];
  server.events.on('request:start', observe);
});
afterEach(() => {
  server.events.removeListener('request:start', observe);
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.unstubAllEnvs();
});

const open = (path, user) => renderApp(path, { user });
const nav = () => screen.getByRole('navigation', { name: 'Navigasi staf' });
const menu = () => within(nav()).getAllByRole('link').map((link) => link.textContent);
const heading = (name) => screen.findByRole('heading', { level: 1, name }, FIRST);
const home = () => heading(/^Selamat (pagi|siang|sore|malam)/); // UX-1B.3F: the greeting is the h1 of the Dashboard

describe('the menu follows the grants of the session', () => {
  it.each([
    ['sinta_ops', ['Ringkasan Operasional', 'Dukungan Nasabah', 'Peran dan Akses', 'Log Audit Belum tersedia']],
    ['moderator_dina', ['Ringkasan Operasional', 'Moderasi Komunitas', 'Peran dan Akses', 'Log Audit Belum tersedia']],
    ['penerbit_hadi', ['Ringkasan Operasional', 'Penerbitan Riset', 'Peran dan Akses', 'Log Audit Belum tersedia']],
    ['ops_trading_aji', ['Ringkasan Operasional', 'Status Layanan', 'Kontrol Simulasi', 'Peran dan Akses', 'Log Audit Belum tersedia']],
    ['ops_ai_maya', ['Ringkasan Operasional', 'Kontrol Simulasi', 'Peran dan Akses', 'Log Audit Belum tersedia']],
    ['ops_keamanan_tio', ['Ringkasan Operasional', 'Status Layanan', 'Kontrol Simulasi', 'Peran dan Akses', 'Log Audit Belum tersedia']],
    ['admin_bayu', ['Ringkasan Operasional', 'Dukungan Nasabah', 'Status Layanan', 'Kontrol Simulasi', 'Peran dan Akses', 'Log Audit Belum tersedia']],
    ['staf_multi_sari', ['Ringkasan Operasional', 'Dukungan Nasabah', 'Moderasi Komunitas', 'Peran dan Akses', 'Log Audit Belum tersedia']],
    ['staf_lain', ['Ringkasan Operasional', 'Peran dan Akses', 'Log Audit Belum tersedia']],
    ['staf_semua_peran', ['Ringkasan Operasional', 'Dukungan Nasabah', 'Moderasi Komunitas', 'Penerbitan Riset', 'Status Layanan', 'Kontrol Simulasi', 'Peran dan Akses', 'Log Audit Belum tersedia']],
  ])('%s sees only what the grants open (ADMIN has no Moderasi and no Penerbitan riset)', async (username, expected) => {
    open('/staff', STAFF_USERS[username]);
    await home();
    expect(menu()).toEqual(expected);
    expect(screen.getByRole('link', { name: 'Panduan Staf' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keluar' })).toBeEnabled();
  });

  it('the mobile menu button and the footer keep working with a filtered menu', async () => {
    open('/staff', STAFF_USERS.moderator_dina);
    await home();
    const button = screen.getByRole('button', { name: 'Menu' });
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(screen.getByRole('link', { name: 'Moderasi Komunitas' }));
    expect(currentLocation()).toBe('/staff/moderasi');
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('a direct address cannot bypass the grant', () => {
  it.each([
    ['sinta_ops', '/staff/moderasi'], ['sinta_ops', '/staff/riset'], ['sinta_ops', '/staff/status-layanan'], ['sinta_ops', '/staff/kontrol-simulasi'],
    ['admin_bayu', '/staff/moderasi'], ['admin_bayu', '/staff/riset'], ['moderator_dina', '/staff/dukungan'], ['penerbit_hadi', '/staff/status-layanan'], ['ops_ai_maya', '/staff/status-layanan'],
  ])('%s opening %s sees "no access" inside the layout, with the menu and the way back, and nothing is read', async (username, path) => {
    open(path, STAFF_USERS[username]);
    expect(await screen.findByRole('heading', { name: 'Anda tidak memiliki akses ke halaman ini' }, FIRST)).toBeInTheDocument();
    expect(nav()).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Kembali ke Ringkasan' })).toHaveAttribute('href', '/staff');
    expect(document.body).not.toHaveTextContent(/sedang disiapkan/);
    expect(staffCalls()).toEqual([]);
  });

  it('a page the grant opens renders (here a placeholder of a later batch)', async () => {
    open('/staff/dukungan', STAFF_USERS.admin_bayu);
    expect(await heading('Dukungan Nasabah')).toBeInTheDocument();
  });

  it('a customer cannot open the staff area at all', async () => {
    open('/staff', CUSTOMER);
    expect(await screen.findByRole('heading', { name: 'Anda tidak memiliki akses' }, FIRST)).toBeInTheDocument();
    expect(staffCalls()).toEqual([]);
  });

  it('staff whose only grant has ended, or with none, are not let into the area', async () => {
    open('/staff', { ...STAFF_USERS.sinta_ops, staffRoles: [{ code: 'SUPPORT', expiresAt: '2020-01-01T00:00:00Z' }] });
    expect(await screen.findByRole('heading', { name: 'Anda tidak memiliki akses' }, FIRST)).toBeInTheDocument();
  });

  it('a grant that is taken away while the page is open is followed at the next render (the profile of the session changes)', async () => {
    open('/staff/dukungan', STAFF_USERS.admin_bayu);
    await heading('Dukungan Nasabah');
    act(() => { useAuthStore.setState((state) => ({ user: { ...state.user, staffRoles: [{ code: 'TRADING_OPS', expiresAt: null }] } })); });
    expect(await screen.findByRole('heading', { name: 'Anda tidak memiliki akses ke halaman ini' })).toBeInTheDocument();
    expect(menu()).toEqual(['Ringkasan Operasional', 'Status Layanan', 'Kontrol Simulasi', 'Peran dan Akses', 'Log Audit Belum tersedia']);
  });
});

describe('the landing page (FigCraft UX-2J): the work list of the grants, no invented figures, one honest read', () => {
  it('SUPPORT: only the Dukungan row and the Dukungan panel; the only reads are the two Support reads (UX-1B.3), no status read', async () => {
    open('/staff', STAFF_USERS.sinta_ops);
    await home();
    const work = await screen.findByRole('region', { name: 'Pekerjaan menunggu' }, FIRST);
    expect(within(work).getAllByRole('listitem').map((row) => row.querySelector('span').textContent)).toEqual(['Dukungan Nasabah']);
    expect(within(work).getByRole('link', { name: 'Buka Dukungan Nasabah' })).toHaveAttribute('href', '/staff/dukungan');
    expect(await screen.findByRole('region', { name: 'Dukungan Nasabah' }, FIRST)).toBeInTheDocument();
    await waitFor(() => expect(staffCalls()).toHaveLength(2), FIRST);
    expect(staffCalls()).toEqual([{ method: 'GET', path: '/staff/support/cases' }, { method: 'GET', path: '/staff/support/cases' }]);
  });

  it('all seven grants: five rows in the order of the design, each with a link to its page', async () => {
    open('/staff', STAFF_ALL);
    await home();
    const work = await screen.findByRole('region', { name: 'Pekerjaan menunggu' }, FIRST);
    expect(within(work).getAllByRole('listitem').map((row) => row.querySelector('span').textContent)).toEqual(['Dukungan Nasabah', 'Moderasi Komunitas', 'Penerbitan Riset', 'Status Layanan', 'Kontrol Simulasi']);
    expect(within(work).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/staff/dukungan', '/staff/moderasi', '/staff/riset', '/staff/status-layanan', '/staff/kontrol-simulasi']);
  });

  it.each(['ops_trading_aji', 'ops_keamanan_tio', 'admin_bayu'])('%s: ONE read of GET /staff/ops/status (shared by the line of attention and the Operasional panel), and the answer is said in words with a link to the page', async (username) => {
    open('/staff', STAFF_USERS[username]);
    expect(await screen.findByText(/Perlu perhatian: antrean kirim tertunda\. Per /, {}, FIRST)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Lihat Status Layanan' })).toHaveAttribute('href', '/staff/status-layanan');
    await screen.findByRole('region', { name: 'Status per layanan' }, FIRST);
    await waitFor(() => expect(staffCalls().filter((call) => call.path === '/staff/ops/service-controls')).toHaveLength(1), FIRST);
    expect(statusCalls()).toEqual([{ method: 'GET', path: '/staff/ops/status' }]);
    expect(staffCalls().every((call) => call.method === 'GET')).toBe(true);
  });

  it('an empty list says that nothing needs attention (with the time), not a figure of the server', async () => {
    server.use(http.get(apiPath('/staff/ops/status'), () => HttpResponse.json(statusBody([]))));
    open('/staff', STAFF_USERS.admin_bayu);
    expect(await screen.findByText(/Tidak ada yang perlu perhatian per /, {}, FIRST)).toBeInTheDocument();
  });

  it('a grant that was taken away on the server (403 ROLE_REQUIRED) is said in words about the access, keeps the session, and "Coba lagi" asks again', async () => {
    const aji = STAFF_USERS.ops_trading_aji;
    mockAuth.setStaffGrantsForTests(aji.userId, []);
    open('/staff', aji);
    expect(await screen.findByText('Ringkasan perhatian tidak dapat dimuat', {}, FIRST)).toBeInTheDocument();
    expect((await screen.findAllByText(/Peran Anda tidak lagi mengizinkan membaca data ini/)).length).toBeGreaterThanOrEqual(1);
    expect(useAuthStore.getState().status).toBe('authenticated');
    expect(screen.queryByText('Sesi Anda berakhir')).not.toBeInTheDocument();
    expect(document.querySelector('main').textContent).not.toMatch(/\d+ dari \d+ menyala/); // no figure of the older answer, no invented zero
    mockAuth.setStaffGrantsForTests(aji.userId, [{ code: 'TRADING_OPS', expiresAt: null }]);
    await userEvent.click(within(screen.getByRole('region', { name: 'Operasional Layanan' })).getByRole('button', { name: 'Coba lagi' }));
    expect(await screen.findByText(/Perlu perhatian/, {}, FIRST)).toBeInTheDocument();
    expect(statusCalls()).toHaveLength(2); // the first answer (403) and the manual retry
  });

  it('a session that did not finish the code step (403 MFA_REQUIRED) is told so, and the server text never appears', async () => {
    const admin = STAFF_USERS.admin_bayu;
    const session = mockAuth.createSession({ userId: admin.userId, mfaVerified: false });
    renderApp('/staff', { user: admin, accessToken: mockAuth.issueAccessToken(session.sessionId).token });
    expect((await screen.findAllByText(/Langkah verifikasi kode belum selesai/, {}, FIRST)).length).toBeGreaterThanOrEqual(1);
    expect(document.body).not.toHaveTextContent('MFA_REQUIRED');
  });

  it('a 500 and an answer that is not the contract are an error with a retry; nothing is invented, and the cards stay', async () => {
    server.use(http.get(apiPath('/staff/ops/status'), () => HttpResponse.json({ error: { code: 'INTERNAL_ERROR', message: 'ORA-00600 secret', details: [] } }, { status: 500 }), { once: true }));
    open('/staff', STAFF_USERS.admin_bayu);
    expect(await screen.findByText('Ringkasan perhatian tidak dapat dimuat', {}, FIRST)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('ORA-00600');
    expect(screen.getByRole('link', { name: 'Buka Dukungan Nasabah' })).toBeInTheDocument();
    server.use(http.get(apiPath('/staff/ops/status'), () => HttpResponse.json({ attention: 'x' })));
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }));
    await waitFor(() => expect(screen.getByText('Ringkasan perhatian tidak dapat dimuat')).toBeInTheDocument());
    expect(screen.queryByText(/Perlu perhatian/)).not.toBeInTheDocument();
  });

  it('a staff member with only an unknown grant sees no card and is told so; the page for their access is one link away', async () => {
    open('/staff', STAFF_USERS.staf_lain);
    expect(await screen.findByText(/belum memiliki peran yang membuka halaman operasional/, {}, FIRST)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Halaman yang dapat Anda buka' })).not.toBeInTheDocument();
    expect(staffCalls()).toEqual([]);
  });
});

describe('"Peran dan akses" (FigCraft s64) is read only, and "Log audit" (s63) is not available', () => {
  it('shows who is signed in and the active grants in words with the pages they open; an unknown grant is "Peran lain" and opens nothing; no form, no role action', async () => {
    open('/staff/peran-akses', STAFF_USERS.staf_multi_sari);
    await heading('Peran dan Akses');
    const roles = within(screen.getByRole('list', { name: 'Peran aktif' }));
    expect(roles.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['DukunganMembuka: Dukungan.', 'ModeratorMembuka: Moderasi.']);
    expect(screen.getByText('st***i')).toBeInTheDocument(); // the user name is masked (utils/credentialMask.js)
    expect(screen.queryByText('staf_multi_sari')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Pengelolaan peran belum bisa dilakukan di sini' })).toBeInTheDocument();
    expect(within(screen.getByRole('main')).getByText('Belum tersedia')).toBeInTheDocument();
    expect(within(screen.getByRole('main')).queryAllByRole('button')).toEqual([]);
    expect(within(screen.getByRole('main')).queryAllByRole('textbox')).toEqual([]);
    expect(document.querySelector('main').textContent).not.toContain('@'); // no e-mail address
    expect(staffCalls()).toEqual([]);
  });

  it('ADMIN is shown as Admin with ONLY the pages the server accepts it for', async () => {
    open('/staff/peran-akses', STAFF_USERS.admin_bayu);
    await heading('Peran dan Akses');
    expect(screen.getByText('Membuka: Dukungan, Status layanan, Kontrol simulasi.')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/Moderasi, |Penerbitan riset\./);
  });

  it('an unknown grant is plain text with its code and opens nothing', async () => {
    open('/staff/peran-akses', STAFF_USERS.staf_lain);
    await heading('Peran dan Akses');
    expect(screen.getByText(/Peran lain:/)).toHaveTextContent('Peran lain: COMPLIANCE');
    expect(screen.getByText('Peran ini tidak membuka halaman operasional di konsol ini.')).toBeInTheDocument();
  });

  it('Log audit shows no record, filter or action and asks the server for nothing', async () => {
    open('/staff/log-audit', STAFF_ALL);
    await heading('Log Audit');
    expect(within(screen.getByRole('main')).getByText('Belum tersedia')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Log audit belum bisa dibaca dari konsol' })).toBeInTheDocument();
    const main = within(screen.getByRole('main'));
    expect(main.queryAllByRole('table')).toEqual([]);
    expect(main.queryAllByRole('combobox')).toEqual([]);
    expect(main.queryAllByRole('button')).toEqual([]);
    expect(staffCalls()).toEqual([]);
  });
});

describe('sessions: nothing of one staff member is there for the next', () => {
  it('staff A reads the status, the session becomes staff B (support only): the banner and the status card are gone, and nothing more is read', async () => {
    open('/staff', STAFF_USERS.admin_bayu);
    expect(await screen.findByText(/Perlu perhatian/, {}, FIRST)).toBeInTheDocument();
    const token = mockAuth.issueAccessToken(mockAuth.createSession({ userId: STAFF_USERS.sinta_ops.userId, mfaVerified: true }).sessionId).token;
    act(() => { useAuthStore.getState().clearSession(); useAuthStore.getState().setSession(sessionOf(STAFF_USERS.sinta_ops, { accessToken: token })); });
    await waitFor(() => expect(screen.queryByText(/Perlu perhatian/)).not.toBeInTheDocument());
    expect(menu()).toEqual(['Ringkasan Operasional', 'Dukungan Nasabah', 'Peran dan Akses', 'Log Audit Belum tersedia']);
    expect(screen.queryByRole('link', { name: 'Buka Status layanan' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Operasional Layanan' })).not.toBeInTheDocument();
    expect(statusCalls()).toHaveLength(1); // the one read of A; B (support only) asks nothing of the operations status
    expect(staffCalls().filter((call) => call.path.startsWith('/staff/ops'))).toHaveLength(2); // A: status and service controls; B: none
  });

  it('the answer of staff A arrives AFTER the session became staff B: it is dropped, B is shown nothing of it, and B (who may read) asks with B\'s own token', async () => {
    const seen = [];
    server.use(http.get(apiPath('/staff/ops/status'), async ({ request }) => {
      seen.push(request.headers.get('Authorization'));
      if (seen.length === 1) { await delay(250); return HttpResponse.json(statusBody(['POOL_FULL'])); }
      return HttpResponse.json(statusBody([], '2026-12-13T03:16:00Z'));
    }));
    open('/staff', STAFF_USERS.admin_bayu);
    await waitFor(() => expect(seen).toHaveLength(1));
    const b = STAFF_USERS.ops_keamanan_tio;
    const token = mockAuth.issueAccessToken(mockAuth.createSession({ userId: b.userId, mfaVerified: true }).sessionId).token;
    act(() => { useAuthStore.getState().clearSession(); useAuthStore.getState().setSession(sessionOf(b, { accessToken: token })); });
    expect((await screen.findAllByText(/Tidak ada yang perlu perhatian/, {}, FIRST)).length).toBeGreaterThanOrEqual(1); // the line of attention, and the work row of the status page
    await act(async () => { await delay(400); });
    expect(screen.queryByText(/koneksi database penuh/)).not.toBeInTheDocument();
    expect(seen[1]).toBe(`Bearer ${token}`);
  });

  it('when the staff session ends nothing of it stays on the screen or in browser storage', async () => {
    open('/staff', STAFF_USERS.admin_bayu);
    await screen.findByText(/Perlu perhatian/, {}, FIRST);
    act(() => { useAuthStore.getState().clearSession(); });
    await waitFor(() => expect(screen.queryByRole('navigation', { name: 'Navigasi staf' })).not.toBeInTheDocument());
    expect(document.body).not.toHaveTextContent(/Perlu perhatian|antrean kirim/);
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toMatch(/Perlu perhatian|antrean|admin_bayu|ADMIN/);
  });

  it('logout while the read is on the wire: the late answer is not drawn for anybody', async () => {
    server.use(http.get(apiPath('/staff/ops/status'), async () => { await delay(200); return HttpResponse.json(statusBody(['UNKNOWN_ORDERS'])); }));
    open('/staff', STAFF_USERS.admin_bayu);
    await waitFor(() => expect(statusCalls()).toHaveLength(1));
    act(() => { useAuthStore.getState().clearSession(); });
    await act(async () => { await delay(350); });
    expect(document.body).not.toHaveTextContent(/order yang hasilnya belum pasti/);
  });
});
