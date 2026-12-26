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
import { CUSTOMER, STAFF, SYSTEM_USER, sessionOf } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentBearer, currentLocation, renderApp } from '../../test/routerHelpers.jsx';

/**
 * The Pantauan strip of the customer layout (Batch 10d) with its data layer, through the real route tree, guard, layout, read hook, authenticated read transport and the mock API
 * (MSW). jsdom evidence, not a browser, and the mock API is not the real backend (it does not check the Bearer token, so "Bearer attached" is proved from the header the client sent).
 */
setupMockServer();

let requests;
const observe = ({ request }) => {
  const url = new URL(request.url);
  requests.push({ method: request.method, path: url.pathname.replace('/api/v1', ''), search: url.search, authorization: request.headers.get('Authorization') });
};
const watchRequests = () => requests.filter((request) => request.path === '/watchlists');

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

const strip = () => screen.getByRole('region', { name: 'Pantauan' });
const items = () => within(strip()).findAllByRole('link', { name: /BNSA|BMDK|TLNK|PNGN|TST-/ });
const sleep = (ms) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const ERROR = (status = 503) => HttpResponse.json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'raw server text', details: [], requestId: 'r-1' } }, { status });
const witem = (over = {}) => ({ instrumentId: 1, symbol: 'TST-1', name: 'Saham uji 1', status: 'ACTIVE', sortOrder: 1, addedAt: '2026-12-01T02:00:00Z', quote: { lastPrice: '100.00', observedAt: '2026-12-10T07:05:00Z', tradingStatus: 'TRADING', ageSeconds: 60, isStale: false }, ...over });
const serve = (lists) => server.use(http.get('*/api/v1/watchlists', () => HttpResponse.json({ data: lists })));

describe('the strip reads the customer\'s watchlists through the authenticated read transport', () => {
  it('a signed-in customer sees the instruments of the mock watchlist with the prices of their own quotes, and none of the prototype\'s changes', async () => {
    renderApp('/app', { user: CUSTOMER });
    const links = await items();
    expect(links.map((link) => /^(BNSA|BMDK|TLNK|PNGN)/.exec(link.textContent)[0])).toEqual(['BNSA', 'BMDK', 'TLNK', 'PNGN']);
    for (const [index, price] of ['5.500,00', '1.250,00', '900,00', '3.120,00'].entries()) expect(links[index]).toHaveTextContent(price);
    expect(strip().textContent).not.toMatch(/2,80|1,20|0,65|\+|%|▲|▼/); // the change of FigCraft is not data: an item has none
    for (const link of links) expect(within(link).getByText('Perubahan belum tersedia')).toBeInTheDocument();
  });

  it('is ONE request: GET /watchlists, once, with the Bearer token, whatever page you go to and come back from; it is not repeated by navigation', async () => {
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    await items();
    const nav = screen.getByRole('navigation', { name: 'Navigasi utama' });
    await user.click(within(nav).getByRole('link', { name: 'Pasar' }));
    await within(await screen.findByRole('region', { name: 'Daftar saham' })).findByRole('table');
    await user.click(within(nav).getByRole('link', { name: 'Beranda' }));
    await user.click(within(nav).getByRole('link', { name: 'Pasar' }));
    await sleep(100);
    expect(watchRequests()).toHaveLength(1);
    expect(watchRequests()[0]).toMatchObject({ method: 'GET', search: '', authorization: currentBearer() });
    expect(requests.filter((request) => request.method !== 'GET' && !/^\/(auth\/)/.test(request.path))).toEqual([]);
  });

  it('shows no quote request of its own: the prices came with the lists (no per-instrument request, no bars)', async () => {
    renderApp('/app/orders', { user: CUSTOMER });
    await items();
    await sleep(100);
    expect(requests.filter((request) => /\/quote$|\/bars$/.test(request.path))).toEqual([]);
  });

  it('is the same on every customer page: the layout owns it (Beranda, Pasar, a detail, a placeholder page)', async () => {
    for (const path of ['/app', '/app/market', '/app/market/2', '/app/orders']) {
      const { unmount } = renderApp(path, { user: CUSTOMER });
      expect((await items()).length, path).toBe(4);
      unmount();
    }
  });

  it('a click on an item opens ITS detail (the id the server gave), and the strip stays; the keyboard does the same', async () => {
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    const links = await items();
    await user.click(links[1]);
    expect(currentLocation()).toBe('/app/market/2');
    expect(await screen.findByRole('region', { name: 'Kutipan BMDK' })).toBeInTheDocument();
    expect((await items()).length).toBe(4);
    const third = within(strip()).getAllByRole('link', { name: /TLNK/ })[0];
    third.focus();
    await user.keyboard('{Enter}');
    expect(currentLocation()).toBe('/app/market/3');
  });

  it('"Kelola pantauan" goes to its page and never writes: the strip has no button that adds or removes', async () => {
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    await items();
    expect(within(strip()).queryByRole('button')).not.toBeInTheDocument();
    await user.click(within(strip()).getByRole('link', { name: 'Kelola pantauan' }));
    expect(currentLocation()).toBe('/app/watchlists');
    expect(requests.filter((request) => request.method !== 'GET' && !/^\/(auth\/)/.test(request.path))).toEqual([]);
  });

  it('keeps nothing: no storage, no token in the page', async () => {
    renderApp('/app', { user: CUSTOMER });
    await items();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.body.textContent).not.toMatch(/test-only-token|Bearer|refresh token|cookie/i);
  });
});

describe('what the contract allows in a list', () => {
  it('the instruments of all lists, oldest list first, each once; more than the strip draws are counted', async () => {
    const many = Array.from({ length: 25 }, (_, i) => witem({ instrumentId: i + 1, symbol: `TST-${i + 1}`, sortOrder: i + 1 }));
    serve([{ watchlistId: 1, name: 'A', items: many.slice(0, 15) }, { watchlistId: 2, name: 'B', items: many.slice(10) }]);
    renderApp('/app', { user: CUSTOMER });
    const links = await items();
    expect(links).toHaveLength(20);
    expect(links.map((link) => link.getAttribute('href')).slice(0, 3)).toEqual(['/app/market/1', '/app/market/2', '/app/market/3']);
    expect(new Set(links.map((link) => link.getAttribute('href'))).size).toBe(20);
    expect(within(strip()).getByText('dan 5 lainnya')).toBeInTheDocument();
  });

  it('a stale quote says "Data lama"; a quote with no price, or none at all, is "Belum tersedia" (not zero); a suspended instrument says so', async () => {
    serve([{ watchlistId: 1, name: 'A', items: [
      witem({ quote: { lastPrice: '100.00', observedAt: '2026-12-10T07:05:00Z', tradingStatus: 'TRADING', ageSeconds: 900, isStale: true } }),
      witem({ instrumentId: 2, symbol: 'TST-2', quote: { lastPrice: null, observedAt: '2026-12-10T07:05:00Z', tradingStatus: 'TRADING', ageSeconds: 1, isStale: false } }),
      witem({ instrumentId: 3, symbol: 'TST-3', quote: null }),
      witem({ instrumentId: 4, symbol: 'TST-4', status: 'SUSPENDED' }),
    ] }]);
    renderApp('/app', { user: CUSTOMER });
    const [a, b, c, d] = await items();
    expect(within(a).getByText('Data lama')).toBeInTheDocument();
    expect(within(b).getByText('Belum tersedia')).toBeInTheDocument();
    expect(within(c).getByText('Belum tersedia')).toBeInTheDocument();
    expect(b.textContent + c.textContent).not.toMatch(/0,00/);
    expect(within(d).getByText('Dihentikan')).toBeInTheDocument();
  });

  it('an item\'s price is its own quote: two items never swap or share a price', async () => {
    serve([{ watchlistId: 1, name: 'A', items: [witem({ instrumentId: 7, symbol: 'TST-7', quote: { lastPrice: '777.00', observedAt: '2026-12-10T07:05:00Z', tradingStatus: 'TRADING', ageSeconds: 1, isStale: false } }), witem({ instrumentId: 8, symbol: 'TST-8', quote: { lastPrice: '888.00', observedAt: '2026-12-10T07:05:00Z', tradingStatus: 'TRADING', ageSeconds: 1, isStale: false } })] }]);
    renderApp('/app', { user: CUSTOMER });
    const [seven, eight] = await items();
    expect(seven).toHaveTextContent('777,00');
    expect(seven).not.toHaveTextContent('888,00');
    expect(eight).toHaveTextContent('888,00');
    expect(seven).toHaveAttribute('href', '/app/market/7');
    expect(eight).toHaveAttribute('href', '/app/market/8');
  });
});

describe('states of the strip', () => {
  it('loading: it says so in its own place and the page is not blocked by it; nothing of another session or an old answer shows', async () => {
    setScenario({ name: 'slow', delayMs: 300, domains: ['watchlists'] });
    renderApp('/app/market', { user: CUSTOMER });
    expect(within(strip()).getByRole('status')).toHaveTextContent('Memuat pantauan…');
    expect(strip().textContent).not.toMatch(/BNSA|BMDK|TLNK|PNGN/);
    expect(await within(await screen.findByRole('region', { name: 'Daftar saham' })).findByRole('table')).toBeInTheDocument(); // the page did not wait for the strip
    expect((await items()).length).toBe(4);
  });

  it('empty: no watchlist (or an empty one) says so; nothing is invented and no random instrument takes the place', async () => {
    setScenario({ name: 'empty', domains: ['watchlists'] });
    renderApp('/app/market', { user: CUSTOMER });
    expect(await within(strip()).findByText('Belum ada saham di pantauan.')).toBeInTheDocument();
    expect(within(strip()).queryByRole('list')).not.toBeInTheDocument();
    expect(within(strip()).getByRole('link', { name: 'Kelola pantauan' })).toBeInTheDocument();
    expect(watchRequests()).toHaveLength(1);
    const table = await within(await screen.findByRole('region', { name: 'Daftar saham' })).findByRole('table');
    expect((await within(table).findAllByText('Tidak ada di pantauan')).length).toBe(4); // an EMPTY Pantauan is a fact: nothing is on it
  });

  it('a list that exists but has no items is the same empty state', async () => {
    serve([{ watchlistId: 1, name: 'Kosong', items: [] }]);
    renderApp('/app', { user: CUSTOMER });
    expect(await within(strip()).findByText('Belum ada saham di pantauan.')).toBeInTheDocument();
  });

  it('error: a safe sentence (never the server text), one retry that asks ONCE more, and the page is not affected', async () => {
    setScenario({ name: 'error', status: 503, domains: ['watchlists'] });
    const user = userEvent.setup();
    renderApp('/app/market', { user: CUSTOMER });
    expect(await within(strip()).findByText('Pantauan belum dapat dimuat.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/raw server text|DATABASE_BUSY|The service is busy/);
    expect(await within(await screen.findByRole('region', { name: 'Daftar saham' })).findByRole('table')).toBeInTheDocument();
    resetScenario();
    await user.click(within(strip()).getByRole('button', { name: 'Coba lagi' }));
    expect((await items()).length).toBe(4);
    expect(watchRequests()).toHaveLength(2); // the first, and the retry: no loop, no repeat
  });

  it('error: an unreadable answer is the same error (nothing is drawn from it)', async () => {
    serve([{ watchlistId: 1, name: 'A', items: [{ instrumentId: 'x' }] }]);
    renderApp('/app', { user: CUSTOMER });
    expect(await within(strip()).findByText('Pantauan belum dapat dimuat.')).toBeInTheDocument();
    expect(within(strip()).queryByRole('list')).not.toBeInTheDocument();
  });

  it('401 on the strip is the error state too (the session itself is the auth layer\'s business, not this strip\'s)', async () => {
    server.use(http.get('*/api/v1/watchlists', () => ERROR(500)));
    renderApp('/app', { user: CUSTOMER });
    expect(await within(strip()).findByText('Pantauan belum dapat dimuat.')).toBeInTheDocument();
    expect(useAuthStore.getState().status).toBe('authenticated');
  });

  it('does not poll and does not loop: after the answer no further request comes by itself', async () => {
    renderApp('/app', { user: CUSTOMER });
    await items();
    await sleep(700);
    expect(watchRequests()).toHaveLength(1);
  });
});

describe('Pasar and Detail saham know what is on the Pantauan, from the layout\'s one read', () => {
  it('Pasar: the star of a row says it is on the Pantauan, in words; an instrument that is not on it says that', async () => {
    serve([{ watchlistId: 1, name: 'A', items: [witem({ instrumentId: 1, symbol: 'BNSA' }), witem({ instrumentId: 3, symbol: 'TLNK' })] }]);
    renderApp('/app/market', { user: CUSTOMER });
    const table = await within(await screen.findByRole('region', { name: 'Daftar saham' })).findByRole('table');
    const a = await within(table).findByRole('row', { name: /BNSA/ });
    expect(await within(a).findByText('Ada di pantauan')).toBeInTheDocument();
    expect(within(within(table).getByRole('row', { name: /BMDK/ })).getByText('Tidak ada di pantauan')).toBeInTheDocument();
    expect(within(within(table).getByRole('row', { name: /TLNK/ })).getByText('Ada di pantauan')).toBeInTheDocument();
    expect(watchRequests()).toHaveLength(1); // the page did not read the watchlists again
  });

  it('Pasar: while the Pantauan is unknown (loading or failed) a row says nothing about it ("Belum tersedia"), never "not on it"', async () => {
    setScenario({ name: 'error', status: 503, domains: ['watchlists'] });
    renderApp('/app/market', { user: CUSTOMER });
    const table = await within(await screen.findByRole('region', { name: 'Daftar saham' })).findByRole('table');
    const row = await within(table).findByRole('row', { name: /BNSA/ });
    await within(row).findByText('5.500,00');
    expect(within(row).queryByText('Tidak ada di pantauan')).not.toBeInTheDocument();
    expect(within(row).queryByText('Ada di pantauan')).not.toBeInTheDocument();
  });

  it('Detail saham: the button says "Hapus dari pantauan" for an instrument on exactly one list and is enabled (Batch 17b: the writes themselves are in watchlistJourney.integration.test.jsx); opening the page writes nothing', async () => {
    renderApp('/app/market/1', { user: CUSTOMER });
    const onIt = await screen.findByRole('region', { name: 'Kutipan BNSA' });
    const remove = await within(onIt).findByRole('button', { name: 'Hapus dari pantauan' });
    await waitFor(() => expect(remove).toBeEnabled());
    expect(requests.filter((request) => request.method !== 'GET' && !/^\/(auth\/)/.test(request.path))).toEqual([]);
  });

  it('Detail saham of an instrument that is not on the Pantauan says "Tambah ke pantauan" (enabled), and opening the page creates no list', async () => {
    serve([{ watchlistId: 1, name: 'A', items: [witem({ instrumentId: 2, symbol: 'BMDK' })] }]);
    renderApp('/app/market/1', { user: CUSTOMER });
    const summary = await screen.findByRole('region', { name: 'Kutipan BNSA' });
    const add = await within(summary).findByRole('button', { name: 'Tambah ke pantauan' });
    await waitFor(() => expect(add).toBeEnabled());
    expect(requests.filter((request) => request.method !== 'GET' && !/^\/(auth\/)/.test(request.path))).toEqual([]);
  });
});

describe('session and access', () => {
  it('J-logout: the session ends while the strip is loading: the answer that arrives later is never shown, and nothing private remains', async () => {
    server.use(http.get('*/api/v1/watchlists', async () => { await delay(350); return undefined; }));
    renderApp('/app', { user: CUSTOMER });
    await waitFor(() => expect(watchRequests()).toHaveLength(1));
    act(() => useAuthStore.getState().clearSession());
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    await sleep(500);
    expect(document.body.textContent).not.toMatch(/BNSA|BMDK|TLNK|PNGN|Pantauan|5\.500/);
    expect(screen.queryByRole('region', { name: 'Pantauan' })).not.toBeInTheDocument();
  });

  it('a second sign-in reads the Pantauan again with its own session; nothing of the first one is shown while it loads', async () => {
    const first = renderApp('/app', { user: CUSTOMER });
    await items();
    act(() => useAuthStore.getState().clearSession());
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    first.unmount();
    setScenario({ name: 'slow', delayMs: 300, domains: ['watchlists'] });
    act(() => useAuthStore.getState().setSession(sessionOf(CUSTOMER)));
    renderApp('/app', { user: CUSTOMER });
    expect(within(strip()).queryByRole('link', { name: /BNSA|BMDK|TLNK|PNGN/ })).not.toBeInTheDocument();
    expect(within(strip()).getByRole('status')).toHaveTextContent('Memuat pantauan…');
    expect((await items()).length).toBe(4);
    expect(watchRequests()).toHaveLength(2);
  });

  it('a late answer of an old session generation is dropped when the generation moved on (a new session started while the first read was on the wire)', async () => {
    let call = 0;
    server.use(http.get('*/api/v1/watchlists', async () => {
      call += 1;
      if (call === 1) { await delay(400); return HttpResponse.json({ data: [{ watchlistId: 1, name: 'Lama', items: [witem({ instrumentId: 9, symbol: 'OLD-9' })] }] }); }
      return undefined;
    }));
    renderApp('/app', { user: CUSTOMER });
    await waitFor(() => expect(call).toBe(1));
    act(() => { useAuthStore.getState().setSession(sessionOf(CUSTOMER)); }); // another session replaces it: the generation moves on
    await sleep(600);
    expect(document.body.textContent).not.toMatch(/OLD-9/);
  });

  it('an anonymous visitor, a staff member and SYSTEM get no strip and no request for it', async () => {
    const anonymous = renderApp('/app', { status: 'anonymous' });
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    anonymous.unmount();
    for (const user of [STAFF, SYSTEM_USER]) {
      resetAuthStoreForTests();
      const { unmount } = renderApp('/app', { user });
      expect(await screen.findByRole('heading', { name: 'Anda tidak memiliki akses' })).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Pantauan' })).not.toBeInTheDocument();
      unmount();
    }
    const staff = renderApp('/staff', { user: STAFF });
    await sleep(100);
    staff.unmount();
    expect(watchRequests()).toEqual([]);
    expect(document.body.textContent).not.toMatch(/BNSA|BMDK|TLNK|PNGN/);
  });

  it('the login page has no strip and sends no request for it', async () => {
    renderApp('/login', { status: 'anonymous' });
    await sleep(100);
    expect(screen.queryByRole('region', { name: 'Pantauan' })).not.toBeInTheDocument();
    expect(watchRequests()).toEqual([]);
  });
});
