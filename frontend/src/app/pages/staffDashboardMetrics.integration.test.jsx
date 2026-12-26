// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { apiPath } from '../../mocks/http.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { sessionOf } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { renderApp } from '../../test/routerHelpers.jsx';
import { STAFF_ALL, STAFF_USERS } from '../../test/staffFixtures.js';

/**
 * UX-1B.3: the Staff Dashboard draws FIGURES, and every figure is a field of an answer of the EXISTING mock-backed staff reads (no Dashboard-only fixture, no endpoint of its own). These tests watch the requests and the answers of the mock
 * (MSW) and check that the screen says exactly what those answers say, that the grants decide which reads happen, and that loading, empty, error, partial error and a change of session are told apart. The behaviour of the MOCK.
 */
setupMockServer();
const FIRST = { timeout: 4000 };
let requests;
let answers;
let unhandled;

const onStart = ({ request }) => { const url = new URL(request.url); requests.push({ method: request.method, path: url.pathname.replace('/api/v1', ''), search: url.search, url: request.url }); };
const onMocked = async ({ request, response }) => {
  const url = new URL(request.url);
  try { answers.push({ path: url.pathname.replace('/api/v1', ''), search: url.searchParams, status: response.status, json: await response.clone().json() }); } catch { /* not a JSON answer */ }
};
const onUnhandled = ({ request }) => unhandled.push(request.url);

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  requests = [];
  answers = [];
  unhandled = [];
  server.events.on('request:start', onStart);
  server.events.on('response:mocked', onMocked);
  server.events.on('request:unhandled', onUnhandled);
});
afterEach(() => {
  server.events.removeListener('request:start', onStart);
  server.events.removeListener('response:mocked', onMocked);
  server.events.removeListener('request:unhandled', onUnhandled);
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.unstubAllEnvs();
});

const open = (user) => renderApp('/staff', { user });
const region = (name) => screen.findByRole('region', { name }, FIRST);
/** The text of the figure of one metric inside a panel. */
const figureOf = (panel, label) => within(panel).getByText(label, { selector: 'dt' }).closest('dl').querySelector('dd > span.text-section')?.textContent ?? null;
const staffRequests = () => requests.filter((call) => call.path.startsWith('/staff'));
const answerOf = (path, query = {}) => answers.find((answer) => answer.path === path && Object.entries(query).every(([key, value]) => answer.search.get(key) === value));
const settled = async (count) => { await waitFor(() => expect(answers.filter((answer) => answer.path.startsWith('/staff'))).toHaveLength(count), FIRST); };
const gate = () => { let release; const opened = new Promise((resolve) => { release = resolve; }); return { opened, release }; };
const emptyList = (scope, total = 0) => HttpResponse.json({ data: [], page: 1, pageSize: 20, total, scope });
const failing = (status = 500) => HttpResponse.json({ error: { code: status === 403 ? 'ROLE_REQUIRED' : 'INTERNAL_ERROR', message: 'ORA-00600 secret internal detail', details: [] } }, { status });

describe('every figure is a field of an answer of the existing mock (no Dashboard-only source of truth)', () => {
  it('SUPPORT: Kasus Saya and Kasus Antrean are the `total` of the two support answers, and the next case is the first of the queue answer', async () => {
    open(STAFF_USERS.sinta_ops);
    const panel = await region('Dukungan Nasabah');
    await settled(2);
    const mine = answerOf('/staff/support/cases', { scope: 'mine' });
    const queue = answerOf('/staff/support/cases', { scope: 'queue' });
    await waitFor(() => expect(figureOf(panel, 'Kasus Saya')).toBe(String(mine.json.total)), FIRST);
    expect(figureOf(panel, 'Kasus Antrean')).toBe(String(queue.json.total));
    if (queue.json.data.length > 0) {
      expect(within(panel).getByText('Berikutnya di antrean')).toBeInTheDocument();
      expect(panel).toHaveTextContent(queue.json.data[0].caseNumber);
    }
    expect(within(screen.getByRole('region', { name: 'Pekerjaan menunggu' })).getByRole('link', { name: 'Buka Dukungan Nasabah' })).toHaveAttribute('href', '/staff/dukungan'); // the link lives in ONE place: the work list
    expect(within(panel).queryByRole('link')).not.toBeInTheDocument();
  });

  it('MODERATOR: Revisi Menunggu is the `total` of the moderation queue answer', async () => {
    open(STAFF_USERS.moderator_dina);
    const panel = await region('Moderasi Komunitas');
    await settled(1);
    await waitFor(() => expect(figureOf(panel, 'Revisi Menunggu')).toBe(String(answerOf('/staff/moderation/queue').json.total)), FIRST);
    expect(within(screen.getByRole('region', { name: 'Pekerjaan menunggu' })).getByRole('link', { name: 'Buka Moderasi Komunitas' })).toHaveAttribute('href', '/staff/moderasi');
    const queue = answerOf('/staff/moderation/queue').json;
    if (queue.data.length > 0) {
      expect(panel).toHaveTextContent(`#${queue.data[0].postRevisionId} oleh ${queue.data[0].authorHandle}`);
      expect(within(panel).getByText('Status postingan')).toBeInTheDocument();
    }
  });

  it('RESEARCH_PUBLISHER: Draf, Tayang and Ditarik are the `total` of the list of DRAFT, APPROVED and WITHDRAWN documents', async () => {
    open(STAFF_USERS.penerbit_hadi);
    const panel = await region('Penerbitan Riset');
    await settled(3);
    await waitFor(() => expect(figureOf(panel, 'Dokumen Draf')).toBe(String(answerOf('/staff/research/documents', { status: 'DRAFT' }).json.total)), FIRST);
    expect(figureOf(panel, 'Dokumen Tayang')).toBe(String(answerOf('/staff/research/documents', { status: 'APPROVED' }).json.total));
    expect(figureOf(panel, 'Dokumen Ditarik')).toBe(String(answerOf('/staff/research/documents', { status: 'WITHDRAWN' }).json.total));
    expect(requests.filter((call) => call.path === '/staff/research/documents').every((call) => /pageSize=20/.test(call.search))).toBe(true);
  });

  it('TRADING_OPS: the counts and the health of the status answer, and the six services of the service-controls answer', async () => {
    open(STAFF_USERS.ops_trading_aji);
    const ops = await region('Operasional Layanan');
    const health = await region('Kesehatan antrean dan data');
    const services = await region('Status per layanan');
    await settled(2);
    const status = answerOf('/staff/ops/status').json;
    const controls = answerOf('/staff/ops/service-controls').json.data;
    await waitFor(() => expect(figureOf(ops, 'Tugas Gagal Permanen')).toBe(String(status.outbox.dead)), FIRST);
    expect(figureOf(ops, 'Menunggu Diproses')).toBe(String(status.outbox.due));
    expect(figureOf(ops, 'Perlu Perhatian')).toBe(String(status.attention.length));
    expect(within(ops).queryByText('Pelanggaran Validasi Data')).not.toBeInTheDocument(); // the data check is for SECURITY_OPS
    await waitFor(() => expect(within(health).getByText('Koneksi database terpakai').nextSibling).toHaveTextContent(`${status.databasePool.inUse} dari ${status.databasePool.max}`), FIRST);
    expect(within(health).getByText('Penyelesaian terlambat').nextSibling).toHaveTextContent(String(status.settlements.overdue));
    expect(within(health).getByText('Order dengan hasil belum pasti').nextSibling).toHaveTextContent(String(status.unknownOrders.count));
    expect(within(health).getByText(/^Keadaan saat ini per .*, bukan riwayat\.$/)).toBeInTheDocument();
    const rows = within(services).getAllByRole('listitem').map((row) => row.textContent);
    expect(rows).toEqual(controls.map((control) => `${{ ORDER_SUBMISSION: 'Pengiriman order', SIMULATED_TRANSFERS: 'Transfer simulasi', AI: 'Asisten AI', COMMUNITY_POSTING: 'Posting komunitas', UPLOADS: 'Unggahan berkas', MARKET_DATA: 'Data pasar' }[control.serviceCode]}${control.enabled ? 'Menyala' : 'Mati'}`));
    const off = controls.filter((control) => !control.enabled).length;
    expect(within(services).getByText(off === 0 ? 'Semua layanan menyala' : `${off} layanan mati`)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Saklar Asisten AI' })).not.toBeInTheDocument(); // AI_OPS only
    expect(screen.queryByRole('region', { name: 'Perubahan terakhir tiap saklar' })).not.toBeInTheDocument(); // SECURITY_OPS only
  });

  it('AI_OPS sees the AI switch with its last change, reason and expiry, the six services and NO status panel; SECURITY_OPS the data check, the pool and the last change of each switch', async () => {
    const view = open(STAFF_USERS.ops_ai_maya);
    const ai = await region('Saklar Asisten AI');
    await region('Status per layanan');
    await settled(1);
    expect(screen.queryByRole('region', { name: 'Operasional Layanan' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Kesehatan antrean dan data' })).not.toBeInTheDocument();
    const aiControl = answerOf('/staff/ops/service-controls').json.data.find((control) => control.serviceCode === 'AI');
    await waitFor(() => expect(within(ai).getByText('Asisten AI').nextSibling).toHaveTextContent(aiControl.enabled ? 'Menyala' : 'Mati'), FIRST);
    expect(within(ai).getByText('Alasan terakhir').nextSibling).toHaveTextContent(aiControl.lastChange ? aiControl.lastChange.reason : 'Tidak dicatat');
    expect(within(ai).getByText('Batas waktu mati')).toBeInTheDocument();
    expect(within(ai).getByText('Hanya saklar Asisten AI yang dapat Anda ubah. Saklar lain hanya terlihat.')).toBeInTheDocument();
    expect(staffRequests().map((call) => call.path)).toEqual(['/staff/ops/service-controls']);
    view.unmount();
    open(STAFF_USERS.ops_keamanan_tio);
    const ops = await region('Operasional Layanan');
    await waitFor(() => expect(figureOf(ops, 'Pelanggaran Validasi Data')).toBe(String(answerOf('/staff/ops/status').json.validation.violations)), FIRST);
    const status = answerOf('/staff/ops/status').json;
    expect(figureOf(ops, 'Koneksi Database Terpakai')).toBe(`${status.databasePool.inUse} dari ${status.databasePool.max}`);
    const changes = await region('Perubahan terakhir tiap saklar');
    expect(within(changes).getByText('Satu perubahan terakhir per saklar, bukan riwayat lengkap.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Saklar Asisten AI' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Kesehatan antrean dan data' })).not.toBeInTheDocument();
  });

  it('the total is used as the server gives it, not the length of the page: 57 in the queue and one case on the page says 57', async () => {
    const real = await (async () => { const view = open(STAFF_USERS.sinta_ops); await region('Dukungan Nasabah'); await settled(2); const queue = answerOf('/staff/support/cases', { scope: 'queue' }).json; view.unmount(); return queue; })();
    answers = [];
    server.use(http.get(apiPath('/staff/support/cases'), ({ request }) => {
      const scope = new URL(request.url).searchParams.get('scope');
      return scope === 'queue' ? HttpResponse.json({ ...real, data: real.data.slice(0, 1), total: 57 }) : emptyList('mine', 4);
    }));
    open(STAFF_USERS.sinta_ops);
    const panel = await region('Dukungan Nasabah');
    await waitFor(() => expect(figureOf(panel, 'Kasus Antrean')).toBe('57'), FIRST);
    expect(figureOf(panel, 'Kasus Saya')).toBe('4');
  });
});

describe('the mock is the only server, and only the existing contract is asked', () => {
  it('all seven grants: every request is a GET to the mock API (/api/v1), the paths are the existing ones, no request escaped the mock and no write was sent', async () => {
    open(STAFF_ALL);
    await region('Dukungan Nasabah');
    await settled(8);
    expect(unhandled).toEqual([]);
    expect(requests.every((call) => call.method === 'GET')).toBe(true);
    expect(requests.every((call) => new URL(call.url).pathname.startsWith('/api/v1/'))).toBe(true);
    expect(new Set(requests.map((call) => call.path))).toEqual(new Set(['/staff/support/cases', '/staff/moderation/queue', '/staff/research/documents', '/staff/ops/status', '/staff/ops/service-controls', ...requests.filter((call) => !call.path.startsWith('/staff')).map((call) => call.path)]));
    expect(staffRequests().map((call) => `${call.path}${call.search}`).sort()).toEqual([
      '/staff/moderation/queue?page=1&pageSize=20',
      '/staff/ops/service-controls',
      '/staff/ops/status',
      '/staff/research/documents?page=1&pageSize=20&status=APPROVED',
      '/staff/research/documents?page=1&pageSize=20&status=DRAFT',
      '/staff/research/documents?page=1&pageSize=20&status=WITHDRAWN',
      '/staff/support/cases?scope=mine&page=1&pageSize=20',
      '/staff/support/cases?scope=queue&page=1&pageSize=20',
    ]);
  });

  it('the dashboard has no figure of its own: its files import no mock, no HTTP client and no fixture, hold no number and start no timer', () => {
    const root = join(import.meta.dirname, '..', '..', '..');
    const files = ['src/features/staff/overviewModel.js', 'src/features/staff/OverviewSections.jsx', 'src/features/staff/StaffHomePage.jsx', 'src/app/useStaffOverviewReads.js'];
    for (const file of files) {
      const code = readFileSync(join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
      expect(code, file).not.toMatch(/from ['"][^'"]*\/mocks\/|msw|createHttpClient|\bfetch\s*\(|XMLHttpRequest|setInterval|setTimeout|localStorage|sessionStorage|\.(post|put|patch|delete)\s*\(/);
      expect(code, file).not.toMatch(/(?:value|total|count)\s*[:=]\s*[1-9]\d*\b/); // no hard-coded metric value
    }
    const walk = (dir) => readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? walk(path) : [path]; });
    const mockFiles = walk(join(root, 'src', 'mocks')).map((path) => relative(root, path).split('\\').join('/'));
    expect(mockFiles.filter((file) => /dashboard/i.test(file))).toEqual([]); // no Dashboard-only mock, fixture or handler
  });
});

describe('the grants decide which reads happen', () => {
  it('ADMIN gets Support and Operations, never a Moderation or Research panel, and asks for no Moderation or Research data', async () => {
    open(STAFF_USERS.admin_bayu);
    await region('Dukungan Nasabah');
    await region('Operasional Layanan');
    await settled(4);
    expect(screen.queryByRole('region', { name: 'Moderasi Komunitas' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Penerbitan Riset' })).not.toBeInTheDocument();
    expect(staffRequests().filter((call) => /moderation|research/.test(call.path))).toEqual([]);
    expect(unhandled).toEqual([]);
  });

  it('a person with no operational grant gets the safe notice and sends no request at all', async () => {
    open(STAFF_USERS.staf_lain);
    expect(await screen.findByText(/belum memiliki peran yang membuka halaman operasional/, {}, FIRST)).toBeInTheDocument();
    await act(async () => { await delay(150); });
    expect(screen.queryByRole('group', { name: 'Ringkasan pekerjaan' })).not.toBeInTheDocument();
    expect(staffRequests()).toEqual([]);
  });

  it('the greeting names the signed-in user', async () => {
    open(STAFF_USERS.sinta_ops);
    expect(await screen.findByText(/^Selamat (pagi|siang|sore|malam), si\*\*\*s$/, {}, FIRST)).toBeInTheDocument();
  });
});

describe('loading, empty, error and partial error', () => {
  it('while the answers are on the wire there is no figure and no zero; when they arrive the figures replace the placeholders', async () => {
    const hold = gate();
    server.use(http.get(apiPath('/staff/support/cases'), async ({ request }) => { await hold.opened; return emptyList(new URL(request.url).searchParams.get('scope'), 7); }));
    open(STAFF_USERS.sinta_ops);
    const panel = await region('Dukungan Nasabah');
    expect(figureOf(panel, 'Kasus Saya')).toBeNull();
    expect(panel).not.toHaveTextContent(/\d/);
    expect(within(panel).getAllByText('Memuat…').length).toBeGreaterThanOrEqual(2);
    expect(panel).toHaveAttribute('aria-busy', 'true');
    hold.release();
    await waitFor(() => expect(figureOf(panel, 'Kasus Saya')).toBe('7'), FIRST);
    expect(panel).not.toHaveAttribute('aria-busy');
  });

  it('an empty queue is a true zero with a sentence, not an error and not a placeholder', async () => {
    server.use(http.get(apiPath('/staff/support/cases'), ({ request }) => emptyList(new URL(request.url).searchParams.get('scope'))));
    open(STAFF_USERS.sinta_ops);
    const panel = await region('Dukungan Nasabah');
    await waitFor(() => expect(figureOf(panel, 'Kasus Antrean')).toBe('0'), FIRST);
    expect(figureOf(panel, 'Kasus Saya')).toBe('0');
    expect(within(panel).getByText('Antrean kosong. Tidak ada kasus yang menunggu.')).toBeInTheDocument();
    expect(within(panel).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('one failed read does not erase the other figures: Kasus Saya fails alone (the server text is never shown), Kasus Antrean and the other panels stay, and "Coba lagi" asks that read again with a GET', async () => {
    server.use(http.get(apiPath('/staff/support/cases'), ({ request }) => (new URL(request.url).searchParams.get('scope') === 'mine' ? failing(500) : undefined), { once: true }));
    open(STAFF_USERS.admin_bayu);
    const panel = await region('Dukungan Nasabah');
    expect(await within(panel).findByText('Kasus Saya tidak dapat dimuat', {}, FIRST)).toBeInTheDocument();
    await waitFor(() => expect(figureOf(panel, 'Kasus Antrean')).not.toBeNull(), FIRST);
    const ops = await region('Operasional Layanan');
    await waitFor(() => expect(figureOf(ops, 'Tugas Gagal Permanen')).not.toBeNull(), FIRST);
    expect(document.body).not.toHaveTextContent('ORA-00600');
    const before = requests.length;
    await userEvent.click(within(panel).getByRole('button', { name: 'Coba lagi' }));
    await waitFor(() => expect(figureOf(panel, 'Kasus Saya')).not.toBeNull(), FIRST);
    const added = requests.slice(before);
    expect(added.map((call) => `${call.method} ${call.path}`)).toEqual(['GET /staff/support/cases']);
    expect(added[0].search).toContain('scope=mine');
  });

  it('every read of a panel failing is ONE error with ONE retry, and no figure', async () => {
    server.use(http.get(apiPath('/staff/research/documents'), () => failing(500), { once: false }));
    open(STAFF_USERS.penerbit_hadi);
    const panel = await region('Penerbitan Riset');
    expect(await within(panel).findByText('Penerbitan Riset tidak dapat dimuat', {}, FIRST)).toBeInTheDocument();
    expect(within(panel).getAllByRole('button', { name: 'Coba lagi' })).toHaveLength(1);
    expect(panel).not.toHaveTextContent(/\d/);
  });

  it('403 (the grant is gone on the server): said in words about the access, no figure, the session stays', async () => {
    const sinta = STAFF_USERS.sinta_ops;
    mockAuth.setStaffGrantsForTests(sinta.userId, []);
    open(sinta);
    const panel = await region('Dukungan Nasabah');
    expect(await within(panel).findByText(/Peran Anda tidak lagi mengizinkan membaca data ini/, {}, FIRST)).toBeInTheDocument();
    expect(panel.querySelector('dd')).toBeNull(); // no figure at all (the request reference of the error is the only number)
    expect(useAuthStore.getState().status).toBe('authenticated');
  });

  it('a session that did not finish the code step is told so on every panel, with no figure', async () => {
    const admin = STAFF_USERS.admin_bayu;
    const session = mockAuth.createSession({ userId: admin.userId, mfaVerified: false });
    renderApp('/staff', { user: admin, accessToken: mockAuth.issueAccessToken(session.sessionId).token });
    const panel = await region('Dukungan Nasabah');
    expect(await within(panel).findAllByText(/Langkah verifikasi kode belum selesai/, {}, FIRST)).not.toHaveLength(0);
    expect(panel.querySelector('dd')).toBeNull();
    expect(document.body).not.toHaveTextContent('MFA_REQUIRED');
  });

  it('an answer that is not the contract is an error (INVALID_RESPONSE), never a figure', async () => {
    server.use(http.get(apiPath('/staff/moderation/queue'), () => HttpResponse.json({ data: 'x', page: 1, pageSize: 20, total: 9 })));
    open(STAFF_USERS.moderator_dina);
    const panel = await region('Moderasi Komunitas');
    expect(await within(panel).findByText('Moderasi Komunitas tidak dapat dimuat', {}, FIRST)).toBeInTheDocument();
    expect(panel).not.toHaveTextContent('9');
  });
});

describe('sessions: nothing of one staff member is there for the next', () => {
  it('the answer of SUPPORT arrives after the session became a MODERATOR: it is dropped, and the new session sees only its own panel', async () => {
    const hold = gate();
    server.use(http.get(apiPath('/staff/support/cases'), async ({ request }) => { await hold.opened; return emptyList(new URL(request.url).searchParams.get('scope'), 4242); }));
    open(STAFF_USERS.sinta_ops);
    await region('Dukungan Nasabah');
    const dina = STAFF_USERS.moderator_dina;
    const token = mockAuth.issueAccessToken(mockAuth.createSession({ userId: dina.userId, mfaVerified: true }).sessionId).token;
    act(() => { useAuthStore.getState().clearSession(); useAuthStore.getState().setSession(sessionOf(dina, { accessToken: token })); });
    const panel = await region('Moderasi Komunitas');
    hold.release();
    await act(async () => { await delay(200); });
    await waitFor(() => expect(figureOf(panel, 'Revisi Menunggu')).not.toBeNull(), FIRST);
    expect(screen.queryByRole('region', { name: 'Dukungan Nasabah' })).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('4242');
    expect(staffRequests().filter((call) => call.path === '/staff/support/cases')).toHaveLength(2); // only what SUPPORT asked before the change
  });

  it('when the session ends nothing of the dashboard stays on the screen', async () => {
    open(STAFF_USERS.admin_bayu);
    const panel = await region('Operasional Layanan');
    await waitFor(() => expect(figureOf(panel, 'Tugas Gagal Permanen')).not.toBeNull(), FIRST);
    act(() => { useAuthStore.getState().clearSession(); });
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Operasional Layanan' })).not.toBeInTheDocument(), FIRST);
    expect(screen.queryByRole('region', { name: 'Dukungan Nasabah' })).not.toBeInTheDocument();
  });
});

describe('no unsupported metric, and the existing Staff paths still work', () => {
  it('with every grant the page shows only the metrics of the contract: no chart, no percentage, no history, no AI usage figure', async () => {
    open(STAFF_ALL);
    await region('Dukungan Nasabah');
    await settled(8);
    const labels = [...document.querySelectorAll('main section div.grid > dl > dt')].map((node) => node.textContent);
    expect(labels.sort()).toEqual(['Dokumen Ditarik', 'Dokumen Draf', 'Dokumen Tayang', 'Kasus Antrean', 'Kasus Saya', 'Menunggu Diproses', 'Perlu Perhatian', 'Pelanggaran Validasi Data', 'Revisi Menunggu', 'Tugas Gagal Permanen'].sort());
    expect(document.querySelector('main svg, main canvas, main [role="img"], main table')).toBeNull();
    expect(screen.getByRole('main')).not.toHaveTextContent(/persen|%|uptime|grafik|tren|kemarin|minggu lalu|token AI|biaya/i);
  });

  it('"Pekerjaan menunggu" is the ONE place of the links to the five pages, and there is no list of cards under it', async () => {
    open(STAFF_ALL);
    await region('Dukungan Nasabah');
    const work = await region('Pekerjaan menunggu');
    expect(within(work).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/staff/dukungan', '/staff/moderasi', '/staff/riset', '/staff/status-layanan', '/staff/kontrol-simulasi']);
    expect(document.querySelectorAll('main [aria-labelledby^="staff-dashboard-"] a')).toHaveLength(0);
    expect(screen.queryByRole('list', { name: 'Halaman yang dapat Anda buka' })).not.toBeInTheDocument();
  });
});

const PANELS = {
  sinta_ops: ['Dukungan Nasabah', 'Pekerjaan menunggu', 'Peran aktif'],
  moderator_dina: ['Moderasi Komunitas', 'Pekerjaan menunggu', 'Peran aktif'],
  penerbit_hadi: ['Penerbitan Riset', 'Pintasan Penerbitan Riset', 'Pekerjaan menunggu', 'Peran aktif'],
  ops_trading_aji: ['Operasional Layanan', 'Kesehatan antrean dan data', 'Status per layanan', 'Pekerjaan menunggu', 'Peran aktif'],
  ops_ai_maya: ['Saklar Asisten AI', 'Status per layanan', 'Pekerjaan menunggu', 'Peran aktif'],
  ops_keamanan_tio: ['Operasional Layanan', 'Perubahan terakhir tiap saklar', 'Status per layanan', 'Pekerjaan menunggu', 'Peran aktif'],
  admin_bayu: ['Dukungan Nasabah', 'Operasional Layanan', 'Status per layanan', 'Modul yang dapat Anda buka', 'Pekerjaan menunggu', 'Peran aktif'],
};
describe('UX-2J: the panels of each role, the date, the greeting and the roles', () => {
  it.each(Object.entries(PANELS))('%s has exactly the panels of its role (and not the ones of other roles)', async (username, expected) => {
    open(STAFF_USERS[username]);
    await region('Pekerjaan menunggu');
    await waitFor(() => expect(screen.getAllByRole('region').map((item) => item.getAttribute('aria-label') ?? document.getElementById(item.getAttribute('aria-labelledby'))?.textContent).filter((name) => !['Navigasi staf'].includes(name)).sort()).toEqual([...expected].sort()), FIRST);
  });

  it('the page opens with the date of the clock of the device and the greeting as THE h1; the layout header names the page, so there is no second "Ringkasan" title', async () => {
    open(STAFF_USERS.sinta_ops);
    const heading = await screen.findByRole('heading', { level: 1 }, FIRST);
    expect(heading).toHaveTextContent(/^Selamat (pagi|siang|sore|malam), si\*\*\*s$/);
    const today = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' }).format(new Date());
    expect(screen.getByText(today)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: 'Ringkasan' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('"Peran aktif" lists the known roles of the session in words with the link to "Peran dan Akses"; ADMIN is said not to be full access', async () => {
    open(STAFF_USERS.admin_bayu);
    const roles = await region('Peran aktif');
    expect(roles).toHaveTextContent('Admin (bukan akses penuh)');
    expect(within(roles).getByRole('link', { name: /Lihat Peran dan Akses/ })).toHaveAttribute('href', '/staff/peran-akses');
  });

  it('ADMIN: the modules that open say "Dapat dibuka", the others the role they need, and nobody is called full access', async () => {
    open(STAFF_USERS.admin_bayu);
    const modules = await region('Modul yang dapat Anda buka');
    const rows = within(modules).getAllByRole('listitem').map((row) => row.textContent);
    expect(rows).toEqual(['Dukungan NasabahDapat dibuka', 'Moderasi KomunitasPerlu peran Moderator', 'Penerbitan RisetPerlu peran Penerbit riset', 'Status LayananDapat dibuka', 'Kontrol SimulasiDapat dibuka']);
    expect(within(modules).getByText(/^Admin bukan akses penuh: /)).toBeInTheDocument();
    expect(staffRequests().filter((call) => /moderation|research/.test(call.path))).toEqual([]);
  });

  it('the research shortcuts are the two existing routes and show only for the research grant', async () => {
    open(STAFF_USERS.penerbit_hadi);
    const shortcuts = await region('Pintasan Penerbitan Riset');
    expect(within(shortcuts).getByRole('link', { name: /Buat dokumen baru/ })).toHaveAttribute('href', '/staff/riset/baru');
    expect(within(shortcuts).getByRole('link', { name: /Kelola penulis/ })).toHaveAttribute('href', '/staff/riset/penulis');
  });
});

describe('UX-2J: loading is announced, and a 403 points to the roles', () => {
  it('a polite status line says the summary is loading and then that it is loaded; while loading the panels hold no figure', async () => {
    const hold = gate();
    server.use(http.get(apiPath('/staff/support/cases'), async ({ request }) => { await hold.opened; return emptyList(new URL(request.url).searchParams.get('scope'), 7); }));
    open(STAFF_USERS.sinta_ops);
    const line = await screen.findByText('Memuat ringkasan…', {}, FIRST);
    expect(line).toHaveAttribute('role', 'status');
    expect(line.className).toContain('sr-only');
    const row = within(await region('Pekerjaan menunggu')).getByRole('listitem');
    expect(row).toHaveTextContent('Memuat…');
    hold.release();
    expect(await screen.findByText('Ringkasan selesai dimuat.', {}, FIRST)).toHaveAttribute('role', 'status');
    await waitFor(() => expect(row).toHaveTextContent('7 kasus menunggu di antrean'), FIRST);
  });

  it('403: the panel and the work row say access is gone (no figure, no "0"), and the way to the roles page is offered; another failure has no such link', async () => {
    const sinta = STAFF_USERS.sinta_ops;
    mockAuth.setStaffGrantsForTests(sinta.userId, []);
    open(sinta);
    const panel = await region('Dukungan Nasabah');
    expect(await within(panel).findAllByRole('link', { name: 'Lihat Peran dan Akses' }, FIRST)).not.toHaveLength(0);
    expect(within(panel).getAllByRole('link', { name: 'Lihat Peran dan Akses' })[0]).toHaveAttribute('href', '/staff/peran-akses');
    expect(within(await region('Pekerjaan menunggu')).getByRole('listitem')).toHaveTextContent('Akses tidak tersedia');
  });

  it('a 500 never reads as "nothing is waiting": the work row says it could not load and the panel has no access link', async () => {
    server.use(http.get(apiPath('/staff/moderation/queue'), () => failing(500)));
    open(STAFF_USERS.moderator_dina);
    const panel = await region('Moderasi Komunitas');
    expect(await within(panel).findByText('Moderasi Komunitas tidak dapat dimuat', {}, FIRST)).toBeInTheDocument();
    expect(within(panel).queryByRole('link', { name: 'Lihat Peran dan Akses' })).not.toBeInTheDocument();
    expect(within(await region('Pekerjaan menunggu')).getByRole('listitem')).toHaveTextContent('Belum bisa dimuat');
    expect(screen.getByRole('main')).not.toHaveTextContent('Tidak ada yang menunggu');
  });

  it('a session without the code step has no access link either (it must sign in again)', async () => {
    const admin = STAFF_USERS.admin_bayu;
    const session = mockAuth.createSession({ userId: admin.userId, mfaVerified: false });
    renderApp('/staff', { user: admin, accessToken: mockAuth.issueAccessToken(session.sessionId).token });
    const panel = await region('Dukungan Nasabah');
    await within(panel).findAllByText(/Langkah verifikasi kode belum selesai/, {}, FIRST);
    expect(within(panel).queryByRole('link', { name: 'Lihat Peran dan Akses' })).not.toBeInTheDocument();
  });
});
