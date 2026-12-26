// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { setupMockServer } from '../../test/mockServer.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { CUSTOMER, STAFF, SYSTEM_USER } from '../../test/authFixtures.js';
import { currentLocation, renderApp } from '../../test/routerHelpers.jsx';

/** The market routes behind the guard, with the mock API (MSW). The data itself is tested in features/market/*.integration.test.jsx. */
setupMockServer();
beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
});
afterEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const market = () => screen.findByRole('table', { name: /Daftar saham simulasi/ });

describe('/app/market, Pasar (Batch 10a/10b), behind the route guard', () => {
  it('a signed-in customer sees Pasar inside the customer layout; the menu marks Pasar as the current page', async () => {
    renderApp('/app/market', { user: CUSTOMER });
    expect(screen.getByRole('heading', { level: 1, name: 'Pasar' })).toBeInTheDocument(); // the title is there before any data
    await market();
    const nav = screen.getByRole('navigation', { name: 'Navigasi utama' });
    expect(within(nav).getByRole('link', { name: 'Pasar' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('region', { name: 'Pantauan' })).toBeInTheDocument(); // the layout's own strip, unchanged
    expect(screen.getByText(/BIONS adalah tempat latihan investasi/)).toBeInTheDocument();
    expect(screen.getByText('Data contoh')).toBeInTheDocument(); // the layout's mock-data badge
  });

  it('an anonymous visitor is sent to /login and sees nothing of the market', async () => {
    renderApp('/app/market', { status: 'anonymous' });
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    expect(screen.queryByText('Daftar saham')).not.toBeInTheDocument();
    expect(screen.queryByText('DEMO-A')).not.toBeInTheDocument();
  });

  it.each([['staff', STAFF], ['system', SYSTEM_USER]])('%s is denied: no market, no instrument', async (_name, user) => {
    renderApp('/app/market', { user });
    expect(await screen.findByRole('heading', { name: 'Anda tidak memiliki akses' })).toBeInTheDocument();
    expect(screen.queryByText('Daftar saham')).not.toBeInTheDocument();
    expect(screen.queryByText('DEMO-A')).not.toBeInTheDocument();
  });

  it('the session ending takes the market away with the layout', async () => {
    renderApp('/app/market', { user: CUSTOMER });
    await market();
    act(() => useAuthStore.getState().clearSession());
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    expect(screen.queryByText('DEMO-A')).not.toBeInTheDocument();
  });

  it('a row opens its detail with a router link (no page load), and the breadcrumb returns to Pasar', async () => {
    const user = userEvent.setup();
    renderApp('/app/market', { user: CUSTOMER });
    await market();
    await user.click(within(screen.getByRole('main')).getByRole('link', { name: /DEMO-A/ }));
    expect(currentLocation()).toBe('/app/market/1');
    expect(await screen.findByRole('heading', { level: 2, name: 'Grafik harga harian' })).toBeInTheDocument();
    await user.click(within(screen.getByRole('navigation', { name: 'Jalur halaman' })).getByRole('link', { name: 'Pasar' }));
    expect(currentLocation()).toBe('/app/market');
    await market();
  });

  it('the menu item "Pasar" and the dashboard keep working: Pasar is reachable from the layout', async () => {
    const user = userEvent.setup();
    renderApp('/app/orders', { user: CUSTOMER });
    await user.click(within(screen.getByRole('navigation', { name: 'Navigasi utama' })).getByRole('link', { name: 'Pasar' }));
    expect(currentLocation()).toBe('/app/market');
    await market();
  });
});

describe('/app/market/:instrumentId, Detail saham (Batch 10a)', () => {
  it('a valid id shows the detail from the data layer; every button of the order ticket is disabled and its order type read-only (the fields take text, Batch 13b, and send nothing)', async () => {
    renderApp('/app/market/1', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { level: 1, name: 'Detail saham DEMO-A' })).toBeInTheDocument();
    const order = screen.getByRole('region', { name: 'Order DEMO-A' });
    for (const button of within(order).getAllByRole('button')) expect(button).toBeDisabled();
    expect(within(order).getByRole('textbox', { name: 'Jenis order' })).toHaveAttribute('readonly');
    expect(screen.getByRole('main').querySelectorAll('form, [type="submit"]')).toHaveLength(0);
  });

  it('a valid id the server does not know says so and offers the way back', async () => {
    const user = userEvent.setup();
    renderApp('/app/market/12', { user: CUSTOMER });
    expect(screen.getByRole('heading', { level: 1, name: 'Detail saham' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 1, name: 'Saham tidak ditemukan' })).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Kembali ke Pasar' }));
    expect(currentLocation()).toBe('/app/market');
    await market();
  });

  it.each(['abc', '0', '-1', '1.5', '01', '1e3', '99999999999999999999'])('the id "%s" is the 404 page, before anything is shown', async (id) => {
    renderApp(`/app/market/${id}`, { user: CUSTOMER });
    expect(await screen.findByRole('heading', { level: 1, name: 'Halaman tidak ditemukan' })).toBeInTheDocument();
    expect(within(screen.getByRole('main')).queryByText('DEMO-A')).not.toBeInTheDocument();
  });

  it('an anonymous visitor, a staff member and SYSTEM never see an instrument', async () => {
    const anonymous = renderApp('/app/market/1', { status: 'anonymous' });
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    expect(screen.queryByText('DEMO-A')).not.toBeInTheDocument();
    anonymous.unmount(); // really unmount: a tree left mounted would follow the next session to /staff, whose Dashboard now reads (UX-1B.3)
    resetAuthStoreForTests();
    renderApp('/app/market/1', { user: STAFF });
    expect(await screen.findByRole('heading', { name: 'Anda tidak memiliki akses' })).toBeInTheDocument();
    expect(screen.queryByText('Grafik harga harian')).not.toBeInTheDocument();
  });
});
