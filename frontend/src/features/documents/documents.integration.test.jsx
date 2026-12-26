// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { resetScenario, setScenario } from '../../mocks/scenarios.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER, sessionOf } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentLocation, renderApp } from '../../test/routerHelpers.jsx';

// The browser's file save is the one thing jsdom can not do (no object URLs, no real download): it is replaced by a recorder that keeps what the screen handed over and the file name that the REAL
// resolveDownloadFilename (services/download.js) makes of it. services/download.test.js proves the real save and the sanitizing of names.
const saved = [];
vi.mock('../../services/download.js', async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    downloadFromResult: (result, fallback) => {
      const filename = original.resolveDownloadFilename(result.headers, fallback);
      saved.push({ filename, data: result.data });
      return { filename };
    },
  };
});

/**
 * Batch 17b: "Dokumen" through the real route tree, guard, layout, read hooks, the authenticated read transport and the MOCK API (MSW, src/mocks/handlers/documents.js). jsdom evidence, not a browser;
 * the mock follows the OpenAPI but is NOT the real backend (it does not check the Bearer token, so "Bearer attached" is proved from the header the client sent). Odd answers are made with server.use()
 * (TEST MECHANISMS, not something the real server is known to do).
 */
setupMockServer();

const FIRST_RENDER_WAIT = { timeout: 5000 }; // F-26: a local wait on ONE first assertion; no global timeout is raised
let requests;
const observe = ({ request }) => {
  const url = new URL(request.url);
  requests.push({ method: request.method, path: url.pathname.replace('/api/v1', ''), search: url.search, authorization: request.headers.get('Authorization') });
};
const downloads = () => requests.filter((request) => /\/documents\/\d+\/download$/.test(request.path));

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  resetScenario();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  requests = [];
  saved.length = 0;
  server.events.on('request:start', observe);
});
afterEach(() => {
  server.events.removeListener('request:start', observe);
  resetScenario();
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const table = async () => within(await screen.findByRole('region', { name: 'Tabel dokumen, dapat digeser ke samping' }, FIRST_RENDER_WAIT)).findByRole('table');
const rowOf = async (name) => within(await table()).findByRole('row', { name });
const PDF = '%PDF-1.4\n%%EOF\n';
const pdf = (over = {}) => new HttpResponse(PDF, { status: 200, headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="../../etc/passwd.pdf"', ...over } });

describe('the list (FigCraft s24)', () => {
  it('shows the documents of the account, newest first, with their metadata and statuses, and no invented rows', async () => {
    renderApp('/app/documents', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { name: 'Dokumen' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    const rows = within(await table()).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(6);
    expect(within(rows[0]).getByText('Konfirmasi transaksi')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Order 7')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Run 2')).toBeInTheDocument();
    expect(within(rows[0]).getByText('10 Des 2026')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Sedang dibuat')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Belum bisa diunduh')).toBeInTheDocument();
    expect(within(rows[0]).queryByRole('button')).toBeNull();
    expect(within(rows[1]).getByText('Siap')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Gagal dibuat')).toBeInTheDocument();
    expect(within(rows[4]).getByText('Laporan bulanan November 2026')).toBeInTheDocument();
    expect(screen.getByText('Setiap halaman PDF bertanda SIMULASI.')).toBeInTheDocument();
    expect(screen.queryByText(/Tersedia 1 Jan 2027|Dibuat otomatis/)).toBeNull(); // FigCraft's "future statement" row is not a document of the contract
    expect(within(screen.getByRole('group', { name: 'Akun yang ditampilkan' })).getByText('Akun simulasi utama')).toBeInTheDocument();
    const list = requests.find((request) => /\/accounts\/1\/documents/.test(request.path));
    expect(list.authorization).toMatch(/^Bearer /);
    expect(list.search).toBe('?page=1&pageSize=10');
    expect(requests.filter((request) => request.method !== 'GET')).toEqual([]);
  });

  it('the type tabs go to the address and the server filters (no client-side filtering of a page)', async () => {
    const user = userEvent.setup();
    renderApp('/app/documents', { user: CUSTOMER });
    await table();
    await user.click(screen.getByRole('button', { name: 'Laporan bulanan' }));
    expect(currentLocation()).toBe('/app/documents?type=MONTHLY_STATEMENT');
    await waitFor(async () => expect(within(await table()).getAllByRole('row').slice(1)).toHaveLength(1));
    expect(requests.some((request) => request.search.includes('documentType=MONTHLY_STATEMENT'))).toBe(true);
    expect(screen.getByRole('button', { name: 'Laporan bulanan', current: true })).toHaveFocus(); // the same button: a keyboard user keeps the place
    await user.click(screen.getByRole('button', { name: 'Semua' }));
    expect(currentLocation()).toBe('/app/documents');
  });

  it('an address with an unknown type is ignored and says so; a hand-edited page never reaches the server as nonsense', async () => {
    renderApp('/app/documents?type=TAX_FORM&page=-3', { user: CUSTOMER });
    await table();
    expect(screen.getByText(/Jenis dokumen pada alamat tidak dikenal/)).toBeInTheDocument();
    expect(requests.some((request) => /documentType/.test(request.search))).toBe(false);
    expect(requests.find((request) => /documents/.test(request.path)).search).toBe('?page=1&pageSize=10');
  });

  it('a page beyond the end says so and offers the first page', async () => {
    renderApp('/app/documents?page=9', { user: CUSTOMER });
    expect(await screen.findByText('Halaman ini tidak berisi dokumen.', {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Ke halaman pertama' }));
    expect(currentLocation()).toBe('/app/documents');
  });

  it('empty (the server has none) is an empty state, not an error', async () => {
    setScenario({ name: 'empty', domains: ['documents'] });
    renderApp('/app/documents', { user: CUSTOMER });
    expect(await screen.findByText('Belum ada dokumen.', {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('a read failure is a safe sentence with ONE retry that asks again (no timer, no automatic retry)', async () => {
    setScenario({ name: 'error', status: 503, domains: ['documents'] });
    const user = userEvent.setup();
    renderApp('/app/documents', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { name: 'Dokumen tidak dapat dimuat' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(screen.queryByText(/raw|stack/i)).toBeNull();
    const before = requests.filter((request) => /documents/.test(request.path)).length;
    resetScenario();
    await user.click(screen.getByRole('button', { name: 'Coba lagi' }));
    await table();
    expect(requests.filter((request) => /documents/.test(request.path)).length).toBe(before + 1);
  });

  it('a document of ANOTHER account in the answer makes the whole answer unreadable: nothing of it is shown', async () => {
    server.use(http.get('*/api/v1/accounts/:id/documents', () => HttpResponse.json({
      data: [{ documentId: 50, accountId: 2, paperRunId: 2, documentType: 'TRADE_CONFIRMATION', orderId: 3, period: null, versionNo: 1, templateVersion: 'x', dataCutoffAt: '2026-12-01T00:00:00Z', status: 'PENDING', sha256: null, isSimulated: true, createdAt: '2026-12-01T00:00:00Z', generatedAt: null, downloadPath: null }],
      page: 1, pageSize: 10, total: 1,
    })));
    renderApp('/app/documents', { user: CUSTOMER });
    expect(await screen.findByText(/Data yang diterima tidak dapat dibaca/, {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(screen.queryByText('Order 3')).toBeNull();
  });
});

describe('the run label (PM-04: the run NUMBER of the account, never the run id)', () => {
  const run = (paperRunId, runNumber, status) => ({ paperRunId, runNumber, status, startedAt: '2026-11-01T02:00:00Z', endedAt: null, rulesVersion: 'SIM-RULES-1.2', engineVersion: 'SIM-ENGINE-1.0', cashAvailabilityPolicy: 'SETTLED_ONLY' });
  const account = (runs) => HttpResponse.json({ accountId: 1, label: 'Akun simulasi utama', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', createdAt: '2026-11-01T02:00:00Z', activeRun: { paperRunId: 2, runNumber: 7, startedAt: '2026-12-01T02:00:00Z', rulesVersion: 'SIM-RULES-1.2', cashAvailabilityPolicy: 'SETTLED_ONLY' }, runs });

  it('shows the number the account\'s runs give, even when it is not the id: run ids 1 and 2 are this account\'s runs 6 and 7', async () => {
    server.use(http.get('*/api/v1/accounts/:id', () => account([run(1, 6, 'ARCHIVED'), run(2, 7, 'ACTIVE')])));
    renderApp('/app/documents', { user: CUSTOMER });
    const body = within(await table());
    await waitFor(() => expect(body.getAllByText('Run 7').length).toBeGreaterThan(0));
    expect(body.getAllByText('Run 6').length).toBeGreaterThan(0);
    expect(body.queryByText('Run 1')).toBeNull();
    expect(body.queryByText('Run 2')).toBeNull();
    expect(requests.some((request) => /^\/accounts\/1$/.test(request.path))).toBe(true);
  });

  it('a run the account\'s runs do not give is just "Run": no id is shown and nothing is guessed', async () => {
    server.use(http.get('*/api/v1/accounts/:id', () => account([run(2, 7, 'ACTIVE')])));
    renderApp('/app/documents', { user: CUSTOMER });
    const body = within(await table());
    await waitFor(() => expect(body.getAllByText('Run 7').length).toBeGreaterThan(0));
    const rows = body.getAllByRole('row').slice(1);
    const labels = rows.map((row) => within(row).getAllByRole('cell')[0]?.textContent);
    expect(labels).toContain('Run'); // documents of run 1
    expect(body.queryByText('Run 1')).toBeNull();
  });

  it('when the read of the account\'s runs fails the list still draws, with the run the workspace knows and "Run" for the others', async () => {
    server.use(http.get('*/api/v1/accounts/:id', () => HttpResponse.json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'x', details: [], requestId: 'r' } }, { status: 503 })));
    renderApp('/app/documents', { user: CUSTOMER });
    const body = within(await table());
    expect(body.getAllByText('Run 2').length).toBeGreaterThan(0); // the active run's number came with the account list
    expect(body.queryByText('Run 1')).toBeNull();
  });
});

describe('the download', () => {
  it('saves a GENERATED document: GET by id with the Bearer token, checked, under a SAFE file name (the folder part of the server\'s name is dropped)', async () => {
    server.use(http.get('*/api/v1/documents/:id/download', () => pdf()));
    const user = userEvent.setup();
    renderApp('/app/documents', { user: CUSTOMER });
    const row = await rowOf(/Konfirmasi transaksi.*Order 3/);
    await user.click(within(row).getByRole('button', { name: /Unduh PDF Konfirmasi transaksi, Order 3, Run 2/ }));
    await screen.findByText(/disimpan sebagai passwd\.pdf/);
    expect(saved).toHaveLength(1);
    expect(saved[0].filename).toBe('passwd.pdf');
    expect(await saved[0].data.text()).toBe(PDF);
    expect(downloads()).toHaveLength(1);
    expect(downloads()[0]).toMatchObject({ method: 'GET', path: '/documents/4/download' });
    expect(downloads()[0].authorization).toMatch(/^Bearer /);
    expect(document.body.innerHTML).not.toMatch(/Bearer|token/i); // the token is not in the page
    expect(requests.filter((request) => request.method !== 'GET')).toEqual([]);
  });

  it('works against the mock API as it is (no override): the mock PDF and its Content-Disposition', async () => {
    const user = userEvent.setup();
    renderApp('/app/documents', { user: CUSTOMER });
    const row = await rowOf(/Laporan bulanan November 2026/);
    await user.click(within(row).getByRole('button', { name: /Unduh PDF Laporan bulanan November 2026/ }));
    await screen.findByText(/disimpan sebagai BIONS-SIM-document-3-v1\.pdf/);
    expect(saved[0].filename).toBe('BIONS-SIM-document-3-v1.pdf');
  });

  it('an HTML page with a success status is NOT saved as a file', async () => {
    server.use(http.get('*/api/v1/documents/:id/download', () => new HttpResponse('<html>Masuk dulu</html>', { status: 200, headers: { 'Content-Type': 'text/html' } })));
    const user = userEvent.setup();
    renderApp('/app/documents', { user: CUSTOMER });
    const row = await rowOf(/Konfirmasi transaksi.*Order 3/);
    await user.click(within(row).getByRole('button', { name: /Unduh PDF/ }));
    expect(await screen.findByText(/bukan PDF yang valid, jadi tidak disimpan/)).toBeInTheDocument();
    expect(saved).toEqual([]);
  });

  it('a file the server calls unavailable (503) says so and keeps the list; nothing is saved', async () => {
    const user = userEvent.setup();
    renderApp('/app/documents', { user: CUSTOMER });
    const row = await rowOf(/Konfirmasi transaksi.*Order 2, Run 1|Konfirmasi transaksi\s*Order 2\s*Run 1/);
    await user.click(within(row).getByRole('button', { name: /Unduh PDF/ }));
    expect(await screen.findByText(/File dokumen sedang tidak tersedia/)).toBeInTheDocument();
    expect(saved).toEqual([]);
    expect(await table()).toBeInTheDocument();
  });

  it('a document that is no longer ready (409) or not found (404) says so and the list is read again', async () => {
    server.use(http.get('*/api/v1/documents/:id/download', () => HttpResponse.json({ error: { code: 'DOCUMENT_NOT_READY', message: 'x', details: [], requestId: 'r' } }, { status: 409 })));
    const user = userEvent.setup();
    renderApp('/app/documents', { user: CUSTOMER });
    const row = await rowOf(/Konfirmasi transaksi.*Order 3/);
    const before = requests.filter((request) => /\/accounts\/1\/documents/.test(request.path)).length;
    await user.click(within(row).getByRole('button', { name: /Unduh PDF/ }));
    expect(await screen.findByText(/belum siap diunduh/)).toBeInTheDocument();
    await waitFor(() => expect(requests.filter((request) => /\/accounts\/1\/documents/.test(request.path)).length).toBeGreaterThan(before));
    expect(saved).toEqual([]);
    expect(downloads()).toHaveLength(1);
  });

  it('one download at a time: a second press while one is running is ignored, and the other rows wait', async () => {
    let release;
    server.use(http.get('*/api/v1/documents/:id/download', async () => {
      await new Promise((resolve) => { release = resolve; });
      return pdf();
    }));
    const user = userEvent.setup();
    renderApp('/app/documents', { user: CUSTOMER });
    const first = within(await rowOf(/Konfirmasi transaksi.*Order 3/)).getByRole('button', { name: /Unduh PDF/ });
    await user.click(first);
    await waitFor(() => expect(release).toBeTypeOf('function'));
    const others = screen.getAllByRole('button', { name: /Unduh PDF/ }).filter((button) => button !== first);
    for (const button of others) expect(button).toBeDisabled();
    await user.click(first);
    await act(async () => { release(); });
    await screen.findByText(/disimpan sebagai/);
    expect(downloads()).toHaveLength(1);
    expect(saved).toHaveLength(1);
  });

  it('a download that finishes after ANOTHER session took over is NOT saved (it may be the previous session\'s document)', async () => {
    server.use(http.get('*/api/v1/documents/:id/download', async () => {
      await delay(120);
      return pdf();
    }));
    const user = userEvent.setup();
    renderApp('/app/documents', { user: CUSTOMER });
    await user.click(within(await rowOf(/Konfirmasi transaksi.*Order 3/)).getByRole('button', { name: /Unduh PDF/ }));
    await waitFor(() => expect(downloads()).toHaveLength(1));
    act(() => {
      useAuthStore.getState().clearSession();
      useAuthStore.getState().setSession(sessionOf({ ...CUSTOMER, userId: 9, username: 'orang_lain' }, { accessToken: 'token-other' }));
    });
    await act(async () => { await delay(300); });
    expect(saved).toEqual([]);
    expect(screen.queryByText(/disimpan sebagai/)).toBeNull();
  });

  it('leaving the page stops the download and saves nothing', async () => {
    server.use(http.get('*/api/v1/documents/:id/download', async () => {
      await delay(150);
      return pdf();
    }));
    const user = userEvent.setup();
    const view = renderApp('/app/documents', { user: CUSTOMER });
    await user.click(within(await rowOf(/Konfirmasi transaksi.*Order 3/)).getByRole('button', { name: /Unduh PDF/ }));
    await waitFor(() => expect(downloads()).toHaveLength(1));
    view.unmount();
    await act(async () => { await delay(300); });
    expect(saved).toEqual([]);
  });
});

describe('what this batch does not do', () => {
  it('never asks for a statement (POST /accounts/{id}/statements is deferred) and offers no such button', async () => {
    renderApp('/app/documents', { user: CUSTOMER });
    await table();
    expect(screen.queryByRole('button', { name: /minta|buat laporan|ajukan/i })).toBeNull();
    expect(requests.filter((request) => request.method !== 'GET')).toEqual([]);
  });
});
