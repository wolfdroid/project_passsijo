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
import { CUSTOMER, STAFF, SYSTEM_USER } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentBearer, currentLocation, renderApp } from '../../test/routerHelpers.jsx';

/**
 * Pasar with its data layer (Batch 10b), through the real route tree, guard, read hooks, authenticated read transport and the mock API (MSW).
 * jsdom evidence, not a browser, and the mock API is not the real backend (the business handlers do not check the Bearer token, so "Bearer attached" is
 * proved from the request header the client sent, not from a refusal).
 */
setupMockServer();

let requests;
const observe = ({ request }) => {
  const url = new URL(request.url);
  requests.push({ method: request.method, path: url.pathname.replace('/api/v1', ''), search: url.search, authorization: request.headers.get('Authorization') });
};
// The Pantauan strip of the layout (GET /watchlists, Batch 10d) is tested in pantauan.integration.test.jsx; it is not one of the page's own reads.
const dataRequests = () => requests.filter((request) => !/^\/(auth\/|me$|watchlists$|notifications$)/.test(request.path)); // Batch 17c: the bell's read of the notifications (layout mount, K9) is not one of the page's own reads
const seen = () => dataRequests().map((request) => `${request.method} ${request.path}${request.search}`);
const listRequests = () => dataRequests().filter((request) => request.path === '/instruments');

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

const ERROR = (status, code = 'SERVICE_UNAVAILABLE') => HttpResponse.json({ error: { code, message: 'raw server text', details: [], requestId: 'r-1' } }, { status });

/** A catalogue of `count` fictional instruments, served page by page like the contract says; the price of instrument n is n*100. */
function catalogue(count, { slowPage = null, delayMs = 300 } = {}) {
  const all = Array.from({ length: count }, (_, index) => ({
    instrumentId: index + 1, symbol: `TST-${index + 1}`, name: `Saham uji ${index + 1}`, status: 'ACTIVE', assetType: 'EQUITY', currency: 'IDR', venueCode: 'SIMX', lotSize: 100, settlementDays: 2,
  }));
  server.use(
    http.get('*/api/v1/instruments', async ({ request }) => {
      const url = new URL(request.url);
      const page = Number(url.searchParams.get('page') ?? '1');
      const pageSize = Number(url.searchParams.get('pageSize') ?? '20');
      if (page === slowPage) await delay(delayMs);
      return HttpResponse.json({ data: all.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total: all.length });
    }),
    http.get('*/api/v1/instruments/:id/quote', ({ params }) => HttpResponse.json({
      instrumentId: Number(params.id), symbol: `TST-${params.id}`, quoteId: 1, observedAt: '2026-12-10T07:05:00Z', lastPrice: `${Number(params.id) * 100}.00`, bidPrice: null, askPrice: null,
      tradingStatus: 'TRADING', sourceSequence: null, dataMode: 'SYNTHETIC', datasetName: 'x', synthetic: true, ageSeconds: 60, isStale: false, maxQuoteAgeSeconds: 300, asOf: '2026-12-10T07:06:00Z',
    })),
  );
  return all;
}

const list = () => screen.getByRole('region', { name: 'Daftar saham' });
const table = () => within(list()).findByRole('table');
const rowCount = async () => (await within(await table()).findAllByRole('row')).length - 1;
const sleep = (ms) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

describe('Pasar reads what the contract offers, through the authenticated read transport', () => {
  it('a signed-in customer sees the instruments, prices and indices the mock API answered, and none of the 10a presentation figures', async () => {
    renderApp('/app/market', { user: CUSTOMER });
    const rows = within(await table());
    for (const [symbol, price] of [['BNSA', '5.500,00'], ['BMDK', '1.250,00'], ['TLNK', '900,00'], ['PNGN', '3.120,00']]) {
      const row = await rows.findByRole('row', { name: new RegExp(symbol) });
      await within(row).findByText(price);
    }
    expect(within(list()).getByText('Menampilkan 1–4 dari 4 saham, halaman 1 dari 1')).toBeInTheDocument();
    expect(await screen.findByText('1.248,37')).toBeInTheDocument(); // SIMCOMP
    expect(document.body.textContent).not.toMatch(/SIMBANK|SIM30|DEMO-E|DEMO-G|dari 25 saham|12\.480/); // the prototype's rows and totals
    expect(await screen.findByText('Akun simulasi utama')).toBeInTheDocument();
  });

  it('requests exactly the contract endpoints: ONE page of the list, ONE quote per instrument of that page, the indices and the accounts; all GET, all with the Bearer token', async () => {
    renderApp('/app/market', { user: CUSTOMER });
    await within(await table()).findByText('3.120,00');
    await screen.findByText('1.248,37');
    expect(seen().sort()).toEqual([
      'GET /accounts',
      'GET /instruments/1/quote', 'GET /instruments/2/quote', 'GET /instruments/3/quote', 'GET /instruments/4/quote',
      'GET /instruments?page=1&pageSize=10',
      'GET /market/indices',
    ]);
    for (const request of dataRequests()) expect(request.authorization, request.path).toBe(currentBearer());
    expect(dataRequests().filter((request) => request.method !== 'GET')).toEqual([]); // no business mutation
    expect(dataRequests().filter((request) => /bars|orders|watchlists|positions|performance/.test(request.path))).toEqual([]); // history is 10c, watchlists 10d
  });

  it('the change, high, low and volume are not in the contract: they are dashes with "Belum tersedia", never a figure from the prototype; the star comes from the watchlist read', async () => {
    renderApp('/app/market', { user: CUSTOMER });
    const row = await within(await table()).findByRole('row', { name: /BNSA/ });
    await within(row).findByText('5.500,00');
    expect(within(row).getAllByText('Belum tersedia').length).toBeGreaterThanOrEqual(3);
    expect(within(row).getByText(/Perubahan belum tersedia/)).toBeInTheDocument();
    expect(row.textContent).not.toMatch(/5\.525|5\.300|2,80/);
    expect(await within(row).findByText('Ada di pantauan')).toBeInTheDocument(); // BNSA is on the mock Pantauan
  });

  it('each price says when it was observed (for a screen reader), and "Harga sintetis" is named in the card', async () => {
    renderApp('/app/market', { user: CUSTOMER });
    const row = await within(await table()).findByRole('row', { name: /BNSA/ });
    await within(row).findByText('5.500,00');
    expect(row.textContent).toMatch(/per .*WIB/);
    expect(list().textContent).toMatch(/Harga sintetis/);
  });

  it('the search box is disabled and filters nothing; no request ever carries a search or filter parameter (the contract has none)', async () => {
    renderApp('/app/market', { user: CUSTOMER });
    await within(await table()).findByText('3.120,00');
    const box = within(list()).getByRole('searchbox', { name: 'Cari saham' });
    expect(box).toBeDisabled();
    await userEvent.setup().type(box, 'BMDK').catch(() => {});
    expect(await rowCount()).toBe(4);
    expect(within(list()).getByText('Pencarian saham belum tersedia.')).toBeInTheDocument();
    for (const request of dataRequests()) expect(request.search, request.path).not.toMatch(/search|query|filter|name|symbol|[?&]q=/);
    expect(dataRequests().some((request) => /search/.test(request.path))).toBe(false);
  });
});

describe('server paging', () => {
  it('first page: ten rows, "Sebelumnya" disabled; "Berikutnya" asks the server for page 2 and the address records it', async () => {
    catalogue(25);
    renderApp('/app/market', { user: CUSTOMER });
    expect(await rowCount()).toBe(10);
    expect(within(list()).getByText('Menampilkan 1–10 dari 25 saham, halaman 1 dari 3')).toBeInTheDocument();
    expect(within(list()).getByRole('button', { name: 'Sebelumnya' })).toBeDisabled();
    await userEvent.setup().click(within(list()).getByRole('button', { name: 'Berikutnya' }));
    await waitFor(() => expect(within(list()).getByText('Menampilkan 11–20 dari 25 saham, halaman 2 dari 3')).toBeInTheDocument());
    expect(currentLocation()).toBe('/app/market?page=2');
    expect(listRequests().map((request) => request.search)).toEqual(['?page=1&pageSize=10', '?page=2&pageSize=10']);
    const rows = within(await table());
    expect(rows.getByRole('row', { name: /TST-11(?!\d)/ })).toBeInTheDocument();
    expect(rows.queryByRole('row', { name: /TST-1(?!\d)/ })).not.toBeInTheDocument();
    await within(rows.getByRole('row', { name: /TST-11(?!\d)/ })).findByText('1.100,00');
  });

  it('last page has the remainder and "Berikutnya" is disabled; "Sebelumnya" goes back one page', async () => {
    catalogue(25);
    renderApp('/app/market?page=3', { user: CUSTOMER });
    expect(await rowCount()).toBe(5);
    expect(within(list()).getByText('Menampilkan 21–25 dari 25 saham, halaman 3 dari 3')).toBeInTheDocument();
    expect(within(list()).getByRole('button', { name: 'Berikutnya' })).toBeDisabled();
    await userEvent.setup().click(within(list()).getByRole('button', { name: 'Sebelumnya' }));
    await waitFor(() => expect(within(list()).getByText(/halaman 2 dari 3/)).toBeInTheDocument());
    expect(currentLocation()).toBe('/app/market?page=2');
    expect(await rowCount()).toBe(10);
  });

  it('the page count is the server total divided by the page size (not a number from the prototype); 10 instruments are one page, 11 are two', async () => {
    catalogue(10);
    const { unmount } = renderApp('/app/market', { user: CUSTOMER });
    expect(await rowCount()).toBe(10);
    expect(within(list()).getByText(/halaman 1 dari 1/)).toBeInTheDocument();
    expect(within(list()).getByRole('button', { name: 'Berikutnya' })).toBeDisabled();
    unmount();
    catalogue(11);
    renderApp('/app/market', { user: CUSTOMER });
    await rowCount();
    await waitFor(() => expect(within(list()).getByText(/halaman 1 dari 2/)).toBeInTheDocument());
  });

  it('the prices are read for the rows of THIS page only (ten, then the ten of the next page)', async () => {
    catalogue(25);
    renderApp('/app/market', { user: CUSTOMER });
    await within(await table()).findByText('1.000,00');
    await userEvent.setup().click(within(list()).getByRole('button', { name: 'Berikutnya' }));
    await within(await table()).findByText('2.000,00');
    const quoteIds = dataRequests().filter((request) => /quote$/.test(request.path)).map((request) => Number(request.path.split('/')[2])).sort((a, b) => a - b);
    expect(quoteIds).toEqual(Array.from({ length: 20 }, (_, index) => index + 1));
  });

  it('an invalid page in the address is page 1: no request carries it', async () => {
    catalogue(25);
    for (const bad of ['abc', '0', '-2', '1.5', '01', '1e3', '']) {
      requests = [];
      const { unmount } = renderApp(`/app/market?page=${bad}`, { user: CUSTOMER });
      await rowCount();
      expect(listRequests().map((request) => request.search), bad).toEqual(['?page=1&pageSize=10']);
      unmount();
    }
  });

  it('a page beyond the last says so and offers the first page; it is not an empty catalogue', async () => {
    catalogue(25);
    renderApp('/app/market?page=99', { user: CUSTOMER });
    expect(await within(list()).findByText('Halaman ini tidak berisi saham.')).toBeInTheDocument();
    expect(within(list()).getByText('Daftar hanya sampai halaman 3.')).toBeInTheDocument();
    expect(within(list()).queryByText('Belum ada saham yang dapat ditampilkan.')).not.toBeInTheDocument();
    expect(dataRequests().filter((request) => /quote$/.test(request.path))).toEqual([]); // nothing to price
    await userEvent.setup().click(within(list()).getByRole('button', { name: 'Ke halaman pertama' }));
    expect(await rowCount()).toBe(10);
    expect(currentLocation()).toBe('/app/market');
  });

  it('while a page loads, the old rows and old numbers are gone (not shown as the new page) and the paging buttons wait', async () => {
    catalogue(25, { slowPage: 2 });
    renderApp('/app/market', { user: CUSTOMER });
    await within(await table()).findByText('1.000,00');
    await userEvent.setup().click(within(list()).getByRole('button', { name: 'Berikutnya' }));
    expect(await within(list()).findByText('Memuat daftar saham…')).toBeInTheDocument();
    expect(within(list()).queryByRole('table')).not.toBeInTheDocument();
    expect(within(list()).getByText('Memuat halaman 2…')).toBeInTheDocument();
    for (const name of ['Sebelumnya', 'Berikutnya']) expect(within(list()).getByRole('button', { name })).toBeDisabled();
    await within(await table()).findByText('1.100,00');
  });

  it('a late answer of an old page never replaces the page you moved to: go to page 2 (slow), leave to Pasar (page 1), and page 2 arrives late', async () => {
    catalogue(25, { slowPage: 2, delayMs: 400 });
    renderApp('/app/market?page=2', { user: CUSTOMER });
    await waitFor(() => expect(listRequests()).toHaveLength(1));
    await userEvent.setup().click(within(screen.getByRole('navigation', { name: 'Navigasi utama' })).getByRole('link', { name: 'Pasar' }));
    expect(currentLocation()).toBe('/app/market');
    await within(await table()).findByRole('row', { name: /TST-1(?!\d)/ });
    await sleep(500); // the answer of page 2 arrives now
    expect(within(list()).getByText(/Menampilkan 1–10 dari 25 saham, halaman 1 dari 3/)).toBeInTheDocument();
    expect(within(list()).queryByRole('row', { name: /TST-11(?!\d)/ })).not.toBeInTheDocument();
    expect(await rowCount()).toBe(10);
  });

  it('after a page change the focus is kept on the list heading (the pressed button is replaced by the loading state)', async () => {
    catalogue(25);
    renderApp('/app/market', { user: CUSTOMER });
    await rowCount();
    await userEvent.setup().click(within(list()).getByRole('button', { name: 'Berikutnya' }));
    expect(within(list()).getByRole('heading', { level: 2, name: 'Daftar saham' })).toHaveFocus();
  });
});

describe('states of the list', () => {
  it('an empty catalogue is said as such (not as a page beyond the last), and no price is asked for', async () => {
    setScenario({ name: 'empty', domains: ['instruments'] });
    renderApp('/app/market', { user: CUSTOMER });
    expect(await within(list()).findByText('Belum ada saham yang dapat ditampilkan.')).toBeInTheDocument();
    expect(within(list()).queryByRole('table')).not.toBeInTheDocument();
    expect(dataRequests().filter((request) => /quote$/.test(request.path))).toEqual([]);
    expect(within(list()).queryByText('Halaman ini tidak berisi saham.')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Pasar' })).toBeInTheDocument();
  });

  it('a failed list shows a safe sentence, never the server text, and one retry; the indices are not affected; the retry fills the table', async () => {
    setScenario({ name: 'error', status: 503, domains: ['instruments'] });
    renderApp('/app/market', { user: CUSTOMER });
    expect(await within(list()).findByText('Daftar saham tidak dapat dimuat')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/raw server text|DATABASE_BUSY|The service is busy/);
    expect(await screen.findByText('1.248,37')).toBeInTheDocument();
    resetScenario();
    await userEvent.setup().click(within(list()).getByRole('button', { name: 'Coba lagi' }));
    expect(await rowCount()).toBe(4);
    expect(listRequests()).toHaveLength(2);
  });

  it('an unreadable list answer is "cannot be read", with no table', async () => {
    server.use(http.get('*/api/v1/instruments', () => HttpResponse.json({ data: [{ instrumentId: 'x' }], page: 1, pageSize: 10, total: 1 })));
    renderApp('/app/market', { user: CUSTOMER });
    expect(await within(list()).findByText('Daftar saham tidak dapat dimuat')).toBeInTheDocument();
    expect(within(list()).getByText(/tidak dapat dibaca/)).toBeInTheDocument();
    expect(within(list()).queryByRole('table')).not.toBeInTheDocument();
  });

  it('the indices fail on their own: their own retry, and the list is not affected', async () => {
    let fail = true;
    server.use(http.get('*/api/v1/market/indices', () => (fail ? ERROR(500, 'INTERNAL_ERROR') : undefined)));
    renderApp('/app/market', { user: CUSTOMER });
    const panel = await screen.findByRole('region', { name: 'Indeks pasar simulasi' });
    expect(await within(panel).findByText('Indeks tidak dapat dimuat')).toBeInTheDocument();
    expect(await rowCount()).toBe(4);
    fail = false;
    await userEvent.setup().click(within(panel).getByRole('button', { name: 'Coba lagi' }));
    expect(await screen.findByText('1.248,37')).toBeInTheDocument();
  });

  it('no indices from the server is said in words', async () => {
    setScenario({ name: 'empty', domains: ['market'] });
    renderApp('/app/market', { user: CUSTOMER });
    expect(await screen.findByText('Belum ada indeks untuk ditampilkan.')).toBeInTheDocument();
    expect(await rowCount()).toBe(4);
  });
});

describe('prices of the rows', () => {
  it('a price that fails leaves that row a dash and the rest as it is; one retry asks again, and the price appears under the RIGHT instrument', async () => {
    let failing = true;
    server.use(http.get('*/api/v1/instruments/2/quote', () => (failing ? ERROR(500, 'INTERNAL_ERROR') : undefined)));
    renderApp('/app/market', { user: CUSTOMER });
    const rows = within(await table());
    await within(await rows.findByRole('row', { name: /BNSA/ })).findByText('5.500,00');
    await within(rows.getByRole('row', { name: /TLNK/ })).findByText('900,00');
    expect(await within(list()).findByText('Harga 1 saham di halaman ini belum dapat dimuat.')).toBeInTheDocument();
    const broken = rows.getByRole('row', { name: /BMDK/ });
    expect(within(broken).queryByText('1.250,00')).not.toBeInTheDocument();
    expect(within(broken).getAllByText('Belum tersedia').length).toBeGreaterThan(0);
    failing = false;
    await userEvent.setup().click(within(list()).getByRole('button', { name: 'Coba lagi' }));
    await within(await within(await table()).findByRole('row', { name: /BMDK/ })).findByText('1.250,00');
    expect(screen.queryByText(/belum dapat dimuat\./)).not.toBeInTheDocument();
  });

  it('QUOTE_NOT_FOUND for a row is a missing price, not a zero', async () => {
    server.use(http.get('*/api/v1/instruments/3/quote', () => ERROR(404, 'QUOTE_NOT_FOUND')));
    renderApp('/app/market', { user: CUSTOMER });
    const row = await within(await table()).findByRole('row', { name: /TLNK/ });
    await within(await within(await table()).findByRole('row', { name: /BNSA/ })).findByText('5.500,00');
    expect(row.textContent).not.toMatch(/900|0,00/);
    expect(within(row).getAllByText('Belum tersedia').length).toBeGreaterThan(0);
    expect(screen.queryByText(/belum dapat dimuat\./)).not.toBeInTheDocument(); // not a failure: asking again would not help
    expect(within(list()).queryByRole('button', { name: 'Coba lagi' })).not.toBeInTheDocument();
  });

  it('a null or malformed price is refused for that row (never shown as zero)', async () => {
    server.use(http.get('*/api/v1/instruments/4/quote', () => HttpResponse.json({ instrumentId: 4, symbol: 'PNGN', observedAt: '2026-12-10T07:05:00Z', lastPrice: null, tradingStatus: 'TRADING', isStale: false })));
    renderApp('/app/market', { user: CUSTOMER });
    await within(await within(await table()).findByRole('row', { name: /BNSA/ })).findByText('5.500,00');
    const row = within(await table()).getByRole('row', { name: /PNGN/ });
    expect(row.textContent).not.toMatch(/\b0,00|3\.120/);
    expect(await within(list()).findByText('Harga 1 saham di halaman ini belum dapat dimuat.')).toBeInTheDocument();
  });

  it('a quote that answers for ANOTHER instrument is refused: its price never appears under this name', async () => {
    server.use(http.get('*/api/v1/instruments/1/quote', () => HttpResponse.json({ instrumentId: 2, symbol: 'BMDK', observedAt: '2026-12-10T07:05:00Z', lastPrice: '1250.00', tradingStatus: 'TRADING', isStale: false, ageSeconds: 1, maxQuoteAgeSeconds: 300 })));
    renderApp('/app/market', { user: CUSTOMER });
    await within(await within(await table()).findByRole('row', { name: /TLNK/ })).findByText('900,00');
    const rowA = within(await table()).getByRole('row', { name: /BNSA/ });
    expect(within(rowA).queryByText('1.250,00')).not.toBeInTheDocument();
    expect(within(within(await table()).getByRole('row', { name: /BMDK/ })).getByText('1.250,00')).toBeInTheDocument();
  });

  it('a stale quote is marked "Data lama"; a suspended instrument says so in words', async () => {
    server.use(
      http.get('*/api/v1/instruments/1/quote', () => HttpResponse.json({ instrumentId: 1, symbol: 'BNSA', observedAt: '2026-12-10T07:05:00Z', lastPrice: '5500.00', tradingStatus: 'TRADING', isStale: true, ageSeconds: 900, maxQuoteAgeSeconds: 300 })),
      http.get('*/api/v1/instruments', () => HttpResponse.json({
        data: [{ instrumentId: 1, symbol: 'BNSA', name: 'A', status: 'ACTIVE', lotSize: 100, settlementDays: 2 }, { instrumentId: 2, symbol: 'BMDK', name: 'B', status: 'SUSPENDED', lotSize: 100, settlementDays: 2 }],
        page: 1, pageSize: 10, total: 2,
      })),
    );
    renderApp('/app/market', { user: CUSTOMER });
    const rows = within(await table());
    expect(await within(await rows.findByRole('row', { name: /BNSA/ })).findByText('Data lama')).toBeInTheDocument();
    expect(within(rows.getByRole('row', { name: /BMDK/ })).getByText('Dihentikan sementara')).toBeInTheDocument();
  });
});

describe('session safety and access', () => {
  it('the session ending while the list is on the wire: the market goes with the layout and the late answer is never shown', async () => {
    catalogue(25, { slowPage: 1, delayMs: 300 });
    renderApp('/app/market', { user: CUSTOMER });
    await waitFor(() => expect(listRequests()).toHaveLength(1));
    act(() => useAuthStore.getState().clearSession());
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    await sleep(450);
    expect(document.body.textContent).not.toMatch(/TST-|BNSA|BMDK|TLNK|PNGN|Saham uji/);
    expect(dataRequests().filter((request) => /quote$/.test(request.path))).toEqual([]); // the late list did not start price reads for a signed-out visitor
  });

  it('an anonymous visitor, a staff member and SYSTEM never reach the market: no instrument is asked for', async () => {
    const anonymous = renderApp('/app/market', { status: 'anonymous' });
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    expect(dataRequests()).toEqual([]);
    anonymous.unmount();
    for (const user of [STAFF, SYSTEM_USER]) {
      resetAuthStoreForTests();
      const { unmount } = renderApp('/app/market', { user });
      expect(await screen.findByRole('heading', { name: 'Anda tidak memiliki akses' })).toBeInTheDocument();
      unmount();
    }
    expect(dataRequests().filter((request) => /instruments|market|accounts/.test(request.path))).toEqual([]);
    expect(document.body.textContent).not.toMatch(/BNSA|BMDK|TLNK|PNGN/);
  });

  it('the token is not written anywhere and not shown; nothing is stored', async () => {
    renderApp('/app/market', { user: CUSTOMER });
    await rowCount();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.body.textContent).not.toMatch(/test-only-token|Bearer|refresh token|cookie/i);
  });

  it('opening a row goes to that instrument\'s own address, built from the id the server gave', async () => {
    catalogue(25);
    renderApp('/app/market', { user: CUSTOMER });
    const link = within(await within(await table()).findByRole('row', { name: /TST-7(?!\d)/ })).getByRole('link');
    expect(link).toHaveAttribute('href', '/app/market/7');
  });
});
