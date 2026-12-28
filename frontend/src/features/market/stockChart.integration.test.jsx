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
import { currentBearer, currentLocation, renderApp } from '../../test/routerHelpers.jsx';

/**
 * The chart of Detail saham (Batch 10c) with its data layer, through the real route tree, guard, read hooks, authenticated read transport and the mock API (MSW).
 * jsdom evidence, not a browser, and the mock API is not the real backend.
 */
setupMockServer();

let requests;
const observe = ({ request }) => {
  const url = new URL(request.url);
  requests.push({ method: request.method, path: url.pathname.replace('/api/v1', ''), search: url.search, authorization: request.headers.get('Authorization') });
};
// The Pantauan strip of the layout (GET /watchlists, Batch 10d) is tested in pantauan.integration.test.jsx; it is not one of the page's own reads.
const dataRequests = () => requests.filter((request) => !/^\/(auth\/|me$|watchlists$)/.test(request.path));
const barsRequests = (id = null) => dataRequests().filter((request) => /\/bars$/.test(request.path) && (id === null || request.path === `/instruments/${id}/bars`));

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
const panel = () => screen.findByRole('region', { name: 'Grafik harga harian' });
const candles = (scope) => scope.querySelectorAll('svg[preserveAspectRatio] g').length;
const sleep = (ms) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const quoteJson = (over = {}) => ({ instrumentId: 1, symbol: 'BNSA', observedAt: '2026-12-10T07:05:00Z', asOf: '2026-12-10T07:06:00Z', lastPrice: '5500.00', tradingStatus: 'TRADING', isStale: false, ageSeconds: 60, maxQuoteAgeSeconds: 300, ...over });
const barJson = (over = {}) => ({ sessionDate: '2026-12-10', open: '5350.00', high: '5525.00', low: '5300.00', close: '5500.00', previousClose: '5350.00', lowerLimit: null, upperLimit: null, volume: 1000, turnover: '0.00', isFinal: false, revisionNo: 1, availableAt: '2026-12-10T07:05:00Z', ...over });
const barsJson = (id, list) => ({ instrumentId: id, symbol: `DEMO-${id}`, synthetic: true, from: '2026-11-01', to: '2026-12-10', asOf: '2026-12-10T07:06:00Z', data: list });

describe('the chart reads the bars of the contract', () => {
  it('1 bln is the contract\'s default read with NO parameters; 3 bln, 6 bln and 1 thn send `from` and `to` counted back from the `to` the server answered (90, 180, 365 days inclusive, inside the limit of 366)', async () => {
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    await waitFor(() => expect(candles(chart)).toBe(22));
    expect(barsRequests(1).map((request) => request.search)).toEqual(['']);
    for (const [label, from] of [['3 bln', '2026-09-12'], ['6 bln', '2026-06-14'], ['1 thn', '2025-12-11']]) {
      await user.click(within(chart).getByRole('button', { name: label }));
      await waitFor(() => expect(barsRequests(1).map((request) => request.search)).toContain(`?from=${from}&to=2026-12-10`));
      await waitFor(() => expect(within(chart).getByRole('button', { name: label })).toHaveAttribute('aria-pressed', 'true'));
    }
    for (const request of barsRequests(1).slice(1)) {
      const [from, to] = [...new URLSearchParams(request.search).values()];
      expect((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000).toBeLessThan(366); // the backend refuses 366 or more days apart
    }
    await waitFor(() => expect(candles(chart)).toBe(24)); // 1 thn: every bar the mock has
    expect(dataRequests().filter((request) => request.method !== 'GET')).toEqual([]);
    for (const request of barsRequests()) expect(request.authorization).toBe(currentBearer());
  });

  it('a range is asked for once per choice: choosing the same range again is no new request', async () => {
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    await waitFor(() => expect(candles(chart)).toBe(22));
    const before = barsRequests(1).length;
    expect(before).toBe(1); // one read feeds the 1 bln chart, the latest session and the server's day
    await user.click(within(chart).getByRole('button', { name: '1 bln' }));
    await sleep(100);
    expect(barsRequests(1)).toHaveLength(before);
  });

  it('the table alternative holds the same bars as the chart (22 rows for 1 bln), oldest first, and the last row is the session that is still running', async () => {
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    await waitFor(() => expect(candles(chart)).toBe(22));
    await user.click(within(chart).getByRole('button', { name: 'Tabel data' }));
    const rows = within(within(chart).getByRole('table')).getAllByRole('row');
    expect(rows).toHaveLength(23);
    expect(rows[1]).toHaveTextContent('11 Nov 2026');
    expect(rows.at(-1)).toHaveTextContent('10 Des 2026');
    expect(rows.at(-1)).toHaveTextContent('Berjalan');
  });

  it('the last price line is the quote\'s price and says so; the dashed line is not taken from the last bar', async () => {
    server.use(http.get('*/api/v1/instruments/1/quote', () => HttpResponse.json(quoteJson({ lastPrice: '5400.00' }))));
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    await waitFor(() => expect(candles(chart)).toBe(22));
    expect(within(chart).getByRole('group', { name: /Grafik harga BNSA/ })).toHaveAccessibleDescription(/harga terakhir 5\.400,00/);
  });
});

describe('the 1-minute view', () => {
  const minuteRequests = () => dataRequests().filter((request) => request.path === '/instruments/1/minute-bars');
  const size = (chart, name) => within(within(chart).getByRole('group', { name: 'Waktu per lilin' })).getByRole('button', { name });

  it('nothing is read by minute until it is chosen; then one read feeds the three ranges, and going back to 1 hari shows the daily chart again without a new read', async () => {
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    await waitFor(() => expect(candles(chart)).toBe(22));
    expect(minuteRequests()).toEqual([]);
    await user.click(size(chart, '1 menit'));
    expect(await screen.findByRole('region', { name: 'Grafik harga per menit' })).toBe(chart);
    await waitFor(() => expect(candles(chart)).toBe(60));
    await user.click(within(chart).getByRole('button', { name: '3 jam' }));
    expect(candles(chart)).toBe(180);
    await user.click(within(chart).getByRole('button', { name: '1 sesi' }));
    expect(candles(chart)).toBe(216); // 180 before the break and 36 after it
    expect(minuteRequests().map((request) => request.search)).toEqual(['']);
    await user.click(size(chart, '1 hari'));
    expect(candles(chart)).toBe(22);
    expect(barsRequests(1)).toHaveLength(1);
  });

  it('while it is shown, the minutes and the price are read again every minute; a failed one keeps the candles', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderApp('/app/market/1', { user: CUSTOMER });
      const chart = await panel();
      await user.click(size(chart, '1 menit'));
      await waitFor(() => expect(candles(chart)).toBe(60));
      const quotes = () => dataRequests().filter((request) => request.path === '/instruments/1/quote').length;
      const before = quotes();
      server.use(http.get('*/api/v1/instruments/1/minute-bars', () => ERROR(503)));
      await act(() => vi.advanceTimersByTimeAsync(60_500));
      await waitFor(() => expect(minuteRequests()).toHaveLength(2));
      expect(quotes()).toBe(before + 1);
      expect(candles(chart)).toBe(60);
      await user.click(size(chart, '1 hari'));
      await act(() => vi.advanceTimersByTimeAsync(130_000));
      expect(minuteRequests()).toHaveLength(2); // not shown, not read
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('empty, failing and retrying', () => {
  it('empty bars: "no history", the identity and the price are fine, and no flat line is drawn', async () => {
    server.use(http.get('*/api/v1/instruments/1/bars', () => HttpResponse.json(barsJson(1, []))));
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    expect(await within(chart).findByText('Riwayat harga harian belum tersedia')).toBeInTheDocument();
    expect(candles(chart)).toBe(0);
    expect(await within(await screen.findByRole('region', { name: 'Kutipan BNSA' })).findByText('5.500,00')).toBeInTheDocument();
  });

  it('empty by scenario (the mock\'s own empty state for market data) is the same: no chart, no error', async () => {
    server.use(http.get('*/api/v1/instruments/1/bars', () => HttpResponse.json(barsJson(1, []))));
    setScenario({ name: 'empty', domains: ['market'] });
    renderApp('/app/market/1', { user: CUSTOMER });
    expect(await within(await panel()).findByText('Riwayat harga harian belum tersedia')).toBeInTheDocument();
  });

  it('a failed chart is the chart\'s own: a safe sentence, one retry that asks for the bars of the CURRENT range only, and the rest of the page is unaffected', async () => {
    let fail = true;
    server.use(http.get('*/api/v1/instruments/1/bars', ({ request }) => (fail && !new URL(request.url).searchParams.has('from') ? ERROR(500, 'INTERNAL_ERROR') : undefined)));
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    expect(await within(chart).findByText('Grafik tidak dapat dimuat')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/raw server text|INTERNAL_ERROR/);
    expect(await within(await screen.findByRole('region', { name: 'Kutipan BNSA' })).findByText('5.500,00')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Posisi Anda' })).getByText('Posisi Anda')).toBeInTheDocument();
    const before = dataRequests().length;
    fail = false;
    await user.click(within(chart).getByRole('button', { name: 'Coba lagi' }));
    await waitFor(() => expect(candles(chart)).toBe(22));
    const after = dataRequests().slice(before);
    expect(after.map((request) => `${request.method} ${request.path}${request.search}`)).toEqual(['GET /instruments/1/bars']); // nothing else was asked again
  });

  it('bars that contradict themselves are "cannot be read": nothing is drawn, nothing is repaired', async () => {
    server.use(http.get('*/api/v1/instruments/1/bars', () => HttpResponse.json(barsJson(1, [barJson({ high: '5000.00' })]))));
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    expect(await within(chart).findByText('Grafik tidak dapat dimuat')).toBeInTheDocument();
    expect(within(chart).getByText(/tidak dapat dibaca/)).toBeInTheDocument();
    expect(candles(chart)).toBe(0);
  });

  it('a failed range keeps the other ranges available: choosing another asks again and shows it', async () => {
    server.use(http.get('*/api/v1/instruments/1/bars', ({ request }) => (new URL(request.url).searchParams.get('from') === '2026-09-12' ? ERROR(503) : undefined)));
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    await waitFor(() => expect(candles(chart)).toBe(22));
    await user.click(within(chart).getByRole('button', { name: '3 bln' }));
    expect(await within(chart).findByText('Grafik tidak dapat dimuat')).toBeInTheDocument();
    await user.click(within(chart).getByRole('button', { name: '1 thn' }));
    await waitFor(() => expect(candles(chart)).toBe(24));
  });

  it('bars of another instrument than the one asked are refused (never drawn under this name)', async () => {
    server.use(http.get('*/api/v1/instruments/1/bars', () => HttpResponse.json(barsJson(2, [barJson()]))));
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    expect(await within(chart).findByText('Grafik tidak dapat dimuat')).toBeInTheDocument();
    expect(candles(chart)).toBe(0);
  });
});

describe('context safety of the chart', () => {
  it('J2 range switching while a request is on the wire: only the newest range is shown; the late answer of the old range is dropped', async () => {
    let calls = 0;
    server.use(http.get('*/api/v1/instruments/1/bars', async ({ request }) => {
      const from = new URL(request.url).searchParams.get('from');
      if (from === '2026-09-12') { calls += 1; await delay(400); } // 3 bln is slow
      return undefined;
    }));
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    await waitFor(() => expect(candles(chart)).toBe(22));
    await user.click(within(chart).getByRole('button', { name: '3 bln' }));
    await waitFor(() => expect(calls).toBe(1));
    expect(within(chart).getByText('Memuat grafik…')).toBeInTheDocument(); // not the old chart
    expect(candles(chart)).toBe(0);
    await user.click(within(chart).getByRole('button', { name: '1 thn' }));
    await waitFor(() => expect(candles(chart)).toBe(24));
    await sleep(500); // the 3 bln answer arrives now
    expect(candles(chart)).toBe(24);
    expect(within(chart).getByRole('button', { name: '1 thn' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(chart).getByText('Perubahan 1 tahun')).toBeInTheDocument();
  });

  it('J1 instrument A to B while the bars of A are on the wire: the bars of A never reach the chart of B', async () => {
    server.use(http.get('*/api/v1/instruments/1/bars', async () => { await delay(500); return undefined; }));
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    await waitFor(() => expect(barsRequests(1).length).toBeGreaterThan(0));
    await user.click(within(screen.getByRole('navigation', { name: 'Navigasi utama' })).getByRole('link', { name: 'Pasar' }));
    const table = await within(await screen.findByRole('region', { name: 'Daftar saham' })).findByRole('table');
    await user.click(within(await within(table).findByRole('row', { name: /BMDK/ })).getByRole('link'));
    expect(currentLocation()).toBe('/app/market/2');
    const chart = await panel();
    await waitFor(() => expect(candles(chart)).toBe(22));
    const before = chart.innerHTML;
    await sleep(600); // A answers now
    expect(chart.innerHTML).toBe(before);
    expect(within(chart).getByRole('group', { name: /Grafik harga BMDK/ })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Grafik harga BNSA/);
    expect(barsRequests(2).length).toBeGreaterThan(0);
  });

  it('the range choice does not leak from one instrument to the next (a new instrument starts on 1 bln)', async () => {
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    await user.click(within(chart).getByRole('button', { name: '1 thn' }));
    await waitFor(() => expect(candles(chart)).toBe(24));
    await user.click(within(screen.getByRole('navigation', { name: 'Navigasi utama' })).getByRole('link', { name: 'Pasar' }));
    const table = await within(await screen.findByRole('region', { name: 'Daftar saham' })).findByRole('table');
    await user.click(within(await within(table).findByRole('row', { name: /TLNK/ })).getByRole('link'));
    const next = await panel();
    expect(within(next).getByRole('button', { name: '1 bln' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('J3 logout while the bars are on the wire: the private page goes, the late answer is never shown, and no chart remains', async () => {
    server.use(http.get('*/api/v1/instruments/1/bars', async () => { await delay(400); return undefined; }));
    renderApp('/app/market/1', { user: CUSTOMER });
    await waitFor(() => expect(barsRequests(1).length).toBeGreaterThan(0));
    act(() => useAuthStore.getState().clearSession());
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    await sleep(550);
    expect(document.body.textContent).not.toMatch(/BNSA|Grafik harga|5\.500/);
    expect(document.querySelectorAll('svg[preserveAspectRatio]')).toHaveLength(0);
  });

  it('J4 a second sign-in starts the chart clean: the new session reads the bars again with its own context', async () => {
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    await waitFor(() => expect(candles(chart)).toBe(22));
    const first = barsRequests(1).length;
    act(() => useAuthStore.getState().clearSession());
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    expect(document.querySelectorAll('svg[preserveAspectRatio]')).toHaveLength(0);
    act(() => useAuthStore.getState().setSession(sessionOf(CUSTOMER)));
    await act(async () => { document.body.innerHTML = ''; });
    renderApp('/app/market/1', { user: CUSTOMER });
    const again = await panel();
    await waitFor(() => expect(candles(again)).toBe(22));
    expect(barsRequests(1).length).toBeGreaterThan(first);
  });

  it('J5 the price and the bars are of the same instrument: the quote of B never colours the chart of A', async () => {
    server.use(
      http.get('*/api/v1/instruments/1/quote', () => HttpResponse.json(quoteJson({ instrumentId: 2, symbol: 'BMDK', lastPrice: '1250.00' }))),
    );
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    await waitFor(() => expect(candles(chart)).toBe(22)); // the chart does not depend on the quote at all
    expect(within(chart).getByRole('group', { name: /Grafik harga BNSA/ })).not.toHaveAccessibleDescription(/1\.250,00/);
    expect(within(screen.getByRole('main')).queryByText('1.250,00')).not.toBeInTheDocument(); // (the strip may show B's own price: it is B's quote)
  });

  it('J6 the chart does not depend on the paper run: the bars are public per instrument (no account or run in the request), and the account changing does not reload them', async () => {
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    await waitFor(() => expect(candles(chart)).toBe(22));
    for (const request of barsRequests()) expect(request.search).not.toMatch(/account|paperRun/);
    const before = barsRequests(1).length;
    const { useWorkspaceStore } = await import('../../stores/useWorkspaceStore.js');
    act(() => { useWorkspaceStore.getState().selectRun(useWorkspaceStore.getState().runId); });
    await sleep(150);
    expect(barsRequests(1)).toHaveLength(before);
    expect(candles(chart)).toBe(22);
  });
});

describe('the price change and the freshness of the quote', () => {
  it('the same trading day: the change is the quote against the bar\'s previous close, exactly, with the time of the price', async () => {
    renderApp('/app/market/1', { user: CUSTOMER });
    const summary = await screen.findByRole('region', { name: 'Kutipan BNSA' });
    expect(await within(summary).findByText('+150,00')).toBeInTheDocument();
    expect(within(summary).getByText('(+2,80%)')).toBeInTheDocument();
    expect(summary.textContent).toMatch(/Harga sintetis 10 Des 2026, 14.05 WIB/);
  });

  it('a quote of ANOTHER day than the latest bar gives no change (days are not mixed); the figures of today still follow the server day: "Perubahan belum tersedia"', async () => {
    server.use(http.get('*/api/v1/instruments/1/quote', () => HttpResponse.json(quoteJson({ observedAt: '2026-12-11T03:00:00Z', asOf: '2026-12-11T03:01:00Z' }))));
    renderApp('/app/market/1', { user: CUSTOMER });
    const summary = await screen.findByRole('region', { name: 'Kutipan BNSA' });
    await within(summary).findByText('5.500,00');
    await waitFor(() => expect(barsRequests(1).length).toBe(1));
    await sleep(150);
    expect(within(summary).getByText('Perubahan belum tersedia')).toBeInTheDocument();
    expect(summary.textContent).not.toMatch(/\+150|2,80/);
    const info = await screen.findByRole('region', { name: 'Harga hari ini dan aturan perdagangan' });
    expect(await within(info).findByText('Berjalan')).toBeInTheDocument(); // today is the SERVER's (the bars' `to`), not the quote's claim
  });

  it('a stale quote gives no change, and says the data may have changed', async () => {
    server.use(http.get('*/api/v1/instruments/1/quote', () => HttpResponse.json(quoteJson({ isStale: true, ageSeconds: 900 }))));
    renderApp('/app/market/1', { user: CUSTOMER });
    const summary = await screen.findByRole('region', { name: 'Kutipan BNSA' });
    await within(summary).findByText('5.500,00');
    await waitFor(() => expect(barsRequests(1).length).toBe(1));
    await sleep(150);
    expect(within(summary).getByRole('note')).toHaveTextContent(/Data mungkin sudah berubah/);
    expect(within(summary).getByText('Perubahan belum tersedia')).toBeInTheDocument();
    expect(screen.getByText('Umur harga 15 menit, batas 5 menit')).toBeInTheDocument();
  });

  it('a market that is CLOSED with a fresh quote is not stale: it keeps its change and shows no stale note', async () => {
    server.use(http.get('*/api/v1/instruments/1/quote', () => HttpResponse.json(quoteJson({ tradingStatus: 'CLOSED' }))));
    renderApp('/app/market/1', { user: CUSTOMER });
    const summary = await screen.findByRole('region', { name: 'Kutipan BNSA' });
    expect(await within(summary).findByText('Sesi tutup')).toBeInTheDocument();
    expect(await within(summary).findByText('+150,00')).toBeInTheDocument();
    expect(within(summary).queryByRole('note')).not.toBeInTheDocument();
  });

  it('a missing previous close gives no change; the two latest closes are never subtracted', async () => {
    server.use(http.get('*/api/v1/instruments/1/bars', () => HttpResponse.json(barsJson(1, [barJson({ sessionDate: '2026-12-09', close: '5350.00', previousClose: '5300.00', isFinal: true }), barJson({ previousClose: null })]))));
    renderApp('/app/market/1', { user: CUSTOMER });
    const summary = await screen.findByRole('region', { name: 'Kutipan BNSA' });
    await within(summary).findByText('5.500,00');
    await waitFor(() => expect(barsRequests(1).length).toBe(1));
    await sleep(150);
    expect(within(summary).getByText('Perubahan belum tersedia')).toBeInTheDocument();
    expect(summary.textContent).not.toMatch(/\+150|2,80/);
  });

  it('the quote without an age shows no age (nothing is made up)', async () => {
    server.use(http.get('*/api/v1/instruments/1/quote', () => HttpResponse.json(quoteJson({ isStale: true, ageSeconds: undefined }))));
    renderApp('/app/market/1', { user: CUSTOMER });
    await within(await screen.findByRole('region', { name: 'Kutipan BNSA' })).findByText('5.500,00');
    expect(screen.queryByText(/Umur harga/)).not.toBeInTheDocument();
  });

  it('the quote fails: the chart still comes (it never needed the quote), the change is "belum tersedia", and the identity stays', async () => {
    server.use(http.get('*/api/v1/instruments/1/quote', () => ERROR(500, 'INTERNAL_ERROR')));
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    await waitFor(() => expect(candles(chart)).toBe(22));
    expect(await screen.findByText('Harga BNSA belum dapat dimuat')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Kutipan BNSA' })).getAllByText('Belum tersedia').length).toBeGreaterThan(0);
    expect(within(chart).getByRole('group', { name: /Grafik harga BNSA/ })).not.toHaveAccessibleDescription(/harga terakhir/);
    expect(barsRequests(1).map((request) => request.search)).toEqual(['']);
  });
});

describe('the day the ranges count back from is the SERVER\'s, never this device\'s (Batch 10c follow-up)', () => {
  const asRequested = () => barsRequests(1).map((request) => request.search);

  it('the quote fails: 1 thn still works, from the server day the default read named', async () => {
    server.use(http.get('*/api/v1/instruments/1/quote', () => ERROR(500, 'INTERNAL_ERROR')));
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    await waitFor(() => expect(candles(chart)).toBe(22));
    await user.click(within(chart).getByRole('button', { name: '1 thn' }));
    await waitFor(() => expect(candles(chart)).toBe(24));
    expect(asRequested()).toEqual(['', '?from=2025-12-11&to=2026-12-10']);
  });

  it('an OLD quote timestamp changes nothing for the chart: the ranges follow the bars\' server day, and the change says it is not available', async () => {
    server.use(http.get('*/api/v1/instruments/1/quote', () => HttpResponse.json(quoteJson({ observedAt: '2026-10-01T03:00:00Z', asOf: '2026-10-01T03:01:00Z' }))));
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    await waitFor(() => expect(candles(chart)).toBe(22));
    await user.click(within(chart).getByRole('button', { name: '3 bln' }));
    await waitFor(() => expect(candles(chart)).toBe(24));
    expect(asRequested()).toEqual(['', '?from=2026-09-12&to=2026-12-10']);
    expect(within(await screen.findByRole('region', { name: 'Kutipan BNSA' })).getByText('Perubahan belum tersedia')).toBeInTheDocument();
  });

  it.each([
    ['a device clock AHEAD of the server by three weeks', '2027-01-03T10:00:00Z'],
    ['a device clock BEHIND the server by six months', '2026-06-10T10:00:00Z'],
    ['a device clock at 23:59 UTC, already tomorrow in Jakarta', '2026-12-10T23:59:00Z'],
  ])('%s: every request is exactly what a correct clock gives, and 1 thn is accepted', async (_name, clock) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(clock) });
    try {
      const user = userEvent.setup();
      renderApp('/app/market/1', { user: CUSTOMER });
      const chart = await panel();
      await waitFor(() => expect(candles(chart)).toBe(22));
      await user.click(within(chart).getByRole('button', { name: '1 thn' }));
      await waitFor(() => expect(candles(chart)).toBe(24));
      expect(asRequested()).toEqual(['', '?from=2025-12-11&to=2026-12-10']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('the server day can differ from the UTC date of its own clock: a server `to` of 11 Dec (Jakarta) is what 3 bln counts back from', async () => {
    server.use(http.get('*/api/v1/instruments/1/bars', ({ request }) => (new URL(request.url).searchParams.has('from') ? undefined : HttpResponse.json({ ...barsJson(1, [barJson({ sessionDate: '2026-12-11', previousClose: '5500.00', close: '5525.00' })]), from: '2026-11-12', to: '2026-12-11', asOf: '2026-12-10T23:30:00Z' }))));
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    await waitFor(() => expect(candles(chart)).toBe(1));
    await user.click(within(chart).getByRole('button', { name: '3 bln' }));
    await waitFor(() => expect(asRequested()).toContain('?from=2026-09-13&to=2026-12-11'));
  });

  it('the default read FAILS: 1 bln says so with a retry; a longer range says the reference is missing, sends NOTHING, and its retry asks for the default read again', async () => {
    let fail = true;
    server.use(http.get('*/api/v1/instruments/1/bars', ({ request }) => (fail && !new URL(request.url).searchParams.has('from') ? ERROR(503) : undefined)));
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    expect(await within(chart).findByText('Grafik tidak dapat dimuat')).toBeInTheDocument();
    await user.click(within(chart).getByRole('button', { name: '1 thn' }));
    expect(await within(chart).findByText('Rentang ini belum dapat ditampilkan')).toBeInTheDocument();
    expect(within(chart).getByText(/Tanggal acuan dari server belum diterima/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/raw server text|SERVICE_UNAVAILABLE/);
    expect(asRequested().filter((search) => search !== '')).toEqual([]); // nothing with a date was asked
    // a quick change of range while the reference is missing still sends nothing
    await user.click(within(chart).getByRole('button', { name: '6 bln' }));
    await user.click(within(chart).getByRole('button', { name: '1 thn' }));
    expect(asRequested().filter((search) => search !== '')).toEqual([]);
    fail = false;
    await user.click(within(chart).getByRole('button', { name: 'Coba lagi' }));
    await waitFor(() => expect(candles(chart)).toBe(24));
    expect(asRequested().filter((search) => search !== '')).toEqual(['?from=2025-12-11&to=2026-12-10']); // only the CURRENT range, once
    await user.click(within(chart).getByRole('button', { name: '1 bln' }));
    await waitFor(() => expect(candles(chart)).toBe(22));
  });

  it('an answer that does not name its dates still draws 1 bln, and a longer range is unavailable (no date is made up)', async () => {
    server.use(http.get('*/api/v1/instruments/1/bars', ({ request }) => {
      if (new URL(request.url).searchParams.has('from')) return undefined;
      const body = barsJson(1, [barJson()]);
      delete body.from;
      delete body.to;
      return HttpResponse.json(body);
    }));
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    await waitFor(() => expect(candles(chart)).toBe(1));
    await user.click(within(chart).getByRole('button', { name: '6 bln' }));
    expect(await within(chart).findByText('Rentang ini belum dapat ditampilkan')).toBeInTheDocument();
    expect(asRequested()).toEqual(['']);
  });

  it('a longer range that is on the wire when the session ends is dropped: nothing is drawn for the signed-out visitor', async () => {
    server.use(http.get('*/api/v1/instruments/1/bars', async ({ request }) => { if (new URL(request.url).searchParams.has('from')) await delay(400); return undefined; }));
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    await waitFor(() => expect(candles(chart)).toBe(22));
    await user.click(within(chart).getByRole('button', { name: '1 thn' }));
    await waitFor(() => expect(asRequested()).toContain('?from=2025-12-11&to=2026-12-10'));
    act(() => useAuthStore.getState().clearSession());
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    await sleep(550);
    expect(document.querySelectorAll('svg[preserveAspectRatio]')).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/BNSA|Grafik harga/);
  });

  it('A to B: the default read and the ranged read of A are dropped; B counts back from ITS OWN server day', async () => {
    server.use(http.get('*/api/v1/instruments/1/bars', async () => { await delay(500); return undefined; }));
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    await waitFor(() => expect(barsRequests(1).length).toBeGreaterThan(0));
    await user.click(within(screen.getByRole('navigation', { name: 'Navigasi utama' })).getByRole('link', { name: 'Pasar' }));
    const table = await within(await screen.findByRole('region', { name: 'Daftar saham' })).findByRole('table');
    await user.click(within(await within(table).findByRole('row', { name: /BMDK/ })).getByRole('link'));
    const chart = await panel();
    await waitFor(() => expect(candles(chart)).toBe(22));
    await user.click(within(chart).getByRole('button', { name: '3 bln' }));
    await waitFor(() => expect(candles(chart)).toBe(24));
    await sleep(600);
    expect(candles(chart)).toBe(24);
    expect(barsRequests(2).map((request) => request.search)).toEqual(['', '?from=2026-09-12&to=2026-12-10']);
    expect(barsRequests(1).every((request) => request.search === '')).toBe(true); // A never asked for a range
  });
});

describe('what the chart never does', () => {
  it('sends only GETs with the Bearer token, stores nothing, shows no token, and never asks for another interval or a search', async () => {
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    await waitFor(() => expect(candles(chart)).toBe(22));
    for (const request of dataRequests()) expect(request.method).toBe('GET');
    for (const request of barsRequests()) expect(request.search).not.toMatch(/interval|resolution|search|limit|page|to=/);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.body.textContent).not.toMatch(/test-only-token|Bearer|refresh token|cookie/i);
  });

  it('does not poll: no further bars request comes by itself', async () => {
    renderApp('/app/market/1', { user: CUSTOMER });
    const chart = await panel();
    await waitFor(() => expect(candles(chart)).toBe(22));
    await screen.findAllByText('10 lot (1.000 lembar)'); // the position chain (accounts, positions, performance) has finished too
    await screen.findByText('Ada di pantauan', {}, { timeout: 100 }).catch(() => {});
    const before = dataRequests().length;
    await sleep(600);
    expect(dataRequests()).toHaveLength(before);
  });
});
