// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { resetScenario, setScenario } from '../../mocks/scenarios.js';
import { server } from '../../mocks/server.js';
import { addWatchlistItem, createWatchlist, resetWatchlistMock, setWatchlistLimitsForTests } from '../../mocks/watchlistState.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER, sessionOf } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentLocation, renderApp } from '../../test/routerHelpers.jsx';

/**
 * Batch 17b: the watchlist journey through the real route tree, guard, layout, read hooks, the authenticated read transport, the Batch 17a non-trading write transport and the
 * IN-MEMORY MOCK API (MSW, src/mocks/watchlistState.js). jsdom evidence, not a browser, and NOT the real backend: the mock follows the OpenAPI, but the "lost answer", "slow" and "expired token"
 * cases are made here with server.use() overrides (TEST MECHANISMS), not something the real server is known to do.
 */
setupMockServer();

const LONG_JOURNEY = 20000; // a LOCAL timeout for the one test that walks six screens (the global default of 5000 ms is untouched)
const FIRST_RENDER_WAIT = { timeout: 5000 }; // F-26: the first cold render of a file may take longer than the 1000 ms default of findBy; a local wait on ONE first assertion, no global timeout is raised
let requests;
const observe = async ({ request }) => {
  const url = new URL(request.url);
  let body;
  if (request.method !== 'GET') {
    try { body = await request.clone().json(); } catch { body = undefined; }
  }
  requests.push({ method: request.method, path: url.pathname.replace('/api/v1', ''), body, authorization: request.headers.get('Authorization'), key: request.headers.get('Idempotency-Key') });
};
const writes = () => requests.filter((request) => request.method !== 'GET' && !request.path.startsWith('/auth/'));
const gets = (path) => requests.filter((request) => request.method === 'GET' && request.path === path);

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  resetScenario();
  resetWatchlistMock({ empty: true });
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

const quote = (symbol) => screen.findByRole('region', { name: `Kutipan ${symbol}` }, FIRST_RENDER_WAIT);
const strip = () => screen.getByRole('region', { name: 'Pantauan' });
const heading = (name) => screen.findByRole('heading', { name }, FIRST_RENDER_WAIT);
const seedList = (items = []) => resetWatchlistMock({ lists: [{ watchlistId: 1, name: 'Pantauan utama', createdAt: '2026-12-01T02:00:00Z', items }] });
const swait = (ms) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const ERR = (status, code) => HttpResponse.json({ error: { code, message: 'raw server text', details: [], requestId: 'r-1' } }, { status });

describe('the journey: Pasar -> Detail saham -> add -> Kelola pantauan -> Detail saham -> remove', () => {
  it('works end to end for a user who has no list yet; the first add makes "Pantauan Utama" because the USER pressed it', async () => {
    const user = userEvent.setup();
    renderApp('/app/market', { user: CUSTOMER });
    const table = await within(await screen.findByRole('region', { name: 'Daftar saham' }, FIRST_RENDER_WAIT)).findByRole('table');
    await user.click(within(await within(table).findByRole('row', { name: /BNSA/ })).getByRole('link'));
    expect(currentLocation()).toBe('/app/market/1');

    const summary = await quote('BNSA');
    const add = await within(summary).findByRole('button', { name: 'Tambah ke pantauan' });
    await waitFor(() => expect(add).toBeEnabled());
    expect(writes()).toEqual([]); // opening the page created nothing
    await user.click(add);

    expect(await screen.findByText('Daftar Pantauan Utama dibuat dan BNSA ditambahkan.')).toBeInTheDocument();
    expect(writes().map((request) => `${request.method} ${request.path}`)).toEqual(['POST /watchlists', 'POST /watchlists/100/items']);
    expect(writes()[0].body).toEqual({ name: 'Pantauan Utama' });
    expect(writes()[1].body).toEqual({ instrumentId: 1 });
    for (const request of writes()) {
      expect(request.authorization).toMatch(/^Bearer /);
      expect(request.key).toBeNull(); // no Idempotency-Key: the contract of these calls has none
    }
    // no stale mark: the button and the strip both follow the write
    expect(await within(summary).findByRole('button', { name: 'Hapus dari pantauan' })).toBeInTheDocument();
    expect(await within(strip()).findByRole('link', { name: /BNSA/ })).toBeInTheDocument();

    await user.click(within(strip()).getByRole('link', { name: 'Kelola pantauan' }));
    expect(currentLocation()).toBe('/app/watchlists');
    const card = await screen.findByRole('region', { name: 'Pantauan Utama' });
    const row = within(card).getByRole('row', { name: /BNSA/ });
    expect(within(row).getByText('5.500,00')).toBeInTheDocument();
    expect(within(row).getByText('Perubahan belum tersedia')).toBeInTheDocument(); // no change is made up

    await user.click(within(row).getByRole('link', { name: /BNSA/ }));
    expect(currentLocation()).toBe('/app/market/1');
    const again = await quote('BNSA');
    const remove = await within(again).findByRole('button', { name: 'Hapus dari pantauan' });
    await waitFor(() => expect(remove).toBeEnabled());
    await user.click(remove);
    expect(await screen.findByText('BNSA dihapus dari Pantauan Utama.')).toBeInTheDocument();
    expect(writes().at(-1)).toMatchObject({ method: 'DELETE', path: '/watchlists/100/items/1' });
    expect(await within(again).findByRole('button', { name: 'Tambah ke pantauan' })).toBeInTheDocument();
    expect(await within(strip()).findByText('Belum ada saham di pantauan.')).toBeInTheDocument();
  }, LONG_JOURNEY);

  it('with a list already there, the add goes to that list and makes no list', async () => {
    seedList([]);
    const user = userEvent.setup();
    renderApp('/app/market/2', { user: CUSTOMER });
    const add = await within(await quote('BMDK')).findByRole('button', { name: 'Tambah ke pantauan' });
    await waitFor(() => expect(add).toBeEnabled());
    await user.click(add);
    expect(await screen.findByText('BMDK ditambahkan ke Pantauan utama.')).toBeInTheDocument();
    expect(writes().map((request) => `${request.method} ${request.path}`)).toEqual(['POST /watchlists/1/items']);
  });
});

describe('Kelola pantauan', () => {
  it('opening the page with no list makes none: it offers a button, and only the press makes the list (one POST)', async () => {
    const user = userEvent.setup();
    renderApp('/app/watchlists', { user: CUSTOMER });
    expect(await heading('Kelola pantauan')).toBeInTheDocument();
    const create = await screen.findByRole('button', { name: 'Buat daftar Pantauan Utama' });
    await swait(50);
    expect(writes()).toEqual([]);
    await user.click(create);
    expect(await screen.findByRole('region', { name: 'Pantauan Utama' })).toBeInTheDocument();
    expect(writes().map((request) => `${request.method} ${request.path}`)).toEqual(['POST /watchlists']);
    expect(await screen.findByText('Daftar Pantauan Utama dibuat.')).toBeInTheDocument();
  });

  it('the picker pages the instruments (no search in the contract), adds one with one POST, and then says "Sudah ada" for it', async () => {
    seedList([]);
    const user = userEvent.setup();
    renderApp('/app/watchlists', { user: CUSTOMER });
    await user.click(await screen.findByRole('button', { name: 'Tambah saham ke Pantauan utama' }, FIRST_RENDER_WAIT));
    const picker = await screen.findByRole('region', { name: 'Pilih saham untuk Pantauan utama' });
    expect(within(picker).getByText('Pencarian belum tersedia; daftar saham dibuka per halaman.')).toBeInTheDocument();
    await user.click(await within(picker).findByRole('button', { name: 'Tambah BMDK ke Pantauan utama' }));
    expect(await screen.findByText('BMDK ditambahkan ke Pantauan utama.')).toBeInTheDocument();
    expect(writes().map((request) => `${request.method} ${request.path}`)).toEqual(['POST /watchlists/1/items']);
    const card = screen.getByRole('region', { name: 'Pantauan utama' });
    await waitFor(() => expect(within(card).getByRole('row', { name: /BMDK/ })).toBeInTheDocument());
    await waitFor(() => expect(within(within(picker).getByRole('list')).getAllByText('Sudah ada')).toHaveLength(1));
  });

  it('removes with "Hapus" (DELETE once) and the strip follows', async () => {
    seedList([]);
    addWatchlistItem(1, 3);
    addWatchlistItem(1, 4);
    const user = userEvent.setup();
    renderApp('/app/watchlists', { user: CUSTOMER });
    const card = await screen.findByRole('region', { name: 'Pantauan utama' }, FIRST_RENDER_WAIT);
    await within(card).findByRole('row', { name: /TLNK/ });
    await user.click(within(card).getByRole('button', { name: 'Hapus TLNK dari Pantauan utama' }));
    expect(await screen.findByText('TLNK dihapus dari Pantauan utama.')).toBeInTheDocument();
    expect(writes().map((request) => `${request.method} ${request.path}`)).toEqual(['DELETE /watchlists/1/items/3']);
    await waitFor(() => expect(within(card).queryByRole('row', { name: /TLNK/ })).toBeNull());
    await waitFor(() => expect(within(strip()).queryByRole('link', { name: /TLNK/ })).toBeNull());
    expect(within(strip()).getByRole('link', { name: /PNGN/ })).toBeInTheDocument();
  });

  it('several lists are several cards (nothing is merged, each says its name), and the page says the strip above is all of them', async () => {
    resetWatchlistMock({ lists: [
      { watchlistId: 1, name: 'Bank', createdAt: '2026-12-01T02:00:00Z', items: [] },
      { watchlistId: 2, name: 'Teknologi', createdAt: '2026-12-02T02:00:00Z', items: [] },
    ] });
    addWatchlistItem(1, 1);
    addWatchlistItem(2, 1);
    renderApp('/app/watchlists', { user: CUSTOMER });
    expect(await screen.findByRole('region', { name: 'Bank' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Teknologi' })).toBeInTheDocument();
    expect(screen.getByText(/Anda punya 2 daftar/)).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Bank' })).getByRole('row', { name: /BNSA/ })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Teknologi' })).getByRole('row', { name: /BNSA/ })).toBeInTheDocument();
    expect(await within(strip()).findAllByRole('link', { name: /BNSA/ })).toHaveLength(1); // the strip shows an instrument once
  });

  it('an instrument on SEVERAL lists is not removed by Detail saham in a hidden multi-write: the button leads to the page', async () => {
    resetWatchlistMock({ lists: [
      { watchlistId: 1, name: 'Bank', createdAt: '2026-12-01T02:00:00Z', items: [] },
      { watchlistId: 2, name: 'Teknologi', createdAt: '2026-12-02T02:00:00Z', items: [] },
    ] });
    addWatchlistItem(1, 1);
    addWatchlistItem(2, 1);
    renderApp('/app/market/1', { user: CUSTOMER });
    const link = await within(await quote('BNSA')).findByRole('link', { name: 'Kelola di Pantauan' });
    expect(link).toHaveAttribute('href', '/app/watchlists');
    expect(writes()).toEqual([]);
  });

  it('a read failure is a safe sentence with one retry; a failure of the strip does not hide the page', async () => {
    setScenario({ name: 'error', status: 503, domains: ['watchlists'] });
    const user = userEvent.setup();
    renderApp('/app/watchlists', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { name: 'Pantauan tidak dapat dimuat' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(screen.queryByText('raw server text')).toBeNull();
    resetScenario();
    seedList([]);
    await user.click(within(screen.getByRole('main')).getByRole('button', { name: 'Coba lagi' }));
    expect(await screen.findByRole('region', { name: 'Pantauan utama' })).toBeInTheDocument();
  });
});

describe('what the server can answer to a write', () => {
  it('a duplicate add (the list already had it: 200) says it is already there', async () => {
    seedList([]);
    addWatchlistItem(1, 2);
    server.use(http.get('*/api/v1/watchlists', () => HttpResponse.json({ data: [{ watchlistId: 1, name: 'Pantauan utama', createdAt: '2026-12-01T02:00:00Z', items: [] }] }), { once: true }));
    const user = userEvent.setup();
    renderApp('/app/market/2', { user: CUSTOMER });
    const add = await within(await quote('BMDK')).findByRole('button', { name: 'Tambah ke pantauan' });
    await waitFor(() => expect(add).toBeEnabled());
    await user.click(add);
    expect(await screen.findByText('BMDK sudah ada di Pantauan utama.')).toBeInTheDocument();
  });

  it('a full list (409 WATCHLIST_FULL) says so and nothing else; the request is not repeated', async () => {
    seedList([]);
    addWatchlistItem(1, 1);
    setWatchlistLimitsForTests({ items: 1 });
    const user = userEvent.setup();
    renderApp('/app/market/2', { user: CUSTOMER });
    const add = await within(await quote('BMDK')).findByRole('button', { name: 'Tambah ke pantauan' });
    await waitFor(() => expect(add).toBeEnabled());
    await user.click(add);
    expect(await screen.findByText(/Daftar ini sudah penuh/)).toBeInTheDocument();
    expect(writes()).toHaveLength(1);
  });

  it('a name conflict after another tab made "Pantauan Utama": the 409 is NOT shown as success; the read-back finds the list and the screen says it can not claim to have made it', async () => {
    server.use(http.post('*/api/v1/watchlists', () => {
      createWatchlist('Pantauan Utama'); // the other tab
      return ERR(409, 'WATCHLIST_NAME_TAKEN');
    }));
    const user = userEvent.setup();
    renderApp('/app/watchlists', { user: CUSTOMER });
    await user.click(await screen.findByRole('button', { name: 'Buat daftar Pantauan Utama' }, FIRST_RENDER_WAIT));
    expect(await screen.findByText(/tidak dapat dipastikan apakah permintaan ini yang membuatnya/)).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Pantauan Utama' })).toBeInTheDocument();
    expect(writes()).toHaveLength(1);
  });

  it('a list limit (409 WATCHLIST_LIMIT_REACHED) with no list to find is an error, not a success', async () => {
    server.use(http.post('*/api/v1/watchlists', () => ERR(409, 'WATCHLIST_LIMIT_REACHED')));
    const user = userEvent.setup();
    renderApp('/app/watchlists', { user: CUSTOMER });
    await user.click(await screen.findByRole('button', { name: 'Buat daftar Pantauan Utama' }, FIRST_RENDER_WAIT));
    expect(await screen.findByText(/Jumlah daftar pantauan sudah mencapai batas/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Pantauan Utama' })).toBeNull();
    expect(writes()).toHaveLength(1);
  });

  it('the list is made and the ITEM add then fails (409 full): the message says the list is there and the stock is not on it; no atomicity is claimed', async () => {
    server.use(http.post('*/api/v1/watchlists/:id/items', () => ERR(409, 'WATCHLIST_FULL')));
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    const add = await within(await quote('BNSA')).findByRole('button', { name: 'Tambah ke pantauan' });
    await waitFor(() => expect(add).toBeEnabled());
    await user.click(add);
    expect(await screen.findByText(/Daftar Pantauan Utama tersedia, tetapi BNSA belum ditambahkan/)).toBeInTheDocument();
    expect(writes().map((request) => `${request.method} ${request.path}`)).toEqual(['POST /watchlists', 'POST /watchlists/100/items']);
    await waitFor(() => expect(within(strip()).queryByRole('link', { name: /BNSA/ })).toBeNull());
  });

  it('the list is made and the answer of the ITEM add is lost (the server DID add it): the read-back verifies it, the add is not repeated', async () => {
    server.use(http.post('*/api/v1/watchlists/:id/items', async ({ params, request }) => {
      const body = await request.json();
      addWatchlistItem(Number(params.id), body.instrumentId);
      return HttpResponse.error();
    }));
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    const add = await within(await quote('BNSA')).findByRole('button', { name: 'Tambah ke pantauan' });
    await waitFor(() => expect(add).toBeEnabled());
    await user.click(add);
    expect(await screen.findByText(/tercatat di Pantauan Utama\. Jawaban server tidak sampai/)).toBeInTheDocument();
    expect(writes().filter((request) => /items/.test(request.path))).toHaveLength(1);
    expect(await within(strip()).findByRole('link', { name: /BNSA/ })).toBeInTheDocument();
  });

  it('a lost answer that the read-back can NOT confirm stays "Belum pasti" (never done, never failed), with a manual "Periksa lagi" and no repeat', async () => {
    seedList([]);
    server.use(http.post('*/api/v1/watchlists/:id/items', () => HttpResponse.error())); // the server did NOT add it, and the client can not know
    const user = userEvent.setup();
    renderApp('/app/market/2', { user: CUSTOMER });
    const add = await within(await quote('BMDK')).findByRole('button', { name: 'Tambah ke pantauan' });
    await waitFor(() => expect(add).toBeEnabled());
    await user.click(add);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Belum pasti: Belum dapat dipastikan apakah BMDK sudah masuk ke Pantauan utama/);
    expect(writes()).toHaveLength(1);
    const before = gets('/watchlists').length;
    await user.click(within(alert).getByRole('button', { name: 'Periksa lagi' }));
    await waitFor(() => expect(gets('/watchlists').length).toBeGreaterThan(before));
    expect(writes()).toHaveLength(1); // checking again is a READ
  });

  it('an unreadable (HTML) answer to a write is an uncertain outcome, not a success', async () => {
    seedList([]);
    server.use(http.post('*/api/v1/watchlists/:id/items', () => new HttpResponse('<html>gateway</html>', { status: 200, headers: { 'Content-Type': 'text/html' } })));
    const user = userEvent.setup();
    renderApp('/app/market/2', { user: CUSTOMER });
    const add = await within(await quote('BMDK')).findByRole('button', { name: 'Tambah ke pantauan' });
    await waitFor(() => expect(add).toBeEnabled());
    await user.click(add);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Belum pasti/);
    expect(writes()).toHaveLength(1);
  });

  it('401 TOKEN_EXPIRED on a write: nothing is replayed, the message says the change was not saved, and the lists are read again (a READ renews the session)', async () => {
    seedList([]);
    server.use(http.post('*/api/v1/watchlists/:id/items', () => ERR(401, 'TOKEN_EXPIRED')));
    const user = userEvent.setup();
    renderApp('/app/market/2', { user: CUSTOMER });
    const add = await within(await quote('BMDK')).findByRole('button', { name: 'Tambah ke pantauan' });
    await waitFor(() => expect(add).toBeEnabled());
    const before = gets('/watchlists').length;
    await user.click(add);
    expect(await screen.findByText(/perubahan belum disimpan/)).toBeInTheDocument();
    expect(writes()).toHaveLength(1);
    await waitFor(() => expect(gets('/watchlists').length).toBeGreaterThan(before));
  });
});

describe('double clicks, a second tab\'s write, and a user who leaves', () => {
  it('two quick presses are ONE write', async () => {
    seedList([]);
    server.use(http.post('*/api/v1/watchlists/:id/items', async ({ params, request }) => {
      await delay(120);
      const body = await request.json();
      const made = addWatchlistItem(Number(params.id), body.instrumentId);
      return HttpResponse.json(made.item, { status: 201 });
    }));
    const user = userEvent.setup();
    renderApp('/app/market/2', { user: CUSTOMER });
    const add = await within(await quote('BMDK')).findByRole('button', { name: 'Tambah ke pantauan' });
    await waitFor(() => expect(add).toBeEnabled());
    await user.dblClick(add);
    await screen.findByText('BMDK ditambahkan ke Pantauan utama.');
    expect(writes()).toHaveLength(1);
  });

  it('a user who leaves while the write is on the wire does not undo it, and nothing is drawn after they left (no error from a state update on an unmounted screen)', async () => {
    seedList([]);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    let release;
    server.use(http.post('*/api/v1/watchlists/:id/items', async ({ params, request }) => {
      await new Promise((resolve) => { release = resolve; });
      const body = await request.json();
      const made = addWatchlistItem(Number(params.id), body.instrumentId);
      return HttpResponse.json(made.item, { status: 201 });
    }));
    const user = userEvent.setup();
    const view = renderApp('/app/market/2', { user: CUSTOMER });
    const add = await within(await quote('BMDK')).findByRole('button', { name: 'Tambah ke pantauan' });
    await waitFor(() => expect(add).toBeEnabled());
    await user.click(add);
    await waitFor(() => expect(release).toBeTypeOf('function'));
    view.unmount();
    await act(async () => { release(); await delay(60); });
    expect(writes()).toHaveLength(1);
    expect(errors).not.toHaveBeenCalled();
  });
});

describe('session and account isolation', () => {
  it('another session takes over while a write is on the wire: its answer is NOT applied to the new session and no message is shown for it', async () => {
    seedList([]);
    server.use(http.post('*/api/v1/watchlists/:id/items', async ({ params, request }) => {
      await delay(120);
      const body = await request.json();
      const made = addWatchlistItem(Number(params.id), body.instrumentId); // the server DID do it
      return HttpResponse.json(made.item, { status: 201 });
    }));
    const user = userEvent.setup();
    renderApp('/app/market/2', { user: CUSTOMER });
    const add = await within(await quote('BMDK')).findByRole('button', { name: 'Tambah ke pantauan' });
    await waitFor(() => expect(add).toBeEnabled());
    await user.click(add);
    await waitFor(() => expect(writes()).toHaveLength(1));
    act(() => {
      useAuthStore.getState().clearSession();
      useAuthStore.getState().setSession(sessionOf({ ...CUSTOMER, userId: 9, username: 'orang_lain' }, { accessToken: 'token-other' }));
    });
    await swait(300);
    expect(screen.queryByText('BMDK ditambahkan ke Pantauan utama.')).toBeNull();
    expect(screen.queryByText(/Belum pasti|Gagal:/)).toBeNull();
    expect(writes()).toHaveLength(1);
  });

  it('after sign-out nothing of the previous session\'s lists is shown to the next one, and nothing is written', async () => {
    seedList([]);
    addWatchlistItem(1, 1);
    renderApp('/app/watchlists', { user: CUSTOMER });
    expect(await screen.findByRole('region', { name: 'Pantauan utama' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    act(() => { useAuthStore.getState().clearSession(); });
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Pantauan utama' })).toBeNull());
    expect(screen.queryByText('BNSA')).toBeNull();
    expect(writes()).toEqual([]);
  });

  it('a late answer to the lists read of the OLD session is dropped', async () => {
    seedList([]);
    addWatchlistItem(1, 1);
    let first = true;
    server.use(http.get('*/api/v1/watchlists', async () => {
      if (first) {
        first = false;
        await delay(200);
        return HttpResponse.json({ data: [{ watchlistId: 77, name: 'Daftar sesi lama', createdAt: '2026-12-01T02:00:00Z', items: [] }] });
      }
      return HttpResponse.json({ data: [{ watchlistId: 1, name: 'Pantauan utama', createdAt: '2026-12-01T02:00:00Z', items: [] }] });
    }));
    renderApp('/app/watchlists', { user: CUSTOMER });
    await swait(30);
    act(() => {
      useAuthStore.getState().clearSession();
      useAuthStore.getState().setSession(sessionOf({ ...CUSTOMER, userId: 9, username: 'orang_lain' }, { accessToken: 'token-other' }));
    });
    await screen.findByRole('region', { name: 'Pantauan utama' }, FIRST_RENDER_WAIT);
    await swait(300);
    expect(screen.queryByText('Daftar sesi lama')).toBeNull();
  });
});

describe('production isolation of the trading mutations', () => {
  it('a whole journey sends no request to an order, run, cancellation or funding path, and no Idempotency-Key anywhere', async () => {
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    const summary = await quote('BNSA');
    const add = await within(summary).findByRole('button', { name: 'Tambah ke pantauan' });
    await waitFor(() => expect(add).toBeEnabled());
    await user.click(add);
    await screen.findByText(/ditambahkan/);
    expect(requests.filter((request) => request.method !== 'GET' && !/^\/(watchlists)/.test(request.path) && !request.path.startsWith('/auth/'))).toEqual([]);
    expect(requests.filter((request) => /\/orders|\/runs|\/cancel|\/funding/.test(request.path) && request.method !== 'GET')).toEqual([]);
    expect(requests.filter((request) => request.key !== null)).toEqual([]);
  });
});
