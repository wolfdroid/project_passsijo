// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { resetScenario, setScenario } from '../../mocks/scenarios.js';
import { server } from '../../mocks/server.js';
import { usePreferencesStore } from '../../stores/usePreferencesStore.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests, useWorkspaceStore } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER, STAFF, SYSTEM_USER, sessionOf } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentBearer, currentLocation, renderApp } from '../../test/routerHelpers.jsx';

/**
 * The order detail with its data layer (Batch 11b), through the real route tree, guard, read hooks, authenticated read transport and the mock API (MSW). jsdom evidence, not a browser, and the
 * mock API is not the real backend (its business handlers do not check the Bearer token, and its order route ignores the account and run: the screen's own check is what is tested here).
 */
setupMockServer();

let requests;
const observe = ({ request }) => {
  const url = new URL(request.url);
  requests.push({ method: request.method, path: url.pathname.replace('/api/v1', ''), search: url.search, authorization: request.headers.get('Authorization') });
};
const dataRequests = () => requests.filter((request) => !/^\/(auth\/|me$|me\/preferences$|watchlists$|notifications$)/.test(request.path)); // Batch 17c: the bell's read of the notifications (layout mount, K9) is not one of the page's own reads
const seen = () => dataRequests().map((request) => `${request.method} ${request.path}${request.search}`);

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
  usePreferencesStore.getState().setPreferences({ maskBalances: false });
  localStorage.clear();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const ERROR = (status = 503, code = 'SERVICE_UNAVAILABLE') => HttpResponse.json({ error: { code, message: 'raw server text', details: [], requestId: 'r-1' } }, { status });
const sleep = (ms) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const main = () => within(screen.getByRole('main'));
const heading = (name) => screen.findByRole('heading', { level: 1, name });
const card = (name) => screen.getByRole('region', { name });
const json = (id, over = {}) => ({
  orderId: id, accountId: 1, paperRunId: 2, instrumentId: 1, symbol: 'BNSA', side: 'BUY', orderType: 'LIMIT', quantity: 500, limitPrice: '5500.00', timeInForce: 'DAY', status: 'PARTIALLY_FILLED', version: 4,
  sessionDate: '2026-12-10', expiresAt: '2026-12-10T08:50:00Z', submittedAt: '2026-12-10T07:06:00Z', queuedAt: null, cancelRequestedAt: null, terminalReasonCode: null, filledQuantity: 200, ...over,
});
const serveOrder = (id, over = {}) => server.use(http.get(`*/api/v1/orders/${id}`, () => HttpResponse.json(json(id, over))));

const event = (sequenceNo, eventType, occurredAt) => ({ sequenceNo, eventType, occurredAt, reasonCode: null });

describe('what the order holds, its fills and its history (schema OrderDetail)', () => {
  it('a buy that is partly filled: the money still held, the fill, and the history newest first', async () => {
    serveOrder(7, {
      reservation: { status: 'ACTIVE', reservedCash: '1652475.00', reservedQuantity: 0, initialReservedCash: '2754125.00', initialReservedQuantity: 0 },
      fills: [{ fillId: 1, quantity: 200, price: '5490.00', executedAt: '2026-12-10T07:07:00Z', value: '1098000.00', fees: '1647.00', charges: [], settlement: { status: 'PENDING', dueDate: '2026-12-14', dueAt: '2026-12-14T09:00:00Z', settledAt: null } }],
      events: [event(1, 'SUBMITTED', '2026-12-10T07:06:00Z'), event(2, 'ACK', '2026-12-10T07:06:05Z'), event(3, 'PARTIAL_FILL', '2026-12-10T07:07:00Z'), event(4, 'SOMETHING_NEW', '2026-12-10T07:08:00Z')],
    });
    renderApp('/app/orders/7', { user: CUSTOMER });
    await heading('Order 7');
    const funds = card('Dana untuk order ini');
    expect(within(funds).getByText('Masih ditahan').nextSibling).toHaveTextContent('Rp1.652.475,00');
    expect(within(funds).getByText('Ditahan saat dikirim').nextSibling).toHaveTextContent('Rp2.754.125,00');
    expect(funds.textContent).not.toMatch(/Terpakai/); // not in the contract: left out, not "Belum tersedia"
    const fills = card('Lot terisi');
    await within(fills).findByText('2 lot');
    expect(within(fills).getByText('5.490,00')).toBeInTheDocument();
    expect(fills).toHaveTextContent('1.098.000,00Biaya Rp1.647,00');
    expect(fills).toHaveTextContent('Settle 14 Des 2026');
    await userEvent.click(screen.getByRole('button', { name: 'Sembunyikan saldo' }));
    expect(card('Dana untuk order ini').textContent + fills.textContent).not.toMatch(/1\.652\.475|2\.754\.125|1\.098\.000|1\.647/); // every amount of the order
    expect(within(fills).getByText('5.490,00')).toBeInTheDocument(); // the price per share stays
    expect(within(card('Riwayat kejadian')).getAllByRole('listitem').map((item) => item.lastChild.textContent)).toEqual(['Kejadian lain pada order', 'Terisi sebagian', 'Diterima pasar simulasi', 'Order dikirim']);
  });

  it('an expired order holds nothing, even though the server still records the amount; a history over several days shows the days', async () => {
    serveOrder(7, {
      status: 'EXPIRED', filledQuantity: 0, reservation: { status: 'RELEASED', reservedCash: '535802.50', reservedQuantity: 0, initialReservedCash: '600000.00', initialReservedQuantity: 0 }, fills: [],
      events: [event(1, 'SUBMITTED', '2026-12-09T07:06:00Z'), event(2, 'EXPIRED', '2026-12-10T09:00:00Z')],
    });
    renderApp('/app/orders/7', { user: CUSTOMER });
    await heading('Order 7');
    const funds = card('Dana untuk order ini');
    expect(within(funds).getByText('Masih ditahan').nextSibling).toHaveTextContent('Rp0,00');
    expect(funds).toHaveTextContent('Tidak ada lagi dana yang ditahan untuk order ini');
    expect(funds.textContent).not.toMatch(/535/);
    expect(card('Lot terisi')).toHaveTextContent('Belum ada lot yang terisi');
    expect(card('Riwayat kejadian')).toHaveTextContent(/10 Des 2026.*Order kedaluwarsa.*9 Des 2026.*Order dikirim/);
  });

  it('a sell holds shares, not money', async () => {
    serveOrder(7, { side: 'SELL', reservation: { status: 'ACTIVE', reservedCash: '0.00', reservedQuantity: 300, initialReservedCash: '0.00', initialReservedQuantity: 500 }, fills: [], events: [] });
    renderApp('/app/orders/7', { user: CUSTOMER });
    await heading('Order 7');
    await waitFor(() => expect(within(card('Saham untuk order ini')).getByText('Saham masih ditahan').nextSibling).toHaveTextContent('3 lot'));
    expect(within(card('Saham untuk order ini')).getByText('Ditahan saat dikirim').nextSibling).toHaveTextContent('5 lot');
    expect(card('Saham untuk order ini').textContent).not.toMatch(/Rp/);
  });
});

describe('the order detail reads what the contract offers, through the authenticated read transport', () => {
  it('shows the order the mock API answered: identity, status, terms, in lots (from the instrument\'s lot size), and what it holds, its fills and its history', async () => {
    renderApp('/app/orders/7', { user: CUSTOMER });
    expect(await heading('Order 7')).toBeInTheDocument();
    const header = card('Beli BMDK');
    expect(within(header).getByText('Terisi sebagian')).toBeInTheDocument();
    expect(header.textContent).toMatch(/Order 7, dikirim 10 Des 2026/);
    await waitFor(() => expect(within(card('Ringkasan order')).getByText('Terisi 2 dari 5 lot')).toBeInTheDocument());
    const summary = card('Ringkasan order');
    expect(within(summary).getByText('Harga limit').nextSibling).toHaveTextContent('1.250,00');
    expect(within(summary).getByText('Jumlah').nextSibling).toHaveTextContent('5 lot (500 lembar)');
    expect(within(summary).getByText('Jenis order').nextSibling).toHaveTextContent('Limit, hari ini');
    expect(card('Dana untuk order ini')).toHaveTextContent('Rp375.562,50');
    expect(card('Lot terisi')).toHaveTextContent('2 lot1.240,00');
    expect(within(card('Riwayat kejadian')).getAllByRole('listitem')).toHaveLength(3);
    expect(document.body.textContent).not.toMatch(/Rp2\.754\.125|550\.000,00|825,00|Aktif di pasar|1042/); // none of the 11a presentation figures
  });

  it('requests exactly the contract endpoints for THIS order: the accounts, the order (no account or run in it) and its instrument; all GET, all with the Bearer token; no history, no fills, no write', async () => {
    renderApp('/app/orders/7', { user: CUSTOMER });
    await heading('Order 7');
    await waitFor(() => expect(within(card('Ringkasan order')).getByText('Terisi 2 dari 5 lot')).toBeInTheDocument());
    expect(seen().sort()).toEqual(['GET /accounts', 'GET /instruments/2', 'GET /orders/7']);
    for (const request of dataRequests()) expect(request.authorization, request.path).toBe(currentBearer());
    expect(requests.filter((request) => request.method !== 'GET' && !/^\/auth\//.test(request.path))).toEqual([]);
    expect(dataRequests().some((request) => /events|fills|cancel/.test(request.path))).toBe(false);
  });

  it('a lot size that can not be read is not an error: the order is shown in shares', async () => {
    server.use(http.get('*/api/v1/instruments/:id', () => ERROR(500, 'INTERNAL_ERROR')));
    renderApp('/app/orders/7', { user: CUSTOMER });
    await heading('Order 7');
    expect(await within(card('Ringkasan order')).findByText('Terisi 200 dari 500 lembar')).toBeInTheDocument();
    expect(within(card('Ringkasan order')).getByText('Jumlah').nextSibling).toHaveTextContent('500 lembar');
    expect(screen.queryByText('Detail order tidak dapat dimuat')).not.toBeInTheDocument();
  });

  it('"Batalkan sisa" is drawn and disabled: nothing is sent and no dialog opens when it is pressed', async () => {
    renderApp('/app/orders/7', { user: CUSTOMER });
    await heading('Order 7');
    const button = await screen.findByRole('button', { name: /Batalkan sisa/ });
    expect(button).toBeDisabled();
    const before = requests.length;
    await userEvent.setup().click(button).catch(() => {});
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(requests.slice(before).filter((request) => request.method !== 'GET' || /orders/.test(request.path))).toEqual([]);
    expect(requests.filter((request) => request.method !== 'GET' && !/^\/auth\//.test(request.path))).toEqual([]);
  });

  it('keeps nothing: no storage and no token in the page; it does not poll', async () => {
    renderApp('/app/orders/7', { user: CUSTOMER });
    await heading('Order 7');
    await within(card('Ringkasan order')).findByText('Terisi 2 dari 5 lot');
    const before = dataRequests().length;
    await sleep(600);
    expect(dataRequests()).toHaveLength(before);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.body.textContent).not.toMatch(/test-only-token|Bearer|refresh token|cookie/i);
  });

  it('opened from the list it is the same order: the row\'s id is the detail\'s id', async () => {
    const user = userEvent.setup();
    renderApp('/app/orders', { user: CUSTOMER });
    const table = await within(screen.getByRole('region', { name: 'Daftar order' })).findByRole('table');
    await user.click(within(await within(table).findByRole('row', { name: / 8 (Beli|Jual)/ })).getByRole('link'));
    expect(currentLocation()).toBe('/app/orders/8');
    expect(await heading('Order 8')).toBeInTheDocument();
    expect(card('Jual BNSA')).toBeInTheDocument();
    await user.click(within(screen.getByRole('navigation', { name: 'Jalur halaman' })).getByRole('link', { name: 'Order' }));
    expect(currentLocation()).toBe('/app/orders');
  });
});

describe('unknown orders, other contexts and invalid ids', () => {
  it('an order that does not exist (404) says so, shows nothing else, and offers the way back', async () => {
    renderApp('/app/orders/424242', { user: CUSTOMER });
    expect(await heading('Order tidak ditemukan')).toBeInTheDocument();
    expect(main().getByText('Order ini tidak ada pada akun dan run yang ditampilkan')).toBeInTheDocument();
    expect(main().queryByText(/DEMO-|Terisi|Rp/)).not.toBeInTheDocument();
    expect(main().getByRole('link', { name: 'Kembali ke daftar order' })).toHaveAttribute('href', '/app/orders');
  });

  it('I6 an order of ANOTHER RUN of the same account (the server answers it) is "not found" here: none of its private details is shown, not even that it exists', async () => {
    renderApp('/app/orders/1', { user: CUSTOMER }); // order 1 belongs to run 1 (archived); the run on screen is run 2
    expect(await heading('Order tidak ditemukan')).toBeInTheDocument();
    expect(main().getByText('Order ini tidak ada pada akun dan run yang ditampilkan')).toBeInTheDocument();
    expect(main().queryByText(/PNGN|3\.000,00|Terisi|Order 1\b/)).not.toBeInTheDocument(); // (the Pantauan strip of the layout is the customer's own list, not this order)
    expect(dataRequests().some((request) => /\/instruments\//.test(request.path))).toBe(false); // nothing more was read about it
  });

  it('I6 an order of ANOTHER ACCOUNT is the same "not found"', async () => {
    serveOrder(7, { accountId: 99, symbol: 'SECRET-9' });
    renderApp('/app/orders/7', { user: CUSTOMER });
    expect(await heading('Order tidak ditemukan')).toBeInTheDocument();
    expect(main().queryByText(/SECRET-9|5\.500,00/)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/SECRET-9/);
  });

  it('the same words for a missing order and for one of another context (nothing tells the two apart)', async () => {
    const first = renderApp('/app/orders/424242', { user: CUSTOMER });
    await heading('Order tidak ditemukan');
    const missing = main().getByText(/Order ini tidak ada/).textContent;
    first.unmount();
    resetAuthStoreForTests();
    resetWorkspaceStoreForTests();
    renderApp('/app/orders/1', { user: CUSTOMER });
    await heading('Order tidak ditemukan');
    expect(main().getByText(/Order ini tidak ada/).textContent).toBe(missing);
  });

  it.each(['abc', '0', '-1', '1.5', '01', '1e3', '99999999999999999999', '1042abc'])('the id "%s" is the 404 page and no order request is sent', async (id) => {
    renderApp(`/app/orders/${id}`, { user: CUSTOMER });
    expect(await heading('Halaman tidak ditemukan')).toBeInTheDocument();
    expect(dataRequests().filter((request) => /orders|accounts/.test(request.path))).toEqual([]);
  });

  it('an answer about ANOTHER order than the one asked is refused: the order of the answer is never shown under this number', async () => {
    server.use(http.get('*/api/v1/orders/7', () => HttpResponse.json(json(8, { symbol: 'OTHER-8' }))));
    renderApp('/app/orders/7', { user: CUSTOMER });
    expect(await screen.findByText('Detail order tidak dapat dimuat')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/OTHER-8/);
  });

  it('an unreadable order (a filled quantity above the quantity) is "cannot be read": nothing is drawn, nothing is corrected', async () => {
    serveOrder(7, { quantity: 100, filledQuantity: 700 });
    renderApp('/app/orders/7', { user: CUSTOMER });
    expect(await screen.findByText('Detail order tidak dapat dimuat')).toBeInTheDocument();
    expect(main().getByText(/tidak dapat dibaca/)).toBeInTheDocument();
    expect(main().queryByText(/700|7 dari 1/)).not.toBeInTheDocument();
  });

  it('an anonymous visitor, a staff member and SYSTEM never see an order and send no order request', async () => {
    const anonymous = renderApp('/app/orders/7', { status: 'anonymous' });
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    expect(document.body.textContent).not.toMatch(/BMDK|Ringkasan order/);
    anonymous.unmount();
    for (const user of [STAFF, SYSTEM_USER]) {
      resetAuthStoreForTests();
      const { unmount } = renderApp('/app/orders/7', { user });
      expect(await screen.findByRole('heading', { name: 'Anda tidak memiliki akses' })).toBeInTheDocument();
      unmount();
    }
    expect(dataRequests().filter((request) => /orders|accounts|instruments/.test(request.path))).toEqual([]);
  });
});

describe('status in the detail', () => {
  it('UNKNOWN: "Hasil belum pasti", said in a note: it is not taken for a success or a failure; no cancel button, no action', async () => {
    renderApp('/app/orders/11', { user: CUSTOMER });
    expect(await heading('Order 11')).toBeInTheDocument();
    const header = card('Beli BNSA');
    expect(within(header).getByText('Hasil belum pasti')).toBeInTheDocument();
    expect(within(header).getByRole('note')).toHaveTextContent('Order tidak dianggap berhasil atau gagal.');
    expect(screen.queryByRole('button', { name: /Batalkan/ })).not.toBeInTheDocument();
    expect(header.textContent).not.toMatch(/Terisi|Ditolak|Dibatalkan|berhasil\./);
  });

  it('a status the screen does not know: "Status belum dikenal", a note, no cancel button, no crash', async () => {
    serveOrder(7, { status: 'SOMETHING_NEW' });
    renderApp('/app/orders/7', { user: CUSTOMER });
    await heading('Order 7');
    const header = card('Beli BNSA');
    expect(within(header).getByText('Status belum dikenal')).toBeInTheDocument();
    expect(within(header).getByRole('note')).toHaveTextContent('Status order ini belum dikenali. Order tidak dianggap berhasil atau gagal.');
    expect(screen.queryByRole('button', { name: /Batalkan/ })).not.toBeInTheDocument();
  });

  it.each(['__proto__', 'toString', 'constructor', 'hasOwnProperty'])('the status "%s" is "Status belum dikenal" (it is not a way into the table of words)', async (status) => {
    serveOrder(7, { status });
    renderApp('/app/orders/7', { user: CUSTOMER });
    await heading('Order 7');
    expect(within(card('Beli BNSA')).getByText('Status belum dikenal')).toBeInTheDocument();
  });

  it('REVIEW NOTE 11a: a CANCELED order is "Dibatalkan", never "Dibatalkan sebagian": without a fill there is no sentence about a filled part', async () => {
    renderApp('/app/orders/6', { user: CUSTOMER }); // mock order 6: CANCELED, nothing filled
    await heading('Order 6');
    const header = card('Beli PNGN');
    expect(within(header).getByText('Dibatalkan')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Dibatalkan sebagian|yang terisi tetap berlaku/);
    expect(screen.queryByRole('button', { name: /Batalkan/ })).not.toBeInTheDocument();
  });

  it('a CANCELED order whose FILLED QUANTITY (the contract\'s own field) is above zero gets the sentence about the filled part, while the status stays "Dibatalkan"', async () => {
    serveOrder(7, { status: 'CANCELED', filledQuantity: 200, terminalReasonCode: 'USER_CANCELED' });
    renderApp('/app/orders/7', { user: CUSTOMER });
    await heading('Order 7');
    expect(within(card('Beli BNSA')).getByText('Dibatalkan')).toBeInTheDocument();
    await waitFor(() => expect(main().getByText('Sisa 3 lot sudah dibatalkan. 2 lot yang terisi tetap berlaku.')).toBeInTheDocument());
    expect(document.body.textContent).not.toMatch(/Dibatalkan sebagian|USER_CANCELED/); // the reason code is never shown as it is
    expect(screen.queryByRole('button', { name: /Batalkan/ })).not.toBeInTheDocument();
  });

  it.each([['FILLED', 'Terisi', 500], ['REJECTED', 'Ditolak', 0], ['EXPIRED', 'Kedaluwarsa', 0]])('%s: "%s", no cancel button', async (status, label, filledQuantity) => {
    serveOrder(7, { status, filledQuantity });
    renderApp('/app/orders/7', { user: CUSTOMER });
    await heading('Order 7');
    expect(within(card('Beli BNSA')).getByText(label)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Batalkan/ })).not.toBeInTheDocument();
  });

  it('a missing filled quantity says it is not available and offers no cancel button (the open part can not be known)', async () => {
    serveOrder(7, { filledQuantity: undefined });
    renderApp('/app/orders/7', { user: CUSTOMER });
    await heading('Order 7');
    expect(card('Ringkasan order')).toHaveTextContent('Jumlah terisi belum tersedia');
    expect(screen.queryByRole('button', { name: /Batalkan/ })).not.toBeInTheDocument();
  });

  it('a queued order is sent nowhere "as if filled": its time is the queueing time and its rest is said to wait', async () => {
    renderApp('/app/orders/10', { user: CUSTOMER });
    await heading('Order 10');
    expect(within(card('Beli PNGN')).getByText('Dalam antrean')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: /Batalkan sisa/ })).toBeDisabled());
  });
});

describe('states of the detail', () => {
  it('loading: a heading and a loading state, nothing of another order', async () => {
    setScenario({ name: 'slow', delayMs: 300, domains: ['orders'] });
    renderApp('/app/orders/7', { user: CUSTOMER });
    expect(screen.getByRole('heading', { level: 1, name: 'Detail order' })).toBeInTheDocument();
    expect(screen.getByText('Memuat detail order…')).toBeInTheDocument();
    expect(await heading('Order 7')).toBeInTheDocument();
  });

  it('failed: a safe sentence (never the server text), one retry that asks ONCE more, and the way back', async () => {
    setScenario({ name: 'error', status: 503, domains: ['orders'] });
    const user = userEvent.setup();
    renderApp('/app/orders/7', { user: CUSTOMER });
    expect(await screen.findByText('Detail order tidak dapat dimuat')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/raw server text|DATABASE_BUSY|The service is busy/);
    expect(main().getByRole('link', { name: 'Kembali ke daftar order' })).toBeInTheDocument();
    resetScenario();
    await user.click(main().getByRole('button', { name: 'Coba lagi' }));
    expect(await heading('Order 7')).toBeInTheDocument();
    expect(requests.filter((request) => request.path === '/orders/7')).toHaveLength(2);
  });

  it('a list that works and a detail that fails are independent: going back to the list shows the list', async () => {
    server.use(http.get('*/api/v1/orders/7', () => ERROR(500, 'INTERNAL_ERROR')));
    const user = userEvent.setup();
    renderApp('/app/orders/7', { user: CUSTOMER });
    expect(await screen.findByText('Detail order tidak dapat dimuat')).toBeInTheDocument();
    await user.click(main().getByRole('link', { name: 'Kembali ke daftar order' }));
    const table = await within(screen.getByRole('region', { name: 'Daftar order' })).findByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(10);
  });

  it('no account: it says so and NO order request is sent; no account in the workspace means no read', async () => {
    server.use(http.get('*/api/v1/accounts', () => HttpResponse.json({ data: [] })));
    renderApp('/app/orders/7', { user: CUSTOMER });
    expect(await screen.findByText('Belum ada akun simulasi, jadi order belum dapat ditampilkan')).toBeInTheDocument();
    expect(dataRequests().filter((request) => /\/orders\//.test(request.path))).toEqual([]);
  });

  it('an account without a run: it says so and NO order request is sent; it is not loading for ever', async () => {
    server.use(http.get('*/api/v1/accounts', () => HttpResponse.json({ data: [{ accountId: 1, label: 'A', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', activeRun: null }] })));
    renderApp('/app/orders/7', { user: CUSTOMER });
    expect(await screen.findByText('Belum ada run simulasi aktif, jadi order belum dapat ditampilkan')).toBeInTheDocument();
    expect(dataRequests().filter((request) => /\/orders\//.test(request.path))).toEqual([]);
    expect(screen.queryByText('Memuat detail order…')).not.toBeInTheDocument();
  });
});

describe('account, run and order context safety', () => {
  const RUNS_OF_A = [{ paperRunId: 2, status: 'ACTIVE', startedAt: '2026-12-01T02:00:00Z' }, { paperRunId: 3, status: 'ARCHIVED', startedAt: '2026-11-01T02:00:00Z' }];

  it('I5 order X to order Y: the late answer of X is never shown as Y (identity, status, price, lot size)', async () => {
    server.use(
      http.get('*/api/v1/orders/7', async () => { await delay(450); return undefined; }),
      http.get('*/api/v1/instruments/2', async () => { await delay(450); return undefined; }),
    );
    const user = userEvent.setup();
    renderApp('/app/orders/7', { user: CUSTOMER });
    await waitFor(() => expect(requests.some((request) => request.path === '/orders/7')).toBe(true));
    await user.click(within(screen.getByRole('navigation', { name: 'Navigasi utama' })).getByRole('link', { name: 'Order' }));
    const table = await within(screen.getByRole('region', { name: 'Daftar order' })).findByRole('table');
    await user.click(within(await within(table).findByRole('row', { name: / 8 (Beli|Jual)/ })).getByRole('link'));
    expect(await heading('Order 8')).toBeInTheDocument();
    await within(card('Ringkasan order')).findByText(/Terisi 0 dari 3 lot|Terisi/);
    await sleep(600); // order 7 answers now
    expect(screen.queryByRole('heading', { level: 1, name: 'Order 7' })).not.toBeInTheDocument();
    expect(main().queryByText(/BMDK|1\.250,00/)).not.toBeInTheDocument();
    expect(card('Jual BNSA')).toBeInTheDocument();
  });

  it('I2 the run changes while the order is shown: an order of the old run is no longer shown (the screen asks again with the new context and finds it is not in it)', async () => {
    renderApp('/app/orders/7', { user: CUSTOMER });
    await heading('Order 7');
    act(() => { useWorkspaceStore.getState().setRuns(1, RUNS_OF_A); useWorkspaceStore.getState().selectRun(3); });
    expect(await heading('Order tidak ditemukan')).toBeInTheDocument();
    expect(main().queryByText(/BMDK|1\.250,00|Terisi/)).not.toBeInTheDocument();
  });

  it('I1 the account changes while the order is on the wire: the old account\'s answer is never shown in the new context', async () => {
    const accounts = [
      { accountId: 1, label: 'Akun A', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', activeRun: { paperRunId: 2, startedAt: '2026-12-01T02:00:00Z' } },
      { accountId: 2, label: 'Akun B', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', activeRun: { paperRunId: 5, startedAt: '2026-12-05T02:00:00Z' } },
    ];
    server.use(
      http.get('*/api/v1/accounts', () => HttpResponse.json({ data: accounts })),
      http.get('*/api/v1/orders/7', async () => { await delay(400); return HttpResponse.json(json(7, { symbol: 'A1R2-7' })); }),
    );
    renderApp('/app/orders/7', { user: CUSTOMER });
    await waitFor(() => expect(requests.filter((request) => request.path === '/orders/7')).toHaveLength(1));
    act(() => { useWorkspaceStore.getState().selectAccount(2); });
    await sleep(700);
    expect(document.body.textContent).not.toMatch(/A1R2-7/);
    expect(await heading('Order tidak ditemukan')).toBeInTheDocument(); // the order is of account 1: not of the account on screen
  });

  it('I3 logout while the order is on the wire: the page goes, the late answer is never shown, and nothing private remains', async () => {
    server.use(http.get('*/api/v1/orders/7', async () => { await delay(350); return undefined; }));
    renderApp('/app/orders/7', { user: CUSTOMER });
    await waitFor(() => expect(requests.some((request) => request.path === '/orders/7')).toBe(true));
    act(() => useAuthStore.getState().clearSession());
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    await sleep(500);
    expect(document.body.textContent).not.toMatch(/BMDK|Ringkasan order|1\.250,00/);
    expect(useWorkspaceStore.getState().accountId).toBeNull();
  });

  it('I4 a second sign-in reads the order again with its own session', async () => {
    const first = renderApp('/app/orders/7', { user: CUSTOMER });
    await heading('Order 7');
    act(() => useAuthStore.getState().clearSession());
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    first.unmount();
    act(() => useAuthStore.getState().setSession(sessionOf(CUSTOMER)));
    renderApp('/app/orders/7', { user: CUSTOMER });
    expect(await heading('Order 7')).toBeInTheDocument();
    expect(requests.filter((request) => request.path === '/orders/7').length).toBe(2);
  });
});
