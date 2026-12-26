import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetAuthStoreForTests } from '../stores/useAuthStore.js';
import { currentLocation, renderApp } from '../test/routerHelpers.jsx';
import { CUSTOMER } from '../test/authFixtures.js';
import { STAFF_ALL } from '../test/staffFixtures.js';
import { REDIRECT_ALLOWLIST } from './routePolicy.js';

afterEach(() => resetAuthStoreForTests());

const heading = (name) => screen.getByRole('heading', { level: 1, name });

describe('public routes', () => {
  it.each([
    ['/', 'Belajar investasi saham tanpa mempertaruhkan uang sungguhan.'],
    ['/forgot-password', 'Lupa kata sandi?'],
    ['/login', 'Masuk'],
    ['/register', 'Buat akun'], // Batch 18b: the registration screen replaced the placeholder titled "Daftar"
    ['/verify-device', 'Verifikasi tidak dapat dilanjutkan'],
    ['/terms', 'Ketentuan Layanan (draf)'],
    ['/privacy', 'Kebijakan Privasi (draf)'],
  ])('%s opens inside the public layout without a session', (path, title) => {
    renderApp(path);
    expect(heading(title)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'BIONS, ke halaman awal' })).toBeInTheDocument();
    expect(currentLocation()).toBe(path);
  });
});

describe('nested routes and the Outlet', () => {
  it('a customer route renders its page inside the customer layout', () => {
    renderApp('/app/market', { user: CUSTOMER });
    const nav = screen.getByRole('navigation', { name: 'Navigasi utama' });
    expect(within(nav).getByRole('link', { name: 'Pasar' })).toHaveAttribute('aria-current', 'page');
    expect(heading('Pasar')).toBeInTheDocument();
    expect(screen.getByRole('main')).toContainElement(heading('Pasar'));
  });

  it('the dashboard link is current only on /app, not on its children', () => {
    renderApp('/app', { user: CUSTOMER });
    const nav = screen.getByRole('navigation', { name: 'Navigasi utama' });
    expect(within(nav).getByRole('link', { name: 'Beranda' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).queryByRole('link', { name: 'Pasar' })).not.toHaveAttribute('aria-current');
  });

  it('a staff route renders inside the staff layout', () => {
    renderApp('/staff/moderasi', { user: STAFF_ALL });
    const nav = screen.getByRole('navigation', { name: 'Navigasi staf' });
    expect(within(nav).getByRole('link', { name: 'Moderasi Komunitas' })).toHaveAttribute('aria-current', 'page');
    expect(heading('Moderasi Komunitas')).toBeInTheDocument();
  });

  it('every route of the allowlist (FE guide §6) has a page, in the right layout', () => {
    vi.stubEnv('VITE_ENABLE_AI', 'true'); // /app/education is a page only in a build that switches it on
    for (const pattern of REDIRECT_ALLOWLIST) {
      const path = pattern.replace(/:[A-Za-z]+/g, '1');
      const { unmount } = renderApp(path, { user: path.startsWith('/staff') ? STAFF_ALL : CUSTOMER });
      expect(screen.queryByRole('heading', { level: 1, name: 'Halaman tidak ditemukan' }), path).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { level: 1 }), path).toBeInTheDocument();
      expect(currentLocation(), path).toBe(path);
      unmount();
    }
    vi.unstubAllEnvs();
  });

  it('onboarding is a signed-in customer page (Batch 18c: "Siapkan akun simulasi")', () => {
    renderApp('/onboarding', { user: CUSTOMER });
    expect(heading('Siapkan akun simulasi')).toBeInTheDocument();
  });
});

describe('not found', () => {
  it.each([['/nope'], ['/app-lain'], ['/login/extra']])('%s shows the 404 page with a way back', (path) => {
    renderApp(path);
    expect(heading('Halaman tidak ditemukan')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Kembali ke halaman awal' })).toHaveAttribute('href', '/');
  });

  it('an unknown page inside the customer area is a 404 inside the layout', () => {
    renderApp('/app/tidak-ada', { user: CUSTOMER });
    expect(heading('Halaman tidak ditemukan')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Navigasi utama' })).toBeInTheDocument();
  });

  it('an unknown page inside the staff area is a 404 inside the layout', () => {
    renderApp('/staff/tidak-ada', { user: STAFF_ALL });
    expect(heading('Halaman tidak ditemukan')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Navigasi staf' })).toBeInTheDocument();
  });

  it('a 404 never reveals whether a private page exists: an anonymous visitor goes to sign in, not to a 404', () => {
    renderApp('/app/tidak-ada', { status: 'anonymous' });
    expect(currentLocation()).toBe('/login');
  });

  it('the 404 text is identical for an unknown address and an invalid ID', () => {
    const first = renderApp('/app/orders/abc', { user: CUSTOMER });
    const textInvalid = screen.getByRole('main').textContent;
    first.unmount();
    renderApp('/app/zzz', { user: CUSTOMER });
    expect(screen.getByRole('main').textContent).toBe(textInvalid);
  });
});

describe('route IDs are validated before anything would be fetched', () => {
  it.each([
    ['/app/market/', 'Pasar'],
    ['/app/market/12', 'Detail saham'],
    ['/app/orders/42', 'Detail order'],
    ['/app/research/3', 'Detail riset'],
    ['/app/community/posts/9', 'Detail postingan'],
  ])('%s -> %s', (path, title) => {
    renderApp(path, { user: CUSTOMER });
    expect(heading(title)).toBeInTheDocument();
  });

  it.each([['abc'], ['0'], ['-1'], ['1.5'], ['007'], ['1e3'], ['9007199254740993'], ['%20'], ['1%2F2']])('/app/orders/%s is a 404', (id) => {
    renderApp(`/app/orders/${id}`, { user: CUSTOMER });
    expect(heading('Halaman tidak ditemukan')).toBeInTheDocument();
  });
});

describe('placeholders', () => {
  it('no customer page is a placeholder any more: /app/funding is "Dana virtual" (it left this list last; each page has its own route and test)', () => {
    renderApp('/app/funding', { user: CUSTOMER });
    expect(screen.getByRole('heading', { level: 1, name: 'Dana virtual' })).toBeInTheDocument();
    expect(screen.queryByText('Halaman ini sedang disiapkan.')).toBeNull();
  });

  it('show no invented market data, balances or orders', () => {
    renderApp('/app', { user: CUSTOMER });
    expect(screen.getByRole('main').textContent).not.toMatch(/Rp\s?\d|DEMO-|\d+\.\d{3}/);
  });
});
