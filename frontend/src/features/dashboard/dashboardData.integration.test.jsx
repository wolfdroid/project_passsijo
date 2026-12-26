// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { performanceByRun } from '../../mocks/data/index.js';
import { resetScenario, setScenario } from '../../mocks/scenarios.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { useWorkspaceStore, resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER, STAFF, sessionOf } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentBearer, currentLocation, issuedTokenForSwitch, renderApp } from '../../test/routerHelpers.jsx';

/**
 * The Beranda with its data layer, through the real route tree, guard, store, read hooks, authenticated read transport and the mock
 * API (MSW). jsdom evidence, not a browser, and the mock API is not the real backend.
 */
setupMockServer();

let requests;
const observe = ({ request }) => {
  const url = new URL(request.url);
  requests.push({ method: request.method, path: url.pathname.replace('/api/v1', ''), search: url.search, authorization: request.headers.get('Authorization') });
};
// The Pantauan strip of the layout (GET /watchlists, Batch 10d) is tested in pantauan.integration.test.jsx; it is not one of the page's own reads.
const dataRequests = () => requests.filter((request) => !/^\/(auth\/|me$|watchlists$|notifications$)/.test(request.path)); // Batch 17c: the bell's read of the notifications (layout mount, K9) is not one of the page's own reads
const hits = (path) => dataRequests().filter((request) => request.path === path);

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  resetScenario();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  requests = [];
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

const card = (name) => screen.getByRole('region', { name });
/** The first wait of a test file is the COLD render of the whole Beranda (Batch 13d follow-up, F-26). Measured in a plain full run (24 workers, no extra load): 766, 806 and 1027 ms, against the 1000 ms default of findBy*, so the default has no margin. This one wait alone gets 3000 ms (about 3x the worst measured time, and under the 5 s test limit); it still awaits the same text, so a real failure still fails. Other waits keep the default. */
const FIRST_RENDER_WAIT = { timeout: 3000 };
const loaded = () => screen.findByText('Rp10.494.128,00', {}, FIRST_RENDER_WAIT);

describe('the Beranda reads what the contract offers, through the authenticated read transport', () => {
  it('a signed-in customer: every card shows what the mock API answered, not the 9a presentation data', async () => {
    renderApp('/app', { user: CUSTOMER });
    await loaded();
    await waitFor(() => expect(within(card('Posisi saham')).getByRole('table')).toBeInTheDocument());
    expect(within(card('Posisi saham')).getByText('BNSA')).toBeInTheDocument();
    expect(within(card('Posisi saham')).getByText('BMDK')).toBeInTheDocument();
    expect(await within(card('Order terbaru')).findAllByRole('listitem')).toHaveLength(3);
    expect(await within(card('Indeks komposit simulasi')).findByText('1.248,37')).toBeInTheDocument();
    expect(await within(card('Riset terbaru')).findByText('Membaca order limit: kapan order Anda terisi')).toBeInTheDocument();
    expect(await within(card('Diskusi komunitas')).findByText(/Nadia P\./)).toBeInTheDocument();
    expect(screen.getByText('Akun simulasi utama')).toBeInTheDocument();
    expect(screen.getByText('Run 2, aktif sejak 1 Des 2026')).toBeInTheDocument();
    expect(screen.queryByText('Rp10.492.500,00')).not.toBeInTheDocument(); // the number of the 9a presentation data
  });

  it('requests exactly the endpoints of the contract, once each, all GET, all with the Bearer token', async () => {
    renderApp('/app', { user: CUSTOMER });
    await loaded();
    await screen.findByText(/Nadia P\./);
    await within(card('Order terbaru')).findAllByRole('listitem');
    await within(card('Posisi saham')).findByRole('table');
    const seen = dataRequests().map((request) => `${request.method} ${request.path}${request.search}`).sort();
    expect(seen).toEqual([
      'GET /accounts',
      'GET /accounts/1/cash?paperRunId=2',
      'GET /accounts/1/performance?paperRunId=2',
      'GET /accounts/1/positions?paperRunId=2',
      'GET /feed?page=1&pageSize=2',
      'GET /instruments?page=1&pageSize=100',
      'GET /market/indices',
      'GET /orders?accountId=1&paperRunId=2&page=1&pageSize=3',
      'GET /research?page=1&pageSize=2',
    ]);
    for (const request of dataRequests()) expect(request.authorization, request.path).toBe(currentBearer());
    expect(dataRequests().filter((request) => request.method !== 'GET')).toEqual([]); // no business mutation
  });

  it('waits for the account before the account-scoped reads, and stores the choice (not the data) in the workspace store', async () => {
    renderApp('/app', { user: CUSTOMER });
    await loaded();
    const first = requests.findIndex((request) => request.path === '/accounts');
    const scoped = requests.findIndex((request) => /\/accounts\/1\//.test(request.path));
    expect(first).toBeGreaterThanOrEqual(0);
    expect(scoped).toBeGreaterThan(first);
    expect(useWorkspaceStore.getState()).toMatchObject({ accountId: 1, runId: 2 });
    expect(JSON.stringify(useWorkspaceStore.getState())).not.toMatch(/10494128|BNSA|totalEquity/);
  });

  it('no token, no business data and no password in the browser storage', async () => {
    renderApp('/app', { user: CUSTOMER });
    await loaded();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('an unvalued holding: the mock "empty" scenario of performance gives a fresh run (no equity beyond cash)', async () => {
    setScenario({ name: 'empty', domains: ['positions', 'orders'] });
    renderApp('/app', { user: CUSTOMER });
    expect(await screen.findByText('Belum ada saham di portofolio.')).toBeInTheDocument();
    expect(await screen.findByText('Belum ada order pada simulasi ini.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    await loaded(); // equity still loads on its own
  });
});

describe('a failed read stays in its own card', () => {
  it('research fails (500): the card says so safely, everything else shows; no automatic retry; one "Coba lagi" asks again', async () => {
    setScenario({ name: 'error', status: 500, domains: ['research'] });
    renderApp('/app', { user: CUSTOMER });
    await loaded();
    const research = card('Riset terbaru');
    expect(await within(research).findByText('Data belum dapat dimuat. Coba lagi sebentar lagi.')).toBeInTheDocument();
    expect(research.textContent).not.toMatch(/INTERNAL_ERROR|An unexpected error|500/);
    expect(within(card('Posisi saham')).getByRole('table')).toBeInTheDocument();
    expect(await within(card('Diskusi komunitas')).findByText(/Nadia P\./)).toBeInTheDocument();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 120)); });
    expect(hits('/research')).toHaveLength(1); // no automatic retry

    resetScenario();
    await userEvent.setup().click(within(research).getByRole('button', { name: 'Coba lagi' }));
    expect(await within(research).findByText('Membaca order limit: kapan order Anda terisi')).toBeInTheDocument();
    expect(hits('/research')).toHaveLength(2);
  });

  it('the accounts read fails: the account-scoped cards say so and send no request of their own; the others go on', async () => {
    setScenario({ name: 'error', status: 503, domains: ['accounts'] });
    renderApp('/app', { user: CUSTOMER });
    expect(await within(card('Total ekuitas')).findByText('Data belum dapat dimuat. Coba lagi sebentar lagi.')).toBeInTheDocument();
    expect(within(card('Posisi saham')).getByText('Data belum dapat dimuat. Coba lagi sebentar lagi.')).toBeInTheDocument();
    expect(await within(card('Indeks komposit simulasi')).findByText('1.248,37')).toBeInTheDocument();
    expect(hits('/accounts/1/performance')).toHaveLength(0);
    expect(screen.queryByRole('group', { name: 'Akun yang ditampilkan' })).not.toBeInTheDocument();

    resetScenario();
    await userEvent.setup().click(within(card('Total ekuitas')).getByRole('button', { name: 'Coba lagi' }));
    await loaded();
    expect(await within(card('Posisi saham')).findByRole('table')).toBeInTheDocument();
    expect(screen.getByText('Akun simulasi utama')).toBeInTheDocument();
  });

  it('an answer that is not what the contract promises is shown as unreadable, never half-drawn', async () => {
    server.use(http.get('*/api/v1/market/indices', () => HttpResponse.json({ asOf: '2026-12-10T07:06:00Z', data: [{ indexId: 1, code: 'X', name: 'I', close: 'abc', isStale: true }] })));
    renderApp('/app', { user: CUSTOMER });
    expect(await within(card('Indeks komposit simulasi')).findByText('Data yang diterima tidak dapat dibaca. Coba lagi sebentar lagi.')).toBeInTheDocument();
    await loaded();
  });
});

describe('the data follows the session', () => {
  it('the session ends while the reads are in flight: nothing is shown, no further read starts', async () => {
    setScenario({ name: 'slow', delayMs: 300, domains: ['performance', 'positions', 'orders', 'market', 'research', 'community'] });
    renderApp('/app', { user: CUSTOMER });
    await screen.findByText('Akun simulasi utama');
    act(() => useAuthStore.getState().clearSession());
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    expect(screen.queryByText('Total ekuitas')).not.toBeInTheDocument();
    const count = requests.length;
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 500)); });
    expect(requests.length).toBe(count); // nothing more is asked after the session ended
    expect(screen.queryByText(/Rp10\.494\.128|BNSA|Nadia P\./)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Rp10\.494\.128|BNSA|Nadia P\./);
  });

  it('another session takes over in the same screen: the old session\'s late answers are never shown, and the new session reads again', async () => {
    let OLD = null; // the token of the first session (the one the auth mock issued in renderApp), read right after it
    const old = structuredClone(performanceByRun[2]);
    old.totalEquity = '111.00'; // a number only the OLD session's answer carries
    server.use(
      http.get('*/api/v1/accounts', async ({ request }) => {
        const mine = request.headers.get('Authorization') === `Bearer ${OLD}`;
        if (mine) await delay(250);
        return HttpResponse.json({ data: [{ accountId: 1, label: mine ? 'Akun lama' : 'Akun baru', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', activeRun: { paperRunId: 2, startedAt: '2026-12-01T02:00:00Z' } }] });
      }),
      http.get('*/api/v1/accounts/1/performance', async ({ request }) => {
        if (request.headers.get('Authorization') === `Bearer ${OLD}`) {
          await delay(300);
          return HttpResponse.json(old);
        }
        return HttpResponse.json(performanceByRun[2]);
      }),
    );
    renderApp('/app', { user: CUSTOMER });
    OLD = useAuthStore.getState().accessToken;
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); }); // the old session's reads are on the wire
    const NEW = issuedTokenForSwitch();
    act(() => {
      useAuthStore.getState().clearSession();
      useAuthStore.getState().setSession(sessionOf(STAFF_AS_CUSTOMER, { accessToken: NEW }));
    });
    expect(await screen.findByText('Akun baru')).toBeInTheDocument();
    await loaded();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 450)); }); // the old answers arrive now
    expect(screen.queryByText('Akun lama')).not.toBeInTheDocument();
    expect(screen.queryByText('Rp111,00')).not.toBeInTheDocument();
    expect(screen.getByText('Rp10.494.128,00')).toBeInTheDocument();
    const newer = dataRequests().filter((request) => request.authorization === `Bearer ${NEW}`).map((request) => request.path);
    expect(newer).toEqual(expect.arrayContaining(['/accounts', '/accounts/1/performance', '/market/indices', '/feed']));
  });

  it('a read answered 401 (session ended) ends the session through the existing policy: the dialog shows and no figures stay', async () => {
    setScenario({ name: 'error', status: 401, domains: ['market'] });
    renderApp('/app', { user: CUSTOMER });
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Sesi Anda berakhir');
    expect(useAuthStore.getState().status).toBe('anonymous');
    expect(screen.queryByText('Total ekuitas')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Rp10\.494\.128|BNSA|Nadia P\./);
  });
});

describe('who may open the Beranda', () => {
  it('staff does not get a single customer read', async () => {
    renderApp('/app', { user: STAFF });
    expect(await screen.findByRole('heading', { name: 'Anda tidak memiliki akses' })).toBeInTheDocument();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 100)); });
    expect(dataRequests()).toEqual([]);
  });

  it('an anonymous visitor does not get a single read either', async () => {
    renderApp('/app', { status: 'anonymous' });
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    expect(dataRequests()).toEqual([]);
  });
});

const STAFF_AS_CUSTOMER = { ...CUSTOMER, userId: 9, username: 'pelanggan_baru', email: 'baru@example.test' };
