// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { findOrder } from '../../mocks/data/orders.js';
import { resetOrderSimulation } from '../../mocks/orderSimulation.js';
import { resetScenario } from '../../mocks/scenarios.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests, useWorkspaceStore } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentBearer, currentLocation, renderApp } from '../../test/routerHelpers.jsx';
import { ORDER_POLLING } from './orderPolling.js';

/**
 * The polling of the order screens (Batch 11c), through the real route tree, layout, read hooks, the existing poller, the authenticated read transport and the mock API (MSW). The mock's own order
 * simulation moves the orders with a CLOCK THAT THE TEST HOLDS (resetOrderSimulation({ now, plans }): the mock's internal helper, not an endpoint), so a status changes exactly when the test says.
 * jsdom evidence, not a browser, and the mock API is not the real backend. The poll interval is the configuration seam of orderPolling.js, shortened here (its default is five seconds).
 */
setupMockServer();

const INTERVAL = 60;
const defaults = { ...ORDER_POLLING };
let requests;
let clock;
const observe = ({ request }) => {
  const url = new URL(request.url);
  requests.push({ method: request.method, path: url.pathname.replace('/api/v1', ''), search: url.search, authorization: request.headers.get('Authorization') });
};
const hits = (path) => requests.filter((request) => request.path === path);
const orderHits = (id) => hits(`/orders/${id}`);
const listHits = () => hits('/orders');

/** A mock simulation whose clock is `clock.now`, with the plans given. */
const simulate = (plans = {}) => resetOrderSimulation({ now: () => clock.now, plans });
const setVisibility = (state) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
};

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  resetScenario();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  ORDER_POLLING.intervalMs = INTERVAL;
  ORDER_POLLING.maxIntervalMs = INTERVAL * 4;
  clock = { now: 0 };
  simulate({});
  requests = [];
  server.events.on('request:start', observe);
});
afterEach(() => {
  server.events.removeListener('request:start', observe);
  Object.assign(ORDER_POLLING, defaults);
  delete document.visibilityState;
  resetScenario();
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const ERROR = (status = 503) => HttpResponse.json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'raw server text', details: [], requestId: 'r-1' } }, { status });
const sleep = (ms) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const main = () => within(screen.getByRole('main'));
const card = (name) => screen.getByRole('region', { name });
const heading = (name) => screen.findByRole('heading', { level: 1, name });
const orderJson = (id, over = {}) => ({
  orderId: id, accountId: 1, paperRunId: 2, instrumentId: 1, symbol: 'BNSA', side: 'SELL', orderType: 'LIMIT', quantity: 300, limitPrice: '5600.00', timeInForce: 'DAY', status: 'WORKING', version: 3,
  sessionDate: '2026-12-10', expiresAt: '2026-12-10T09:00:00Z', submittedAt: '2026-12-10T04:00:00Z', queuedAt: null, cancelRequestedAt: null, terminalReasonCode: null, filledQuantity: 0, ...over,
});
const statusOf = () => within(screen.getByRole('main')).getAllByText(/^(Menunggu|Terisi sebagian|Terisi|Dibatalkan|Ditolak|Kedaluwarsa|Dalam antrean|Menunggu konfirmasi|Hasil belum pasti|Status belum dikenal)$/)[0].textContent; // the badge at the top; the history below may use the same word
const tick = (ms) => { clock.now = ms; };
const quiet = async (counter, ms = INTERVAL * 5) => {
  const before = counter();
  await sleep(ms);
  return counter() - before;
};

describe('the order detail follows the order while it is not finished', () => {
  it('QUEUED to PENDING_ACK to WORKING: the status changes on screen by itself, and the poll does NOT repeat the first read at once', async () => {
    simulate({ 10: [{ afterMs: 1000, to: 'PENDING_ACK' }, { afterMs: 2000, to: 'WORKING' }] });
    renderApp('/app/orders/10', { user: CUSTOMER });
    await heading('Order / 0010');
    expect(statusOf()).toBe('Dalam antrean');
    tick(1500);
    await waitFor(() => expect(statusOf()).toBe('Menunggu konfirmasi'));
    tick(2500);
    await waitFor(() => expect(statusOf()).toBe('Menunggu'));
    expect(orderHits(10).length).toBeGreaterThan(2);
  });

  it('WORKING to PARTIALLY_FILLED to FILLED: the status and the filled quantity follow; at FILLED the polling STOPS (no more requests, no timer)', async () => {
    simulate({ 8: [{ afterMs: 1000, to: 'PARTIALLY_FILLED', filledQuantity: 100 }, { afterMs: 2000, to: 'FILLED', filledQuantity: 300 }] });
    renderApp('/app/orders/8', { user: CUSTOMER });
    await heading('Order / 0008');
    expect(statusOf()).toBe('Menunggu');
    await waitFor(() => expect(within(card('Ringkasan order')).getByText('Terisi 0 dari 3 lot')).toBeInTheDocument());
    tick(1500);
    await waitFor(() => expect(statusOf()).toBe('Terisi sebagian'));
    expect(within(card('Ringkasan order')).getByText('Terisi 1 dari 3 lot')).toBeInTheDocument();
    tick(2500);
    await waitFor(() => expect(statusOf()).toBe('Terisi'));
    expect(within(card('Ringkasan order')).getByText('Terisi 3 dari 3 lot')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Batalkan/ })).not.toBeInTheDocument();
    expect(await quiet(() => orderHits(8).length)).toBe(0); // finished: nothing more is asked
  });

  it('WORKING to CANCELED (as the mock simulation has it): "Dibatalkan", never "Dibatalkan sebagian"; polling stops at once', async () => {
    simulate({ 8: [{ afterMs: 1000, to: 'CANCELED' }] });
    renderApp('/app/orders/8', { user: CUSTOMER });
    await heading('Order / 0008');
    tick(1500);
    await waitFor(() => expect(statusOf()).toBe('Dibatalkan'));
    expect(document.body.textContent).not.toMatch(/Dibatalkan sebagian/);
    expect(await quiet(() => orderHits(8).length)).toBe(0);
  });

  it.each([['FILLED', 3], ['EXPIRED', 4], ['REJECTED', 5], ['CANCELED', 6]])('an order that is already %s is read ONCE and never polled', async (status, id) => {
    renderApp(`/app/orders/${id}`, { user: CUSTOMER });
    await heading(`Order / 000${id}`);
    expect(await quiet(() => orderHits(id).length)).toBe(0);
    expect(orderHits(id)).toHaveLength(1);
    expect(status).toBeTruthy();
  });

  it('UNKNOWN is NOT finished: it stays "Hasil belum pasti" (never a success or a failure), has no cancel button, and is polled for as long as it stays UNKNOWN', async () => {
    renderApp('/app/orders/11', { user: CUSTOMER });
    await heading('Order / 0011');
    expect(statusOf()).toBe('Hasil belum pasti');
    await sleep(INTERVAL * 6);
    expect(orderHits(11).length).toBeGreaterThanOrEqual(4);
    expect(statusOf()).toBe('Hasil belum pasti');
    expect(screen.queryByRole('button', { name: /Batalkan/ })).not.toBeInTheDocument();
    expect(main().queryByText(/^(Terisi|Ditolak|Dibatalkan|Kedaluwarsa)$/)).not.toBeInTheDocument();
  });

  it('UNKNOWN that later resolves to a finished status is shown as that, and the polling stops there', async () => {
    simulate({ 11: [{ afterMs: 1000, to: 'REJECTED' }] });
    renderApp('/app/orders/11', { user: CUSTOMER });
    await heading('Order / 0011');
    tick(1500);
    await waitFor(() => expect(statusOf()).toBe('Ditolak'));
    expect(await quiet(() => orderHits(11).length)).toBe(0);
  });

  it('a status this screen does not know is "Status belum dikenal" and IS polled (it is never taken for finished); when it later becomes FILLED the polling stops', async () => {
    let status = 'SOMETHING_NEW';
    server.use(http.get('*/api/v1/orders/8', () => HttpResponse.json(orderJson(8, { status, filledQuantity: status === 'FILLED' ? 300 : 0 }))));
    renderApp('/app/orders/8', { user: CUSTOMER });
    await heading('Order / 0008');
    expect(statusOf()).toBe('Status belum dikenal');
    await sleep(INTERVAL * 5);
    expect(orderHits(8).length).toBeGreaterThanOrEqual(3);
    expect(screen.queryByRole('button', { name: /Batalkan/ })).not.toBeInTheDocument();
    status = 'FILLED';
    await waitFor(() => expect(statusOf()).toBe('Terisi'));
    expect(await quiet(() => orderHits(8).length)).toBe(0);
  });

  it('a read that is slower than the interval never overlaps another: one request at a time, and the next wait starts when the answer arrived', async () => {
    let inFlight = 0;
    let most = 0;
    server.use(http.get('*/api/v1/orders/8', async () => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      await delay(INTERVAL * 3);
      inFlight -= 1;
      return undefined;
    }));
    renderApp('/app/orders/8', { user: CUSTOMER });
    await heading('Order / 0008');
    await sleep(INTERVAL * 14);
    expect(most).toBe(1);
    expect(orderHits(8).length).toBeGreaterThanOrEqual(3);
    expect(orderHits(8).length).toBeLessThanOrEqual(6); // with a wait of one interval after each answer of three intervals, about one read per four intervals
  });

  it('an answer that is late for an order the screen has left is never shown (order 8 is slow; the customer moved to order 9)', async () => {
    server.use(http.get('*/api/v1/orders/8', async () => { await delay(INTERVAL * 8); return undefined; }));
    const user = userEvent.setup();
    renderApp('/app/orders/8', { user: CUSTOMER });
    await waitFor(() => expect(orderHits(8).length).toBe(1));
    await user.click(within(screen.getByRole('navigation', { name: 'Navigasi utama' })).getByRole('link', { name: 'Order' }));
    const table = await within(screen.getByRole('region', { name: 'Daftar order' })).findByRole('table');
    await user.click(within(await within(table).findByRole('row', { name: /0009/ })).getByRole('link'));
    await heading('Order / 0009');
    await sleep(INTERVAL * 12);
    expect(main().queryByText('Jual BNSA')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: 'Order / 0008' })).not.toBeInTheDocument();
    expect(card('Beli TLNK')).toBeInTheDocument();
  });
});

describe('the first poll is one interval after the first read (never a duplicate read at once)', () => {
  it('detail and list: with a long interval exactly ONE request is made after the screen has loaded', async () => {
    ORDER_POLLING.intervalMs = 60_000;
    ORDER_POLLING.maxIntervalMs = 60_000;
    const user = userEvent.setup();
    renderApp('/app/orders/10', { user: CUSTOMER });
    await heading('Order / 0010');
    await sleep(300);
    expect(orderHits(10)).toHaveLength(1);
    await user.click(within(screen.getByRole('navigation', { name: 'Navigasi utama' })).getByRole('link', { name: 'Order' }));
    await within(await within(screen.getByRole('region', { name: 'Daftar order' })).findByRole('table')).findAllByRole('row');
    await sleep(300);
    expect(listHits()).toHaveLength(1);
  });
});

describe('the lifecycle of the order detail poll', () => {
  it('J1 leaving the page stops the polling: no request for the order after the screen is gone, and no timer is left', async () => {
    const user = userEvent.setup();
    renderApp('/app/orders/8', { user: CUSTOMER });
    await heading('Order / 0008');
    await waitFor(() => expect(orderHits(8).length).toBeGreaterThanOrEqual(3));
    await user.click(within(screen.getByRole('navigation', { name: 'Navigasi utama' })).getByRole('link', { name: 'Pasar' }));
    await sleep(INTERVAL); // a read that was on the wire may still have been counted
    expect(await quiet(() => orderHits(8).length, INTERVAL * 6)).toBe(0);
    expect(currentLocation()).toBe('/app/market');
  });

  it('J2 logout stops the polling: no private request after the session ended, and the late answer is not shown', async () => {
    renderApp('/app/orders/8', { user: CUSTOMER });
    await heading('Order / 0008');
    await waitFor(() => expect(orderHits(8).length).toBeGreaterThanOrEqual(2));
    act(() => useAuthStore.getState().clearSession());
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    await sleep(INTERVAL);
    const before = requests.filter((request) => !/^\/(auth\/|me$)/.test(request.path)).length;
    await sleep(INTERVAL * 6);
    expect(requests.filter((request) => !/^\/(auth\/|me$)/.test(request.path)).length).toBe(before);
    expect(document.body.textContent).not.toMatch(/BNSA|Ringkasan order/);
    expect(useWorkspaceStore.getState().accountId).toBeNull();
  });

  it('J5 order X to order Y: the polling of X stops, the polling of Y starts, and each read asks for its own order', async () => {
    const user = userEvent.setup();
    renderApp('/app/orders/8', { user: CUSTOMER });
    await heading('Order / 0008');
    await waitFor(() => expect(orderHits(8).length).toBeGreaterThanOrEqual(2));
    await user.click(within(screen.getByRole('navigation', { name: 'Navigasi utama' })).getByRole('link', { name: 'Order' }));
    const table = await within(screen.getByRole('region', { name: 'Daftar order' })).findByRole('table');
    await user.click(within(await within(table).findByRole('row', { name: /0009/ })).getByRole('link'));
    await heading('Order / 0009');
    await sleep(INTERVAL);
    const eight = orderHits(8).length;
    await sleep(INTERVAL * 6);
    expect(orderHits(8).length).toBe(eight);
    expect(orderHits(9).length).toBeGreaterThanOrEqual(3);
  });

  it('J4 the run changes: the polling of the old context stops, the order of the old run is "not found" in the new one, and nothing more is polled for it', async () => {
    renderApp('/app/orders/8', { user: CUSTOMER });
    await heading('Order / 0008');
    await waitFor(() => expect(orderHits(8).length).toBeGreaterThanOrEqual(2));
    act(() => {
      useWorkspaceStore.getState().setRuns(1, [{ paperRunId: 2, status: 'ACTIVE', startedAt: '2026-12-01T02:00:00Z' }, { paperRunId: 3, status: 'ARCHIVED', startedAt: '2026-11-01T02:00:00Z' }]);
      useWorkspaceStore.getState().selectRun(3);
    });
    expect(await heading('Order tidak ditemukan')).toBeInTheDocument();
    await sleep(INTERVAL);
    const count = orderHits(8).length;
    await sleep(INTERVAL * 6);
    expect(orderHits(8).length).toBe(count); // not found: nothing to follow
    expect(main().queryByText(/BNSA|Menunggu/)).not.toBeInTheDocument();
  });

  it('J3 the account changes: the old account\'s poll is dropped (its answer never shows) and the order of account 1 is "not found" for account 2', async () => {
    server.use(http.get('*/api/v1/accounts', () => HttpResponse.json({ data: [
      { accountId: 1, label: 'Akun A', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', activeRun: { paperRunId: 2, startedAt: '2026-12-01T02:00:00Z' } },
      { accountId: 2, label: 'Akun B', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', activeRun: { paperRunId: 5, startedAt: '2026-12-05T02:00:00Z' } },
    ] })));
    renderApp('/app/orders/8', { user: CUSTOMER });
    await heading('Order / 0008');
    await waitFor(() => expect(orderHits(8).length).toBeGreaterThanOrEqual(2));
    act(() => { useWorkspaceStore.getState().selectAccount(2); });
    expect(await heading('Order tidak ditemukan')).toBeInTheDocument();
    await sleep(INTERVAL);
    const count = orderHits(8).length;
    expect(await quiet(() => orderHits(8).length, INTERVAL * 6)).toBe(0);
    expect(count).toBeGreaterThan(0);
  });

  it('J6 a hidden tab stops the polling (no request while hidden); J7 becoming visible reads AT ONCE (not after an interval) and then continues, with one read at a time', async () => {
    renderApp('/app/orders/8', { user: CUSTOMER });
    await heading('Order / 0008');
    await waitFor(() => expect(orderHits(8).length).toBeGreaterThanOrEqual(2));
    setVisibility('hidden');
    await sleep(INTERVAL);
    expect(await quiet(() => orderHits(8).length, INTERVAL * 8)).toBe(0);
    const before = orderHits(8).length;
    setVisibility('visible');
    await waitFor(() => expect(orderHits(8).length).toBeGreaterThan(before), { timeout: 2000 }); // the resume read (its "at once" timing is proven in createPoller.test)
    await waitFor(() => expect(orderHits(8).length).toBeGreaterThan(before + 1), { timeout: 2000 });
  });

  it('J9 a failing server is not hammered: the wait doubles after each failure up to a cap (no storm), the last status stays, and the screen says it may be out of date', async () => {
    let failing = false;
    server.use(http.get('*/api/v1/orders/8', () => (failing ? ERROR(500) : undefined)));
    renderApp('/app/orders/8', { user: CUSTOMER });
    await heading('Order / 0008');
    await waitFor(() => expect(orderHits(8).length).toBeGreaterThanOrEqual(2));
    failing = true;
    await waitFor(() => expect(screen.getByText('Pembaruan status order terakhir gagal. Status di bawah mungkin sudah tidak terbaru.')).toBeInTheDocument());
    const startCount = orderHits(8).length;
    await sleep(INTERVAL * 11); // without a backoff this would be about 11 more reads
    expect(orderHits(8).length - startCount).toBeLessThanOrEqual(5);
    expect(statusOf()).toBe('Menunggu'); // the last known status: a failed poll does not change it
    expect(document.body.textContent).not.toMatch(/raw server text|SERVICE_UNAVAILABLE/);
    expect(card('Ringkasan order')).toBeInTheDocument(); // the screen did not crash or go away
  });

  it.each([[429, 'TOO_MANY_REQUESTS'], [503, 'DATABASE_BUSY']])('HTTP %i with Retry-After: the next poll waits at least what the server asked (here 1 s, longer than the backoff), through the real transport', async (status, code) => {
    let failing = false;
    server.use(http.get('*/api/v1/orders/8', () => (failing ? HttpResponse.json({ error: { code, message: 'raw server text', details: [], requestId: 'r-2' } }, { status, headers: { 'Retry-After': '1' } }) : undefined)));
    renderApp('/app/orders/8', { user: CUSTOMER });
    await heading('Order / 0008');
    await waitFor(() => expect(orderHits(8).length).toBeGreaterThanOrEqual(2));
    failing = true;
    await screen.findByText('Pembaruan status order terakhir gagal. Status di bawah mungkin sudah tidak terbaru.');
    const atFailure = orderHits(8).length;
    await sleep(800); // plain backoff (120 ms) would have read several more times in this window
    expect(orderHits(8).length).toBe(atFailure);
    expect(statusOf()).toBe('Menunggu');
    expect(document.body.textContent).not.toMatch(/raw server text|TOO_MANY|DATABASE_BUSY/);
  });

  it('a failed poll is recovered by the next good one (the warning goes), and "Muat ulang" reads at once', async () => {
    let failing = true;
    server.use(http.get('*/api/v1/orders/8', ({ request }) => (failing && request.headers.get('x-first') !== 'y' ? ERROR(500) : undefined)));
    simulate({ 8: [{ afterMs: 1000, to: 'PARTIALLY_FILLED', filledQuantity: 100 }] });
    failing = false;
    renderApp('/app/orders/8', { user: CUSTOMER });
    await heading('Order / 0008');
    failing = true;
    await screen.findByText('Pembaruan status order terakhir gagal. Status di bawah mungkin sudah tidak terbaru.');
    tick(1500);
    const before = orderHits(8).length;
    failing = false;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Muat ulang' }));
    await waitFor(() => expect(statusOf()).toBe('Terisi sebagian'));
    expect(orderHits(8).length).toBeGreaterThan(before);
    expect(screen.queryByText(/Pembaruan status order terakhir gagal/)).not.toBeInTheDocument();
  });

  it('a poll that answers about ANOTHER order than the one asked is refused like a failure: the other order is never shown, the last status stays', async () => {
    let wrong = false;
    server.use(http.get('*/api/v1/orders/8', () => (wrong ? HttpResponse.json(orderJson(9, { symbol: 'OTHER-9', status: 'FILLED' })) : undefined)));
    renderApp('/app/orders/8', { user: CUSTOMER });
    await heading('Order / 0008');
    wrong = true;
    await screen.findByText('Pembaruan status order terakhir gagal. Status di bawah mungkin sudah tidak terbaru.');
    expect(statusOf()).toBe('Menunggu');
    expect(document.body.textContent).not.toMatch(/OTHER-9/);
  });

  it('a poll that answers with an order of ANOTHER ACCOUNT turns the screen into "not found": nothing of it is shown, and the polling stops', async () => {
    let other = false;
    server.use(http.get('*/api/v1/orders/8', () => (other ? HttpResponse.json(orderJson(8, { accountId: 99, symbol: 'SECRET-9' })) : undefined)));
    renderApp('/app/orders/8', { user: CUSTOMER });
    await heading('Order / 0008');
    other = true;
    expect(await heading('Order tidak ditemukan')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/SECRET-9/);
    expect(await quiet(() => orderHits(8).length, INTERVAL * 6)).toBe(0);
  });

  it('events and fills stay "not available" while the status is polled: no event is made up from a status change', async () => {
    let status = 'WORKING';
    server.use(http.get('*/api/v1/orders/8', () => HttpResponse.json({ ...findOrder(8), status, filledQuantity: status === 'WORKING' ? 0 : 100 }))); // an answer without the parts of the detail
    renderApp('/app/orders/8', { user: CUSTOMER });
    await heading('Order / 0008');
    status = 'PARTIALLY_FILLED';
    tick(1500);
    await waitFor(() => expect(statusOf()).toBe('Terisi sebagian'));
    expect(card('Riwayat kejadian')).toHaveTextContent('Riwayat kejadian order ini belum tersedia.');
    expect(card('Isian (fill)')).toHaveTextContent('Isian order ini belum tersedia.');
    expect(card('Dana untuk order ini')).toHaveTextContent('Rincian dana untuk order ini belum tersedia.');
    expect(hits('/orders/8/events').length + hits('/orders/8/fills').length).toBe(0);
  });

  it('reads only: every poll is a GET with the Bearer token, nothing is written or stored, and no cancellation is sent', async () => {
    renderApp('/app/orders/8', { user: CUSTOMER });
    await heading('Order / 0008');
    await waitFor(() => expect(orderHits(8).length).toBeGreaterThanOrEqual(4));
    for (const request of orderHits(8)) {
      expect(request.method).toBe('GET');
      expect(request.authorization).toBe(currentBearer());
      expect(request.search).toBe('');
    }
    expect(requests.filter((request) => request.method !== 'GET' && !/^\/auth\//.test(request.path))).toEqual([]);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.body.textContent).not.toMatch(/test-only-token|Bearer|refresh token|cookie/i);
  });
});

describe('the order list follows its page while some order is not finished', () => {
  const list = () => screen.getByRole('region', { name: 'Daftar order' });
  const rows = async () => (await within(await within(list()).findByRole('table')).findAllByRole('row')).slice(1);
  const rowOf = async (number) => (await rows()).find((row) => within(row).getByRole('rowheader').textContent === number);
  const wordOf = async (number) => within(await rowOf(number)).getAllByText(/^(Menunggu|Terisi sebagian|Terisi|Dibatalkan|Ditolak|Kedaluwarsa|Dalam antrean|Menunggu konfirmasi|Hasil belum pasti)$/)[0].textContent;

  it('the statuses on the page change by themselves; ONE read of the page per poll (never one per row); the address and the page are not touched; the sentence about updating is shown only while it polls', async () => {
    simulate({ 8: [{ afterMs: 1000, to: 'PARTIALLY_FILLED', filledQuantity: 100 }, { afterMs: 2000, to: 'FILLED', filledQuantity: 300 }], 10: [{ afterMs: 1000, to: 'PENDING_ACK' }] });
    renderApp('/app/orders', { user: CUSTOMER });
    expect(await wordOf('0008')).toBe('Menunggu');
    expect(await wordOf('0010')).toBe('Dalam antrean');
    expect(await within(list()).findByText('Status diperbarui otomatis selama ada order terbuka.')).toBeInTheDocument();
    tick(1500);
    await waitFor(async () => expect(await wordOf('0008')).toBe('Terisi sebagian'));
    expect(await wordOf('0010')).toBe('Menunggu konfirmasi');
    expect(within(await rowOf('0008')).getByText('1 dari 3 lot')).toBeInTheDocument();
    tick(2500);
    await waitFor(async () => expect(await wordOf('0008')).toBe('Terisi'));
    expect(currentLocation()).toBe('/app/orders');
    expect(requests.filter((request) => /^\/orders\/\d+$/.test(request.path))).toEqual([]); // the rows are not polled one by one
    for (const request of listHits()) expect(request.search).toBe('?accountId=1&paperRunId=2&page=1&pageSize=10');
  });

  it('every order of the page finished: the polling stops and the sentence goes (a page of finished orders is left alone)', async () => {
    renderApp('/app/orders?status=FILLED', { user: CUSTOMER });
    await rows();
    expect(listHits()).toHaveLength(1);
    expect(within(list()).queryByText('Status diperbarui otomatis selama ada order terbuka.')).not.toBeInTheDocument();
    expect(await quiet(() => listHits().length)).toBe(0);
  });

  it('the last open order finishes: the page is updated once more and then the polling stops', async () => {
    server.use(http.get('*/api/v1/orders', ({ request }) => {
      const url = new URL(request.url);
      const status = url.searchParams.get('status');
      const finished = clock.now >= 1000;
      const data = [orderJson(2, { status: 'FILLED', filledQuantity: 300 }), orderJson(1, finished ? { status: 'FILLED', filledQuantity: 300 } : {})].filter((item) => status === null || item.status === status);
      return HttpResponse.json({ data, page: 1, pageSize: 10, total: data.length, paperRunId: 2 });
    }));
    renderApp('/app/orders', { user: CUSTOMER });
    expect(await wordOf('0001')).toBe('Menunggu');
    tick(1500);
    await waitFor(async () => expect(await wordOf('0001')).toBe('Terisi'));
    await waitFor(() => expect(within(list()).queryByText('Status diperbarui otomatis selama ada order terbuka.')).not.toBeInTheDocument());
    expect(await quiet(() => listHits().length)).toBe(0);
  });

  it('with a status filter, an order that moves out of the filter LEAVES the list (the list never contradicts the filter), the total changes, and the address and page are NOT changed', async () => {
    simulate({ 8: [{ afterMs: 1000, to: 'FILLED', filledQuantity: 300 }] });
    renderApp('/app/orders?status=WORKING', { user: CUSTOMER });
    expect((await rows()).map((row) => within(row).getByRole('rowheader').textContent)).toEqual(['0008']);
    expect(await within(list()).findByText('Menampilkan 1–1 dari 1 order di run 2, halaman 1 dari 1')).toBeInTheDocument();
    tick(1500);
    expect(await within(list()).findByText('Tidak ada order dengan status ini.')).toBeInTheDocument();
    expect(currentLocation()).toBe('/app/orders?status=WORKING'); // no silent navigation
    expect(within(list()).getByRole('combobox', { name: 'Status' })).toHaveValue('WORKING');
    expect(within(list()).queryByText('0008')).not.toBeInTheDocument();
    expect(await quiet(() => listHits().length)).toBeLessThanOrEqual(1); // nothing open is left on the page: polling stopped
  });

  it('a polled page that becomes empty because it is beyond the last page says so (it is not moved to another page)', async () => {
    let total = 12;
    server.use(http.get('*/api/v1/orders', ({ request }) => {
      const page = Number(new URL(request.url).searchParams.get('page'));
      const all = Array.from({ length: total }, (_, index) => orderJson(total - index));
      return HttpResponse.json({ data: all.slice((page - 1) * 10, page * 10), page, pageSize: 10, total, paperRunId: 2 });
    }));
    renderApp('/app/orders?page=2', { user: CUSTOMER });
    expect((await rows()).length).toBe(2);
    total = 8;
    expect(await within(list()).findByText('Halaman ini tidak berisi order.')).toBeInTheDocument();
    expect(currentLocation()).toBe('/app/orders?page=2');
  });

  it('the page and the filter in the address are kept by the polling: page 2 of the filter is read again, never page 1 or another filter', async () => {
    server.use(http.get('*/api/v1/orders', ({ request }) => {
      const url = new URL(request.url);
      const page = Number(url.searchParams.get('page'));
      const status = url.searchParams.get('status');
      const all = Array.from({ length: 25 }, (_, index) => orderJson(25 - index, { status: 'WORKING' }));
      const visible = status === null || status === 'WORKING' ? all : [];
      return HttpResponse.json({ data: visible.slice((page - 1) * 10, page * 10), page, pageSize: 10, total: visible.length, paperRunId: 2 });
    }));
    renderApp('/app/orders?status=WORKING&page=2', { user: CUSTOMER });
    await rows();
    await waitFor(() => expect(listHits().length).toBeGreaterThanOrEqual(4));
    for (const request of listHits()) expect(request.search).toBe('?accountId=1&paperRunId=2&status=WORKING&page=2&pageSize=10');
    expect(currentLocation()).toBe('/app/orders?status=WORKING&page=2');
  });

  it('changing the filter while a poll of the old one is on the wire: the old answer never replaces the new list, and the old poll stops', async () => {
    let slow = true;
    server.use(http.get('*/api/v1/orders', async ({ request }) => {
      const status = new URL(request.url).searchParams.get('status');
      if (status === null && slow && clock.now > 0) await delay(INTERVAL * 6);
      return HttpResponse.json({ data: [orderJson(status === null ? 1 : 2, { status: status ?? 'WORKING' })], page: 1, pageSize: 10, total: 1, paperRunId: 2 });
    }));
    const user = userEvent.setup();
    renderApp('/app/orders', { user: CUSTOMER });
    await rows();
    clock.now = 1; // the polls of "all" are slow from now on
    await waitFor(() => expect(listHits().length).toBeGreaterThanOrEqual(2));
    await user.selectOptions(within(list()).getByRole('combobox', { name: 'Status' }), 'WORKING');
    await waitFor(async () => expect((await rows()).map((row) => within(row).getByRole('rowheader').textContent)).toEqual(['0002']));
    slow = false;
    await sleep(INTERVAL * 10);
    expect((await rows()).map((row) => within(row).getByRole('rowheader').textContent)).toEqual(['0002']);
    expect(within(list()).getByRole('combobox', { name: 'Status' })).toHaveValue('WORKING');
  });

  it('UNKNOWN on the page keeps the page polling (it is not finished); a status that is not known does too', async () => {
    renderApp('/app/orders?status=UNKNOWN', { user: CUSTOMER });
    expect(await wordOf('0011')).toBe('Hasil belum pasti');
    await sleep(INTERVAL * 6);
    expect(listHits().length).toBeGreaterThanOrEqual(4);
    expect(await wordOf('0011')).toBe('Hasil belum pasti');
  });

  it('a failing poll keeps the page on screen, says it may be out of date, backs off (no storm), and a later good poll clears the warning', async () => {
    let failing = false;
    server.use(http.get('*/api/v1/orders', () => (failing ? ERROR(503) : undefined)));
    renderApp('/app/orders', { user: CUSTOMER });
    expect(await wordOf('0008')).toBe('Menunggu');
    failing = true;
    await within(list()).findByText('Pembaruan terakhir gagal. Daftar di bawah mungkin sudah tidak terbaru.');
    expect(await wordOf('0008')).toBe('Menunggu');
    const start = listHits().length;
    await sleep(INTERVAL * 11);
    expect(listHits().length - start).toBeLessThanOrEqual(5);
    expect(document.body.textContent).not.toMatch(/raw server text|SERVICE_UNAVAILABLE/);
    failing = false;
    await waitFor(() => expect(within(list()).queryByText(/Pembaruan terakhir gagal/)).not.toBeInTheDocument(), { timeout: 3000 });
    expect(within(list()).queryByRole('button', { name: 'Coba lagi' })).not.toBeInTheDocument();
  });

  it('leaving the page stops the polling; logging out stops it; a hidden tab stops it and a visible one reads at once', async () => {
    const user = userEvent.setup();
    renderApp('/app/orders', { user: CUSTOMER });
    await rows();
    await waitFor(() => expect(listHits().length).toBeGreaterThanOrEqual(3));
    setVisibility('hidden');
    await sleep(INTERVAL);
    expect(await quiet(() => listHits().length, INTERVAL * 6)).toBe(0);
    const before = listHits().length;
    setVisibility('visible');
    await waitFor(() => expect(listHits().length).toBeGreaterThan(before), { timeout: 2000 });
    await user.click(within(screen.getByRole('navigation', { name: 'Navigasi utama' })).getByRole('link', { name: 'Pasar' }));
    await sleep(INTERVAL);
    expect(await quiet(() => listHits().length, INTERVAL * 6)).toBe(0);
    await user.click(within(screen.getByRole('navigation', { name: 'Navigasi utama' })).getByRole('link', { name: 'Order' }));
    await rows();
    await waitFor(() => expect(listHits().length).toBeGreaterThan(0));
    act(() => useAuthStore.getState().clearSession());
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    await sleep(INTERVAL);
    const after = listHits().length;
    expect(await quiet(() => listHits().length, INTERVAL * 6)).toBe(0);
    expect(after).toBeGreaterThan(0);
  });

  it('an empty page is not polled; no account or no run means no list request at all', async () => {
    server.use(http.get('*/api/v1/orders', () => HttpResponse.json({ data: [], page: 1, pageSize: 10, total: 0, paperRunId: 2 })));
    renderApp('/app/orders', { user: CUSTOMER });
    expect(await within(list()).findByText('Belum ada order pada run ini.')).toBeInTheDocument();
    expect(await quiet(() => listHits().length)).toBe(0);
    expect(listHits()).toHaveLength(1);
  });

  it('the run changes: the polling of the old run stops and the new run is read with ITS run id; the old run\'s poll never shows in the new one', async () => {
    renderApp('/app/orders', { user: CUSTOMER });
    expect(await wordOf('0008')).toBe('Menunggu');
    await waitFor(() => expect(listHits().length).toBeGreaterThanOrEqual(2));
    act(() => {
      useWorkspaceStore.getState().setRuns(1, [{ paperRunId: 2, status: 'ACTIVE', startedAt: '2026-12-01T02:00:00Z' }, { paperRunId: 1, status: 'ARCHIVED', startedAt: '2026-11-01T02:00:00Z' }]);
      useWorkspaceStore.getState().selectRun(1);
    });
    await waitFor(async () => expect((await rows()).map((row) => within(row).getByRole('rowheader').textContent)).toEqual(['0002', '0001']));
    await sleep(INTERVAL * 4);
    expect((await rows()).map((row) => within(row).getByRole('rowheader').textContent)).toEqual(['0002', '0001']); // run 1 holds finished orders only: no polling, and no order of run 2
    const lastRun = listHits().at(-1).search;
    expect(lastRun).toContain('paperRunId=1');
    expect(listHits().filter((request) => request.search.includes('paperRunId=2')).length).toBeGreaterThan(0);
  });
});
