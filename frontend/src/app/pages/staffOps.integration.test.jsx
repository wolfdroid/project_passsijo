// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { apiPath } from '../../mocks/http.js';
import { server } from '../../mocks/server.js';
import { setOutboxEventStatusForTests, setStaffOpsFaultForTests, staffOpsWritesForTests } from '../../mocks/staffOpsState.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { sessionOf } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { renderApp } from '../../test/routerHelpers.jsx';
import { STAFF_USERS } from '../../test/staffFixtures.js';

/**
 * Batch 21c: Staff Operations through the real route tree, the guards, the layout and the staff mock behind them: the six switches, the status, the dead outbox, the switch of a service and the replay of an event, each with its
 * confirmation; what each grant sees and can press; what is said when an answer is refused or can not be known; and sessions that change. The behaviour of the MOCK (not of the real backend).
 */
setupMockServer();
let calls;
const observe = ({ request }) => calls.push({ method: request.method, path: new URL(request.url).pathname.replace('/api/v1', ''), headers: Object.fromEntries(request.headers.entries()) });
const writes = () => calls.filter((call) => ['PUT', 'POST'].includes(call.method) && call.path.startsWith('/staff'));
const reads = (path) => calls.filter((call) => call.method === 'GET' && call.path === path);
const FIRST = { timeout: 4000 };
const REASON = 'Insiden 12: umpan harga basi';
const REPLAY_REASON = 'Layanan email pulih, aman dikirim';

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

const open = (path, username) => renderApp(path, { user: STAFF_USERS[username] });
const heading = (name) => screen.findByRole('heading', { level: 1, name }, FIRST);
const card = async (label) => (await screen.findByRole('heading', { level: 3, name: label }, FIRST)).closest('li');
const dialog = () => screen.findByRole('dialog', {}, FIRST);
const typeReason = async (text = REASON) => userEvent.type(within(await dialog()).getByLabelText(/Alasan/), text);
const press = async (name) => userEvent.click(within(await dialog()).getByRole('button', { name }));
const error = (status, code) => HttpResponse.json({ error: { code, message: 'ORA-rahasia', details: [], requestId: 'r' } }, { status });
const setGrants = (codes) => act(() => { useAuthStore.setState((state) => ({ user: { ...state.user, staffRoles: codes.map((code) => ({ code, expiresAt: null })) } })); });
const switchTo = (username) => {
  const user = STAFF_USERS[username];
  const token = mockAuth.issueAccessToken(mockAuth.createSession({ userId: user.userId, mfaVerified: true }).sessionId).token;
  act(() => { useAuthStore.getState().clearSession(); useAuthStore.getState().setSession(sessionOf(user, { accessToken: token })); });
  return token;
};

describe('Kontrol simulasi: the six switches, as the server reports them', () => {
  it('shows the six services with their state, the newest change the server reports, and what a switch does; no invented history', async () => {
    open('/staff/kontrol-simulasi', 'admin_bayu');
    await heading('Kontrol simulasi');
    const items = await screen.findAllByRole('heading', { level: 3 }, FIRST);
    expect(items.map((item) => item.textContent)).toEqual(['Pengiriman order', 'Transfer simulasi', 'Asisten AI', 'Posting komunitas', 'Unggahan berkas', 'Data pasar']);
    expect(within(await card('Pengiriman order')).getByText('Menyala')).toBeInTheDocument();
    expect(within(await card('Pengiriman order')).getByText('Belum pernah diubah.')).toBeInTheDocument();
    const community = await card('Posting komunitas');
    expect(within(community).getByText('Mati')).toBeInTheDocument();
    expect(within(community).getByText(/Dimatikan sejak .*Berakhir otomatis/)).toBeInTheDocument();
    expect(within(community).getByText(/Alasan terakhir: Gelombang spam/)).toBeInTheDocument();
    expect(calls.filter((call) => call.path.startsWith('/staff')).map((call) => `${call.method} ${call.path}`)).toEqual(['GET /staff/ops/service-controls']);
  });

  it.each([
    ['ops_trading_aji', ['Pengiriman order', 'Transfer simulasi', 'Data pasar']],
    ['ops_ai_maya', ['Asisten AI']],
    ['ops_keamanan_tio', ['Pengiriman order', 'Transfer simulasi', 'Asisten AI', 'Posting komunitas', 'Unggahan berkas', 'Data pasar']],
    ['admin_bayu', ['Pengiriman order', 'Transfer simulasi', 'Asisten AI', 'Posting komunitas', 'Unggahan berkas', 'Data pasar']],
  ])('%s has an action button only for the services it may switch; the others are read only text', async (username, switchable) => {
    open('/staff/kontrol-simulasi', username);
    await heading('Kontrol simulasi');
    for (const label of ['Pengiriman order', 'Transfer simulasi', 'Asisten AI', 'Posting komunitas', 'Unggahan berkas', 'Data pasar']) {
      const item = await card(label);
      const button = within(item).queryByRole('button', { name: new RegExp(`(Matikan|Nyalakan) ${label}$`) });
      if (switchable.includes(label)) expect(button, `${username} ${label}`).toBeInTheDocument();
      else {
        expect(button, `${username} ${label}`).not.toBeInTheDocument();
        expect(within(item).getByText(/Hanya baca/)).toBeInTheDocument();
      }
    }
  });

  it('a user who may not read the controls (SUPPORT, MODERATOR, no known grant) never gets the page: "no access", and no request', async () => {
    for (const username of ['sinta_ops', 'moderator_dina', 'staf_lain']) {
      const view = open('/staff/kontrol-simulasi', username);
      expect(await screen.findByRole('heading', { name: 'Anda tidak memiliki akses ke halaman ini' }, FIRST)).toBeInTheDocument();
      view.unmount();
    }
    expect(calls.filter((call) => call.path.startsWith('/staff'))).toEqual([]);
  });

  it('a failed read says it in words about the access (403) with a retry that asks again; the text of the server never appears and the session stays', async () => {
    server.use(http.get(apiPath('/staff/ops/service-controls'), () => error(403, 'ROLE_REQUIRED'), { once: true }));
    open('/staff/kontrol-simulasi', 'admin_bayu');
    expect(await screen.findByText(/Peran Anda tidak lagi mengizinkan membaca data ini/, {}, FIRST)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/ORA-rahasia/);
    expect(useAuthStore.getState().status).toBe('authenticated');
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(await card('Pengiriman order')).toBeInTheDocument();
  });

  it('an answer that is not the contract (one service) is an error, not a half page', async () => {
    server.use(http.get(apiPath('/staff/ops/service-controls'), () => HttpResponse.json({ environment: 'x', data: [{ serviceCode: 'AI', enabled: true, lastChange: null }] })));
    open('/staff/kontrol-simulasi', 'admin_bayu');
    expect(await screen.findByText(/Saklar layanan tidak dapat dimuat/, {}, FIRST)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 3, name: 'Asisten AI' })).not.toBeInTheDocument();
  });

  it('the refresh is manual: nothing is read again until "Muat ulang" is pressed, and it sends a GET only', async () => {
    open('/staff/kontrol-simulasi', 'admin_bayu');
    await card('Pengiriman order');
    await act(async () => { await delay(300); });
    expect(reads('/staff/ops/service-controls')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Muat ulang' }));
    await waitFor(() => expect(reads('/staff/ops/service-controls')).toHaveLength(2));
    expect(writes()).toEqual([]);
  });
});

describe('switching a service: one explicit action, one confirmation, one PUT', () => {
  it('opens a confirmation that names the service and the action, sends nothing until it is confirmed, and Batal sends nothing at all', async () => {
    open('/staff/kontrol-simulasi', 'ops_trading_aji');
    await userEvent.click(within(await card('Pengiriman order')).getByRole('button', { name: 'Matikan Pengiriman order' }));
    const box = await dialog();
    expect(within(box).getByRole('heading', { name: 'Matikan Pengiriman order?' })).toHaveFocus();
    expect(within(box).getByText(/Selama mati, order BARU ditolak server/)).toBeInTheDocument();
    expect(within(box).getByLabelText(/Berakhir otomatis/)).toBeInTheDocument();
    await userEvent.click(within(box).getByRole('button', { name: 'Batal' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it('confirming sends ONE PUT to that service with the reason, then reads the six switches again, and says it only after the server confirmed', async () => {
    open('/staff/kontrol-simulasi', 'ops_trading_aji');
    await userEvent.click(within(await card('Data pasar')).getByRole('button', { name: 'Matikan Data pasar' }));
    await typeReason();
    await press('Matikan Data pasar');
    expect(await screen.findByText(/Data pasar dimatikan\. Server mengonfirmasi/, {}, FIRST)).toBeInTheDocument();
    expect(writes().map((call) => `${call.method} ${call.path}`)).toEqual(['PUT /staff/ops/service-controls/MARKET_DATA']);
    expect(Object.keys(writes()[0].headers).filter((name) => /idempotency/i.test(name))).toEqual([]);
    await waitFor(() => expect(reads('/staff/ops/service-controls')).toHaveLength(2));
    await waitFor(() => expect(within(screen.getByRole('heading', { level: 3, name: 'Data pasar' }).closest('li')).getByText('Mati')).toBeInTheDocument());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(staffOpsWritesForTests()).toEqual([{ operation: 'changeServiceControl', target: 'MARKET_DATA', action: 'DISABLE' }]);
  });

  it('the end time is read as Jakarta time and sent as a date-time with +07:00; an ENABLE has no end time field', async () => {
    let body;
    server.use(http.put(apiPath('/staff/ops/service-controls/:code'), async ({ request }) => { body = await request.clone().json(); }));
    open('/staff/kontrol-simulasi', 'ops_keamanan_tio');
    await userEvent.click(within(await card('Unggahan berkas')).getByRole('button', { name: 'Matikan Unggahan berkas' }));
    await typeReason();
    const pad = (n) => String(n).padStart(2, '0');
    const wib = new Date(Date.now() + 2 * 24 * 3600 * 1000 + 7 * 3600 * 1000);
    const local = `${wib.getUTCFullYear()}-${pad(wib.getUTCMonth() + 1)}-${pad(wib.getUTCDate())}T${pad(wib.getUTCHours())}:${pad(wib.getUTCMinutes())}`;
    fireEvent.change(within(await dialog()).getByLabelText(/Berakhir otomatis/), { target: { value: local } });
    await press('Matikan Unggahan berkas');
    await screen.findByText(/Unggahan berkas dimatikan/, {}, FIRST);
    expect(body).toEqual({ action: 'DISABLE', reason: REASON, expiresAt: `${local}:00+07:00` });
    // the community switch is OFF at the start: its action is ENABLE, and an ENABLE has no end time
    await userEvent.click(within(await card('Posting komunitas')).getByRole('button', { name: 'Nyalakan Posting komunitas' }));
    expect(within(await dialog()).queryByLabelText(/Berakhir otomatis/)).not.toBeInTheDocument();
  });

  it('validates before sending: a short reason and a past end time are said at the field, and nothing is sent', async () => {
    open('/staff/kontrol-simulasi', 'ops_trading_aji');
    await userEvent.click(within(await card('Pengiriman order')).getByRole('button', { name: 'Matikan Pengiriman order' }));
    await typeReason('pendek');
    await press('Matikan Pengiriman order');
    expect(await within(await dialog()).findByText('Alasan minimal 10 karakter.')).toBeInTheDocument();
    await userEvent.type(within(await dialog()).getByLabelText(/Alasan/), ' dan cukup panjang sekarang');
    fireEvent.change(within(await dialog()).getByLabelText(/Berakhir otomatis/), { target: { value: '2020-01-01T10:00' } });
    await press('Matikan Pengiriman order');
    expect(await within(await dialog()).findByText('Waktu berakhir harus di masa depan.')).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it('a double click and a double Enter send ONE PUT', async () => {
    server.use(http.put(apiPath('/staff/ops/service-controls/:code'), async () => { await delay(150); }));
    open('/staff/kontrol-simulasi', 'ops_trading_aji');
    await userEvent.click(within(await card('Transfer simulasi')).getByRole('button', { name: 'Matikan Transfer simulasi' }));
    await typeReason();
    await userEvent.dblClick(within(await dialog()).getByRole('button', { name: 'Matikan Transfer simulasi' }));
    fireEvent.submit(within(await dialog()).getByLabelText(/Alasan/).closest('form'));
    await screen.findByText(/Transfer simulasi dimatikan/, {}, FIRST);
    expect(writes()).toHaveLength(1);
  });

  it('the dialog can not be closed while the write is on the wire (Escape and Batal do nothing)', async () => {
    server.use(http.put(apiPath('/staff/ops/service-controls/:code'), async () => { await delay(200); }));
    open('/staff/kontrol-simulasi', 'ops_trading_aji');
    await userEvent.click(within(await card('Transfer simulasi')).getByRole('button', { name: 'Matikan Transfer simulasi' }));
    await typeReason();
    await press('Matikan Transfer simulasi');
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Batal' })).toBeDisabled();
    await screen.findByText(/Transfer simulasi dimatikan/, {}, FIRST);
  });

  it('changes only the service that was chosen', async () => {
    open('/staff/kontrol-simulasi', 'admin_bayu');
    await userEvent.click(within(await card('Asisten AI')).getByRole('button', { name: 'Matikan Asisten AI' }));
    await typeReason();
    await press('Matikan Asisten AI');
    await screen.findByText(/Asisten AI dimatikan/, {}, FIRST);
    expect(writes().map((call) => call.path)).toEqual(['/staff/ops/service-controls/AI']);
    expect(staffOpsWritesForTests().map((write) => write.target)).toEqual(['AI']);
  });

  it('a 400 of the server keeps the dialog open with the field problem in words, and a corrected form can be sent again (a new decision)', async () => {
    server.use(http.put(apiPath('/staff/ops/service-controls/:code'), () => HttpResponse.json({ error: { code: 'VALIDATION_FAILED', message: 'ORA-rahasia', details: [{ location: 'body', field: 'expiresAt', issue: 'NOT_IN_FUTURE', message: 'Use a time after now.' }], requestId: 'r' } }, { status: 400 }), { once: true }));
    open('/staff/kontrol-simulasi', 'ops_trading_aji');
    await userEvent.click(within(await card('Data pasar')).getByRole('button', { name: 'Matikan Data pasar' }));
    await typeReason();
    await press('Matikan Data pasar');
    expect(await within(await dialog()).findByText(/Server menolak isian ini/)).toBeInTheDocument();
    expect(within(await dialog()).getByText(/Waktu berakhir tidak diterima server/)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/ORA-rahasia/);
    await press('Matikan Data pasar');
    expect(await screen.findByText(/Data pasar dimatikan/, {}, FIRST)).toBeInTheDocument();
  });

  it('403 ROLE_REQUIRED (the grant was taken away on the server) is a refusal in words: nothing was changed, the session stays', async () => {
    open('/staff/kontrol-simulasi', 'ops_trading_aji');
    await userEvent.click(within(await card('Data pasar')).getByRole('button', { name: 'Matikan Data pasar' }));
    await typeReason();
    mockAuth.setStaffGrantsForTests(STAFF_USERS.ops_trading_aji.userId, [{ code: 'SUPPORT', expiresAt: null }]);
    await press('Matikan Data pasar');
    expect(await within(await dialog()).findByText(/Peran Anda tidak mengizinkan tindakan ini.*Tidak ada yang diubah/)).toBeInTheDocument();
    expect(useAuthStore.getState().status).toBe('authenticated');
    expect(staffOpsWritesForTests()).toEqual([]);
  });

  it('the profile of the session loses the grant while the dialog is open: the confirmation turns off and says so, and no PUT is sent', async () => {
    open('/staff/kontrol-simulasi', 'ops_trading_aji');
    await userEvent.click(within(await card('Data pasar')).getByRole('button', { name: 'Matikan Data pasar' }));
    await typeReason();
    setGrants(['AI_OPS']);
    expect(await within(await dialog()).findByText(/Peran Anda tidak lagi mengizinkan perubahan layanan ini/)).toBeInTheDocument();
    expect(within(await dialog()).getByRole('button', { name: 'Matikan Data pasar' })).toBeDisabled();
    expect(writes()).toEqual([]);
  });

  it('a session without the code step (403 MFA_REQUIRED) is told so, in words about the verification', async () => {
    server.use(http.put(apiPath('/staff/ops/service-controls/:code'), () => error(403, 'MFA_REQUIRED'), { once: true }));
    open('/staff/kontrol-simulasi', 'admin_bayu');
    await userEvent.click(within(await card('Asisten AI')).getByRole('button', { name: 'Matikan Asisten AI' }));
    await typeReason();
    await press('Matikan Asisten AI');
    expect(await within(await dialog()).findByText(/Langkah verifikasi kode belum selesai/)).toBeInTheDocument();
  });
});

describe('an outcome that can not be known (a switch): never "failed", never sent again', () => {
  it.each([
    ['the answer is lost after the server committed it', 'lost'],
    ['a 500 after the server committed it', 'error500'],
    ['a success that is not what the contract says', 'garbage'],
  ])('%s: "Belum pasti", one PUT only, a read-only refresh is offered, and matching state is not called proof', async (_name, fault) => {
    open('/staff/kontrol-simulasi', 'ops_trading_aji');
    await userEvent.click(within(await card('Pengiriman order')).getByRole('button', { name: 'Matikan Pengiriman order' }));
    await typeReason();
    setStaffOpsFaultForTests(fault);
    await press('Matikan Pengiriman order');
    const notice = await screen.findByText(/belum pasti: jawaban server tidak diterima/, {}, FIRST);
    expect(notice).toHaveTextContent(/Belum pasti/);
    expect(notice).toHaveTextContent(/belum membuktikan bahwa permintaan ini penyebabnya/);
    expect(notice).toHaveTextContent(/tidak mengirim ulang/);
    expect(document.body).not.toHaveTextContent(/dimatikan\. Server mengonfirmasi|Gagal:|ORA-00001/);
    await act(async () => { await delay(300); });
    expect(writes()).toHaveLength(1); // not sent again, by nothing
    expect(reads('/staff/ops/service-controls')).toHaveLength(1); // not read again by itself
    await userEvent.click(screen.getByRole('button', { name: 'Muat ulang status (hanya baca)' }));
    await waitFor(() => expect(within(screen.getByRole('heading', { level: 3, name: 'Pengiriman order' }).closest('li')).getByText('Mati')).toBeInTheDocument());
    expect(writes()).toHaveLength(1);
    // a new attempt needs a new decision: the button of the card opens a new, empty confirmation, and the old notice is gone
    await userEvent.click(within(await card('Pengiriman order')).getByRole('button', { name: 'Nyalakan Pengiriman order' }));
    expect(within(await dialog()).getByLabelText(/Alasan/)).toHaveValue('');
    expect(screen.queryByText(/belum pasti: jawaban/)).not.toBeInTheDocument();
  });

  it('a connection that fails before any answer is uncertain too, and is not sent again', async () => {
    server.use(http.put(apiPath('/staff/ops/service-controls/:code'), () => HttpResponse.error()));
    open('/staff/kontrol-simulasi', 'ops_ai_maya');
    await userEvent.click(within(await card('Asisten AI')).getByRole('button', { name: 'Matikan Asisten AI' }));
    await typeReason();
    await press('Matikan Asisten AI');
    expect(await screen.findByText(/belum pasti: jawaban/, {}, FIRST)).toBeInTheDocument();
    await act(async () => { await delay(200); });
    expect(writes()).toHaveLength(1);
  });
});

describe('Status layanan: the numbers of the server, no conclusions', () => {
  it('shows the figures the server reports with the time of the answer, the attention list in words, and reads once', async () => {
    open('/staff/status-layanan', 'ops_keamanan_tio');
    await heading('Status layanan');
    expect(await screen.findByText(/Perlu perhatian menurut server/, {}, FIRST)).toBeInTheDocument();
    expect(screen.getByText('antrean kirim tertunda')).toBeInTheDocument();
    expect(document.body).toHaveTextContent(/Data per 13 Des 2026/);
    const group = (name) => screen.getByRole('heading', { level: 3, name }).closest('section');
    expect(within(group('Antrean kirim')).getByText('Menunggu diproses').nextSibling).toHaveTextContent('37');
    expect(within(group('Antrean kirim')).getByText('Tertua menunggu').nextSibling).toHaveTextContent('6 menit');
    expect(within(group('Order yang belum pasti')).getByText('Jumlah').nextSibling).toHaveTextContent('2');
    expect(within(group('Koneksi database')).getByText('Maksimum').nextSibling).toHaveTextContent('20');
    expect(screen.getByText(/menandai antrean sebagai tertunda setelah 300 detik/)).toBeInTheDocument();
    expect(reads('/staff/ops/status')).toHaveLength(1);
  });

  it('a code of a later contract is plain text with no meaning guessed', async () => {
    server.use(http.get(apiPath('/staff/ops/status'), () => HttpResponse.json({ asOf: '2026-12-13T03:15:00Z', attention: ['POOL_FULL', 'BRAND_NEW_CODE'], outbox: { due: 0, oldestDueAt: null, oldestDueAgeSeconds: null, expiredClaims: 0, dead: 0 }, settlements: { overdue: 0, oldestDueAt: null, oldestDueAgeSeconds: null }, unknownOrders: { count: 0, oldestSince: null, oldestAgeSeconds: null }, market: { newestQuoteAt: null, newestQuoteAgeSeconds: null }, validation: { violations: 0 }, databasePool: { open: 1, inUse: 0, max: 5 } })));
    open('/staff/status-layanan', 'admin_bayu');
    expect(await screen.findByText('koneksi database penuh', {}, FIRST)).toBeInTheDocument();
    expect(screen.getByText(/Kode yang belum dikenal aplikasi ini: BRAND_NEW_CODE/)).toBeInTheDocument();
  });

  it('an empty list says the server reports nothing', async () => {
    server.use(http.get(apiPath('/staff/ops/status'), () => HttpResponse.json({ asOf: '2026-12-13T03:15:00Z', attention: [], outbox: { due: 0, oldestDueAt: null, oldestDueAgeSeconds: null, expiredClaims: 0, dead: 0 }, settlements: { overdue: 0, oldestDueAt: null, oldestDueAgeSeconds: null }, unknownOrders: { count: 0, oldestSince: null, oldestAgeSeconds: null }, market: { newestQuoteAt: null, newestQuoteAgeSeconds: null }, validation: { violations: 0 }, databasePool: { open: 1, inUse: 0, max: 5 } })));
    open('/staff/status-layanan', 'admin_bayu');
    expect(await screen.findByText('Server tidak melaporkan hal yang perlu perhatian.', {}, FIRST)).toBeInTheDocument();
  });

  it('is manual: no polling, and the refresh asks again; a failed refresh keeps the older figures with a notice', async () => {
    open('/staff/status-layanan', 'ops_trading_aji');
    await screen.findByText(/Perlu perhatian menurut server/, {}, FIRST);
    await act(async () => { await delay(300); });
    expect(reads('/staff/ops/status')).toHaveLength(1);
    server.use(http.get(apiPath('/staff/ops/status'), () => error(500, 'INTERNAL_ERROR'), { once: true }));
    await userEvent.click(screen.getByRole('button', { name: 'Muat ulang' }));
    expect(await screen.findByText(/Pembaruan terakhir gagal/, {}, FIRST)).toBeInTheDocument();
    expect(screen.getByText('Menunggu diproses')).toBeInTheDocument();
  });

  it('403 ROLE_REQUIRED is an error in words about the access, and a malformed answer is an error: no invented figure', async () => {
    server.use(http.get(apiPath('/staff/ops/status'), () => error(403, 'ROLE_REQUIRED'), { once: true }));
    open('/staff/status-layanan', 'admin_bayu');
    expect(await screen.findByText(/Peran Anda tidak lagi mengizinkan membaca data ini/, {}, FIRST)).toBeInTheDocument();
    server.use(http.get(apiPath('/staff/ops/status'), () => HttpResponse.json({ asOf: '2026-12-13T03:15:00Z', attention: [] })));
    await userEvent.click(screen.getAllByRole('button', { name: 'Coba lagi' })[0]);
    expect(await screen.findByText('Status layanan tidak dapat dimuat', {}, FIRST)).toBeInTheDocument();
    expect(screen.queryByText('Menunggu diproses')).not.toBeInTheDocument();
  });
});

describe('the dead outbox: contract fields only, paginated, manual refresh', () => {
  it('lists the newest first with the fields of the contract, no payload, and the pagination', async () => {
    open('/staff/status-layanan', 'admin_bayu');
    const item = (await screen.findByRole('heading', { level: 3, name: 'Pekerjaan #523' }, FIRST)).closest('li');
    for (const label of ['Jenis tugas', 'Terkait', 'Alasan gagal', 'Percobaan', 'Gagal terakhir']) expect(within(item).getByText(label)).toBeInTheDocument();
    expect(within(item).queryByText('Kunci identitas')).not.toBeInTheDocument(); // the identity key is in the replay dialog, not on the card
    expect(within(item).getAllByText('Gagal permanen').length).toBeGreaterThan(0);
    expect(document.body).not.toHaveTextContent(/payload|isi pesan/i);
    expect(screen.getAllByRole('heading', { level: 3, name: /^Pekerjaan #/ })).toHaveLength(6);
    expect(screen.getByText('Halaman 1 dari 4, 23 pekerjaan')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Berikutnya' }));
    expect(await screen.findByRole('heading', { level: 3, name: 'Pekerjaan #517' }, FIRST)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Berikutnya' }));
    await screen.findByRole('heading', { level: 3, name: 'Pekerjaan #511' }, FIRST);
    await userEvent.click(screen.getByRole('button', { name: 'Berikutnya' }));
    expect(await screen.findByRole('heading', { level: 3, name: 'Pekerjaan #501' }, FIRST)).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 3, name: /^Pekerjaan #/ })).toHaveLength(5);
    expect(screen.getByRole('button', { name: 'Berikutnya' })).toBeDisabled();
    expect(reads('/staff/ops/outbox/dead')).toHaveLength(4);
    expect(writes()).toEqual([]);
  });

  it('an empty queue says so', async () => {
    server.use(http.get(apiPath('/staff/ops/outbox/dead'), () => HttpResponse.json({ data: [], page: 1, pageSize: 20, total: 0 })));
    open('/staff/status-layanan', 'admin_bayu');
    expect(await screen.findByText('Tidak ada pekerjaan yang gagal permanen', {}, FIRST)).toBeInTheDocument();
  });

  it('SECURITY_OPS may look at the queue and sees no replay button, only read only text; ADMIN and TRADING_OPS have the button, named by the event', async () => {
    const view = open('/staff/status-layanan', 'ops_keamanan_tio');
    const item = (await screen.findByRole('heading', { level: 3, name: 'Pekerjaan #523' }, FIRST)).closest('li');
    expect(within(item).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText(/Hanya baca: mengirim ulang memerlukan peran Operasi trading atau Admin/)).toBeInTheDocument(); // once, in the role line
    expect(screen.queryByRole('button', { name: /^Kirim ulang/ })).not.toBeInTheDocument();
    view.unmount();
    for (const username of ['admin_bayu', 'ops_trading_aji']) {
      const again = open('/staff/status-layanan', username);
      expect(await screen.findByRole('button', { name: 'Kirim ulang #523' }, FIRST)).toBeInTheDocument();
      again.unmount();
    }
  });

  it('a failed read of the queue is an error with a retry, and a failed refresh keeps the list with a notice', async () => {
    server.use(http.get(apiPath('/staff/ops/outbox/dead'), () => error(403, 'ROLE_REQUIRED'), { once: true }));
    open('/staff/status-layanan', 'admin_bayu');
    expect(await screen.findByText('Antrean gagal tidak dapat dimuat', {}, FIRST)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }));
    await screen.findByRole('heading', { level: 3, name: 'Pekerjaan #523' }, FIRST);
    server.use(http.get(apiPath('/staff/ops/outbox/dead'), () => error(500, 'INTERNAL_ERROR'), { once: true }));
    await userEvent.click(screen.getByRole('button', { name: 'Muat ulang daftar' }));
    expect(await screen.findByText(/Data di bawah mungkin sudah berubah/, {}, FIRST)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Pekerjaan #523' })).toBeInTheDocument();
  });
});

describe('replaying one event: an explicit confirmation with the warning, one POST', () => {
  it('shows the exact event and the warning, sends nothing until it is confirmed, and Batal sends nothing at all', async () => {
    open('/staff/status-layanan', 'admin_bayu');
    await userEvent.click(await screen.findByRole('button', { name: 'Kirim ulang #521' }, FIRST));
    const box = await dialog();
    expect(within(box).getByRole('heading', { name: 'Kirim ulang pekerjaan #521?' })).toHaveFocus();
    expect(within(box).getByText('Pekerjaan ini mungkin sudah menghasilkan efek sebelumnya. Mengirim ulang dapat menyebabkan efek berulang.')).toBeInTheDocument();
    expect(within(box).getByText('Kunci identitas')).toBeInTheDocument();
    await userEvent.click(within(box).getByRole('button', { name: 'Batal' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it('confirming sends ONE POST to that event with the reason, then reads the queue and the status again; the event leaves the list', async () => {
    open('/staff/status-layanan', 'ops_trading_aji');
    await userEvent.click(await screen.findByRole('button', { name: 'Kirim ulang #523' }, FIRST));
    await typeReason('SMTP pulih, efeknya belum terjadi');
    await press('Kirim ulang #523');
    expect(await screen.findByText(/Pekerjaan #523 dikembalikan ke antrean/, {}, FIRST)).toBeInTheDocument();
    expect(writes().map((call) => `${call.method} ${call.path}`)).toEqual(['POST /staff/ops/outbox/523/replay']);
    await waitFor(() => expect(screen.queryByRole('heading', { level: 3, name: 'Pekerjaan #523' })).not.toBeInTheDocument());
    expect(reads('/staff/ops/outbox/dead')).toHaveLength(2);
    expect(reads('/staff/ops/status')).toHaveLength(2);
    expect(screen.getByText('Halaman 1 dari 4, 22 pekerjaan')).toBeInTheDocument();
  });

  it('a short reason is said at the field and nothing is sent; a double click sends ONE POST', async () => {
    server.use(http.post(apiPath('/staff/ops/outbox/:id/replay'), async () => { await delay(150); }));
    open('/staff/status-layanan', 'admin_bayu');
    await userEvent.click(await screen.findByRole('button', { name: 'Kirim ulang #522' }, FIRST));
    await typeReason('pendek');
    await press('Kirim ulang #522');
    expect(await within(await dialog()).findByText('Alasan minimal 10 karakter.')).toBeInTheDocument();
    expect(writes()).toEqual([]);
    await userEvent.type(within(await dialog()).getByLabelText(/Alasan/), ' dan cukup panjang sekarang');
    await userEvent.dblClick(within(await dialog()).getByRole('button', { name: 'Kirim ulang #522' }));
    await screen.findByText(/Pekerjaan #522 dikembalikan/, {}, FIRST);
    expect(writes()).toHaveLength(1);
  });

  it('409 (another operator replayed it first) is a refusal in words with the status now; the list is refreshed on request, and the app does not send again', async () => {
    open('/staff/status-layanan', 'admin_bayu');
    await userEvent.click(await screen.findByRole('button', { name: 'Kirim ulang #520' }, FIRST));
    await typeReason(REPLAY_REASON);
    setOutboxEventStatusForTests(520, 'RETRY');
    await press('Kirim ulang #520');
    const alert = await within(await dialog()).findByText(/sudah bukan "gagal permanen" \(status sekarang: Dicoba ulang\)/);
    expect(alert).toHaveTextContent(/mungkin sudah dikirim ulang oleh operator lain/);
    expect(writes()).toHaveLength(1);
    await press('Muat ulang daftar');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByRole('heading', { level: 3, name: 'Pekerjaan #520' })).not.toBeInTheDocument());
    expect(writes()).toHaveLength(1);
  });

  it('404 says the job is gone and nothing was changed', async () => {
    server.use(http.post(apiPath('/staff/ops/outbox/:id/replay'), () => error(404, 'OUTBOX_EVENT_NOT_FOUND'), { once: true }));
    open('/staff/status-layanan', 'admin_bayu');
    await userEvent.click(await screen.findByRole('button', { name: 'Kirim ulang #519' }, FIRST));
    await typeReason(REPLAY_REASON);
    await press('Kirim ulang #519');
    expect(await within(await dialog()).findByText(/tidak ditemukan lagi\. Tidak ada yang diubah/)).toBeInTheDocument();
  });

  it('403 ROLE_REQUIRED is a refusal in words about the role, the server text never appears, and the session stays', async () => {
    server.use(http.post(apiPath('/staff/ops/outbox/:id/replay'), () => error(403, 'ROLE_REQUIRED'), { once: true }));
    open('/staff/status-layanan', 'ops_trading_aji');
    await userEvent.click(await screen.findByRole('button', { name: 'Kirim ulang #518' }, FIRST));
    await typeReason(REPLAY_REASON);
    await press('Kirim ulang #518');
    expect(await within(await dialog()).findByText(/Peran Anda tidak mengizinkan tindakan ini/)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/ORA-rahasia/);
    expect(useAuthStore.getState().status).toBe('authenticated');
  });

  it('the grant is taken away from the profile while the dialog is open: the confirmation turns off and says so', async () => {
    open('/staff/status-layanan', 'ops_trading_aji');
    await userEvent.click(await screen.findByRole('button', { name: 'Kirim ulang #520' }, FIRST));
    setGrants(['SECURITY_OPS']);
    expect(await within(await dialog()).findByText(/Peran Anda tidak lagi mengizinkan pengiriman ulang/)).toBeInTheDocument();
    expect(within(await dialog()).getByRole('button', { name: 'Kirim ulang #520' })).toBeDisabled();
    expect(writes()).toEqual([]);
  });
});

describe('an outcome that can not be known (a replay): never "not replayed", never "done", never sent again', () => {
  it.each([
    ['the answer is lost after the server committed it', 'lost'],
    ['a 500 after the server committed it', 'error500'],
    ['a success that is not what the contract says', 'garbage'],
  ])('%s: "Belum pasti" with the warning about repeated effects, one POST only, and a read-only check', async (_name, fault) => {
    open('/staff/status-layanan', 'admin_bayu');
    await userEvent.click(await screen.findByRole('button', { name: 'Kirim ulang #519' }, FIRST));
    await typeReason(REPLAY_REASON);
    setStaffOpsFaultForTests(fault);
    await press('Kirim ulang #519');
    const notice = await screen.findByText(/Hasil pengiriman ulang pekerjaan #519 belum pasti/, {}, FIRST);
    expect(notice).toHaveTextContent(/efek berulang/);
    expect(notice).toHaveTextContent(/belum membuktikan bahwa kirim ulang gagal/);
    expect(notice).toHaveTextContent(/belum membuktikan bahwa kirim ulang berhasil/);
    expect(document.body).not.toHaveTextContent(/dikembalikan ke antrean\. Server mengonfirmasi|ORA-00001/);
    await act(async () => { await delay(300); });
    expect(writes()).toHaveLength(1);
    expect(reads('/staff/ops/outbox/dead')).toHaveLength(1); // nothing was read again by itself
    await userEvent.click(screen.getByRole('button', { name: 'Muat ulang daftar (hanya baca)' }));
    await waitFor(() => expect(reads('/staff/ops/outbox/dead')).toHaveLength(2));
    expect(writes()).toHaveLength(1);
  });
});

describe('sessions: nothing of one staff member is there for the next', () => {
  it('staff A (ADMIN) opens a dialog, the session becomes staff B (AI_OPS): the dialog is gone, B sees only B\'s buttons, and B reads with B\'s own token', async () => {
    open('/staff/kontrol-simulasi', 'admin_bayu');
    await userEvent.click(within(await card('Pengiriman order')).getByRole('button', { name: 'Matikan Pengiriman order' }));
    await typeReason();
    const token = switchTo('ops_ai_maya');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(within(await card('Pengiriman order')).queryByRole('button')).not.toBeInTheDocument();
    expect(within(await card('Asisten AI')).getByRole('button', { name: 'Matikan Asisten AI' })).toBeInTheDocument();
    expect(writes()).toEqual([]);
    await waitFor(() => expect(reads('/staff/ops/service-controls').at(-1).headers.authorization).toBe(`Bearer ${token}`));
  });

  it('a PUT of staff A is on the wire when the session becomes staff B: the answer is dropped, B sees no result of A, and nothing is sent again', async () => {
    server.use(http.put(apiPath('/staff/ops/service-controls/:code'), async () => { await delay(250); }));
    open('/staff/kontrol-simulasi', 'admin_bayu');
    await userEvent.click(within(await card('Asisten AI')).getByRole('button', { name: 'Matikan Asisten AI' }));
    await typeReason();
    await press('Matikan Asisten AI');
    await waitFor(() => expect(writes()).toHaveLength(1));
    switchTo('ops_keamanan_tio');
    await act(async () => { await delay(450); });
    expect(document.body).not.toHaveTextContent(/dimatikan\. Server mengonfirmasi|belum pasti: jawaban/);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(writes()).toHaveLength(1);
  });

  it('logout while a POST is on the wire: the late answer is drawn for nobody and nothing stays on screen or in browser storage', async () => {
    server.use(http.post(apiPath('/staff/ops/outbox/:id/replay'), async () => { await delay(250); }));
    open('/staff/status-layanan', 'admin_bayu');
    await userEvent.click(await screen.findByRole('button', { name: 'Kirim ulang #521' }, FIRST));
    await typeReason(REPLAY_REASON);
    await press('Kirim ulang #521');
    await waitFor(() => expect(writes()).toHaveLength(1));
    act(() => { useAuthStore.getState().clearSession(); });
    await act(async () => { await delay(450); });
    expect(document.body).not.toHaveTextContent(/dikembalikan ke antrean|Pekerjaan #521|belum pasti/);
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toMatch(/#521|Insiden|SMTP|replay|outbox|service-controls|admin_bayu/i);
    expect(writes()).toHaveLength(1);
  });

  it('logout while a GET is on the wire: the late answer is not drawn', async () => {
    server.use(http.get(apiPath('/staff/ops/service-controls'), async () => { await delay(200); return HttpResponse.json({ environment: 'x', data: [] }); }));
    open('/staff/kontrol-simulasi', 'admin_bayu');
    await waitFor(() => expect(reads('/staff/ops/service-controls')).toHaveLength(1));
    act(() => { useAuthStore.getState().clearSession(); });
    await act(async () => { await delay(350); });
    expect(document.body).not.toHaveTextContent(/Pengiriman order/);
  });

  it('the end of a staff session leaves nothing of the page', async () => {
    open('/staff/kontrol-simulasi', 'admin_bayu');
    await card('Pengiriman order');
    act(() => { useAuthStore.getState().clearSession(); });
    await waitFor(() => expect(screen.queryByRole('navigation', { name: 'Navigasi staf' })).not.toBeInTheDocument());
    expect(document.body).not.toHaveTextContent(/Pengiriman order|Pekerjaan #/);
  });

  it('an expired access token during a write (401 TOKEN_EXPIRED) is a refusal: the app does not send the write again by itself', async () => {
    server.use(http.put(apiPath('/staff/ops/service-controls/:code'), () => error(401, 'TOKEN_EXPIRED'), { once: true }));
    open('/staff/kontrol-simulasi', 'admin_bayu');
    await userEvent.click(within(await card('Asisten AI')).getByRole('button', { name: 'Matikan Asisten AI' }));
    await typeReason();
    await press('Matikan Asisten AI');
    await waitFor(() => expect(calls.filter((call) => call.method === 'PUT')).toHaveLength(1));
    await act(async () => { await delay(300); });
    expect(calls.filter((call) => call.method === 'PUT')).toHaveLength(1);
    expect(staffOpsWritesForTests()).toEqual([]);
  });
});

describe('UX-1B.5: the role sentence, one title, the six cards and the failed jobs of the final design', () => {
  const role = () => document.querySelector('[data-ops-role]');
  const classes = (element) => element.className.split(/\s+/).filter((name) => /grid-cols/.test(name));

  it.each([
    ['ops_trading_aji', 'Peran Anda: Operasi trading. Anda dapat mengirim ulang tugas yang gagal.', 'Peran Anda: Operasi trading. Anda dapat mengubah Pengiriman order, Transfer simulasi, Data pasar. Layanan lain hanya bisa dilihat.'],
    ['ops_keamanan_tio', 'Peran Anda: Keamanan. Hanya baca: mengirim ulang memerlukan peran Operasi trading atau Admin.', 'Peran Anda: Keamanan. Anda dapat mengubah keenam layanan.'],
    ['admin_bayu', 'Peran Anda: Admin. Anda dapat mengirim ulang tugas yang gagal.', 'Peran Anda: Admin. Anda dapat mengubah keenam layanan.'],
  ])('%s: the sentence says what the permission helpers allow, on the status page and on the controls page', async (username, onStatus, onControls) => {
    const view = open('/staff/status-layanan', username);
    await heading('Status layanan');
    expect(role().textContent).toBe(onStatus);
    view.unmount();
    open('/staff/kontrol-simulasi', username);
    await heading('Kontrol simulasi');
    expect(role().textContent).toBe(onControls);
  });

  it('AI_OPS: the sentence says only the AI switch can be changed; the page has no replay and no status request', async () => {
    open('/staff/kontrol-simulasi', 'ops_ai_maya');
    await heading('Kontrol simulasi');
    expect(role().textContent).toBe('Peran Anda: Operasi AI. Anda dapat mengubah Asisten AI. Layanan lain hanya bisa dilihat.');
    await card('Asisten AI');
    expect(calls.filter((call) => call.path.startsWith('/staff/ops') && call.path !== '/staff/ops/service-controls')).toEqual([]);
  });

  it.each([['/staff/status-layanan', 'Status layanan', 'Status Layanan'], ['/staff/kontrol-simulasi', 'Kontrol simulasi', 'Kontrol Simulasi']])('%s has ONE h1, kept for assistive technology and not drawn twice (the visible title is the Staff header)', async (path, h1, headerTitle) => {
    open(path, 'admin_bayu');
    const title = await heading(h1);
    expect(screen.getAllByRole('heading', { level: 1 })).toEqual([title]);
    expect(title.className).toContain('sr-only');
    expect(title).toHaveAttribute('tabindex', '-1');
    expect(screen.getByText(headerTitle, { selector: 'p' })).toBeInTheDocument();
  });

  it('each control card shows the service code as plain text next to its words state, and the state is a word (Menyala or Mati), never colour alone', async () => {
    open('/staff/kontrol-simulasi', 'admin_bayu');
    for (const [label, code] of [['Pengiriman order', 'ORDER_SUBMISSION'], ['Transfer simulasi', 'SIMULATED_TRANSFERS'], ['Asisten AI', 'AI'], ['Posting komunitas', 'COMMUNITY_POSTING'], ['Unggahan berkas', 'UPLOADS'], ['Data pasar', 'MARKET_DATA']]) {
      const item = await card(label);
      expect(within(item).getByText(code)).toBeInTheDocument();
      expect(within(item).getByText(/^(Menyala|Mati)$/)).toBeInTheDocument();
    }
  });

  it('one column until 1280 px: the control cards and the status groups are two columns from md and three from xl, the failed jobs open two columns only from xl', async () => {
    const view = open('/staff/kontrol-simulasi', 'admin_bayu');
    await card('Data pasar');
    expect(classes(screen.getByRole('list', { name: 'Saklar layanan' }))).toEqual(['md:grid-cols-2', 'xl:grid-cols-3']);
    view.unmount();
    open('/staff/status-layanan', 'admin_bayu');
    await screen.findByRole('heading', { level: 3, name: 'Pekerjaan #523' }, FIRST);
    expect(classes(screen.getByRole('heading', { level: 3, name: 'Antrean kirim' }).closest('section').parentElement)).toEqual(['md:grid-cols-2', 'xl:grid-cols-3']);
    expect(classes(screen.getByRole('list', { name: 'Tugas yang gagal permanen' }))).toEqual(['xl:grid-cols-2']);
  });

  it('the status page: the data check says Lolos or Ada pelanggaran in words, and "Lihat tugas yang gagal" moves to the failed jobs for the roles that may read them', async () => {
    open('/staff/status-layanan', 'ops_trading_aji');
    await heading('Status layanan');
    const check = (await screen.findByRole('heading', { level: 3, name: 'Pemeriksaan data' }, FIRST)).closest('section');
    expect(within(check).getByText(/^(Lolos|Ada pelanggaran)$/)).toBeInTheDocument();
    const jump = await screen.findByRole('button', { name: 'Lihat tugas yang gagal' }, FIRST);
    await userEvent.click(jump);
    expect(screen.getByRole('heading', { level: 2, name: 'Tugas sistem yang gagal' })).toHaveFocus();
    expect(writes()).toEqual([]);
  });

  it('the failed jobs card says the job, what it is about, why it failed and when; the replay dialog shows the full identity of the exact job before confirming', async () => {
    open('/staff/status-layanan', 'ops_trading_aji');
    const item = (await screen.findByRole('heading', { level: 3, name: 'Pekerjaan #523' }, FIRST)).closest('li');
    await userEvent.click(within(item).getByRole('button', { name: 'Kirim ulang #523' }));
    const box = await dialog();
    expect(within(box).getByRole('heading', { name: 'Kirim ulang pekerjaan #523?' })).toBeInTheDocument();
    for (const label of ['Jenis tugas', 'Terkait', 'Kunci identitas', 'Alasan gagal', 'Gagal terakhir', 'Dibuat']) expect(within(box).getByText(label)).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });
});
