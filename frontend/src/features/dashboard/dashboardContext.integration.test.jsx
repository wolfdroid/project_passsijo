// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { resetScenario, setScenario } from '../../mocks/scenarios.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests, useWorkspaceStore } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER, sessionOf } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { issuedTokenForSwitch, renderApp, sessionFor } from '../../test/routerHelpers.jsx';
import { DashboardPage } from './DashboardPage.jsx';
import { useDashboardData } from './useDashboardData.js';

/**
 * Batch 9c, context safety: which account and which run the Beranda is looking at, and that an answer for another one is never shown.
 * Two accounts and several runs are made with the mock API (MSW); the context is changed with the real actions of the workspace store (there is no
 * account selector yet). jsdom evidence, not a browser, and not the real backend.
 */
setupMockServer();

const NOW = '2026-12-10T07:06:00Z';
const ACCOUNTS = [
  { accountId: 1, label: 'Akun A', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', activeRun: { paperRunId: 2, runNumber: 2, startedAt: '2026-12-01T02:00:00Z' } },
  { accountId: 2, label: 'Akun B', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', activeRun: { paperRunId: 5, runNumber: 1, startedAt: '2026-12-05T02:00:00Z' } },
];
const RUNS_OF_A = [
  { paperRunId: 2, runNumber: 2, status: 'ACTIVE', startedAt: '2026-12-01T02:00:00Z' },
  { paperRunId: 3, runNumber: 3, status: 'ARCHIVED', startedAt: '2026-11-01T02:00:00Z' },
];
/** Equity of an account and run: a number only that pair can give (cash = account*1000 + run), consistent with the contract's identities. */
const cashOf = (account, run) => account * 1000 + run;
const money = (n) => `${n}.00`;
const rupiah = (n) => `Rp${n.toLocaleString('id-ID')},00`;

let requests;
let slow; // paths (string "account/run") whose answers come late
let failing; // "account/run" pairs whose performance read fails

const pair = (url) => {
  const match = /\/accounts\/(\d+)\//.exec(url.pathname);
  const run = Number(url.searchParams.get('paperRunId'));
  return match ? `${match[1]}/${run}` : null;
};

function installMock() {
  server.use(
    http.get('*/api/v1/accounts', () => HttpResponse.json({ data: ACCOUNTS })),
    http.get('*/api/v1/accounts/:accountId/performance', async ({ request, params }) => {
      const url = new URL(request.url);
      const key = pair(url);
      if (slow.has(key)) await delay(300);
      if (failing.has(key)) return HttpResponse.json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'raw server text', details: [], requestId: 'r' } }, { status: 503 });
      const account = Number(params.accountId);
      const run = Number(url.searchParams.get('paperRunId'));
      const cash = cashOf(account, run);
      return HttpResponse.json({
        accountId: account, paperRunId: run, currency: 'IDR', asOf: NOW, method: 'VAL-1.0', valuationComplete: true, valuationStale: false, missingPriceInstrumentIds: [],
        settledCash: money(cash), unsettledSellReceivables: '0.00', unsettledBuyPayables: '0.00', marketValue: '0.00', totalEquity: money(cash),
        netContributions: money(1000), netProfitLoss: money(cash - 1000), realizedProfitLoss: '0.00', unrealizedProfitLoss: '0.00', carryingCost: '0.00', returnPercent: null, holdings: [],
      });
    }),
    http.get('*/api/v1/accounts/:accountId/cash', async ({ request, params }) => {
      const url = new URL(request.url);
      if (slow.has(pair(url))) await delay(300);
      const cash = cashOf(Number(params.accountId), Number(url.searchParams.get('paperRunId')));
      return HttpResponse.json({ accountId: Number(params.accountId), asOf: NOW, settledCash: money(cash), buyingPower: money(cash) });
    }),
    http.get('*/api/v1/accounts/:accountId/positions', async ({ request, params }) => {
      const url = new URL(request.url);
      if (slow.has(pair(url))) await delay(300);
      const run = Number(url.searchParams.get('paperRunId'));
      return HttpResponse.json({ accountId: Number(params.accountId), paperRunId: run, data: [{ positionId: Number(params.accountId) * 10 + run, instrumentId: 1, symbol: `P${params.accountId}R${run}`, name: 'x', totalQuantity: 100, averageCost: '1.00', asOf: NOW }] });
    }),
    http.get('*/api/v1/orders', async ({ request }) => {
      const url = new URL(request.url);
      const account = Number(url.searchParams.get('accountId'));
      const run = Number(url.searchParams.get('paperRunId'));
      if (slow.has(`${account}/${run}`)) await delay(300);
      return HttpResponse.json({ paperRunId: run, page: 1, pageSize: 3, total: 1, data: [{ orderId: account * 10 + run, instrumentId: 1, symbol: `O${account}R${run}`, side: 'BUY', quantity: 100, limitPrice: '1.00', status: 'WORKING', submittedAt: NOW }] });
    }),
  );
}

const observe = ({ request }) => {
  const url = new URL(request.url);
  requests.push({ path: url.pathname.replace('/api/v1', ''), search: url.search, key: pair(url) ?? (url.pathname.endsWith('/orders') ? `${url.searchParams.get('accountId')}/${url.searchParams.get('paperRunId')}` : null) });
};
const scoped = () => requests.filter((request) => request.key !== null);

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  resetScenario();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  requests = [];
  slow = new Set();
  failing = new Set();
  server.events.on('request:start', observe);
  installMock();
});
afterEach(() => {
  server.events.removeListener('request:start', observe);
  resetScenario();
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.unstubAllEnvs();
});

const card = (name) => screen.getByRole('region', { name });
const ws = () => useWorkspaceStore.getState();
/** A figure may appear in several places of one card (total, cash and buying power can be the same number): "shown" means at least once. */
const shown = (scope, text) => waitFor(() => expect(within(scope).queryAllByText(text).length).toBeGreaterThan(0));

const sleep = (ms) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

describe('B1: the account changes while the first account\'s answers are still on the wire', () => {
  it('the late answers of account A are never shown in account B, and the new reads ask for account B and its run', async () => {
    slow.add('1/2');
    renderApp('/app', { user: CUSTOMER });
    await screen.findByText('Akun A');
    await waitFor(() => expect(requests.some((r) => r.key === '1/2')).toBe(true)); // the reads of A are on the wire
    act(() => { ws().selectAccount(2); });

    await shown(card('Total ekuitas'), rupiah(cashOf(2, 5)));
    expect(screen.getByText('Akun B')).toBeInTheDocument();
    expect(screen.getByText(/Run 1, aktif/)).toBeInTheDocument(); // its first run: the account's own number, not the id (5)
    expect(screen.queryByText(rupiah(cashOf(1, 2)))).not.toBeInTheDocument(); // right after the switch

    await sleep(450); // the answers of A arrive now
    expect(screen.queryByText(rupiah(cashOf(1, 2)))).not.toBeInTheDocument();
    expect(await within(card('Posisi saham')).findByText('P2R5')).toBeInTheDocument();
    expect(within(card('Order terbaru')).getByText(/O2R5/)).toBeInTheDocument();
    expect(card('Posisi saham').textContent).not.toMatch(/P1R2/);
    expect(card('Order terbaru').textContent).not.toMatch(/O1R2/);

    const afterSwitch = scoped().filter((request) => request.key === '2/5').map((request) => request.path);
    expect(afterSwitch).toEqual(expect.arrayContaining(['/accounts/2/performance', '/accounts/2/cash', '/accounts/2/positions', '/orders']));
    expect(scoped().filter((request) => /^2\//.test(request.key) && request.key !== '2/5')).toEqual([]); // never account B with another run
    expect(scoped().filter((request) => /^1\//.test(request.key) && request.key !== '1/2')).toEqual([]);
  });
});

describe('B2: the run changes while the first run\'s answers are still on the wire', () => {
  it('no mixed run: figures, positions and orders all belong to the new run, and the hero names it', async () => {
    slow.add('1/2');
    renderApp('/app', { user: CUSTOMER });
    await screen.findByText('Akun A');
    await waitFor(() => expect(requests.some((r) => r.key === '1/2')).toBe(true));
    act(() => { ws().setRuns(1, RUNS_OF_A); ws().selectRun(3); });

    await shown(card('Total ekuitas'), rupiah(cashOf(1, 3)));
    expect(screen.getByText('Run 3, diarsipkan, dimulai 1 Nov 2026')).toBeInTheDocument();
    await sleep(450);
    expect(screen.queryByText(rupiah(cashOf(1, 2)))).not.toBeInTheDocument();
    expect(await within(card('Posisi saham')).findByText('P1R3')).toBeInTheDocument();
    expect(within(card('Order terbaru')).getByText(/O1R3/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/P1R2|O1R2/);
  });

  it('switching back and forth keeps only the latest context on screen', async () => {
    slow.add('1/3');
    renderApp('/app', { user: CUSTOMER });
    await shown(card('Total ekuitas'), rupiah(cashOf(1, 2)));
    act(() => { ws().setRuns(1, RUNS_OF_A); ws().selectRun(3); });
    act(() => { ws().selectRun(2); }); // back before run 3 answered
    await shown(card('Total ekuitas'), rupiah(cashOf(1, 2)));
    await sleep(450);
    expect(screen.queryByText(rupiah(cashOf(1, 3)))).not.toBeInTheDocument();
    expect(screen.getByText(/Run 2, aktif sejak 1 Des 2026/)).toBeInTheDocument();
  });
});

describe('B3: the context changes while a card shows an error', () => {
  it('the error of the old context is not shown in the new one, and no read goes to the old context afterwards', async () => {
    failing.add('1/2');
    renderApp('/app', { user: CUSTOMER });
    expect(await within(card('Total ekuitas')).findByText('Data belum dapat dimuat. Coba lagi sebentar lagi.')).toBeInTheDocument();
    const before = requests.length;
    act(() => { ws().selectAccount(2); });
    await shown(card('Total ekuitas'), rupiah(cashOf(2, 5)));
    expect(within(card('Total ekuitas')).queryByText(/Data belum dapat dimuat/)).not.toBeInTheDocument();
    expect(requests.slice(before).filter((request) => request.key === '1/2')).toEqual([]);
  });

  it('"Coba lagi" in the new context asks for the new context, once, and never for the old one', async () => {
    failing.add('2/5');
    renderApp('/app', { user: CUSTOMER });
    await shown(card('Total ekuitas'), rupiah(cashOf(1, 2)));
    act(() => { ws().selectAccount(2); });
    const equity = card('Total ekuitas');
    expect(await within(equity).findByText('Data belum dapat dimuat. Coba lagi sebentar lagi.')).toBeInTheDocument();
    const before = requests.length;
    failing.clear();
    await userEvent.setup().dblClick(within(equity).getByRole('button', { name: 'Coba lagi' })); // pressed twice
    await shown(equity, rupiah(cashOf(2, 5)));
    const asked = requests.slice(before).filter((request) => request.path === '/accounts/2/performance');
    expect(asked).toHaveLength(1); // the button is busy while the read is on the wire: the second press asks for nothing
    expect(requests.slice(before).filter((request) => request.key === '1/2')).toEqual([]);
  });
});

describe('B3 at the hook: a retry held from an old render still asks for the context of now', () => {
  function Probe({ onSections }) {
    const sections = useDashboardData();
    useEffect(() => { onSections(sections); });
    return <DashboardPage sections={sections} />;
  }
  const signIn = () => act(() => { useAuthStore.getState().setSession(sessionFor(CUSTOMER)); });

  it('calling the retry of the old account after the switch reads the new account', async () => {
    failing.add('1/2');
    let latest;
    signIn();
    render(<Probe onSections={(sections) => { latest = sections; }} />);
    await waitFor(() => expect(latest.equity.status).toBe('error'));
    const oldRetry = latest.equity.retry;
    act(() => { ws().selectAccount(2); });
    await waitFor(() => expect(latest.equity.status).toBe('ready'));
    const before = requests.length;
    await act(async () => { await oldRetry(); });
    const asked = requests.slice(before).filter((request) => request.path.endsWith('/performance'));
    expect(asked.map((request) => request.key)).toEqual(['2/5']);
  });

  it('a read that fails after data was shown keeps the data and marks it stale; the next good read clears it', async () => {
    let latest;
    signIn();
    render(<Probe onSections={(sections) => { latest = sections; }} />);
    await waitFor(() => expect(latest.research.status).toBe('ready'));
    const rows = latest.research.data;
    expect(latest.research.stale).toBe(false);

    setScenario({ name: 'error', status: 503, domains: ['research'] });
    await act(async () => { await latest.research.retry(); });
    await waitFor(() => expect(latest.research.stale).toBe(true));
    expect(latest.research.status).toBe('ready');
    expect(latest.research.data).toEqual(rows); // the data of the same context is kept, not blanked
    expect(await screen.findByText(/Pembaruan terakhir gagal/)).toBeInTheDocument();
    expect(within(card('Riset terbaru')).getByText('Membaca order limit: kapan order Anda terisi')).toBeInTheDocument();

    resetScenario();
    await userEvent.setup().click(within(card('Riset terbaru')).getByRole('button', { name: 'Muat ulang' }));
    await waitFor(() => expect(latest.research.stale).toBe(false));
    expect(screen.queryByText(/Pembaruan terakhir gagal/)).not.toBeInTheDocument();
  });

  it('a stale card is never a failure of the whole page: the other cards keep their own state', async () => {
    let latest;
    signIn();
    render(<Probe onSections={(sections) => { latest = sections; }} />);
    await waitFor(() => expect(latest.community.status).toBe('ready'));
    setScenario({ name: 'error', status: 500, domains: ['research'] });
    await act(async () => { await latest.research.retry(); });
    await waitFor(() => expect(latest.research.stale).toBe(true));
    expect(latest.community.stale).toBe(false);
    expect(latest.equity.stale).toBe(false);
  });
});

describe('B5: no account, or an account without a run', () => {
  it('no account CONFIRMED by the server: /app goes to /onboarding (Batch 18c, D-05) and no account-scoped request is sent', async () => {
    server.use(http.get('*/api/v1/accounts', () => HttpResponse.json({ data: [] })));
    renderApp('/app', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { level: 1, name: 'Siapkan akun simulasi' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/onboarding');
    expect(scoped()).toEqual([]);
  });

  it('an account without a run: the cards say there is no run, and nothing keeps loading', async () => {
    server.use(http.get('*/api/v1/accounts', () => HttpResponse.json({ data: [{ ...ACCOUNTS[0], activeRun: null }] })));
    renderApp('/app', { user: CUSTOMER });
    expect(await within(card('Total ekuitas')).findByText('Belum ada run simulasi aktif.')).toBeInTheDocument();
    expect(within(card('Posisi saham')).getByText('Belum ada run simulasi aktif.')).toBeInTheDocument();
    expect(screen.getByText('Belum ada run aktif')).toBeInTheDocument();
    expect(screen.queryByText(/Memuat (ekuitas|posisi|order)/)).not.toBeInTheDocument();
    expect(scoped()).toEqual([]);
  });

  it('the accounts read fails: the cards show that failure (with its own retry), not an eternal loading state', async () => {
    server.use(http.get('*/api/v1/accounts', () => HttpResponse.json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'raw', details: [], requestId: 'r' } }, { status: 503 })));
    renderApp('/app', { user: CUSTOMER });
    expect(await within(card('Total ekuitas')).findByRole('button', { name: 'Coba lagi' })).toBeInTheDocument();
    expect(screen.queryByText(/Memuat ekuitas/)).not.toBeInTheDocument();
  });
});

describe('B4: a new session clears the workspace choice and the data of the old one', () => {
  it('after the session is replaced the old account and run are gone before anything of the new session is read', async () => {
    renderApp('/app', { user: CUSTOMER });
    await shown(card('Total ekuitas'), rupiah(cashOf(1, 2)));
    act(() => { ws().selectAccount(2); });
    await shown(card('Total ekuitas'), rupiah(cashOf(2, 5)));
    act(() => {
      useAuthStore.getState().clearSession();
      useAuthStore.getState().setSession(sessionOf({ ...CUSTOMER, userId: 9, username: 'pelanggan_baru', email: 'baru@example.test' }, { accessToken: issuedTokenForSwitch() }));
    });
    // the choice of account B belonged to the old session: the new one starts from its own accounts (and selects its first)
    await waitFor(() => expect(ws().accountId).toBe(1));
    await shown(card('Total ekuitas'), rupiah(cashOf(1, 2)));
    expect(screen.queryByText(rupiah(cashOf(2, 5)))).not.toBeInTheDocument();
  });
});
