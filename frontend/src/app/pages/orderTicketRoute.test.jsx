// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER, STAFF, SYSTEM_USER } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentLocation, renderApp } from '../../test/routerHelpers.jsx';

/**
 * The order ticket inside /app/market/:instrumentId (Batch 13a: its look; Batch 13b: its fields and data). There is NO ticket route of its own: the ticket is a card of Detail saham, so the guard, the layout and the route
 * are the existing ones. Who may reach it, what a development preview shows, what production shows, and that nothing is ever sent.
 */
const FIRST_RENDER_WAIT = { timeout: 5000 }; // local, on two first assertions only (F-26)
setupMockServer();

let requests;
const observe = ({ request }) => {
  const url = new URL(request.url);
  requests.push({ method: request.method, path: url.pathname.replace('/api/v1', '') });
};

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  mockAuth.resetAuthMock({ now: Date.now() });
  requests = [];
  server.events.on('request:start', observe);
});
afterEach(() => {
  server.events.removeListener('request:start', observe);
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const ticket = () => screen.findByRole('region', { name: 'Order BNSA' });
/** The page reads its own data (quote, bars, position, watchlist) as it loads: wait until no request has been made for a moment, so what comes after is caused by what the test does. */
async function settle() {
  let last = -1;
  while (last !== requests.length) {
    last = requests.length;
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 300)); });
  }
}

describe('the ticket behind the existing route guard', () => {
  it('a signed-in customer sees the ticket inside Detail saham, in the customer layout (no new route, one h1 for the page)', async () => {
    vi.stubEnv('VITE_API_MODE', 'mock');
    renderApp('/app/market/1', { user: CUSTOMER });
    const panel = await ticket();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Detail saham BNSA' })).toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: 'Navigasi utama' })).getByRole('link', { name: 'Pasar' })).toHaveAttribute('aria-current', 'page');
    expect(currentLocation()).toBe('/app/market/1');
    expect(within(panel).getByRole('radio', { name: 'Beli' })).toBeChecked();
  });

  it('an anonymous visitor is sent to /login and sees nothing of the ticket', async () => {
    renderApp('/app/market/1', { status: 'anonymous' });
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    expect(document.body.textContent).not.toMatch(/Order BNSA|Tinjau order/);
  });

  it.each([['staff', STAFF], ['system', SYSTEM_USER]])('%s is denied: no ticket', async (_name, user) => {
    renderApp('/app/market/1', { user });
    expect(await screen.findByRole('heading', { name: 'Anda tidak memiliki akses' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Order BNSA|Tinjau order/);
  });

  it('the session ending takes the ticket away with the layout', async () => {
    vi.stubEnv('VITE_API_MODE', 'mock');
    renderApp('/app/market/1', { user: CUSTOMER });
    await ticket();
    act(() => useAuthStore.getState().clearSession());
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    expect(document.body.textContent).not.toMatch(/Order BNSA|Tinjau order|5\.075 sampai/);
  });

  it('an invalid instrument id is the 404 page: no ticket, no request', async () => {
    renderApp('/app/market/abc', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { level: 1, name: 'Halaman tidak ditemukan' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /^Order / })).not.toBeInTheDocument();
    expect(requests.some((r) => /instruments/.test(r.path))).toBe(false);
  });
});

describe('what the ticket shows with the data of the instrument (no illustrative figure exists any more)', () => {
  it('shows the instrument\'s own lot size and no made-up figure: empty fields, the estimate only after a review; nothing of the 13a preview remains', async () => {
    vi.stubEnv('VITE_API_MODE', 'real');
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.test/api/v1');
    vi.stubEnv('VITE_APP_ENV', 'test');
    renderApp('/app/market/1', { user: CUSTOMER });
    const panel = await ticket();
    expect(within(panel).queryByDisplayValue('5.500')).not.toBeInTheDocument();
    expect(panel.textContent).not.toMatch(/Rp2\.750|Kelipatan 25|Dihitung setelah order dikirim|Dana ditahan/);
    expect(within(panel).getByRole('textbox', { name: /^Harga limit per lembar/ })).toHaveValue('');
    expect(within(panel).getByText('Perkiraan nilai order').nextSibling).toHaveTextContent('Dihitung saat ditinjau');
    await waitFor(() => expect(panel).toHaveTextContent('1 lot = 100 lembar.')); // from the instrument, once it has loaded
  });
});

describe('the ticket alone sends nothing (reviewing and sending: features/ticket/orderSend.integration.test.jsx)', () => {
  it('typing, choosing Jual (which clears the fields) and pressing the review button (disabled then) makes no write of any kind, shows no dialog and no success, and changes the address of no page', async () => {
    vi.stubEnv('VITE_API_MODE', 'mock');
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    const panel = await ticket();
    await waitFor(() => expect(within(panel).getByRole('textbox', { name: /^Jumlah \(lot\)/ })).toBeEnabled());
    await settle();
    const before = requests.length;
    await user.type(within(panel).getByRole('textbox', { name: /^Harga limit per lembar/ }), '5.500');
    await user.type(within(panel).getByRole('textbox', { name: /^Jumlah \(lot\)/ }), '5');
    await user.click(within(panel).getByRole('radio', { name: 'Jual' }));
    await user.click(within(panel).getByRole('button', { name: 'Tinjau order jual' }));
    await user.click(within(panel).getByRole('button', { name: 'Tambah harga limit' }));
    expect(requests.slice(before).filter((r) => r.method !== 'GET')).toEqual([]);
    expect(requests.filter((r) => r.method !== 'GET' && !/^\/auth\//.test(r.path))).toEqual([]);
    expect(requests.some((r) => /\/orders/.test(r.path) && r.method === 'POST')).toBe(false);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(panel.textContent).not.toMatch(/diterima|berhasil|terkirim|sukses/i);
    expect(currentLocation()).toBe('/app/market/1');
  });

  it('the other customer routes are unaffected (the order list and the portfolio render their own pages, with no ticket)', async () => {
    vi.stubEnv('VITE_API_MODE', 'mock');
    renderApp('/app/orders', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { level: 1, name: 'Order' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /^Order DEMO/ })).not.toBeInTheDocument();
  });
});

describe('the development preview of the order review (Batch 13c; never in production, never from the customer ticket)', () => {
  it('mock mode, ?reviewPreview=buy: the review dialog opens over Detail saham with illustrative data, closes with "Ubah order" (the address loses the parameter), and sends nothing', async () => {
    vi.stubEnv('VITE_API_MODE', 'mock');
    const user = userEvent.setup();
    renderApp('/app/market/1?reviewPreview=buy', { user: CUSTOMER });
    const dialog = await screen.findByRole('dialog', { name: 'Tinjau order beli' }, FIRST_RENDER_WAIT); // Batch 17b: the lazily loaded preview is cold on its first render; a LOCAL wait on this one assertion (F-26 pattern of 13d), no global timeout raised
    expect(within(dialog).getByText('Perkiraan nilai order').nextSibling).toHaveTextContent('Rp2.750.000,00');
    await user.click(within(dialog).getByRole('button', { name: 'Kirim order beli' })); // connected to nothing in the preview
    await user.click(within(dialog).getByRole('button', { name: 'Ubah order' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(currentLocation()).toBe('/app/market/1');
    expect(requests.filter((r) => r.method !== 'GET' && !/^\/auth\//.test(r.path))).toEqual([]);
  });

  it('an unknown variant opens nothing', async () => {
    vi.stubEnv('VITE_API_MODE', 'mock');
    renderApp('/app/market/1?reviewPreview=confirm', { user: CUSTOMER });
    await ticket();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('outside mock mode (production behaviour) the parameter does nothing: no dialog, no illustrative amount', async () => {
    vi.stubEnv('VITE_API_MODE', 'real');
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.test/api/v1');
    vi.stubEnv('VITE_APP_ENV', 'test');
    renderApp('/app/market/1?reviewPreview=buy', { user: CUSTOMER });
    const panel = await ticket();
    await waitFor(() => expect(panel).toHaveTextContent('1 lot = 100 lembar.'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Rp2\.750\.000|Rp2\.754\.125/);
  });

  it('the customer\'s own review shows the figures of the API, never the illustrative ones', async () => {
    vi.stubEnv('VITE_API_MODE', 'mock');
    vi.stubEnv('VITE_ENABLE_ORDER_SUBMISSION', 'true'); // Batch 17b-PM: the review exists only when order submission is switched on
    const user = userEvent.setup();
    renderApp('/app/market/1', { user: CUSTOMER });
    const panel = await ticket();
    await waitFor(() => expect(within(panel).getByRole('textbox', { name: /^Jumlah \(lot\)/ })).toBeEnabled());
    await user.type(within(panel).getByRole('textbox', { name: /^Harga limit per lembar/ }), '5.500');
    await user.type(within(panel).getByRole('textbox', { name: /^Jumlah \(lot\)/ }), '5');
    await user.click(within(panel).getByRole('button', { name: 'Tinjau order beli' }));
    const dialog = await screen.findByRole('dialog', { name: 'Tinjau order beli' });
    await waitFor(() => expect(within(dialog).getByText('Total dana ditahan').nextSibling).toHaveTextContent('Rp2.754.125,00'));
    expect(within(dialog).getByText('Daya beli').nextSibling).toHaveTextContent('Rp3.427.155,50'); // the fixture says 4.992.500,00
    expect(requests.filter((r) => r.path === '/orders/estimate')).toHaveLength(1);
  });
});

describe('the development preview of the order RESULT panel (Batch 14c; never in production, never from the customer ticket)', () => {
  it('mock mode, ?resultPreview=uncertain: the panel opens with illustrative data, its buttons only close it, and NO request other than reads is sent (no POST, no check)', async () => {
    vi.stubEnv('VITE_API_MODE', 'mock');
    const user = userEvent.setup();
    renderApp('/app/market/1?resultPreview=uncertain', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { name: 'Hasil order belum pasti' }, FIRST_RENDER_WAIT)).toBeInTheDocument(); // Batch 17b: local wait, see above
    expect(screen.getByText('Status pengiriman order belum dapat dipastikan.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Periksa status' })); // only animates the preview (Batch 14d): RECOVERING, no request
    expect(screen.getByRole('heading', { name: 'Memeriksa status order…' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Kembali ke BNSA' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Memeriksa status order…' })).not.toBeInTheDocument());
    expect(currentLocation()).toBe('/app/market/1');
    expect(requests.filter((r) => r.method !== 'GET' && !/^\/auth\//.test(r.path))).toEqual([]);
    expect(requests.filter((r) => /\/requests\//.test(r.path))).toEqual([]);
  });
  it('an unknown variant opens nothing; outside mock mode the parameter does nothing and no illustrative order number appears', async () => {
    vi.stubEnv('VITE_API_MODE', 'mock');
    const first = renderApp('/app/market/1?resultPreview=confirm', { user: CUSTOMER });
    await ticket();
    expect(screen.queryByRole('heading', { name: /Order diterima|Hasil order|Order tidak dibuat/ })).not.toBeInTheDocument();
    first.unmount();
    vi.stubEnv('VITE_API_MODE', 'real');
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.test/api/v1');
    vi.stubEnv('VITE_APP_ENV', 'test');
    renderApp('/app/market/1?resultPreview=accepted', { user: CUSTOMER });
    await ticket();
    expect(screen.queryByRole('heading', { name: /Order diterima/ })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/1042|2\.754\.125/);
  });
});
