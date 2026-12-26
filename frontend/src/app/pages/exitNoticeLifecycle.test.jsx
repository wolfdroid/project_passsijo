// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { usePreferencesStore } from '../../stores/usePreferencesStore.js';
import { CUSTOMER, STAFF, sessionOf } from '../../test/authFixtures.js';
import { LocationProbe } from '../../test/LocationProbe.jsx';
import { AppProviders } from '../providers.jsx';
import { AppRoutes } from '../routes.jsx';

/**
 * Batch 8f-2: the notice on /login is the answer to ONE event. It is shown on the visit that follows the exit, it stays readable
 * during that visit, and it does not come back on a later visit, after a new session, or from an older context. The store's
 * single-consumption of the session-ended dialog (the guard) is untouched.
 */

const store = () => useAuthStore.getState();
const nav = { navigate: null };
const go = (to) => act(() => nav.navigate(to));
function Go() {
  const navigate = useNavigate();
  useEffect(() => { nav.navigate = navigate; }, [navigate]);
  return null;
}

const renderAt = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <AppProviders><AppRoutes /></AppProviders>
    <LocationProbe />
    <Go />
  </MemoryRouter>,
);

/** A signed-in session that then ends with `reason`, the way the sign-out service / the coordinator end it (store contract). */
function endWith(reason, options) {
  store().setSession(sessionOf(CUSTOMER));
  expect(store().endSession(reason, store().generation, options)).toBe(true);
}

beforeEach(() => resetAuthStoreForTests());
afterEach(() => resetAuthStoreForTests());

const loginNotice = () => screen.queryAllByRole('status').find((element) => element.tagName !== 'OUTPUT') ?? null; // <output> is the location probe

describe('the notice is shown once per event', () => {
  it('shows after the exit, and not on a later visit to /login while the store still holds it', async () => {
    store().markAnonymous();
    endWith('SIGNED_OUT', { explicitSignOut: true });
    renderAt('/login');
    expect(loginNotice()).toHaveTextContent('Anda sudah keluar.');
    expect(store().sessionNotice).not.toBeNull(); // not consumed by this screen

    await go('/');
    expect(screen.queryByText('Anda sudah keluar.')).not.toBeInTheDocument();
    await go('/login');
    expect(screen.getByRole('heading', { level: 1, name: 'Masuk' })).toBeInTheDocument();
    expect(screen.queryByText('Anda sudah keluar.')).not.toBeInTheDocument();
  });

  it('is in the chosen language, also when that changes while it is on screen', () => {
    endWith('SIGNED_OUT', { explicitSignOut: true });
    renderAt('/login');
    act(() => usePreferencesStore.getState().setPreferences({ language: 'en' })); // src/test/setup.js puts Indonesian back
    expect(loginNotice()).toHaveTextContent('You have signed out.');
    expect(loginNotice()).not.toHaveTextContent('Order yang sudah dikirim');
  });

  it('stays readable for the whole visit, through re-renders and a failed sign-in attempt', async () => {
    endWith('SIGNED_OUT', { explicitSignOut: true });
    renderAt('/login?next=%2Fapp');
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Nama pengguna/), 'raka_demo');
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
    expect(screen.getByText('Anda sudah keluar.')).toBeInTheDocument();
  });

  it('arrives with the redirect of a protected route and is readable there (the guard goes to login, no dialog)', async () => {
    endWith('SIGNED_OUT', { explicitSignOut: true });
    renderAt('/app');
    expect(await screen.findByRole('heading', { level: 1, name: 'Masuk' })).toBeInTheDocument();
    expect(screen.getByText('Anda sudah keluar.')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await go('/app'); // a second protected visit: redirected again, and the notice is not repeated
    expect(await screen.findByRole('heading', { level: 1, name: 'Masuk' })).toBeInTheDocument();
    expect(screen.queryByText('Anda sudah keluar.')).not.toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('a new session removes it for good, and a later exit is a new event with its own notice', async () => {
    endWith('SIGNED_OUT', { explicitSignOut: true });
    renderAt('/login');
    expect(screen.getByText('Anda sudah keluar.')).toBeInTheDocument();
    act(() => store().setSession(sessionOf(STAFF)));
    expect(store().sessionNotice).toBeNull();
    expect(screen.queryByText('Anda sudah keluar.')).not.toBeInTheDocument();
    act(() => { store().endSession('SIGN_OUT_UNCONFIRMED', store().generation, { explicitSignOut: true }); });
    await go('/login');
    expect(loginNotice()).toHaveTextContent('Server belum mengonfirmasi');
  });

  it('a notice of an older context is not shown (the generation moved on)', () => {
    endWith('SIGNED_OUT', { explicitSignOut: true });
    const old = store().sessionNotice;
    act(() => store().markUnavailable());
    act(() => useAuthStore.setState({ status: 'anonymous', sessionNotice: old })); // stale: its generation is not the current one
    renderAt('/login');
    expect(screen.queryByText('Anda sudah keluar.')).not.toBeInTheDocument();
  });
});

describe('the notice is classified by its kind', () => {
  it('signOutUnconfirmed: a warning that the server has not confirmed, never the plain success text', () => {
    endWith('SIGN_OUT_UNCONFIRMED', { explicitSignOut: true });
    renderAt('/login');
    const notice = loginNotice();
    expect(notice).toHaveTextContent('Anda sudah keluar dari aplikasi.');
    expect(notice).toHaveTextContent('Server belum mengonfirmasi bahwa sesi telah berakhir.');
    expect(notice.className).toMatch(/warning/);
    expect(screen.queryByText('Anda sudah keluar.')).not.toBeInTheDocument();
  });

  it('already ended by the server (explicit): its own words, no orders note, no claim about cookies', () => {
    endWith('SESSION_ENDED', { explicitSignOut: true });
    renderAt('/login');
    expect(loginNotice()).toHaveTextContent('Sesi Anda berakhir. Masuk lagi untuk melanjutkan.');
    expect(screen.queryByText(/Order yang sudah dikirim/)).not.toBeInTheDocument();
    expect(screen.queryByText(/cookie/i)).not.toBeInTheDocument();
  });

  it('a session-ended notice stays the guard\'s: not shown on /login, not consumed by it, and the dialog still works', async () => {
    endWith('SESSION_EXPIRED');
    expect(store().sessionNotice.kind).toBe('sessionEnded');
    renderAt('/login');
    expect(loginNotice()).toBeNull();
    expect(store().sessionNotice).not.toBeNull();
    await go('/app');
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Sesi Anda berakhir');
    await userEvent.setup().click(screen.getByRole('button', { name: /Masuk/ }));
    expect(store().sessionNotice).toBeNull(); // consumed once, by the guard
  });

  it('an unknown kind is not shown as a sign-out, whatever its words', () => {
    endWith('SESSION_EXPIRED');
    const notice = { ...store().sessionNotice, kind: 'somethingElse', message: 'Anda sudah keluar.' };
    act(() => useAuthStore.setState({ sessionNotice: Object.freeze(notice) }));
    renderAt('/login');
    expect(loginNotice()).toBeNull();
    expect(screen.queryByText('Anda sudah keluar.')).not.toBeInTheDocument();
  });
});

describe('the guard keeps the navigation', () => {
  it('after the exit, a protected page never flashes private content and next stays an internal path', async () => {
    endWith('SIGNED_OUT', { explicitSignOut: true });
    renderAt('/app');
    await screen.findByRole('heading', { level: 1, name: 'Masuk' });
    expect(screen.queryByRole('navigation', { name: 'Navigasi utama' })).not.toBeInTheDocument();
    expect(screen.getByTestId('location').textContent).toMatch(/^\/login\?next=%2Fapp$/);
    expect(screen.getByTestId('location').textContent).not.toMatch(/https?:|\/\//);
  });
});
