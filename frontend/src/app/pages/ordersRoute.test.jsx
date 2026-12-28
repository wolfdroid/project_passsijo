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
 * The order routes behind the guard, with the mock API (MSW) behind the data layer (Batch 11b). The screens' states are tested in features/orders/*.integration.test.jsx; this file is about
 * who may reach the routes and how the routes behave inside the customer layout.
 */
setupMockServer();

let requests;
const observe = ({ request }) => {
  const url = new URL(request.url);
  requests.push({ method: request.method, path: url.pathname.replace('/api/v1', '') });
};

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.stubEnv('VITE_API_MODE', 'mock');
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

const list = () => screen.findByRole('table', { name: /Daftar order dengan waktu/ });
const main = () => within(screen.getByRole('main'));

describe('/app/orders, the order list, behind the route guard', () => {
  it('a signed-in customer sees the list inside the customer layout; the menu marks Order as the current page; the layout\'s strips are unchanged', async () => {
    renderApp('/app/orders', { user: CUSTOMER });
    expect(screen.getByRole('heading', { level: 1, name: 'Order' })).toBeInTheDocument(); // the title is there before any data
    await list();
    const nav = screen.getByRole('navigation', { name: 'Navigasi utama' });
    expect(within(nav).getByRole('link', { name: 'Order' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('region', { name: 'Pantauan' })).toBeInTheDocument();
    expect(screen.getByText(/BIONS adalah tempat latihan investasi/)).toBeInTheDocument();
    expect(screen.getByText('Data contoh')).toBeInTheDocument(); // the layout's mock-data badge
  });

  it('an anonymous visitor is sent to /login and sees nothing of the orders', async () => {
    renderApp('/app/orders', { status: 'anonymous' });
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    expect(document.body.textContent).not.toMatch(/BNSA|Daftar order/);
  });

  it.each([['staff', STAFF], ['system', SYSTEM_USER]])('%s is denied: no order list, no order', async (_name, user) => {
    renderApp('/app/orders', { user });
    expect(await screen.findByRole('heading', { name: 'Anda tidak memiliki akses' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/BNSA|Daftar order/);
  });

  it('the session ending takes the list away with the layout', async () => {
    renderApp('/app/orders', { user: CUSTOMER });
    await list();
    act(() => useAuthStore.getState().clearSession());
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    expect(document.body.textContent).not.toMatch(/BNSA|order 11\b/i);
  });

  it('a row opens its detail with a router link (no page load), and the path back returns to the list', async () => {
    const user = userEvent.setup();
    renderApp('/app/orders', { user: CUSTOMER });
    const table = await list();
    await user.click(within(table).getByRole('link', { name: 'Lihat detail order 7' }));
    expect(currentLocation()).toBe('/app/orders/7');
    expect(await screen.findByRole('heading', { level: 1, name: 'Order 7' })).toBeInTheDocument();
    await user.click(within(screen.getByRole('navigation', { name: 'Jalur halaman' })).getByRole('link', { name: 'Order' }));
    expect(currentLocation()).toBe('/app/orders');
    await list();
  });

  it('the menu item "Order" is reachable from any page of the layout', async () => {
    const user = userEvent.setup();
    renderApp('/app/portfolio', { user: CUSTOMER });
    await user.click(within(screen.getByRole('navigation', { name: 'Navigasi utama' })).getByRole('link', { name: 'Order' }));
    expect(currentLocation()).toBe('/app/orders');
    await list();
  });

  it('the Beranda\'s "Semua order" link lands on this list (the route the dashboard already links to)', async () => {
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    await user.click(await screen.findByRole('link', { name: 'Semua order' }));
    expect(currentLocation()).toBe('/app/orders');
    await list();
  });

  it('reads only: nothing but GETs leaves the page, nothing is stored, no token is shown', async () => {
    renderApp('/app/orders', { user: CUSTOMER });
    await list();
    expect(requests.filter((request) => request.method !== 'GET' && !/^\/auth\//.test(request.path))).toEqual([]);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.body.textContent).not.toMatch(/test-only-token|Bearer|refresh|cookie/i);
  });

});

describe('/app/orders/:orderId, the order detail', () => {
  it('a valid id shows the detail from the data layer; every button but the eye is inert; nothing can cancel the order', async () => {
    renderApp('/app/orders/7', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { level: 1, name: 'Order 7' })).toBeInTheDocument();
    for (const button of main().getAllByRole('button')) if (!/saldo$/.test(button.getAttribute('aria-label') ?? '')) expect(button).toBeDisabled();
    expect(screen.getByRole('main').querySelectorAll('input, form, select, [type="submit"]')).toHaveLength(0);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('an order the server does not know says so and offers the way back', async () => {
    const user = userEvent.setup();
    renderApp('/app/orders/12', { user: CUSTOMER });
    expect(screen.getByRole('heading', { level: 1, name: 'Detail order' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 1, name: 'Order tidak ditemukan' })).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Kembali ke daftar order' }));
    expect(currentLocation()).toBe('/app/orders');
  });

  it.each(['abc', '0', '-1', '1.5', '01', '1e3', '99999999999999999999'])('the id "%s" is the 404 page, before anything is shown', async (id) => {
    renderApp(`/app/orders/${id}`, { user: CUSTOMER });
    expect(await screen.findByRole('heading', { level: 1, name: 'Halaman tidak ditemukan' })).toBeInTheDocument();
    expect(main().queryByText('BNSA')).not.toBeInTheDocument();
  });

  it('an anonymous visitor, a staff member and SYSTEM never see an order', async () => {
    const anonymous = renderApp('/app/orders/7', { status: 'anonymous' });
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    expect(document.body.textContent).not.toMatch(/BMDK|Ringkasan order/);
    anonymous.unmount();
    for (const user of [STAFF, SYSTEM_USER]) {
      resetAuthStoreForTests();
      const { unmount } = renderApp('/app/orders/7', { user });
      expect(await screen.findByRole('heading', { name: 'Anda tidak memiliki akses' })).toBeInTheDocument();
      expect(screen.queryByText('Lot terisi')).not.toBeInTheDocument();
      unmount();
    }
  });
});

describe('the "Order" link above an order', () => {
  const crumb = () => within(screen.getByRole('navigation', { name: 'Jalur halaman' })).getByRole('link', { name: 'Order' });

  it('goes back to the list as it was, when the order was opened from it', async () => {
    renderApp('/app/orders?status=FILLED', { user: CUSTOMER });
    const user = userEvent.setup();
    await user.click(within(await list()).getAllByRole('link')[0]);
    await waitFor(() => expect(currentLocation()).toMatch(/^\/app\/orders\/\d+$/));
    await waitFor(() => crumb());
    await user.click(crumb());
    await waitFor(() => expect(currentLocation()).toBe('/app/orders?status=FILLED'));
  });

  it('opens the whole list, when the order was opened in another way', async () => {
    renderApp('/app/orders/7', { user: CUSTOMER });
    await screen.findByRole('heading', { level: 1, name: 'Order 7' });
    await userEvent.setup().click(crumb());
    await waitFor(() => expect(currentLocation()).toBe('/app/orders'));
  });
});
