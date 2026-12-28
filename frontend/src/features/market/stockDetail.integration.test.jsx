// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { resetScenario, setScenario } from '../../mocks/scenarios.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests, useWorkspaceStore } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER, STAFF, SYSTEM_USER } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentBearer, currentLocation, renderApp } from '../../test/routerHelpers.jsx';

/**
 * Detail saham with its data layer (Batch 10b), through the real route tree, guard, read hooks, authenticated read transport and the mock API (MSW).
 * jsdom evidence, not a browser, and the mock API is not the real backend.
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
const summary = (symbol) => screen.findByRole('region', { name: `Kutipan ${symbol}` });
const card = (name) => screen.getByRole('region', { name });
const sleep = (ms) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

describe('Detail saham reads what the contract offers, through the authenticated read transport', () => {
  it('shows the identity and the price the mock API answered, and the position of the selected account and run', async () => {
    renderApp('/app/market/1', { user: CUSTOMER });
    const quote = await summary('BNSA');
    expect(await within(quote).findByText('5.500,00')).toBeInTheDocument();
    expect(within(quote).getByText('PT Bank Nusa Sentosa Tbk (SIM)')).toBeInTheDocument();
    expect(within(quote).getByText('Sesi buka')).toBeInTheDocument();
    expect(await within(quote).findByText('+150,00')).toBeInTheDocument(); // the quote has no change field: it is the quote against the previous close of the SAME day's bar
    expect(within(quote).getByText('(+2,80%)')).toBeInTheDocument();
    expect(quote.textContent).toMatch(/Harga sintetis/);
    const position = card('Posisi Anda');
    expect(await within(position).findByText('10 lot (1.000 lembar)')).toBeInTheDocument();
    expect(within(position).getByText('7 lot (700 lembar)')).toBeInTheDocument(); // sellableQuantity of the contract
    expect(within(position).getByText('5.007,50')).toBeInTheDocument();
    expect(card('Harga hari ini dan aturan perdagangan').textContent).toMatch(/100 lembar/);
    expect(card('Harga hari ini dan aturan perdagangan').textContent).toMatch(/T\+2/);
  });

  it('requests exactly the contract endpoints for THIS instrument, once each, all GET, all with the Bearer token; the bars are the contract default read (no parameters); no orders, no watchlist', async () => {
    renderApp('/app/market/1', { user: CUSTOMER });
    await within(await summary('BNSA')).findByText('5.500,00');
    await within(card('Posisi Anda')).findByText('10 lot (1.000 lembar)');
    await within(card('Posisi Anda')).findByText(/\+/);
    expect(seen().sort()).toEqual([
      'GET /accounts',
      'GET /accounts/1/cash?paperRunId=2', // the ticket's one read of its own (buying power, Batch 13b)
      'GET /accounts/1/performance?paperRunId=2',
      'GET /accounts/1/positions?paperRunId=2',
      'GET /instruments/1',
      'GET /instruments/1/bars', // 1 bln AND the latest session AND the server's day: the contract's default (no parameters), so no date is computed here
      'GET /instruments/1/quote',
      'GET /me/preferences', // the layout: theme and language follow the account
    ]);
    for (const request of dataRequests()) expect(request.authorization, request.path).toBe(currentBearer());
    expect(dataRequests().filter((request) => request.method !== 'GET')).toEqual([]);
  });

  it('the chart is drawn from the bars the mock API answered: 22 candles (11 Nov to 10 Dec), the range switch on 1 bln, the table behind its toggle', async () => {
    renderApp('/app/market/1', { user: CUSTOMER });
    const panel = await screen.findByRole('region', { name: 'Grafik harga harian' });
    await waitFor(() => expect(panel.querySelectorAll('svg[preserveAspectRatio] g')).toHaveLength(22));
    expect(within(panel).getByRole('button', { name: '1 bln' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(panel).getByText('Perubahan 1 bulan')).toBeInTheDocument();
    expect(within(panel).queryByText('Riwayat harga harian belum tersedia')).not.toBeInTheDocument();
  });

  it('the order ticket takes text but sends nothing: every button disabled but the eye of the buying power and the − and + of a field, the order type only said, no form, no submit, no order request', async () => {
    renderApp('/app/market/1', { user: CUSTOMER });
    await summary('BNSA');
    const panel = card('Order BNSA');
    await waitFor(() => expect(within(panel).getByRole('textbox', { name: /^Jumlah \(lot\)/ })).toBeEnabled());
    const eye = await within(panel).findByRole('button', { name: 'Sembunyikan saldo' });
    for (const button of within(panel).getAllByRole('button')) if (button !== eye && !/^(Naikkan|Turunkan|Tambah|Kurangi)/.test(button.getAttribute('aria-label') ?? '')) expect(button).toBeDisabled();
    expect(within(panel).getByText('Jenis order').nextSibling).toHaveTextContent('Limit, berlaku hari ini');
    expect(screen.getByRole('main').querySelectorAll('form, [type="submit"]')).toHaveLength(0);
    expect(dataRequests().some((request) => /orders/.test(request.path) || request.method !== 'GET')).toBe(false);
  });

  it('the token is not stored or shown', async () => {
    renderApp('/app/market/1', { user: CUSTOMER });
    await within(await summary('BNSA')).findByText('5.500,00');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.body.textContent).not.toMatch(/test-only-token|Bearer|refresh token|cookie/i);
  });
});

describe('cross-page consistency: Pasar and Detail saham show the same instrument', () => {
  it('the row opened in Pasar and its detail agree on the id, the code, the name and the price', async () => {
    const user = userEvent.setup();
    renderApp('/app/market', { user: CUSTOMER });
    const list = await screen.findByRole('region', { name: 'Daftar saham' });
    const row = await within(await within(list).findByRole('table')).findByRole('row', { name: /BMDK/ });
    await within(row).findByText('1.250,00');
    await user.click(within(row).getByRole('link'));
    expect(currentLocation()).toBe('/app/market/2');
    const quote = await summary('BMDK');
    expect(await within(quote).findByText('1.250,00')).toBeInTheDocument();
    expect(within(quote).getByText('PT Bank Mandala Kencana Tbk (SIM)')).toBeInTheDocument();
    expect(requests.filter((request) => request.path === '/instruments/2/quote')).toHaveLength(2); // the list read it, the detail read it again: two reads, not one shared snapshot
    expect(within(screen.getByRole('main')).queryByText('BNSA')).not.toBeInTheDocument();
  });

  it('when the two reads differ (the price moved between them) the detail shows ITS read, with its own time; nothing is merged', async () => {
    let calls = 0;
    server.use(http.get('*/api/v1/instruments/1/quote', () => {
      calls += 1;
      return HttpResponse.json({ instrumentId: 1, symbol: 'BNSA', observedAt: calls === 1 ? '2026-12-10T07:05:00Z' : '2026-12-10T07:10:00Z', lastPrice: calls === 1 ? '5500.00' : '5525.00', tradingStatus: 'TRADING', isStale: false, ageSeconds: 5, maxQuoteAgeSeconds: 300 });
    }));
    const user = userEvent.setup();
    renderApp('/app/market', { user: CUSTOMER });
    const row = await within(await within(await screen.findByRole('region', { name: 'Daftar saham' })).findByRole('table')).findByRole('row', { name: /BNSA/ });
    await within(row).findByText('5.500,00');
    await user.click(within(row).getByRole('link'));
    const quote = await summary('BNSA');
    expect(await within(quote).findByText('5.525,00')).toBeInTheDocument();
    expect(quote.textContent).toMatch(/14\.10 WIB/);
    expect(quote.textContent).not.toMatch(/5\.500,00/);
  });
});

describe('unknown and invalid instruments', () => {
  it('an unknown id says so, shows no other instrument, and offers the way back', async () => {
    renderApp('/app/market/999', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { level: 1, name: 'Saham tidak ditemukan' })).toBeInTheDocument();
    expect(within(screen.getByRole('main')).queryByText(/BNSA|BMDK|TLNK|PNGN/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Kembali ke Pasar' })).toHaveAttribute('href', '/app/market');
    expect(screen.queryByRole('region', { name: /Kutipan/ })).not.toBeInTheDocument();
  });

  it.each(['abc', '0', '-1', '1.5', '01', '1e3', '99999999999999999999'])('the id "%s" is the 404 page and no instrument request is sent', async (id) => {
    renderApp(`/app/market/${id}`, { user: CUSTOMER });
    expect(await screen.findByRole('heading', { level: 1, name: 'Halaman tidak ditemukan' })).toBeInTheDocument();
    expect(dataRequests().filter((request) => /instruments/.test(request.path))).toEqual([]);
  });

  it('an anonymous visitor, a staff member and SYSTEM never see an instrument and send no instrument request', async () => {
    const anonymous = renderApp('/app/market/1', { status: 'anonymous' });
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    anonymous.unmount();
    for (const user of [STAFF, SYSTEM_USER]) {
      resetAuthStoreForTests();
      const { unmount } = renderApp('/app/market/1', { user });
      expect(await screen.findByRole('heading', { name: 'Anda tidak memiliki akses' })).toBeInTheDocument();
      unmount();
    }
    expect(dataRequests().filter((request) => /instruments|accounts/.test(request.path))).toEqual([]);
    expect(document.body.textContent).not.toMatch(/BNSA|BMDK|TLNK|PNGN/);
  });
});

describe('failures are partial and safe', () => {
  it('the instrument fails: a safe sentence (never the server text), one retry, the way back; the retry shows the page', async () => {
    let fail = true;
    server.use(http.get('*/api/v1/instruments/1', () => (fail ? ERROR(500, 'INTERNAL_ERROR') : undefined)));
    renderApp('/app/market/1', { user: CUSTOMER });
    expect(await screen.findByText('Detail saham tidak dapat dimuat')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/raw server text|INTERNAL_ERROR/);
    expect(screen.getByRole('link', { name: 'Kembali ke Pasar' })).toBeInTheDocument();
    fail = false;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(await within(await summary('BNSA')).findByText('5.500,00')).toBeInTheDocument();
  });

  it('the quote fails: the identity stays, the price is "Belum tersedia", the rest of the page works, and the retry asks for the quote only', async () => {
    let fail = true;
    server.use(http.get('*/api/v1/instruments/1/quote', () => (fail ? ERROR(503) : undefined)));
    renderApp('/app/market/1', { user: CUSTOMER });
    const quote = await summary('BNSA');
    expect(within(quote).getByText('PT Bank Nusa Sentosa Tbk (SIM)')).toBeInTheDocument();
    expect(await screen.findByText('Harga BNSA belum dapat dimuat')).toBeInTheDocument();
    expect(quote.textContent).not.toMatch(/5\.500/);
    expect(await within(card('Posisi Anda')).findByText('10 lot (1.000 lembar)')).toBeInTheDocument(); // the position is not hurt
    const before = requests.filter((request) => request.path === '/instruments/1').length;
    fail = false;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(await within(quote).findByText('5.500,00')).toBeInTheDocument();
    expect(requests.filter((request) => request.path === '/instruments/1')).toHaveLength(before); // identity was not read again
  });

  it('QUOTE_NOT_FOUND: the identity stays and it says there is no price yet (no error, no retry, no zero)', async () => {
    server.use(http.get('*/api/v1/instruments/1/quote', () => ERROR(404, 'QUOTE_NOT_FOUND')));
    renderApp('/app/market/1', { user: CUSTOMER });
    const quote = await summary('BNSA');
    expect(await screen.findByText('Belum ada harga untuk saham ini')).toBeInTheDocument();
    expect(quote.textContent).not.toMatch(/0,00/);
    expect(screen.queryByRole('button', { name: 'Coba lagi' })).not.toBeInTheDocument();
  });

  it('a quote for another instrument than the one asked is refused: its price is never shown here', async () => {
    server.use(http.get('*/api/v1/instruments/1/quote', () => HttpResponse.json({ instrumentId: 2, symbol: 'BMDK', observedAt: '2026-12-10T07:05:00Z', lastPrice: '1250.00', tradingStatus: 'TRADING', isStale: false, ageSeconds: 1, maxQuoteAgeSeconds: 300 })));
    renderApp('/app/market/1', { user: CUSTOMER });
    const quote = await summary('BNSA');
    expect(await screen.findByText('Harga BNSA belum dapat dimuat')).toBeInTheDocument();
    expect(quote.textContent).not.toMatch(/1\.250/);
  });

  it('after the close the last price keeps its change of that day and is not called old, whatever its age', async () => {
    server.use(http.get('*/api/v1/instruments/1/quote', () => HttpResponse.json({ instrumentId: 1, symbol: 'BNSA', observedAt: '2026-12-10T07:05:00Z', lastPrice: '5500.00', tradingStatus: 'CLOSED', isStale: true, ageSeconds: 90000, maxQuoteAgeSeconds: 15 })));
    renderApp('/app/market/1', { user: CUSTOMER });
    const quote = await summary('BNSA');
    expect(await within(quote).findByText('Sesi tutup')).toBeInTheDocument();
    expect(await within(quote).findByText('+150,00')).toBeInTheDocument();
    expect(screen.queryByText(/mungkin sudah berubah|Umur harga/)).not.toBeInTheDocument();
  });

  it('a stale quote says the data may have changed; a halted one says halted', async () => {
    server.use(http.get('*/api/v1/instruments/1/quote', () => HttpResponse.json({ instrumentId: 1, symbol: 'BNSA', observedAt: '2026-12-10T07:05:00Z', lastPrice: '5500.00', tradingStatus: 'HALTED', isStale: true, ageSeconds: 900, maxQuoteAgeSeconds: 300 })));
    renderApp('/app/market/1', { user: CUSTOMER });
    const quote = await summary('BNSA');
    expect(await within(quote).findByText('5.500,00')).toBeInTheDocument();
    expect(within(quote).getByText('Dihentikan sementara')).toBeInTheDocument();
    expect(within(quote).getByRole('note')).toHaveTextContent(/Data mungkin sudah berubah/);
  });

  it('the position fails on its own: its own retry, the price and identity are fine', async () => {
    let fail = true;
    server.use(http.get('*/api/v1/accounts/:id/positions', () => (fail ? ERROR(500, 'INTERNAL_ERROR') : undefined)));
    renderApp('/app/market/1', { user: CUSTOMER });
    await within(await summary('BNSA')).findByText('5.500,00');
    expect(await within(card('Posisi Anda')).findByText('Posisi tidak dapat dimuat')).toBeInTheDocument();
    fail = false;
    await userEvent.setup().click(within(card('Posisi Anda')).getByRole('button', { name: 'Coba lagi' }));
    expect(await within(card('Posisi Anda')).findByText('10 lot (1.000 lembar)')).toBeInTheDocument();
  });

  it('a profit that cannot be read is "Belum tersedia" while the position is shown', async () => {
    server.use(http.get('*/api/v1/accounts/:id/performance', () => ERROR(500, 'INTERNAL_ERROR')));
    renderApp('/app/market/1', { user: CUSTOMER });
    const position = await screen.findByRole('region', { name: 'Posisi Anda' });
    expect(await within(position).findByText('10 lot (1.000 lembar)')).toBeInTheDocument();
    const row = within(position).getByText('Laba/rugi').parentElement;
    expect(row).toHaveTextContent('Belum tersedia');
  });

  it('an instrument that is not held says so; the position of ANOTHER instrument is never shown', async () => {
    renderApp('/app/market/3', { user: CUSTOMER });
    await summary('TLNK');
    expect(await within(card('Posisi Anda')).findByText('Anda belum memiliki saham ini pada run ini')).toBeInTheDocument();
    expect(card('Posisi Anda').textContent).not.toMatch(/1\.000|5\.007/);
  });

  it('a slow answer is a loading state, not old numbers: heading and structure first', async () => {
    setScenario({ name: 'slow', delayMs: 200, domains: ['instruments'] });
    renderApp('/app/market/1', { user: CUSTOMER });
    expect(screen.getByRole('heading', { level: 1, name: 'Detail saham' })).toBeInTheDocument();
    expect(screen.getByText('Memuat detail saham…')).toBeInTheDocument();
    expect(await summary('BNSA')).toBeInTheDocument();
  });
});

describe('context safety', () => {
  it('instrument A to B: the late answers of A are never shown on B (identity, price or position)', async () => {
    server.use(
      http.get('*/api/v1/instruments/1', async () => { await delay(350); return undefined; }),
      http.get('*/api/v1/instruments/1/quote', async () => { await delay(350); return undefined; }),
    );
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    await waitFor(() => expect(requests.some((request) => request.path === '/instruments/1/quote')).toBe(true));
    await user.click(within(screen.getByRole('navigation', { name: 'Navigasi utama' })).getByRole('link', { name: 'Pasar' }));
    const table = await within(await screen.findByRole('region', { name: 'Daftar saham' })).findByRole('table');
    await user.click(within(await within(table).findByRole('row', { name: /BMDK/ })).getByRole('link'));
    const quote = await summary('BMDK');
    expect(await within(quote).findByText('1.250,00')).toBeInTheDocument();
    await sleep(500); // A answers now
    expect(within(screen.getByRole('main')).queryByText('BNSA')).not.toBeInTheDocument(); // the page; the Pantauan strip may list A with A's OWN price: that is A's quote on A's link
    expect(within(screen.getByRole('main')).queryByText('5.500,00')).not.toBeInTheDocument();
    expect(within(card('Posisi Anda')).queryByText('10 lot (1.000 lembar)')).not.toBeInTheDocument();
    expect(await within(card('Posisi Anda')).findAllByText('2 lot (200 lembar)')).toHaveLength(2); // owned and sellable
  });

  it('the position follows the account and the run: account B (run 5) shows B\'s holding; the late answer of account A is dropped', async () => {
    const accounts = [
      { accountId: 1, label: 'Akun A', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', activeRun: { paperRunId: 2, startedAt: '2026-12-01T02:00:00Z' } },
      { accountId: 2, label: 'Akun B', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', activeRun: { paperRunId: 5, startedAt: '2026-12-05T02:00:00Z' } },
    ];
    server.use(
      http.get('*/api/v1/accounts', () => HttpResponse.json({ data: accounts })),
      http.get('*/api/v1/accounts/:id/positions', async ({ params, request }) => {
        const key = `${params.id}/${new URL(request.url).searchParams.get('paperRunId')}`;
        if (key === '1/2') await delay(350);
        const shares = key === '1/2' ? 1100 : 300;
        return HttpResponse.json({ accountId: Number(params.id), paperRunId: Number(key.split('/')[1]), data: [{ positionId: 1, instrumentId: 1, symbol: 'BNSA', name: 'x', totalQuantity: shares, sellableQuantity: shares, averageCost: '1.00', asOf: '2026-12-10T07:06:00Z' }] });
      }),
      http.get('*/api/v1/accounts/:id/performance', ({ params }) => HttpResponse.json({
        accountId: Number(params.id), asOf: '2026-12-10T07:06:00Z', valuationComplete: true, valuationStale: false, settledCash: '0.00', unsettledSellReceivables: '0.00', unsettledBuyPayables: '0.00', marketValue: '0.00',
        totalEquity: '0.00', netContributions: '0.00', netProfitLoss: '0.00', realizedProfitLoss: '0.00', unrealizedProfitLoss: '0.00', holdings: [],
      })),
    );
    renderApp('/app/market/1', { user: CUSTOMER });
    await summary('BNSA');
    await waitFor(() => expect(requests.some((request) => request.path === '/accounts/1/positions')).toBe(true));
    act(() => { useWorkspaceStore.getState().selectAccount(2); });
    expect((await within(card('Posisi Anda')).findAllByText('3 lot (300 lembar)')).length).toBeGreaterThan(0); // held and sellable
    await sleep(500);
    expect(card('Posisi Anda').textContent).not.toMatch(/1\.100|11 lot/);
    const positionReads = requests.filter((request) => request.path.endsWith('/positions')).map((request) => `${request.path}${request.search}`);
    expect(positionReads).toEqual(expect.arrayContaining(['/accounts/1/positions?paperRunId=2', '/accounts/2/positions?paperRunId=5']));
    expect(positionReads.filter((read) => !/^\/accounts\/1\/positions\?paperRunId=2$|^\/accounts\/2\/positions\?paperRunId=5$/.test(read))).toEqual([]); // never account B with run 2
  });

  it('no account: the position says so and no private read is sent', async () => {
    server.use(http.get('*/api/v1/accounts', () => HttpResponse.json({ data: [] })));
    renderApp('/app/market/1', { user: CUSTOMER });
    await within(await summary('BNSA')).findByText('5.500,00');
    expect(await within(card('Posisi Anda')).findByText('Belum ada akun simulasi, jadi posisi belum dapat ditampilkan')).toBeInTheDocument();
    expect(dataRequests().filter((request) => /\/accounts\/\d+/.test(request.path))).toEqual([]);
  });

  it('an account without a run: the position says so, no private read is sent, and it is not loading for ever', async () => {
    server.use(http.get('*/api/v1/accounts', () => HttpResponse.json({ data: [{ accountId: 1, label: 'A', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', activeRun: null }] })));
    renderApp('/app/market/1', { user: CUSTOMER });
    await summary('BNSA');
    expect(await within(card('Posisi Anda')).findByText('Belum ada run simulasi aktif, jadi posisi belum dapat ditampilkan')).toBeInTheDocument();
    expect(dataRequests().filter((request) => /\/accounts\/\d+/.test(request.path))).toEqual([]);
  });

  it('the accounts fail: the position stays out of "loading for ever" and the instrument page still works', async () => {
    server.use(http.get('*/api/v1/accounts', () => ERROR(500, 'INTERNAL_ERROR')));
    renderApp('/app/market/1', { user: CUSTOMER });
    await within(await summary('BNSA')).findByText('5.500,00');
    expect(await within(card('Posisi Anda')).findByText(/posisi belum dapat ditampilkan/)).toBeInTheDocument();
  });

  it('logout while the reads are on the wire: the page goes with the layout, the late answers are never shown, and nothing private remains', async () => {
    server.use(
      http.get('*/api/v1/instruments/1', async () => { await delay(300); return undefined; }),
      http.get('*/api/v1/accounts/:id/positions', async () => { await delay(300); return undefined; }),
    );
    renderApp('/app/market/1', { user: CUSTOMER });
    await waitFor(() => expect(requests.some((request) => request.path === '/instruments/1')).toBe(true));
    act(() => useAuthStore.getState().clearSession());
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    await sleep(450);
    expect(document.body.textContent).not.toMatch(/BNSA|5\.500|1\.000 lembar/);
    expect(useWorkspaceStore.getState().accountId).toBeNull();
  });

  it('a second sign-in after logout starts clean: the reads of the first session are not shown to the second', async () => {
    renderApp('/app/market/1', { user: CUSTOMER });
    await within(await summary('BNSA')).findByText('5.500,00');
    act(() => useAuthStore.getState().clearSession());
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    expect(document.body.textContent).not.toMatch(/BNSA|5\.500/);
    expect(useWorkspaceStore.getState().accounts).toEqual([]);
  });
});
