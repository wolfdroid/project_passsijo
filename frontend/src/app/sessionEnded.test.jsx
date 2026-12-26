import { StrictMode, useEffect } from 'react';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../services/appError.js';
import { endSignOutContext, handleSessionFailure } from '../services/authRefreshSetup.js';
import { getAuthApi } from '../services/authServices.js';
import { resetAuthStoreForTests, useAuthStore } from '../stores/useAuthStore.js';
import { CUSTOMER, STAFF, sessionOf } from '../test/authFixtures.js';
import { currentLocation, rememberedPage, renderApp } from '../test/routerHelpers.jsx';
import { RequireSession } from './guards.jsx';

const title = 'Sesi Anda berakhir';
const description = 'Untuk keamanan, masuk lagi untuk melanjutkan. Order yang sudah dikirim tetap berjalan dan tidak ikut dibatalkan.';
const action = 'Masuk lagi';
const store = () => useAuthStore.getState();
const dialog = () => screen.getByRole('alertdialog', { name: title });

function end(reason = 'SESSION_EXPIRED') {
  const { generation } = store();
  act(() => store().endSession(reason, generation));
}

afterEach(() => {
  resetAuthStoreForTests();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('session-ended dialog', () => {
  it('uses the prototype wording and token-based, responsive BIONS layout', () => {
    renderApp('/app', { user: CUSTOMER });
    end();
    const modal = dialog();
    expect(modal).toHaveAttribute('aria-modal', 'true');
    expect(modal).toHaveAccessibleDescription(description);
    expect(modal).toHaveClass('w-full', 'max-w-col-minor', 'p-6', 'sm:p-8');
    expect(screen.getByTestId('session-ended-backdrop')).toHaveClass('overflow-y-auto');
    const button = within(modal).getByRole('button', { name: action });
    expect(button).toHaveClass('min-h-11', 'min-w-11', 'w-full', 'focus-ring');
    expect(within(modal).getAllByRole('button')).toHaveLength(1);
    expect(button).toHaveFocus();
    expect(screen.queryByRole('note')).not.toBeInTheDocument(); // the simulation strip is not drawn (2026-12-22)
  });

  it('keeps focus on the only action for Tab and Shift+Tab, ignores Escape and backdrop, then uses Enter', async () => {
    const user = userEvent.setup();
    renderApp('/app/portfolio', { user: CUSTOMER });
    end();
    const button = within(dialog()).getByRole('button', { name: action });
    await user.tab();
    expect(button).toHaveFocus();
    await user.tab({ shift: true });
    expect(button).toHaveFocus();
    await user.keyboard('{Escape}');
    await user.click(screen.getByTestId('session-ended-backdrop'));
    expect(currentLocation()).toBe('/app/portfolio');
    expect(button).toHaveFocus();
    expect(dialog()).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Navigasi utama' })).not.toBeInTheDocument();

    await user.tab();
    expect(button).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(currentLocation()).toBe('/login');
    expect(rememberedPage()).toBe('/app/portfolio');
    expect(store().sessionNotice).toBeNull();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('unmounts the private child and never initiates a new business request on the neutral screen', () => {
    const unmountPrivate = vi.fn();
    const request = vi.fn();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected request'));
    function PrivatePage() {
      useEffect(() => {
        request();
        return unmountPrivate;
      }, []);
      return <p>Saldo privat Rp9.876.543</p>;
    }
    store().setSession(sessionOf(CUSTOMER, { accessToken: 'private-access-value' }));
    const router = createMemoryRouter([
      { element: <RequireSession area="customer" />, children: [{ path: '/app', element: <PrivatePage /> }] },
      { path: '/login', element: <p>Masuk</p> },
    ], { initialEntries: ['/app'] });
    render(<RouterProvider router={router} />);
    expect(screen.getByText('Saldo privat Rp9.876.543')).toBeInTheDocument();
    end();
    expect(dialog()).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Rp9\.876\.543|private-access-value|SESSION_EXPIRED/);
    expect(unmountPrivate).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('notice and return navigation', () => {
  it.each([
    ['/app/orders/5?status=WORKING', CUSTOMER, '/app/orders/5?status=WORKING'],
    ['/staff/log-audit', STAFF, '/staff/log-audit'],
    ['/app/rahasia', CUSTOMER, null],
    ['/onboarding', CUSTOMER, null],
  ])('uses the registered login and safe return path from %s', async (path, account, target) => {
    renderApp(path, { user: account });
    end();
    expect(Boolean(screen.queryByText('Setelah masuk, Anda kembali ke halaman ini.'))).toBe(target !== null);
    await userEvent.setup().click(within(dialog()).getByRole('button', { name: action }));
    expect(currentLocation()).toBe('/login');
    expect(rememberedPage()).toBe(target);
    expect(screen.getByRole('heading', { name: 'Masuk' })).toBeInTheDocument();
  });

  it('does not follow an external next parameter or pass a token or fragment to login', async () => {
    renderApp('/app/orders/5?next=https%3A%2F%2Fevil.invalid&token=private#discard', { user: CUSTOMER });
    end();
    await userEvent.setup().click(within(dialog()).getByRole('button', { name: action }));
    expect(currentLocation()).toBe('/login');
    expect(rememberedPage()).toBe('/app/orders/5');
  });

  it('consumes the notice and replaces the route once even when two requests end the same session', async () => {
    store().setSession(sessionOf(CUSTOMER));
    const router = createMemoryRouter([
      { element: <RequireSession area="customer" />, children: [{ path: '/app', element: <p>Privat</p> }] },
      { path: '/login', element: <p>Masuk</p> },
    ], { initialEntries: ['/app'] });
    const actionSpy = vi.spyOn(router, 'navigate');
    render(<StrictMode><RouterProvider router={router} /></StrictMode>);
    const { generation } = store();
    act(() => {
      const context = { operation: 'refresh', generation };
      handleSessionFailure(new AppError('failed', { code: 'REFRESH_TOKEN_INVALID', status: 401 }), context);
      handleSessionFailure(new AppError('failed again', { code: 'REFRESH_TOKEN_REUSED', status: 401 }), context);
    });
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    expect(store().sessionNotice.reason).toBe('REFRESH_TOKEN_INVALID');
    const noticeGeneration = store().generation;
    await userEvent.setup().dblClick(within(dialog()).getByRole('button', { name: action }));
    expect(actionSpy).toHaveBeenCalledExactlyOnceWith('/login', expect.objectContaining({ replace: true, state: { next: '/app' } }));
    expect(store().consumeSessionNotice(noticeGeneration)).toBeNull();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('removes the dialog if a new generation is authenticated', () => {
    renderApp('/app', { user: CUSTOMER });
    end();
    expect(dialog()).toBeInTheDocument();
    const old = store().generation;
    act(() => store().setSession(sessionOf(CUSTOMER, { accessToken: 'new-token' })));
    expect(store().consumeSessionNotice(old)).toBeNull();
    expect(store().sessionNotice).toBeNull();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Beranda' })).toBeInTheDocument();
    expect(currentLocation()).toBe('/app');
  });

  it('ignores a notice whose generation does not match the anonymous context', () => {
    renderApp('/app', { user: CUSTOMER });
    act(() => useAuthStore.setState({
      status: 'anonymous', user: null, accessToken: null,
      sessionNotice: { kind: 'sessionEnded', reason: 'SESSION_ENDED', generation: store().generation - 1 },
    }));
    expect(store().consumeSessionNotice(store().generation)).toBeNull();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(currentLocation()).toBe('/login');
    expect(rememberedPage()).toBe('/app');
  });

  it('leaves a public route in place when an authenticated session ends there', () => {
    renderApp('/', { user: CUSTOMER });
    end();
    expect(currentLocation()).toBe('/');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(store().sessionNotice.reason).toBe('SESSION_EXPIRED');
  });
});


describe('session failure and explicit sign-out stay separate', () => {
  it.each([
    ['SESSION_ENDED', 401], ['REFRESH_TOKEN_REUSED', 401], ['REFRESH_LOCK_UNAVAILABLE', null],
    ['REFRESH_USER_MISMATCH', null], ['SESSION_EXPIRED', 401], ['REFRESH_SIGN_OUT_PENDING', null],
  ])('shows session-ended flow when the existing refresh policy ends the session for %s', (code, status) => {
    renderApp('/app', { user: CUSTOMER });
    const { generation } = store();
    act(() => handleSessionFailure(new AppError('test', { code, status }), { operation: 'refresh', generation }));
    expect(dialog()).toBeInTheDocument();
    expect(store().status).toBe('anonymous');
    if (['REFRESH_TOKEN_REUSED', 'REFRESH_LOCK_UNAVAILABLE', 'REFRESH_SIGN_OUT_PENDING'].includes(code)) {
      expect(dialog()).toHaveAccessibleDescription(store().sessionNotice.message);
    }
  });

  it.each(['TOKEN_INVALID', 'AUTH_REQUIRED', 'TOKEN_EXPIRED'])('%s after the qualifying app request ends the session', (code) => {
    renderApp('/app', { user: CUSTOMER });
    const { generation } = store();
    act(() => handleSessionFailure(new AppError('test', { code, status: 401 }), {
      operation: 'request', generation, usesSessionToken: true, method: 'GET', afterRefresh: true, replayed: true,
    }));
    expect(store().status).toBe('anonymous');
    expect(dialog()).toBeInTheDocument();
  });

  it.each([
    ['NETWORK_ERROR', null, false], ['REQUEST_TIMEOUT', null, false], ['REQUEST_ABORTED', null, false],
    ['INTERNAL_ERROR', 500, false], ['SERVICE_UNAVAILABLE', 503, false], ['VERIFICATION_DEFERRED', null, false],
    ['VERIFICATION_EXHAUSTED', 503, false], ['FORBIDDEN', 403, false], ['OUTCOME_UNCONFIRMED', 503, true],
  ])('keeps an active session and shows no dialog for %s', (code, status, outcomeUncertain) => {
    renderApp('/app', { user: CUSTOMER });
    const { generation } = store();
    act(() => handleSessionFailure(new AppError('test', { code, status, outcomeUncertain }), { operation: 'refresh', generation }));
    expect(store()).toMatchObject({ status: 'authenticated', generation, sessionNotice: null });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Beranda' })).toBeInTheDocument();
  });

  it.each([
    ['SIGNED_OUT', 'signedOut'],
    ['SESSION_ENDED', 'signedOut'],
    ['SIGN_OUT_UNCONFIRMED', 'signOutUnconfirmed'],
  ])('preserves the dedicated %s notice for a future explicit sign-out UI without showing expiration', (reason, kind) => {
    renderApp('/app', { user: CUSTOMER });
    act(() => endSignOutContext(reason, store().generation));
    expect(store().sessionNotice).toMatchObject({ kind, reason });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(currentLocation()).toBe('/login');
    expect(rememberedPage()).toBeNull(); // somebody who chose to leave: nothing is remembered
  });

  it('shows no expiration dialog when sign-out is cancelled before dispatch', async () => {
    vi.stubEnv('VITE_API_MODE', 'mock');
    renderApp('/app', { user: CUSTOMER });
    await act(async () => {
      const result = await getAuthApi().signOut({ signal: AbortSignal.abort() });
      expect(result).toMatchObject({ logoutStarted: false, localCleared: false });
    });
    expect(store()).toMatchObject({ status: 'authenticated', sessionNotice: null });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(currentLocation()).toBe('/app');
  });
});
