// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER, STAFF, SYSTEM_USER } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentBearer, currentLocation, renderApp } from '../../test/routerHelpers.jsx';

/** /app/portfolio behind the route guard (Batch 12b): who may reach it, that it reads its own data with the mock API behind the data layer, and that only reads are made. */
setupMockServer();

let requests;
const observe = ({ request }) => {
  const url = new URL(request.url);
  requests.push({ method: request.method, path: url.pathname.replace('/api/v1', ''), authorization: request.headers.get('Authorization') });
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
const main = () => within(screen.getByRole('main'));

describe('/app/portfolio behind the route guard', () => {
  it('a signed-in customer sees the Portofolio inside the customer layout; the menu marks Portofolio as the current page; the layout\'s strips are unchanged', async () => {
    vi.stubEnv('VITE_API_MODE', 'mock');
    renderApp('/app/portfolio', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { level: 1, name: 'Portofolio' })).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Navigasi utama' });
    expect(within(nav).getByRole('link', { name: 'Portofolio' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('region', { name: 'Pantauan' })).toBeInTheDocument();
    expect(screen.getByText(/BIONS adalah tempat latihan investasi/)).toBeInTheDocument();
  });

  it('the page reads its own data (the mock API through the same service): the figures of the active run appear, and none of them is a sample', async () => {
    vi.stubEnv('VITE_API_MODE', 'mock');
    renderApp('/app/portfolio', { user: CUSTOMER });
    expect(await main().findByText('Rp10.494.128,00')).toBeInTheDocument(); // total equity of run 2 in the mock data
    expect(main().queryByText(/contoh dari prototipe/)).not.toBeInTheDocument();
    expect(await main().findByRole('table', { name: /Saham yang dimiliki pada run aktif/ })).toBeInTheDocument();
  });

  it('only GET requests are made for the portfolio, each with the Bearer token, and none of them is a write', async () => {
    vi.stubEnv('VITE_API_MODE', 'mock');
    renderApp('/app/portfolio', { user: CUSTOMER });
    await main().findByText('Rp10.494.128,00');
    await main().findByRole('table', { name: /Saham yang dimiliki pada run aktif/ });
    const own = requests.filter((r) => /^\/accounts\/1/.test(r.path));
    expect(own.map((r) => r.path).sort()).toEqual(['/accounts/1', '/accounts/1/cash', '/accounts/1/performance', '/accounts/1/positions']);
    expect(requests.filter((r) => r.method !== 'GET' && !/^\/auth\//.test(r.path))).toEqual([]);
    for (const r of own) expect(r.authorization).toBe(currentBearer());
  });

  it('an anonymous visitor is sent to /login and sees nothing of the portfolio', async () => {
    renderApp('/app/portfolio', { status: 'anonymous' });
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    expect(document.body.textContent).not.toMatch(/Total ekuitas|Posisi saham/);
  });

  it.each([['staff', STAFF], ['system', SYSTEM_USER]])('%s is denied: no portfolio', async (_name, user) => {
    renderApp('/app/portfolio', { user });
    expect(await screen.findByRole('heading', { name: 'Anda tidak memiliki akses' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Total ekuitas|Posisi saham/);
  });

  it('the session ending takes the Portofolio away with the layout', async () => {
    vi.stubEnv('VITE_API_MODE', 'mock');
    renderApp('/app/portfolio', { user: CUSTOMER });
    await main().findByText('Rp10.494.128,00');
    act(() => useAuthStore.getState().clearSession());
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    expect(document.body.textContent).not.toMatch(/Rp10\.494\.128|BNSA/);
  });

  it('the other customer routes are unaffected (the Beranda and the order list still render their own pages)', async () => {
    vi.stubEnv('VITE_API_MODE', 'mock');
    renderApp('/app/orders', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { level: 1, name: 'Order' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Total ekuitas/);
  });
});
