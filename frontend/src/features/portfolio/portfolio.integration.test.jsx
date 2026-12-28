// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { resetScenario, setScenario } from '../../mocks/scenarios.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentLocation, renderApp } from '../../test/routerHelpers.jsx';

/**
 * The Portofolio through the real route, layout, hooks, service and the mock API (MSW) (Batch 12b): what each card shows from what the contract gives, and how each read's success, emptiness and
 * failure is told apart. The figures are those of the mock data (run 2 of the demo account). jsdom evidence, not a browser, and not the real backend.
 */
setupMockServer();

let requests;
const observe = ({ request }) => {
  const url = new URL(request.url);
  requests.push({ method: request.method, path: url.pathname.replace('/api/v1', '') });
};
const hits = (path) => requests.filter((r) => r.path === path);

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
});

const card = (name) => screen.getByRole('region', { name });
const ready = async () => { await screen.findByRole('region', { name: 'Total ekuitas' }); };
const value = (name, label) => within(card(name)).getByText(label).nextSibling;
const ERROR = (status = 503) => HttpResponse.json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'raw server text', details: [], requestId: 'r-9' }, status }, { status });

describe('success: every figure is the contract field it is mapped to (docs/batches/batch-12-portfolio.md)', () => {
  it('Total ekuitas: equity and profit/loss from the performance read, cash and buying power from the cash read; the return is the server\'s', async () => {
    renderApp('/app/portfolio', { user: CUSTOMER });
    await within(await screen.findByRole('region', { name: 'Total ekuitas' })).findByText('Rp10.494.128,00');
    expect(card('Total ekuitas')).toHaveTextContent('Kas + nilai saham + piutang jual − utang beli yang belum settle');
    expect(value('Total ekuitas', 'Kas settle')).toHaveTextContent('Rp4.992.500,00');
    expect(value('Total ekuitas', 'Daya beli')).toHaveTextContent('Rp3.427.155,50');
    expect(value('Total ekuitas', 'Bisa ditarik')).toHaveTextContent('Rp3.427.155,50');
    expect(value('Total ekuitas', 'Nilai pasar')).toHaveTextContent('Rp5.750.000,00');
    expect(value('Total ekuitas', 'Utang beli belum settle')).toHaveTextContent('Rp248.372,00');
    expect(value('Total ekuitas', 'Piutang jual belum settle')).toHaveTextContent('Rp0,00');
    expect(value('Total ekuitas', 'Belum terealisasi')).toHaveTextContent('naik +Rp494.128,00');
    expect(value('Total ekuitas', 'Sudah terealisasi')).toHaveTextContent('Rp0,00');
    expect(value('Total ekuitas', 'Imbal hasil run')).toHaveTextContent('+4,94%');
  });

  it('Posisi saham: the holdings of the run, in lots from the instruments read, valued by the performance read; "Bisa dijual" is the contract\'s sellable quantity', async () => {
    renderApp('/app/portfolio', { user: CUSTOMER });
    const table = await within(await screen.findByRole('region', { name: 'Posisi saham' })).findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('BNSA');
    expect(rows[0]).toHaveTextContent('PT Bank Nusa Sentosa Tbk (SIM)');
    expect(rows[0]).toHaveTextContent('10 lot'); // owned 1000, lot 100
    expect(rows[0]).toHaveTextContent('7 lot'); // sellable 700
    expect(rows[0]).toHaveTextContent('5.007,50');
    expect(rows[0]).toHaveTextContent('5.500,00');
    expect(rows[0]).toHaveTextContent('5.500.000,00');
    expect(rows[0]).toHaveTextContent('naik +492.500,00');
    expect(rows[1]).toHaveTextContent('BMDK');
    expect(rows[1]).toHaveTextContent('2 lot');
    expect(within(rows[1]).getAllByText('2 lot')).toHaveLength(2); // 200 shares owned, none settled yet, and all of them can be sold
    expect(card('Posisi saham')).toHaveTextContent(/Dihitung \d+ \w+ 2026/);
    expect(card('Posisi saham')).toHaveTextContent('dari harga terakhir yang tersedia');
    expect(card('Posisi saham')).toHaveTextContent('yang dimiliki dikurangi yang ditahan');
    expect(card('Posisi saham').textContent).not.toMatch(/penutupan|T\+2/);
  });

  it('Run simulasi: the run on screen, the NET contributions (labelled as that), and the run before it from the account detail', async () => {
    renderApp('/app/portfolio', { user: CUSTOMER });
    await within(await screen.findByRole('region', { name: 'Run simulasi' })).findByText('Rp10.000.000,00');
    expect(value('Run simulasi', 'Run aktif')).toHaveTextContent('Run 2, sejak 1 Des 2026');
    expect(within(card('Run simulasi')).queryByText('Modal awal')).not.toBeInTheDocument(); // no read gives the starting cash of a running run
    expect(within(card('Run simulasi')).getByText('Modal bersih run')).toBeInTheDocument();
    await waitFor(() => expect(value('Run simulasi', 'Run sebelumnya')).toHaveTextContent('Run 1, ditutup 1 Des 2026'));
  });

  it('Mutasi kas: the cash history of the run, newest first with the cash after each line; its buttons ask for the next page and keep the place', async () => {
    const line = (journalId, over = {}) => ({ journalId, type: 'TRANSFER', direction: 'OUT', amount: '1000.00', balanceAfter: '9000.00', effectiveAt: '2026-12-10T07:06:00Z', transfer: { transferId: 1, direction: 'WITHDRAW' }, fill: null, ...over });
    const asked = [];
    server.use(http.get('*/api/v1/accounts/1/cash/activity', ({ request }) => {
      const page = Number(new URL(request.url).searchParams.get('page'));
      asked.push(new URL(request.url).search);
      const data = page === 1 ? [6, 5, 4, 3, 2].map((id) => line(id, id === 6 ? { type: 'NEW_KIND', transfer: null } : {})) : [line(1, { type: 'SEED', direction: 'IN', transfer: null })];
      return HttpResponse.json({ paperRunId: 2, page, pageSize: 5, total: 6, data });
    }));
    const user = userEvent.setup();
    renderApp('/app/portfolio', { user: CUSTOMER });
    const ledger = await screen.findByRole('region', { name: 'Mutasi kas' });
    await waitFor(() => expect(within(ledger).getAllByRole('listitem')).toHaveLength(5));
    expect(within(ledger).getAllByRole('listitem')[0]).toHaveTextContent('Mutasi kas lain');
    expect(within(ledger).getAllByRole('listitem')[1]).toHaveTextContent('Tarik dana10 Des 2026, 14.06 WIB−Rp1.000,00Kas Rp9.000,00');
    await user.click(within(ledger).getByRole('button', { name: 'Lebih lama' }));
    expect(within(ledger).getByRole('heading', { name: 'Mutasi kas' })).toHaveFocus();
    expect(await within(ledger).findByText('Modal awal run')).toBeInTheDocument();
    expect(within(ledger).getByRole('button', { name: 'Lebih lama' })).toBeDisabled();
    expect(asked).toEqual(['?paperRunId=2&page=1&pageSize=5', '?paperRunId=2&page=2&pageSize=5']);
  });

  it('Komposisi aset comes from the performance read', async () => {
    renderApp('/app/portfolio', { user: CUSTOMER });
    await ready();
    expect(await within(card('Komposisi aset')).findByRole('img', { name: 'Komposisi aset: Kas 46,5%, Saham 53,5%' })).toBeInTheDocument();
  });

  it('the reads are exactly the five of the contract, each once, and all GET (no write; the instruments read is the lot size)', async () => {
    renderApp('/app/portfolio', { user: CUSTOMER });
    await within(await screen.findByRole('region', { name: 'Posisi saham' })).findByRole('table');
    await waitFor(() => expect(value('Run simulasi', 'Run sebelumnya')).toHaveTextContent('Run 1'));
    for (const path of ['/accounts/1/performance', '/accounts/1/cash', '/accounts/1/positions', '/accounts/1', '/instruments']) expect(hits(path).length, path).toBe(1);
    expect(requests.filter((r) => r.method !== 'GET' && !/^\/auth\//.test(r.path))).toEqual([]);
  });

  it('the actions of later batches stay disabled and explained; "Tambah dana virtual" and "Tarik dana" are router links to the funding route', async () => {
    const user = userEvent.setup();
    renderApp('/app/portfolio', { user: CUSTOMER });
    await within(await screen.findByRole('region', { name: 'Posisi saham' })).findByRole('table');
    expect(screen.getByRole('button', { name: 'Mulai run baru' })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Tarik dana' })).toHaveAttribute('href', '/app/funding?direction=WITHDRAW');
    await user.click(screen.getByRole('link', { name: 'Tambah dana virtual' }));
    expect(currentLocation()).toBe('/app/funding');
  });
});

describe('loading, empty and failure are told apart, per card', () => {
  it('loading: each card says it is loading and shows no figure and no zero', async () => {
    setScenario({ name: 'slow', delayMs: 400, domains: ['performance', 'cash', 'positions'] });
    renderApp('/app/portfolio', { user: CUSTOMER });
    await screen.findByRole('region', { name: 'Total ekuitas' });
    expect(within(card('Total ekuitas')).getByRole('status')).toHaveTextContent('Memuat total ekuitas…');
    expect(within(card('Posisi saham')).getByRole('status')).toHaveTextContent('Memuat posisi saham…');
    expect(card('Total ekuitas').textContent).not.toMatch(/Rp\d/);
    await within(card('Total ekuitas')).findByText('Rp10.494.128,00');
  });

  it('no holdings (an empty list) is "Belum ada saham di portofolio", while the totals are still shown', async () => {
    setScenario({ name: 'empty', domains: ['positions'] });
    renderApp('/app/portfolio', { user: CUSTOMER });
    expect(await within(await screen.findByRole('region', { name: 'Posisi saham' })).findByText('Belum ada saham di portofolio')).toBeInTheDocument();
    expect(within(card('Posisi saham')).queryByRole('table')).not.toBeInTheDocument();
    await within(card('Total ekuitas')).findByText('Rp10.494.128,00');
  });

  it('holdings that FAIL are not "no holdings": the card says it could not load them, with its own retry (one request), and a safe sentence', async () => {
    setScenario({ name: 'error', status: 503, domains: ['positions'] });
    const user = userEvent.setup();
    renderApp('/app/portfolio', { user: CUSTOMER });
    const holdings = await screen.findByRole('region', { name: 'Posisi saham' });
    const retry = await within(holdings).findByRole('button', { name: 'Coba lagi' });
    expect(within(holdings).queryByText('Belum ada saham di portofolio')).not.toBeInTheDocument();
    expect(holdings.textContent).not.toMatch(/raw server text|SERVICE_UNAVAILABLE|DATABASE_BUSY/);
    await within(card('Total ekuitas')).findByText('Rp10.494.128,00'); // the other cards are not taken down
    expect(within(card('Run simulasi')).getByText('Run 2, sejak 1 Des 2026')).toBeInTheDocument();
    const before = hits('/accounts/1/positions').length;
    resetScenario();
    await user.click(retry);
    await within(holdings).findByRole('table');
    expect(hits('/accounts/1/positions').length).toBe(before + 1);
    expect(hits('/accounts/1/performance').length).toBe(1); // the retry asked for that card only
  });

  it('the performance read fails: the total and the profit/loss are "Belum tersedia" (no sum of what is left), cash stays, the holdings keep their quantities and say their values could not be loaded', async () => {
    setScenario({ name: 'error', status: 503, domains: ['performance'] });
    renderApp('/app/portfolio', { user: CUSTOMER });
    await within(await screen.findByRole('region', { name: 'Total ekuitas' })).findByText('Ekuitas dan laba/rugi belum dapat dimuat');
    expect(value('Total ekuitas', 'Kas settle')).toHaveTextContent('Rp4.992.500,00');
    expect(value('Total ekuitas', 'Nilai pasar')).toHaveTextContent('Belum tersedia');
    expect(value('Total ekuitas', 'Belum terealisasi')).toHaveTextContent('Belum tersedia');
    expect(card('Total ekuitas').textContent).not.toMatch(/Rp10\.494\.128|Rp5\.750\.000/);
    const table = await within(card('Posisi saham')).findByRole('table');
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('10 lot');
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('Belum tersedia');
    expect(card('Posisi saham')).toHaveTextContent('Nilai pasar dan laba/rugi belum dapat dimuat');
    expect(within(card('Run simulasi')).getByText('Modal bersih run').nextSibling).toHaveTextContent('Belum tersedia');
  });

  it('the cash read fails: the cash figures are "Belum tersedia" and the rest is shown', async () => {
    setScenario({ name: 'error', status: 503, domains: ['cash'] });
    renderApp('/app/portfolio', { user: CUSTOMER });
    await within(await screen.findByRole('region', { name: 'Total ekuitas' })).findByText('Rincian kas belum dapat dimuat');
    expect(value('Total ekuitas', 'Daya beli')).toHaveTextContent('Belum tersedia');
    expect(value('Total ekuitas', 'Nilai pasar')).toHaveTextContent('Rp5.750.000,00');
    expect(card('Total ekuitas')).toHaveTextContent('Rp10.494.128,00');
  });

  it('both reads of the equity card fail: the card says so with ONE retry that asks again for both', async () => {
    setScenario({ name: 'error', status: 503, domains: ['performance', 'cash'] });
    const user = userEvent.setup();
    renderApp('/app/portfolio', { user: CUSTOMER });
    const equity = await screen.findByRole('region', { name: 'Total ekuitas' });
    const retry = await within(equity).findByRole('button', { name: 'Coba lagi' });
    expect(equity.textContent).not.toMatch(/Rp\d|raw server text/);
    resetScenario();
    await user.click(retry);
    await within(equity).findByText('Rp10.494.128,00');
    expect(hits('/accounts/1/performance').length).toBe(2);
    expect(hits('/accounts/1/cash').length).toBe(2);
  });

  it('a failed read of the runs leaves "Run sebelumnya" as "Belum tersedia" (not "Tidak ada") and nothing else changes', async () => {
    server.use(http.get('*/api/v1/accounts/1', () => ERROR()));
    renderApp('/app/portfolio', { user: CUSTOMER });
    await within(await screen.findByRole('region', { name: 'Run simulasi' })).findByText('Rp10.000.000,00');
    expect(value('Run simulasi', 'Run sebelumnya')).toHaveTextContent('Belum tersedia');
    expect(value('Run simulasi', 'Run aktif')).toHaveTextContent('Run 2, sejak 1 Des 2026');
  });
});

describe('what the contract allows to be null, or contradicts, is shown as it is', () => {
  const performance = (over) => ({
    accountId: 1, paperRunId: 2, currency: 'IDR', asOf: '2026-12-10T07:06:00Z', method: 'VAL-1.0', valuationComplete: true, valuationStale: false, missingPriceInstrumentIds: [],
    settledCash: '4992500.00', unsettledSellReceivables: '0.00', unsettledBuyPayables: '248372.00', marketValue: '5750000.00', totalEquity: '10494128.00', netContributions: '10000000.00',
    netProfitLoss: '494128.00', realizedProfitLoss: '0.00', unrealizedProfitLoss: '494128.00', carryingCost: '5255872.00', returnPercent: null,
    holdings: [{ instrumentId: 1, symbol: 'BNSA', totalQuantity: 1000, settledQuantity: 1000, price: '5500.00', priceAsOf: '2026-12-10T07:05:00Z', isStale: false, marketValue: '5500000.00', carryingCost: '5007500.00', unrealizedProfitLoss: '492500.00' }],
    ...over,
  });

  it('an incomplete valuation: the total, the market value and the profit/loss are null ("Belum tersedia"), with the sentence that says why; cash is still there', async () => {
    server.use(http.get('*/api/v1/accounts/1/performance', () => HttpResponse.json(performance({ valuationComplete: false, marketValue: null, totalEquity: null, netProfitLoss: null, unrealizedProfitLoss: null,
      holdings: [{ instrumentId: 1, symbol: 'BNSA', totalQuantity: 1000, price: null, priceAsOf: null, isStale: false, marketValue: null, unrealizedProfitLoss: null }] }))));
    renderApp('/app/portfolio', { user: CUSTOMER });
    await within(await screen.findByRole('region', { name: 'Total ekuitas' })).findByText('Nilai belum lengkap karena ada saham yang belum punya harga');
    expect(value('Total ekuitas', 'Nilai pasar')).toHaveTextContent('Belum tersedia');
    expect(value('Total ekuitas', 'Belum terealisasi')).toHaveTextContent('Belum tersedia');
    expect(card('Total ekuitas')).not.toHaveTextContent('Kas + nilai saham'); // the formula line only goes with a total
    expect(value('Total ekuitas', 'Kas settle')).toHaveTextContent('Rp4.992.500,00');
    const row = (await within(card('Posisi saham')).findByRole('table')).querySelectorAll('tbody tr')[0];
    expect(row).toHaveTextContent('Belum tersedia');
    expect(row.textContent).not.toMatch(/Rp0|\b0,00/);
  });

  it('an old price is said on the holding and in the equity card', async () => {
    server.use(http.get('*/api/v1/accounts/1/performance', () => HttpResponse.json(performance({ valuationStale: true, holdings: [{ ...performance().holdings[0], isStale: true }] }))));
    renderApp('/app/portfolio', { user: CUSTOMER });
    await within(await screen.findByRole('region', { name: 'Total ekuitas' })).findByText('Sebagian harga saham sudah lama. Nilai ekuitas bisa berbeda dengan kondisi saat ini.');
    expect(await within(card('Posisi saham')).findByText('Harga lama')).toBeInTheDocument();
  });

  it('numbers that contradict the contract\'s own formula are shown as given, with a warning and without the formula line', async () => {
    server.use(http.get('*/api/v1/accounts/1/performance', () => HttpResponse.json(performance({ totalEquity: '10494129.00' }))));
    renderApp('/app/portfolio', { user: CUSTOMER });
    await within(await screen.findByRole('region', { name: 'Total ekuitas' })).findByText(/tidak sesuai dengan rumus yang ditetapkan layanan/);
    expect(card('Total ekuitas')).toHaveTextContent('Rp10.494.129,00');
    expect(card('Total ekuitas')).not.toHaveTextContent('Kas + nilai saham');
  });

  it('fields the contract does not have are never shown', async () => {
    server.use(http.get('*/api/v1/accounts/1/performance', () => HttpResponse.json(performance({ secretNote: 'JANGAN TAMPIL' }))));
    renderApp('/app/portfolio', { user: CUSTOMER });
    await within(await screen.findByRole('region', { name: 'Total ekuitas' })).findByText('Rp10.494.128,00');
    expect(document.body.textContent).not.toMatch(/JANGAN TAMPIL/);
  });

  it('a malformed answer is a failure of that card (a safe sentence), never a half-read figure', async () => {
    server.use(http.get('*/api/v1/accounts/1/cash', () => HttpResponse.json({ accountId: 1, paperRunId: 2, settledCash: 5000, buyingPower: 'abc' })));
    renderApp('/app/portfolio', { user: CUSTOMER });
    await within(await screen.findByRole('region', { name: 'Total ekuitas' })).findByText('Rincian kas belum dapat dimuat');
    expect(value('Total ekuitas', 'Kas settle')).toHaveTextContent('Belum tersedia');
    expect(card('Total ekuitas').textContent).not.toMatch(/5\.000|abc/);
  });
});

describe('Batch 12c: holdings link to their Stock Detail, zero-share positions, and reads that disagree', () => {
  const NOW = '2026-12-10T07:06:00Z';
  const holdingOf = (over = {}) => ({ instrumentId: 1, symbol: 'BNSA', totalQuantity: 1000, settledQuantity: 1000, price: '5500.00', priceAsOf: '2026-12-10T07:05:00Z', isStale: false, marketValue: '5500000.00', carryingCost: '5007500.00', unrealizedProfitLoss: '492500.00', ...over });
  const performanceOf = (over = {}) => ({
    accountId: 1, paperRunId: 2, currency: 'IDR', asOf: NOW, method: 'VAL-1.0', valuationComplete: true, valuationStale: false, missingPriceInstrumentIds: [],
    settledCash: '4992500.00', unsettledSellReceivables: '0.00', unsettledBuyPayables: '0.00', marketValue: '5500000.00', totalEquity: '10492500.00', netContributions: '10000000.00',
    netProfitLoss: '492500.00', realizedProfitLoss: '0.00', unrealizedProfitLoss: '492500.00', carryingCost: '5007500.00', returnPercent: null, holdings: [holdingOf()], ...over,
  });
  const positionOf = (over = {}) => ({ positionId: 1, instrumentId: 1, symbol: 'BNSA', name: 'PT Bank Nusa Sentosa Tbk (SIM)', totalQuantity: 1000, settledQuantity: 1000, reservedForSell: 0, sellableQuantity: 1000, costBasis: '5007500.00', averageCost: '5007.50', realizedPnl: '0.00', asOf: NOW, ...over });
  const zeroPosition = positionOf({ positionId: 3, instrumentId: 3, symbol: 'TLNK', name: 'PT Telenusa Indonesia Tbk (SIM)', totalQuantity: 0, settledQuantity: 0, sellableQuantity: 0, costBasis: '0.00', averageCost: null, realizedPnl: '75000.00' });
  const cashOf = (over = {}) => ({ accountId: 1, paperRunId: 2, runStatus: 'ACTIVE', currency: 'IDR', settledCash: '4992500.00', reservedForBuyOrders: '0.00', unsettledBuyPayables: '0.00', unsettledSellReceivables: '0.00', pendingWithdrawals: '0.00', buyingPower: '4992500.00', withdrawableCash: '4992500.00', asOf: NOW, ...over });
  const install = ({ performance = performanceOf, positions = [positionOf()], cash = cashOf } = {}) => server.use(
    http.get('*/api/v1/accounts/1/performance', () => HttpResponse.json(typeof performance === 'function' ? performance() : performance)),
    http.get('*/api/v1/accounts/1/positions', () => HttpResponse.json({ accountId: 1, paperRunId: 2, data: typeof positions === 'function' ? positions() : positions })),
    http.get('*/api/v1/accounts/1/cash', () => HttpResponse.json(typeof cash === 'function' ? cash() : cash)),
  );

  it('"Jual" opens the order ticket of the holding with Jual chosen; nothing is written', async () => {
    const user = userEvent.setup();
    renderApp('/app/portfolio', { user: CUSTOMER });
    await user.click(await within(await screen.findByRole('region', { name: 'Posisi saham' })).findByRole('link', { name: 'Jual BNSA' }));
    const ticket = await screen.findByRole('region', { name: 'Order BNSA' });
    expect(within(ticket).getByRole('radio', { name: 'Jual' })).toBeChecked();
    expect(requests.filter((r) => r.method !== 'GET' && !/^\/auth\//.test(r.path))).toEqual([]);
  });

  it('the instrument opens its Stock Detail by id through the router (no page load), with the account and run unchanged and nothing written', async () => {
    const user = userEvent.setup();
    renderApp('/app/portfolio', { user: CUSTOMER });
    const link = await within(await screen.findByRole('region', { name: 'Posisi saham' })).findByRole('link', { name: 'BNSA, lihat detail saham' });
    expect(link).toHaveAttribute('href', '/app/market/1');
    await user.click(link);
    expect(currentLocation()).toBe('/app/market/1');
    expect(await screen.findByRole('heading', { level: 1, name: /BNSA/ })).toBeInTheDocument();
    expect(requests.filter((r) => r.method !== 'GET' && !/^\/auth\//.test(r.path))).toEqual([]);
    expect(requests.some((r) => /\/orders|\/runs|\/transfers/.test(r.path) && r.method !== 'GET')).toBe(false);
  });

  it('keyboard: Enter on the focused link opens the same page', async () => {
    const user = userEvent.setup();
    renderApp('/app/portfolio', { user: CUSTOMER });
    const link = await within(await screen.findByRole('region', { name: 'Posisi saham' })).findByRole('link', { name: 'BMDK, lihat detail saham' });
    link.focus();
    await user.keyboard('{Enter}');
    expect(currentLocation()).toBe('/app/market/2');
  });

  it('a position of zero shares is a row as given (flagged, no valuation, "Jual" disabled), the totals are unaffected, and the card does not call it a disagreement', async () => {
    install({ positions: [positionOf(), zeroPosition] });
    renderApp('/app/portfolio', { user: CUSTOMER });
    const holdings = await screen.findByRole('region', { name: 'Posisi saham' });
    const rows = (await within(holdings).findByRole('table')).querySelectorAll('tbody tr');
    expect(rows).toHaveLength(2);
    expect(rows[1]).toHaveTextContent('TLNK');
    expect(rows[1]).toHaveTextContent('Jumlah dimiliki 0');
    expect(rows[1]).toHaveTextContent('Belum tersedia');
    expect(rows[1].textContent).not.toMatch(/Rp|\+75|75\.000/); // the realized profit of a closed position is not read from the positions read for this card
    expect(within(rows[1]).getByRole('button', { name: 'Jual TLNK' })).toBeDisabled();
    expect(rows[0]).toHaveTextContent('5.500.000,00');
    expect(holdings).not.toHaveTextContent('waktu berbeda');
    expect(within(card('Total ekuitas')).getByText('Rp10.492.500,00')).toBeInTheDocument();
  });

  it('the shares of a holding differ between the positions read and the performance read: the valuation of THAT row is not shown, the card says so, and ONE reload asks both reads again and clears it', async () => {
    let performanceShares = 900;
    install({ performance: () => performanceOf({ holdings: [holdingOf({ totalQuantity: performanceShares })] }) });
    const user = userEvent.setup();
    renderApp('/app/portfolio', { user: CUSTOMER });
    const holdings = await screen.findByRole('region', { name: 'Posisi saham' });
    expect(await within(holdings).findByText(/dibaca pada waktu berbeda dan belum sama/)).toBeInTheDocument();
    const row = holdings.querySelector('tbody tr');
    expect(row).toHaveTextContent('10 lot'); // the quantity of the positions read
    expect(row.textContent).not.toMatch(/5\.500,00|5\.500\.000,00|492\.500,00/); // no valuation computed for another quantity
    const before = { positions: hits('/accounts/1/positions').length, performance: hits('/accounts/1/performance').length };
    performanceShares = 1000; // the data settled
    await user.click(within(holdings).getByRole('button', { name: 'Muat ulang' }));
    await waitFor(() => expect(within(holdings).queryByText(/dibaca pada waktu berbeda/)).not.toBeInTheDocument());
    expect(holdings.querySelector('tbody tr')).toHaveTextContent('5.500.000,00');
    expect(hits('/accounts/1/positions').length).toBe(before.positions + 1);
    expect(hits('/accounts/1/performance').length).toBe(before.performance + 1);
    expect(hits('/accounts/1/cash').length).toBeGreaterThanOrEqual(1);
  });

  it('the cash read and the performance read disagree about the settled cash: the equity card says they were read at different times and offers a reload; no figure is "fixed"', async () => {
    let cashAmount = '4992501.00';
    install({ cash: () => cashOf({ settledCash: cashAmount }) });
    const user = userEvent.setup();
    renderApp('/app/portfolio', { user: CUSTOMER });
    const equity = await screen.findByRole('region', { name: 'Total ekuitas' });
    expect(await within(equity).findByText('Angka kas dan ekuitas dibaca pada waktu berbeda dan belum sama')).toBeInTheDocument();
    expect(value('Total ekuitas', 'Kas settle')).toHaveTextContent('Rp4.992.501,00'); // as the cash read gave it
    expect(equity).toHaveTextContent('Rp10.492.500,00'); // as the performance read gave it
    cashAmount = '4992500.00';
    await user.click(within(equity).getByRole('button', { name: 'Muat ulang' }));
    await waitFor(() => expect(within(equity).queryByText(/dibaca pada waktu berbeda/)).not.toBeInTheDocument());
    expect(value('Total ekuitas', 'Kas settle')).toHaveTextContent('Rp4.992.500,00');
  });

  it('reads that agree show no note and no reload at all (no warning without a demonstrated inconsistency)', async () => {
    install();
    renderApp('/app/portfolio', { user: CUSTOMER });
    await within(await screen.findByRole('region', { name: 'Total ekuitas' })).findByText('Rp10.492.500,00');
    await within(card('Posisi saham')).findByRole('table');
    expect(document.body.textContent).not.toMatch(/waktu berbeda/);
    expect(screen.queryByRole('button', { name: 'Muat ulang' })).not.toBeInTheDocument();
  });

  it('the third identity of the contract (profit/loss = realized + unrealized) is checked: when it fails the numbers are shown as given with the warning and without the formula line', async () => {
    install({ performance: () => performanceOf({ realizedProfitLoss: '1.00' }) });
    renderApp('/app/portfolio', { user: CUSTOMER });
    await within(await screen.findByRole('region', { name: 'Total ekuitas' })).findByText(/tidak sesuai dengan rumus yang ditetapkan layanan/);
    expect(card('Total ekuitas')).not.toHaveTextContent('Kas + nilai saham');
    expect(value('Total ekuitas', 'Sudah terealisasi')).toHaveTextContent('Rp1,00');
  });

  it('an invalid instrument id in the positions answer refuses the whole answer: the card fails safely and NO link is made from it', async () => {
    install({ positions: [positionOf({ instrumentId: 0 })] });
    renderApp('/app/portfolio', { user: CUSTOMER });
    const holdings = await screen.findByRole('region', { name: 'Posisi saham' });
    await within(holdings).findByRole('button', { name: 'Coba lagi' });
    expect(within(holdings).queryByRole('link')).not.toBeInTheDocument();
    expect(holdings.textContent).not.toMatch(/BNSA|raw/);
  });
});

describe('Batch 12d: recovery from a partial failure, and the focus', () => {
  it('the performance read fails: the note that says so has ONE reload; after the service recovers it asks for the failed read (and its partner) again, the figures appear and the note and button go', async () => {
    setScenario({ name: 'error', status: 503, domains: ['performance'] });
    const user = userEvent.setup();
    renderApp('/app/portfolio', { user: CUSTOMER });
    const equity = await screen.findByRole('region', { name: 'Total ekuitas' });
    await within(equity).findByText('Ekuitas dan laba/rugi belum dapat dimuat');
    expect(equity.textContent).not.toMatch(/raw server text|SERVICE_UNAVAILABLE|DATABASE_BUSY/);
    expect(within(equity).getAllByRole('button', { name: 'Muat ulang' })).toHaveLength(1);
    const before = { performance: hits('/accounts/1/performance').length, cash: hits('/accounts/1/cash').length, positions: hits('/accounts/1/positions').length };
    resetScenario();
    await user.click(within(equity).getByRole('button', { name: 'Muat ulang' }));
    await within(equity).findByText('Rp10.494.128,00');
    expect(within(equity).queryByText('Ekuitas dan laba/rugi belum dapat dimuat')).not.toBeInTheDocument();
    expect(within(equity).queryByRole('button', { name: 'Muat ulang' })).not.toBeInTheDocument();
    expect(hits('/accounts/1/performance').length).toBe(before.performance + 1);
    expect(hits('/accounts/1/cash').length).toBe(before.cash + 1);
    expect(hits('/accounts/1/positions').length).toBe(before.positions); // the holdings read is not asked again by the equity card
  });

  it('the holdings say their values could not be loaded: that note has its own reload, and recovery brings the valuation back', async () => {
    setScenario({ name: 'error', status: 503, domains: ['performance'] });
    const user = userEvent.setup();
    renderApp('/app/portfolio', { user: CUSTOMER });
    const holdings = await screen.findByRole('region', { name: 'Posisi saham' });
    await within(holdings).findByText('Nilai pasar dan laba/rugi belum dapat dimuat');
    resetScenario();
    await user.click(within(holdings).getByRole('button', { name: 'Muat ulang' }));
    await waitFor(() => expect(within(holdings).queryByText('Nilai pasar dan laba/rugi belum dapat dimuat')).not.toBeInTheDocument());
    expect(holdings.querySelector('tbody tr')).toHaveTextContent('5.500.000,00');
  });

  it('the cash read fails: its note offers the reload, and recovery fills the cash figures', async () => {
    setScenario({ name: 'error', status: 503, domains: ['cash'] });
    const user = userEvent.setup();
    renderApp('/app/portfolio', { user: CUSTOMER });
    const equity = await screen.findByRole('region', { name: 'Total ekuitas' });
    await within(equity).findByText('Rincian kas belum dapat dimuat');
    resetScenario();
    await user.click(within(equity).getByRole('button', { name: 'Muat ulang' }));
    await waitFor(() => expect(value('Total ekuitas', 'Daya beli')).toHaveTextContent('Rp3.427.155,50'));
    expect(within(equity).queryByText('Rincian kas belum dapat dimuat')).not.toBeInTheDocument();
  });

  it('a reload clicked twice does not start a storm: each read is aborted and replaced, so the page ends with the right figures and a bounded number of requests', async () => {
    setScenario({ name: 'error', status: 503, domains: ['performance'] });
    const user = userEvent.setup();
    renderApp('/app/portfolio', { user: CUSTOMER });
    const equity = await screen.findByRole('region', { name: 'Total ekuitas' });
    const button = await within(equity).findByRole('button', { name: 'Muat ulang' });
    resetScenario();
    const before = hits('/accounts/1/performance').length;
    await user.dblClick(button);
    await within(equity).findByText('Rp10.494.128,00');
    expect(hits('/accounts/1/performance').length - before).toBeLessThanOrEqual(2);
  });

  it('nothing moves the focus by itself: after a reload clears its note, the focus is not thrown to another control (the pressed button went away, so it rests on the document)', async () => {
    setScenario({ name: 'error', status: 503, domains: ['performance'] });
    const user = userEvent.setup();
    renderApp('/app/portfolio', { user: CUSTOMER });
    const equity = await screen.findByRole('region', { name: 'Total ekuitas' });
    const button = await within(equity).findByRole('button', { name: 'Muat ulang' });
    resetScenario();
    await user.click(button);
    await within(equity).findByText('Rp10.494.128,00');
    expect(document.activeElement === document.body || document.body.contains(document.activeElement)).toBe(true);
    expect(document.activeElement.closest('nav, header')).toBeNull();
    expect(document.activeElement.tagName === 'A' || document.activeElement.tagName === 'BUTTON' ? document.activeElement.textContent : '').not.toMatch(/Tambah dana|Jual|Mulai run/);
  });
});
