// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { MemoryRouter, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app/providers.jsx';
import { AppRoutes } from '../../app/routes.jsx';
import * as mockAuth from '../../mocks/auth/index.js';
import { resetScenario, setScenario } from '../../mocks/scenarios.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests, useWorkspaceStore } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER, STAFF, SYSTEM_USER, sessionOf } from '../../test/authFixtures.js';
import { LocationProbe } from '../../test/LocationProbe.jsx';
import { setupMockServer } from '../../test/mockServer.js';
import { currentBearer, currentLocation, renderApp } from '../../test/routerHelpers.jsx';

/**
 * The order list with its data layer (Batch 11b), through the real route tree, guard, read hooks, authenticated read transport and the mock API (MSW). jsdom evidence, not a browser, and the
 * mock API is not the real backend (its business handlers do not check the Bearer token, so "Bearer attached" is proved from the header the client sent, not from a refusal).
 */
setupMockServer();

let requests;
const observe = ({ request }) => {
  const url = new URL(request.url);
  requests.push({ method: request.method, path: url.pathname.replace('/api/v1', ''), search: url.search, authorization: request.headers.get('Authorization') });
};
// The Pantauan strip of the layout (GET /watchlists) is tested in pantauan.integration.test.jsx; it is not one of the page's own reads.
const dataRequests = () => requests.filter((request) => !/^\/(auth\/|me$|watchlists$|notifications$)/.test(request.path)); // Batch 17c: the bell's read of the notifications (layout mount, K9) is not one of the page's own reads
const orderRequests = () => dataRequests().filter((request) => request.path === '/orders');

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

const ERROR = (status = 503, code = 'SERVICE_UNAVAILABLE') => HttpResponse.json({ error: { code, message: 'raw server text', details: [], requestId: 'r-1' } }, { status });
const sleep = (ms) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const list = () => screen.getByRole('region', { name: 'Daftar order' });
const table = () => within(list()).findByRole('table');
const rowsOf = async () => (await within(await table()).findAllByRole('row')).slice(1);
const numbers = async () => (await rowsOf()).map((row) => within(row).getByRole('rowheader').textContent);
const SEARCH = (extra = '') => `?accountId=1&paperRunId=2${extra}&page=1&pageSize=10`;

/** One order the way the contract writes it. */
const json = (id, over = {}) => ({
  orderId: id, accountId: 1, paperRunId: 2, instrumentId: 1, symbol: 'BNSA', side: 'BUY', orderType: 'LIMIT', quantity: 100, limitPrice: '5000.00', timeInForce: 'DAY', status: 'WORKING', version: 2,
  sessionDate: '2026-12-10', expiresAt: '2026-12-10T09:00:00Z', submittedAt: '2026-12-10T03:00:00Z', queuedAt: null, cancelRequestedAt: null, terminalReasonCode: null, filledQuantity: 0, ...over,
});
/** A run with `count` orders, served page by page (newest first) and filtered by status like the contract says. */
function catalogue(count, { make = (id) => json(id), slowPages = {} } = {}) {
  const all = Array.from({ length: count }, (_, index) => make(count - index)); // newest (highest id) first
  server.use(http.get('*/api/v1/orders', async ({ request }) => {
    const url = new URL(request.url);
    const page = Number(url.searchParams.get('page') ?? '1');
    const pageSize = Number(url.searchParams.get('pageSize') ?? '20');
    const status = url.searchParams.get('status');
    if (slowPages[page]) await delay(slowPages[page]);
    const visible = status === null ? all : all.filter((item) => item.status === status);
    return HttpResponse.json({ data: visible.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total: visible.length, paperRunId: 2 });
  }));
  return all;
}

/** The real route tree inside a router that can also go back and forward (the browser's own buttons), to prove the address is the filter. */
function renderWithHistory(path, user = CUSTOMER) {
  resetAuthStoreForTests();
  useAuthStore.getState().setSession(sessionOf(user));
  function Buttons() {
    const navigate = useNavigate();
    return (
      <>
        <button type="button" onClick={() => navigate(-1)}>history-back</button>
        <button type="button" onClick={() => navigate(1)}>history-forward</button>
      </>
    );
  }
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppProviders><AppRoutes /></AppProviders>
      <LocationProbe />
      <Buttons />
    </MemoryRouter>,
  );
}

describe('the order list reads what the contract offers, through the authenticated read transport', () => {
  it('a signed-in customer sees the orders of the active run that the mock API answered, newest first, and none of the 11a presentation figures', async () => {
    renderApp('/app/orders', { user: CUSTOMER });
    const rows = await rowsOf();
    expect(rows).toHaveLength(9);
    expect(await numbers()).toEqual(['0011', '0010', '0009', '0008', '0007', '0006', '0005', '0004', '0003']);
    expect(within(rows[0]).getByText('Beli BNSA')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Hasil belum pasti')).toBeInTheDocument(); // UNKNOWN: neither a success nor a failure
    expect(within(rows[8]).getByText('Terisi')).toBeInTheDocument();
    expect(list().textContent).not.toMatch(/1042|1031|1019|Tidak ada TLNK yang bisa dijual|Harga tidak tercapai/);
    expect(await within(list()).findByText('Menampilkan 1–9 dari 9 order di run 2, halaman 1 dari 1')).toBeInTheDocument();
    expect(await screen.findByText('Akun simulasi utama')).toBeInTheDocument();
  });

  it('requests exactly the contract endpoints: ONE page of the account\'s run, the lot sizes, the accounts; all GET, all with the Bearer token; no history, no fills, no write', async () => {
    renderApp('/app/orders', { user: CUSTOMER });
    await rowsOf();
    await screen.findByText('Akun simulasi utama');
    expect(dataRequests().map((request) => `${request.method} ${request.path}${request.search}`).sort()).toEqual([
      'GET /accounts',
      'GET /instruments?page=1&pageSize=100',
      `GET /orders${SEARCH()}`,
    ]);
    for (const request of dataRequests()) expect(request.authorization, request.path).toBe(currentBearer());
    expect(requests.filter((request) => request.method !== 'GET' && !/^\/auth\//.test(request.path))).toEqual([]);
  });

  it('quantities are in lots when the instrument\'s lot size is known; the price and the filled part are exact', async () => {
    renderApp('/app/orders', { user: CUSTOMER });
    const rows = await rowsOf();
    const partly = rows.find((row) => row.textContent.includes('0007'));
    expect(within(partly).getByText('5 lot')).toBeInTheDocument();
    expect(within(partly).getByText('1.250,00')).toBeInTheDocument();
    expect(within(partly).getByText('2 dari 5 lot')).toBeInTheDocument();
    expect(within(partly).getByText('Terisi sebagian')).toBeInTheDocument();
  });

  it('a lot size that can not be read is not an error: the quantities are in shares, never a guessed lot', async () => {
    server.use(http.get('*/api/v1/instruments', () => ERROR(500, 'INTERNAL_ERROR')));
    renderApp('/app/orders', { user: CUSTOMER });
    const rows = await rowsOf();
    const partly = rows.find((row) => row.textContent.includes('0007'));
    expect(within(partly).getByText('500 lembar')).toBeInTheDocument();
    expect(within(partly).getByText('200 dari 500 lembar')).toBeInTheDocument();
    expect(screen.queryByText('Daftar order tidak dapat dimuat')).not.toBeInTheDocument();
  });

  it('a row opens its detail at the id the server gave, and the time shown is when it was sent, else when it was queued', async () => {
    renderApp('/app/orders', { user: CUSTOMER });
    const rows = await rowsOf();
    expect(within(rows[0]).getByRole('link')).toHaveAttribute('href', '/app/orders/11');
    const queued = rows.find((row) => row.textContent.includes('0010'));
    expect(within(queued).getByText('Dalam antrean')).toBeInTheDocument();
    expect(queued.textContent).toMatch(/10 Des 2026/); // queuedAt 14.00 WIB: it was never "sent"
    expect(queued.textContent).not.toMatch(/Belum tersedia/);
  });

  it('shows no reason text for a finished order (the reason is a code with no documented wording), and never the code itself', async () => {
    renderApp('/app/orders', { user: CUSTOMER });
    await rowsOf();
    expect(list().textContent).not.toMatch(/DAY_EXPIRED|REJECTED_BY_VENUE|USER_CANCELED|Kedaluwarsa karena|tidak tercapai/);
  });

  it('keeps nothing: no storage, no token in the page; and the page does not poll', async () => {
    renderApp('/app/orders', { user: CUSTOMER });
    await rowsOf();
    await screen.findByText('Akun simulasi utama');
    const before = dataRequests().length;
    await sleep(600);
    expect(dataRequests()).toHaveLength(before);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.body.textContent).not.toMatch(/test-only-token|Bearer|refresh token|cookie/i);
  });
});

describe('the filters are in the address', () => {
  it('a status in the address is sent to the server as the contract\'s `status`, shown as chosen, and only those orders are listed; a reload (a new render of the same address) gives the same list', async () => {
    catalogue(8, { make: (id) => json(id, { status: id % 2 === 0 ? 'FILLED' : 'WORKING', filledQuantity: id % 2 === 0 ? 100 : 0 }) });
    const first = renderApp('/app/orders?status=FILLED', { user: CUSTOMER });
    expect(await numbers()).toEqual(['0008', '0006', '0004', '0002']);
    expect(within(list()).getByRole('combobox', { name: 'Status' })).toHaveValue('FILLED');
    expect(orderRequests().map((request) => request.search)).toEqual([SEARCH('&status=FILLED')]);
    first.unmount();
    requests = [];
    renderApp('/app/orders?status=FILLED', { user: CUSTOMER }); // "refresh"
    expect(await numbers()).toEqual(['0008', '0006', '0004', '0002']);
    expect(within(list()).getByRole('combobox', { name: 'Status' })).toHaveValue('FILLED');
  });

  it('choosing a status writes it to the address, asks the server again with it, and starts at page 1; "Semua status" clears it', async () => {
    catalogue(25, { make: (id) => json(id, { status: id % 5 === 0 ? 'EXPIRED' : 'WORKING' }) });
    const user = userEvent.setup();
    renderApp('/app/orders?page=2', { user: CUSTOMER });
    await rowsOf();
    expect(currentLocation()).toBe('/app/orders?page=2');
    await user.selectOptions(within(list()).getByRole('combobox', { name: 'Status' }), 'EXPIRED');
    expect(currentLocation()).toBe('/app/orders?status=EXPIRED'); // not page 2: the old page means nothing for a new filter
    expect(await numbers()).toEqual(['0025', '0020', '0015', '0010', '0005']);
    expect(orderRequests().at(-1).search).toBe(SEARCH('&status=EXPIRED'));
    await user.selectOptions(within(list()).getByRole('combobox', { name: 'Status' }), '');
    expect(currentLocation()).toBe('/app/orders');
    expect((await rowsOf()).length).toBe(10);
    expect(orderRequests().at(-1).search).toBe(SEARCH());
  });

  it('"Semua" in the views clears the filter too, and is only the current view when there is no filter', async () => {
    catalogue(3, { make: (id) => json(id, { status: 'FILLED', filledQuantity: 100 }) });
    const user = userEvent.setup();
    renderApp('/app/orders?status=FILLED', { user: CUSTOMER });
    await rowsOf();
    const views = within(list()).getByRole('group', { name: 'Tampilan daftar' });
    expect(within(views).getByRole('button', { name: 'Semua' })).not.toHaveAttribute('aria-current');
    await user.click(within(views).getByRole('button', { name: 'Semua' }));
    expect(currentLocation()).toBe('/app/orders');
    expect(within(within(list()).getByRole('group', { name: 'Tampilan daftar' })).getByRole('button', { name: 'Semua' })).toHaveAttribute('aria-current', 'true');
    expect(within(views).getByRole('button', { name: 'Semua' })).toHaveFocus(); // the same button: a keyboard user keeps the place
  });

  it('the browser\'s Back and Forward move between the filters: each address is its own list', async () => {
    catalogue(8, { make: (id) => json(id, { status: id % 2 === 0 ? 'FILLED' : 'WORKING', filledQuantity: id % 2 === 0 ? 100 : 0 }) });
    const user = userEvent.setup();
    renderWithHistory('/app/orders');
    expect((await rowsOf()).length).toBe(8);
    await user.selectOptions(within(list()).getByRole('combobox', { name: 'Status' }), 'FILLED');
    expect(await numbers()).toEqual(['0008', '0006', '0004', '0002']);
    await user.click(screen.getByRole('button', { name: 'history-back' }));
    expect(currentLocation()).toBe('/app/orders');
    await waitFor(async () => expect((await rowsOf()).length).toBe(8));
    expect(within(list()).getByRole('combobox', { name: 'Status' })).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'history-forward' }));
    expect(currentLocation()).toBe('/app/orders?status=FILLED');
    expect(await numbers()).toEqual(['0008', '0006', '0004', '0002']);
    expect(within(list()).getByRole('combobox', { name: 'Status' })).toHaveValue('FILLED');
  });

  it.each(['filled', 'OPEN', 'FILLED,WORKING', 'terbuka', '__proto__'])('an address with the status "%s" (not a status of the contract) lists ALL orders, says the filter was ignored, and never sends it', async (raw) => {
    catalogue(3);
    renderApp(`/app/orders?status=${encodeURIComponent(raw)}`, { user: CUSTOMER });
    expect((await rowsOf()).length).toBe(3);
    expect(screen.getByText('Filter status pada alamat tidak dikenal, jadi diabaikan. Daftar menampilkan semua order.')).toBeInTheDocument();
    expect(orderRequests().map((request) => request.search)).toEqual([SEARCH()]);
    expect(within(list()).getByRole('combobox', { name: 'Status' })).toHaveValue('');
  });

  it('filters the contract does not have (side, instrument, date) in the address are not read and not sent', async () => {
    catalogue(3);
    renderApp('/app/orders?side=BUY&instrumentId=1&from=2026-01-01&search=DEMO', { user: CUSTOMER });
    await rowsOf();
    expect(orderRequests().map((request) => request.search)).toEqual([SEARCH()]);
    expect(screen.queryByText(/tidak dikenal/)).not.toBeInTheDocument();
  });

  it('a late answer of the OLD filter never replaces the new one: the filter changes while the first answer is still on the wire', async () => {
    let slow = true;
    server.use(http.get('*/api/v1/orders', async ({ request }) => {
      const status = new URL(request.url).searchParams.get('status');
      if (status === null && slow) await delay(400);
      return HttpResponse.json({ data: status === null ? [json(1), json(2)] : [json(9, { status, filledQuantity: status === 'FILLED' ? 100 : 0 })], page: 1, pageSize: 10, total: status === null ? 2 : 1, paperRunId: 2 });
    }));
    const user = userEvent.setup();
    renderApp('/app/orders', { user: CUSTOMER });
    await waitFor(() => expect(orderRequests()).toHaveLength(1));
    await user.selectOptions(within(list()).getByRole('combobox', { name: 'Status' }), 'FILLED');
    expect(await numbers()).toEqual(['0009']);
    slow = false;
    await sleep(500); // the answer for "all" arrives now
    expect(await numbers()).toEqual(['0009']);
    expect(within(list()).getByRole('combobox', { name: 'Status' })).toHaveValue('FILLED');
  });

  it('an empty result for a status says so ("no orders with this status") and offers to show all; an empty run says it has no orders: the two are told apart', async () => {
    server.use(http.get('*/api/v1/orders', () => HttpResponse.json({ data: [], page: 1, pageSize: 10, total: 0, paperRunId: 2 })));
    const user = userEvent.setup();
    renderApp('/app/orders?status=REJECTED', { user: CUSTOMER });
    expect(await within(list()).findByText('Tidak ada order dengan status ini.')).toBeInTheDocument();
    expect(within(list()).queryByRole('table')).not.toBeInTheDocument();
    await user.click(within(list()).getByRole('button', { name: 'Tampilkan semua order' }));
    expect(currentLocation()).toBe('/app/orders');
    expect(await within(list()).findByText('Belum ada order pada run ini.')).toBeInTheDocument();
    expect(within(list()).queryByText('Tidak ada order dengan status ini.')).not.toBeInTheDocument();
  });
});

describe('server paging', () => {
  it('ten rows per page, the footer says which of how many and which page; "Berikutnya" asks the server for page 2 and the address records it', async () => {
    catalogue(25);
    const user = userEvent.setup();
    renderApp('/app/orders', { user: CUSTOMER });
    expect((await rowsOf()).length).toBe(10);
    expect(await within(list()).findByText('Menampilkan 1–10 dari 25 order di run 2, halaman 1 dari 3')).toBeInTheDocument();
    expect(within(list()).getByRole('button', { name: 'Sebelumnya' })).toBeDisabled();
    await user.click(within(list()).getByRole('button', { name: 'Berikutnya' }));
    expect(currentLocation()).toBe('/app/orders?page=2');
    expect(await numbers()).toEqual(['0015', '0014', '0013', '0012', '0011', '0010', '0009', '0008', '0007', '0006']);
    expect(within(list()).getByText('Menampilkan 11–20 dari 25 order di run 2, halaman 2 dari 3')).toBeInTheDocument();
    expect(orderRequests().map((request) => request.search)).toEqual([SEARCH(), '?accountId=1&paperRunId=2&page=2&pageSize=10']);
  });

  it('the last page has the remainder and "Berikutnya" is disabled; the page count is the server total divided by the page size', async () => {
    catalogue(25);
    renderApp('/app/orders?page=3', { user: CUSTOMER });
    expect(await numbers()).toEqual(['0005', '0004', '0003', '0002', '0001']);
    expect(within(list()).getByRole('button', { name: 'Berikutnya' })).toBeDisabled();
    expect(within(list()).getByText(/halaman 3 dari 3/)).toBeInTheDocument();
  });

  it('a page with a filter keeps the filter: next page of FILLED asks for status and page 2 together', async () => {
    catalogue(40, { make: (id) => json(id, { status: id % 2 === 0 ? 'FILLED' : 'WORKING', filledQuantity: id % 2 === 0 ? 100 : 0 }) });
    const user = userEvent.setup();
    renderApp('/app/orders?status=FILLED', { user: CUSTOMER });
    await rowsOf();
    await user.click(within(list()).getByRole('button', { name: 'Berikutnya' }));
    expect(currentLocation()).toBe('/app/orders?status=FILLED&page=2');
    await waitFor(() => expect(orderRequests().at(-1).search).toBe('?accountId=1&paperRunId=2&status=FILLED&page=2&pageSize=10'));
    expect(await numbers()).toEqual(['0020', '0018', '0016', '0014', '0012', '0010', '0008', '0006', '0004', '0002']);
  });

  it('a page beyond the last says so and offers the first page; it is not an empty run', async () => {
    catalogue(25);
    const user = userEvent.setup();
    renderApp('/app/orders?page=99', { user: CUSTOMER });
    expect(await within(list()).findByText('Halaman ini tidak berisi order.')).toBeInTheDocument();
    expect(within(list()).queryByText('Belum ada order pada run ini.')).not.toBeInTheDocument();
    await user.click(within(list()).getByRole('button', { name: 'Ke halaman pertama' }));
    expect(currentLocation()).toBe('/app/orders');
    expect((await rowsOf()).length).toBe(10);
  });

  it.each(['abc', '0', '-2', '1.5', '01', '1e3', ''])('an invalid page "%s" in the address is page 1 (nothing nonsense is sent)', async (bad) => {
    catalogue(25);
    renderApp(`/app/orders?page=${encodeURIComponent(bad)}`, { user: CUSTOMER });
    await rowsOf();
    expect(orderRequests().map((request) => request.search)).toEqual([SEARCH()]);
  });

  it('while a page loads the old rows and numbers are gone (not shown as the new page); a late answer of an old page never replaces the one you moved to', async () => {
    catalogue(25, { slowPages: { 2: 400 } });
    const user = userEvent.setup();
    renderApp('/app/orders', { user: CUSTOMER });
    await rowsOf();
    await user.click(within(list()).getByRole('button', { name: 'Berikutnya' }));
    expect(await within(list()).findByText('Memuat order…')).toBeInTheDocument();
    expect(within(list()).queryByRole('table')).not.toBeInTheDocument();
    for (const name of ['Sebelumnya', 'Berikutnya']) expect(within(list()).getByRole('button', { name })).toBeDisabled();
    await user.click(within(screen.getByRole('navigation', { name: 'Navigasi utama' })).getByRole('link', { name: 'Order' })); // back to /app/orders (page 1) before page 2 answers
    expect(currentLocation()).toBe('/app/orders');
    expect((await rowsOf()).length).toBe(10);
    await sleep(500);
    expect(within(list()).getByText(/halaman 1 dari 3/)).toBeInTheDocument();
    expect(await numbers()).toEqual(['0025', '0024', '0023', '0022', '0021', '0020', '0019', '0018', '0017', '0016']);
  });
});

describe('states of the list', () => {
  it('an empty run says so; no lot size or other read blocks it', async () => {
    setScenario({ name: 'empty', domains: ['orders'] });
    renderApp('/app/orders', { user: CUSTOMER });
    expect(await within(list()).findByText('Belum ada order pada run ini.')).toBeInTheDocument();
    expect(within(list()).queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Order' })).toBeInTheDocument();
  });

  it('a failed list shows a safe sentence, never the server text, and one retry that asks ONCE more; the hero and the filter stay', async () => {
    setScenario({ name: 'error', status: 503, domains: ['orders'] });
    const user = userEvent.setup();
    renderApp('/app/orders', { user: CUSTOMER });
    expect(await within(list()).findByText('Daftar order tidak dapat dimuat')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/raw server text|DATABASE_BUSY|The service is busy/);
    expect(within(list()).getByRole('combobox', { name: 'Status' })).toBeInTheDocument();
    resetScenario();
    await user.click(within(list()).getByRole('button', { name: 'Coba lagi' }));
    expect((await rowsOf()).length).toBe(9);
    expect(orderRequests()).toHaveLength(2);
  });

  it('a slow answer is a loading state in the list\'s own place, not old numbers; the heading and the filter are there at once', async () => {
    setScenario({ name: 'slow', delayMs: 300, domains: ['orders'] });
    renderApp('/app/orders', { user: CUSTOMER });
    expect(screen.getByRole('heading', { level: 1, name: 'Order' })).toBeInTheDocument();
    expect(await within(list()).findByText('Memuat order…')).toBeInTheDocument();
    expect(within(list()).getByRole('combobox', { name: 'Status' })).toBeInTheDocument();
    expect((await rowsOf()).length).toBe(9);
  });

  it('an unreadable answer is "cannot be read": nothing is drawn from it', async () => {
    server.use(http.get('*/api/v1/orders', () => HttpResponse.json({ data: [{ orderId: 'x' }], page: 1, pageSize: 10, total: 1, paperRunId: 2 })));
    renderApp('/app/orders', { user: CUSTOMER });
    expect(await within(list()).findByText('Daftar order tidak dapat dimuat')).toBeInTheDocument();
    expect(within(list()).getByText(/tidak dapat dibaca/)).toBeInTheDocument();
    expect(within(list()).queryByRole('table')).not.toBeInTheDocument();
  });

  it('a filled quantity above the ordered one is refused (a contradiction is not corrected into a plausible number)', async () => {
    catalogue(2, { make: (id) => json(id, { quantity: 100, filledQuantity: 300 }) });
    renderApp('/app/orders', { user: CUSTOMER });
    expect(await within(list()).findByText('Daftar order tidak dapat dimuat')).toBeInTheDocument();
    expect(list().textContent).not.toMatch(/3 dari 1|300/);
  });

  it('an order of ANOTHER account inside the answer makes the whole page unreadable: it is never listed', async () => {
    server.use(http.get('*/api/v1/orders', () => HttpResponse.json({ data: [json(5), json(4, { accountId: 99, symbol: 'PNGN' })], page: 1, pageSize: 10, total: 2, paperRunId: 2 })));
    renderApp('/app/orders', { user: CUSTOMER });
    expect(await within(list()).findByText('Daftar order tidak dapat dimuat')).toBeInTheDocument();
    expect(list().textContent).not.toMatch(/PNGN|0004|0005/);
  });

  it('an answer for another run than the one asked is refused', async () => {
    server.use(http.get('*/api/v1/orders', () => HttpResponse.json({ data: [json(3, { paperRunId: 1 })], page: 1, pageSize: 10, total: 1, paperRunId: 1 })));
    renderApp('/app/orders', { user: CUSTOMER });
    expect(await within(list()).findByText('Daftar order tidak dapat dimuat')).toBeInTheDocument();
    expect(within(list()).queryByRole('table')).not.toBeInTheDocument();
  });

  it('a status the screen does not know is "Status belum dikenal": neutral, never a success or a failure, and the rest of the list is fine; the contract-listed UNKNOWN keeps its own words', async () => {
    catalogue(3, { make: (id) => json(id, { status: ['SOMETHING_NEW', 'UNKNOWN', 'FILLED'][id - 1], filledQuantity: id === 3 ? 100 : 0 }) });
    renderApp('/app/orders', { user: CUSTOMER });
    const rows = await rowsOf();
    expect(rows).toHaveLength(3);
    expect(within(rows[2]).getByText('Status belum dikenal')).toBeInTheDocument();
    expect(rows[2].textContent).not.toMatch(/Terisi|Ditolak|Dibatalkan|Kedaluwarsa/);
    expect(within(rows[1]).getByText('Hasil belum pasti')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Terisi')).toBeInTheDocument();
  });

  it('CANCELED is "Dibatalkan", with or without a fill, in the list; "Terisi sebagian" is only PARTIALLY_FILLED', async () => {
    catalogue(3, { make: (id) => json(id, { status: id === 3 ? 'PARTIALLY_FILLED' : 'CANCELED', filledQuantity: id === 1 ? 0 : 100, quantity: 200 }) });
    renderApp('/app/orders', { user: CUSTOMER });
    const rows = await rowsOf();
    expect(within(rows[0]).getByText('Terisi sebagian')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Dibatalkan')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Dibatalkan')).toBeInTheDocument();
    expect(list().textContent).not.toMatch(/Dibatalkan sebagian/);
  });
});

describe('account and run context safety', () => {
  const ACCOUNTS = [
    { accountId: 1, label: 'Akun A', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', activeRun: { paperRunId: 2, startedAt: '2026-12-01T02:00:00Z' } },
    { accountId: 2, label: 'Akun B', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', activeRun: { paperRunId: 5, startedAt: '2026-12-05T02:00:00Z' } },
  ];
  const RUNS_OF_A = [{ paperRunId: 2, status: 'ACTIVE', startedAt: '2026-12-01T02:00:00Z' }, { paperRunId: 3, status: 'ARCHIVED', startedAt: '2026-11-01T02:00:00Z' }];
  /** An order of account A run 2 has id 21, of A run 3 id 31, of B run 5 id 51: a number only that pair can give. */
  function twoAccounts({ slow = [] } = {}) {
    server.use(
      http.get('*/api/v1/accounts', () => HttpResponse.json({ data: ACCOUNTS })),
      http.get('*/api/v1/orders', async ({ request }) => {
        const url = new URL(request.url);
        const [account, run] = [Number(url.searchParams.get('accountId')), Number(url.searchParams.get('paperRunId'))];
        if (slow.includes(`${account}/${run}`)) await delay(400);
        const base = account === 1 ? (run === 2 ? 20 : 30) : 50;
        return HttpResponse.json({ data: [json(base + 1, { accountId: account, paperRunId: run, symbol: `A${account}R${run}` })], page: 1, pageSize: 10, total: 1, paperRunId: run });
      }),
    );
  }

  it('I1 the account changes while the first account\'s orders are still on the wire: A\'s late answer is never shown in B, and the new read asks for B and its run', async () => {
    twoAccounts({ slow: ['1/2'] });
    renderApp('/app/orders', { user: CUSTOMER });
    await screen.findByText('Akun A');
    await waitFor(() => expect(orderRequests().some((request) => request.search.includes('accountId=1&paperRunId=2'))).toBe(true));
    act(() => { useWorkspaceStore.getState().selectAccount(2); });
    expect(await numbers()).toEqual(['0051']);
    expect(list().textContent).toMatch(/Beli A2R5/);
    await sleep(500); // A's answer arrives now
    expect(await numbers()).toEqual(['0051']);
    expect(list().textContent).not.toMatch(/A1R2|0021/);
    expect(orderRequests().map((request) => request.search.match(/accountId=\d+&paperRunId=\d+/)[0])).toEqual(['accountId=1&paperRunId=2', 'accountId=2&paperRunId=5']); // never B with A's run
  });

  it('I2 the run changes while the first run\'s orders are still on the wire: no mixed run on screen', async () => {
    twoAccounts({ slow: ['1/2'] });
    renderApp('/app/orders', { user: CUSTOMER });
    await screen.findByText('Akun A');
    await waitFor(() => expect(orderRequests().length).toBeGreaterThan(0));
    act(() => { useWorkspaceStore.getState().setRuns(1, RUNS_OF_A); useWorkspaceStore.getState().selectRun(3); });
    expect(await numbers()).toEqual(['0031']);
    await sleep(500);
    expect(await numbers()).toEqual(['0031']);
    expect(list().textContent).not.toMatch(/A1R2/);
    expect(document.body.textContent).not.toMatch(/Run 2, aktif sejak 1 Des 2026/);
  });

  it('switching back and forth keeps only the latest context on screen', async () => {
    twoAccounts({ slow: ['1/3'] });
    renderApp('/app/orders', { user: CUSTOMER });
    expect(await numbers()).toEqual(['0021']);
    act(() => { useWorkspaceStore.getState().setRuns(1, RUNS_OF_A); useWorkspaceStore.getState().selectRun(3); });
    act(() => { useWorkspaceStore.getState().selectRun(2); }); // back before run 3 answered
    expect(await numbers()).toEqual(['0021']);
    await sleep(500);
    expect(await numbers()).toEqual(['0021']);
  });

  it('I7 no account: the list says so and NO order request is sent; it is not loading for ever', async () => {
    server.use(http.get('*/api/v1/accounts', () => HttpResponse.json({ data: [] })));
    renderApp('/app/orders', { user: CUSTOMER });
    expect(await within(list()).findByText('Belum ada akun simulasi.')).toBeInTheDocument();
    expect(orderRequests()).toEqual([]);
    expect(within(list()).queryByText('Memuat order…')).not.toBeInTheDocument();
  });

  it('I7 an account without a run: the list says so and NO order request is sent', async () => {
    server.use(http.get('*/api/v1/accounts', () => HttpResponse.json({ data: [{ ...ACCOUNTS[0], activeRun: null }] })));
    renderApp('/app/orders', { user: CUSTOMER });
    expect(await within(list()).findByText('Belum ada run simulasi aktif.')).toBeInTheDocument();
    expect(orderRequests()).toEqual([]);
  });

  it('the accounts fail: the list says it cannot be loaded (its retry asks for the accounts), and no order request is sent', async () => {
    let fail = true;
    server.use(http.get('*/api/v1/accounts', () => (fail ? ERROR(500, 'INTERNAL_ERROR') : undefined)));
    const user = userEvent.setup();
    renderApp('/app/orders', { user: CUSTOMER });
    expect(await within(list()).findByText('Daftar order tidak dapat dimuat')).toBeInTheDocument();
    expect(orderRequests()).toEqual([]);
    fail = false;
    await user.click(within(list()).getByRole('button', { name: 'Coba lagi' }));
    expect((await rowsOf()).length).toBe(9);
  });

  it('I3 logout while the orders are on the wire: the page goes with the layout, the late answer is never shown, and nothing private remains in the workspace', async () => {
    server.use(http.get('*/api/v1/orders', async () => { await delay(350); return undefined; }));
    renderApp('/app/orders', { user: CUSTOMER });
    await waitFor(() => expect(orderRequests()).toHaveLength(1));
    act(() => useAuthStore.getState().clearSession());
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    await sleep(500);
    expect(document.body.textContent).not.toMatch(/DEMO-|Daftar order|0011/);
    expect(useWorkspaceStore.getState().accountId).toBeNull(); // I8: the sync of the accounts did not refill a signed-out store
    expect(useWorkspaceStore.getState().accounts).toEqual([]);
  });

  it('I4 a second sign-in starts clean: nothing of the first session is shown while the second loads, and the orders are read again with the new session', async () => {
    const first = renderApp('/app/orders', { user: CUSTOMER });
    await rowsOf();
    act(() => useAuthStore.getState().clearSession());
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    first.unmount();
    expect(useWorkspaceStore.getState().accounts).toEqual([]);
    setScenario({ name: 'slow', delayMs: 300, domains: ['orders'] });
    act(() => useAuthStore.getState().setSession(sessionOf(CUSTOMER)));
    renderApp('/app/orders', { user: CUSTOMER });
    expect(within(list()).queryByRole('table')).not.toBeInTheDocument();
    expect((await rowsOf()).length).toBe(9);
    expect(orderRequests()).toHaveLength(2);
  });

  it('a late answer of an old session generation is dropped when a new session replaced it while the first read was on the wire', async () => {
    let call = 0;
    server.use(http.get('*/api/v1/orders', async () => {
      call += 1;
      if (call === 1) { await delay(400); return HttpResponse.json({ data: [json(77, { symbol: 'OLD-77' })], page: 1, pageSize: 10, total: 1, paperRunId: 2 }); }
      return undefined;
    }));
    renderApp('/app/orders', { user: CUSTOMER });
    await waitFor(() => expect(call).toBe(1));
    act(() => { useAuthStore.getState().setSession(sessionOf(CUSTOMER)); }); // another session replaces it: the generation moves on
    await sleep(600);
    expect(document.body.textContent).not.toMatch(/OLD-77/);
  });

  it('an anonymous visitor, a staff member and SYSTEM never reach the list: no order is asked for', async () => {
    const anonymous = renderApp('/app/orders', { status: 'anonymous' });
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    anonymous.unmount();
    for (const user of [STAFF, SYSTEM_USER]) {
      resetAuthStoreForTests();
      const { unmount } = renderApp('/app/orders', { user });
      expect(await screen.findByRole('heading', { name: 'Anda tidak memiliki akses' })).toBeInTheDocument();
      unmount();
    }
    expect(dataRequests().filter((request) => /orders|accounts|instruments/.test(request.path))).toEqual([]);
    expect(document.body.textContent).not.toMatch(/DEMO-|0011/);
  });
});
