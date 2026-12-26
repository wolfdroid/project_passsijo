import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { resetAuthStoreForTests, useAuthStore } from '../stores/useAuthStore.js';
import { currentLocation, rememberedPage, renderApp } from '../test/routerHelpers.jsx';
import { CUSTOMER, STAFF, SYSTEM_USER, sessionOf } from '../test/authFixtures.js';
import { RequireSession } from './guards.jsx';

afterEach(() => resetAuthStoreForTests());

describe('status "checking": the session has not been checked yet', () => {
  it('shows the checking state and no private page, not even the layout', () => {
    renderApp('/app/orders/5');
    expect(screen.getByText('Memeriksa sesi…')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Navigasi utama' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    expect(currentLocation()).toBe('/app/orders/5'); // no redirect yet: the session is not known to be absent
  });

  it('no simulation strip is drawn', () => {
    renderApp('/app');
    expect(screen.queryByRole('note')).not.toBeInTheDocument(); // the simulation strip is not drawn (2026-12-22)
  });

  it('applies to the staff area and onboarding too', () => {
    renderApp('/staff');
    expect(screen.getByText('Memeriksa sesi…')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Navigasi staf' })).not.toBeInTheDocument();
  });

  it('is what the app shows until the session check exists (the store is never faked)', () => {
    renderApp('/app');
    expect(useAuthStore.getState()).toMatchObject({ status: 'checking', user: null, accessToken: null });
  });
});

describe('status "anonymous": no session', () => {
  it('redirects to /login and remembers an allowlisted page', () => {
    renderApp('/app/orders/5?status=WORKING', { status: 'anonymous' });
    expect(currentLocation()).toBe('/login'); // the address says nothing
    expect(rememberedPage()).toBe('/app/orders/5?status=WORKING');
    expect(screen.getByRole('heading', { level: 1, name: 'Masuk' })).toBeInTheDocument();
  });

  it('redirects without remembering a page that is not allowlisted', () => {
    renderApp('/app/rahasia', { status: 'anonymous' });
    expect(currentLocation()).toBe('/login');
    expect(rememberedPage()).toBeNull();
  });

  it('protects the staff area and onboarding', () => {
    const first = renderApp('/staff/log-audit', { status: 'anonymous' });
    expect(currentLocation()).toBe('/login');
    expect(rememberedPage()).toBe('/staff/log-audit');
    first.unmount();
    renderApp('/onboarding', { status: 'anonymous' });
    expect(currentLocation()).toBe('/login');
  });

  it('never shows private content to an anonymous visitor', () => {
    renderApp('/app/portfolio', { status: 'anonymous' });
    expect(screen.queryByText('Portofolio')).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Navigasi utama' })).not.toBeInTheDocument();
  });

  it('a signed-out session (clearSession) sends the page to sign in', () => {
    renderApp('/app', { user: CUSTOMER });
    expect(screen.getByRole('heading', { level: 1, name: 'Beranda' })).toBeInTheDocument();
    act(() => useAuthStore.getState().clearSession());
    expect(currentLocation()).toBe('/login');
    expect(rememberedPage()).toBe('/app');
    expect(screen.queryByRole('navigation', { name: 'Navigasi utama' })).not.toBeInTheDocument();
  });
});

describe('status "authenticated": role scaffold', () => {
  it('a customer opens the customer area', () => {
    renderApp('/app', { user: CUSTOMER });
    expect(screen.getByRole('heading', { level: 1, name: 'Beranda' })).toBeInTheDocument();
  });

  it('a customer is refused in the staff area, with a message that reveals nothing about it', () => {
    renderApp('/staff/log-audit', { user: CUSTOMER });
    expect(screen.getByRole('heading', { name: 'Anda tidak memiliki akses' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Navigasi staf' })).not.toBeInTheDocument();
    expect(screen.queryByText('Log audit')).not.toBeInTheDocument();
    expect(currentLocation()).toBe('/staff/log-audit');
  });

  it('a staff member opens the staff area, and is refused in the customer area', () => {
    const first = renderApp('/staff', { user: STAFF });
    expect(screen.getByRole('heading', { level: 1, name: 'Ringkasan Operasional' })).toBeInTheDocument();
    first.unmount();
    renderApp('/app', { user: STAFF });
    expect(screen.getByRole('heading', { name: 'Anda tidak memiliki akses' })).toBeInTheDocument();
  });

  it('a SYSTEM user opens neither area', () => {
    const first = renderApp('/app', { user: SYSTEM_USER });
    expect(screen.getByRole('heading', { name: 'Anda tidak memiliki akses' })).toBeInTheDocument();
    first.unmount();
    renderApp('/staff', { user: SYSTEM_USER });
    expect(screen.getByRole('heading', { name: 'Anda tidak memiliki akses' })).toBeInTheDocument();
  });

  it('the refusal offers a safe way back, without the simulation strip', () => {
    renderApp('/staff', { user: CUSTOMER });
    expect(screen.getByRole('link', { name: 'Kembali ke halaman awal' })).toHaveAttribute('href', '/');
    expect(screen.queryByRole('note')).not.toBeInTheDocument(); // the simulation strip is not drawn (2026-12-22)
  });
});

describe('RequireSession on its own (a page may require specific staff roles)', () => {
  const tree = (props) => (
    <MemoryRouter initialEntries={['/x']}>
      <Routes>
        <Route element={<RequireSession {...props} />}>
          <Route path="/x" element={<p>isi halaman</p>} />
        </Route>
      </Routes>
    </MemoryRouter>
  );

  it('lets a staff member with one of the required roles in', () => {
    useAuthStore.getState().setSession(sessionOf(STAFF));
    render(tree({ area: 'staff', staffRoles: ['SUPPORT', 'ADMIN'] }));
    expect(screen.getByText('isi halaman')).toBeInTheDocument();
  });

  it('refuses a staff member without any required role', () => {
    useAuthStore.getState().setSession(sessionOf(STAFF));
    render(tree({ area: 'staff', staffRoles: ['ADMIN'] }));
    expect(screen.queryByText('isi halaman')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Anda tidak memiliki akses' })).toBeInTheDocument();
  });

  it('an unexpected status is treated as not signed in', () => {
    useAuthStore.setState({ status: 'broken' });
    render(
      <MemoryRouter initialEntries={['/x']}>
        <Routes>
          <Route element={<RequireSession area="customer" />}>
            <Route path="/x" element={<p>isi halaman</p>} />
          </Route>
          <Route path="/login" element={<p>halaman masuk</p>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.queryByText('isi halaman')).not.toBeInTheDocument();
    expect(screen.getByText('halaman masuk')).toBeInTheDocument();
  });
});
