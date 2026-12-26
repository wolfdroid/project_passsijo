import { act, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { resetAuthStoreForTests, useAuthStore } from '../stores/useAuthStore.js';
import { currentLocation, renderApp } from '../test/routerHelpers.jsx';
import { CUSTOMER, STAFF, STAFF_EXPIRED_ROLE, SYSTEM_USER, sessionOf } from '../test/authFixtures.js';

afterEach(() => resetAuthStoreForTests());

/**
 * The route guard, every combination of who is asking and where, through the real route tree.
 * "allowed" = the page renders; "denied" = "Anda tidak memiliki akses" and nothing of the page; "checking" = the
 * session is not known yet; "login" = redirected to /login.
 */
const OUTCOME = {
  allowed: () => {
    expect(screen.queryByText('Anda tidak memiliki akses')).not.toBeInTheDocument();
    expect(screen.queryByText('Memeriksa sesi…')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
  },
  denied: () => {
    expect(screen.getByRole('heading', { name: 'Anda tidak memiliki akses' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  },
  checking: () => {
    expect(screen.getByText('Memeriksa sesi…')).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  },
  login: () => {
    expect(currentLocation()).toMatch(/^\/login/);
    expect(screen.getByRole('heading', { level: 1, name: 'Masuk' })).toBeInTheDocument();
  },
};

const withRoles = (staffRoles) => ({ ...STAFF, staffRoles });

const WHO = {
  checking: { options: {} },
  anonymous: { options: { status: 'anonymous' } },
  customer: { options: { user: CUSTOMER } },
  staff: { options: { user: STAFF } },
  'a SYSTEM user': { options: { user: SYSTEM_USER } },
  'staff whose only role has expired': { options: { user: STAFF_EXPIRED_ROLE } },
  'staff with no roles': { options: { user: withRoles([]) } },
  'staff with one expired and one active role': { options: { user: withRoles([{ code: 'SUPPORT', expiresAt: '2020-01-01T00:00:00Z' }, { code: 'MODERATOR', expiresAt: '2999-01-01T00:00:00Z' }]) } },
  'staff whose role ends in the future': { options: { user: withRoles([{ code: 'ADMIN', expiresAt: '2999-01-01T00:00:00Z' }]) } },
  'a suspended customer': { options: { user: { ...CUSTOMER, status: 'SUSPENDED' } } },
  'a closed staff member': { options: { user: { ...STAFF, status: 'CLOSED' } } },
  'a customer that carries staff grants': { options: { user: { ...CUSTOMER, staffRoles: [{ code: 'ADMIN', expiresAt: null }] } } },
};

const MATRIX = [
  // who, customer page /app/orders, staff page /staff/log-audit, onboarding
  ['checking', 'checking', 'checking', 'checking'],
  ['anonymous', 'login', 'login', 'login'],
  ['customer', 'allowed', 'denied', 'allowed'],
  ['staff', 'denied', 'allowed', 'denied'],
  ['a SYSTEM user', 'denied', 'denied', 'denied'],
  ['staff whose only role has expired', 'denied', 'denied', 'denied'],
  ['staff with no roles', 'denied', 'denied', 'denied'],
  ['staff with one expired and one active role', 'denied', 'allowed', 'denied'],
  ['staff whose role ends in the future', 'denied', 'allowed', 'denied'],
  ['a suspended customer', 'denied', 'denied', 'denied'],
  ['a closed staff member', 'denied', 'denied', 'denied'],
  ['a customer that carries staff grants', 'allowed', 'denied', 'allowed'], // grants are ignored for a CUSTOMER: never a way into the staff area
];

describe('route guard matrix', () => {
  it.each(MATRIX.flatMap(([who, customerPage, staffPage, onboarding]) => [
    [who, '/app/orders', customerPage],
    [who, '/staff/log-audit', staffPage],
    [who, '/onboarding', onboarding],
  ]))('%s opens %s: %s', (who, path, outcome) => {
    renderApp(path, WHO[who].options);
    OUTCOME[outcome]();
  });

  it('every refusal draws no simulation strip', () => {
    renderApp('/staff', WHO.customer.options);
    expect(screen.queryByRole('note')).not.toBeInTheDocument(); // the simulation strip is not drawn (2026-12-22)
  });

  it('a refusal says nothing about the page that was refused', () => {
    renderApp('/staff/log-audit', WHO.customer.options);
    expect(document.body.textContent).not.toMatch(/log audit|moderasi|kontrol simulasi/i);
  });

  it('is exercised through the real stores only: no application code sets the session', () => {
    renderApp('/app', WHO.checking.options);
    expect(screen.getByText('Memeriksa sesi…')).toBeInTheDocument(); // the app on its own never leaves "checking"
  });
});

describe('the other session states', () => {
  const challenge = { status: 'CODE_REQUIRED', challengeId: 'A'.repeat(43), purpose: 'NEW_DEVICE_SIGN_IN', method: 'EMAIL', sentTo: 'r*******@example.test', expiresAt: '2026-12-14T08:10:00Z', attemptsLeft: 5 };

  it('temporarilyUnavailable: a clear message, no private page, not a redirect to sign in', () => {
    renderApp('/app/orders');
    act(() => {
      useAuthStore.getState().markUnavailable();
    });
    return screen.findByRole('heading', { name: 'Layanan belum dapat dihubungi' }).then(() => {
      expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
      expect(currentLocation()).toBe('/app/orders');
    });
  });

  it('verificationRequired: sent to the code screen', async () => {
    renderApp('/app/orders');
    act(() => {
      useAuthStore.getState().requireVerification(challenge);
    });
    await screen.findByRole('heading', { level: 1, name: 'Masukkan kode dari email' });
    expect(currentLocation()).toBe('/verify-device');
  });

  it('verificationRequired on the staff area goes to the same code screen', async () => {
    renderApp('/staff');
    act(() => {
      useAuthStore.getState().requireVerification({ ...challenge, purpose: 'STAFF_SIGN_IN' });
    });
    await screen.findByRole('heading', { level: 1, name: 'Masukkan kode dari email' });
    expect(currentLocation()).toBe('/verify-device');
  });

  it('a STAFF user whose roles are not loaded yet (sign-in answer only) keeps seeing "Memeriksa sesi…"', () => {
    const { staffRoles, ...userOnly } = STAFF; // eslint-disable-line no-unused-vars
    renderApp('/staff');
    act(() => {
      useAuthStore.getState().setSession(sessionOf(userOnly));
    });
    return screen.findByText('Memeriksa sesi…').then(() => {
      expect(screen.queryByRole('navigation', { name: 'Navigasi staf' })).not.toBeInTheDocument();
      expect(useAuthStore.getState().user.staffRoles).toBeNull();
    });
  });

  it('...and opens as soon as the profile (GET /me) brings the roles', async () => {
    const { staffRoles, ...userOnly } = STAFF; // eslint-disable-line no-unused-vars
    renderApp('/staff');
    act(() => {
      useAuthStore.getState().setSession(sessionOf(userOnly));
    });
    await screen.findByText('Memeriksa sesi…');
    act(() => {
      useAuthStore.getState().setSession(sessionOf(STAFF));
    });
    expect(await screen.findByRole('navigation', { name: 'Navigasi staf' })).toBeInTheDocument();
  });

  it('a customer is not held back by roles that are not loaded', () => {
    const { staffRoles, ...userOnly } = CUSTOMER; // eslint-disable-line no-unused-vars
    renderApp('/app');
    act(() => {
      useAuthStore.getState().setSession(sessionOf(userOnly));
    });
    return screen.findByRole('heading', { level: 1, name: 'Beranda' });
  });
});
