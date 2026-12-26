import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { performExit } from '../../features/auth/authActions.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { CUSTOMER, STAFF } from '../../test/authFixtures.js';
import { currentLocation, renderApp } from '../../test/routerHelpers.jsx';

// The service itself is tested in services/signOutService*.test.js and through the real stack in features/auth/exit.integration.test.jsx.
// Here only the SCREEN is under test: what it asks, and what it shows for each shape of result.
vi.mock('../../features/auth/authActions.js', async (original) => ({ ...(await original()), performExit: vi.fn() }));

const deferred = () => Promise.withResolvers();
const NOT_STARTED = { serverConfirmed: 'unknown', localCleared: false, logoutStarted: false };

beforeEach(() => {
  performExit.mockReset();
});
afterEach(() => {
  resetAuthStoreForTests();
});

const customer = async (user) => {
  renderApp('/app/simulasi-dan-akun-asli', { user: CUSTOMER }); // a page with no reads of its own (the explainer; /app/funding reads the cash and the transfers since it was built; /app/support has its own reads since Batch 19b; the Portofolio reads its own data since Batch 12b): the Beranda's own reads are not what these tests are about
  await user.click(screen.getByRole('button', { name: 'Menu akun' }));
  return () => screen.getByRole('button', { name: /^(Keluar|Sedang keluar)/ });
};
const staff = () => {
  renderApp('/staff/panduan', { user: STAFF }); // a page of plain text, as the customer case does: the Dashboard (/staff) has its own reads (UX-1B.3) whose error panels are alerts too
  return () => screen.getByRole('button', { name: /^(Keluar|Sedang keluar)/ });
};
const SURFACES = [['customer account menu', customer], ['staff sidebar', async () => staff()]];

describe.each(SURFACES)('"Keluar" in the %s', (_name, open) => {
  it('asks the application sign-out service once, with no arguments that could cancel it, and shows a busy state', async () => {
    const user = userEvent.setup();
    const wait = deferred();
    performExit.mockReturnValue(wait.promise);
    const button = await open(user);
    await user.click(button());
    expect(performExit).toHaveBeenCalledTimes(1);
    expect(performExit).toHaveBeenCalledWith(); // no AbortSignal: leaving the screen does not cancel an exit the user asked for
    expect(button()).toHaveAttribute('aria-busy', 'true');
    expect(button()).toHaveTextContent('Sedang keluar…');
    expect(button()).toHaveAttribute('aria-disabled', 'true');
    await act(async () => wait.resolve({ serverConfirmed: true, localCleared: true, logoutStarted: true }));
    expect(button()).not.toHaveAttribute('aria-busy');
  });

  it('a second press, by mouse or keyboard, while it runs does nothing', async () => {
    const user = userEvent.setup();
    const wait = deferred();
    performExit.mockReturnValue(wait.promise);
    const button = await open(user);
    await user.click(button());
    await user.click(button());
    button().focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(performExit).toHaveBeenCalledTimes(1);
    await act(async () => wait.resolve({ serverConfirmed: true, localCleared: true, logoutStarted: true }));
  });

  it('works from the keyboard (Enter and Space) and keeps the focus on the button while it runs', async () => {
    const user = userEvent.setup();
    const wait = deferred();
    performExit.mockReturnValue(wait.promise);
    const button = await open(user);
    button().focus();
    await user.keyboard('{Enter}');
    expect(performExit).toHaveBeenCalledTimes(1);
    expect(button()).toHaveFocus();
    await act(async () => wait.resolve(NOT_STARTED));
    await user.keyboard(' ');
    expect(performExit).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['marker blocks', 'SIGN_OUT_MARKER_BLOCKED', /proses keluar sebelumnya belum selesai/],
    ['marker unreadable', 'SIGN_OUT_MARKER_READ_FAILED', /tidak mengizinkan penyimpanan/],
    ['marker not writable', 'SIGN_OUT_MARKER_WRITE_FAILED', /tidak mengizinkan penyimpanan/],
    ['lock unavailable', 'AUTH_LOCK_UNAVAILABLE', /tidak dapat dijalankan dengan aman/],
    ['lock wait timed out', 'REQUEST_TIMEOUT', /terlalu lama menunggu/],
    ['refresh or identity check failed', 'NETWORK_ERROR', /belum berhasil dijalankan/],
  ])('nothing was sent (%s): says so, keeps the user signed in on the same page, makes no fallback and no retry', async (_why, code, text) => {
    const user = userEvent.setup();
    performExit.mockResolvedValue({ ...NOT_STARTED, error: { code } });
    const button = await open(user);
    const where = currentLocation();
    await user.click(button());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(text);
    expect(alert).toHaveTextContent('Anda masih masuk.');
    expect(useAuthStore.getState().status).toBe('authenticated');
    expect(useAuthStore.getState().accessToken).not.toBeNull();
    expect(currentLocation()).toBe(where);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(performExit).toHaveBeenCalledTimes(1);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
    expect(performExit).toHaveBeenCalledTimes(1);
    expect(button()).toBeEnabled();
  });

  it('the next attempt clears the old message', async () => {
    const user = userEvent.setup();
    const wait = deferred();
    performExit.mockResolvedValueOnce({ ...NOT_STARTED, error: { code: 'X' } }).mockReturnValueOnce(wait.promise);
    const button = await open(user);
    await user.click(button());
    await screen.findByRole('alert');
    await user.click(button());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await act(async () => wait.resolve(NOT_STARTED));
  });

  it.each([
    ['done (cleared locally)', { serverConfirmed: true, localCleared: true, logoutStarted: true }],
    ['unconfirmed but cleared', { serverConfirmed: 'unknown', localCleared: true, logoutStarted: true }],
    ['already ended', { serverConfirmed: 'alreadyEnded', localCleared: true, logoutStarted: true }],
    ['a newer session replaced it', { serverConfirmed: true, localCleared: false, logoutStarted: true }],
    ['stopped, context changed', { ...NOT_STARTED, error: { code: 'REQUEST_ABORTED' } }],
  ])('%s: the screen adds no message of its own', async (_why, result) => {
    const user = userEvent.setup();
    performExit.mockResolvedValue(result);
    const button = await open(user);
    await user.click(button());
    await waitFor(() => expect(performExit).toHaveBeenCalled());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(useAuthStore.getState().status).toBe('authenticated'); // the screen itself never changes the store
  });

  it('a rejection of the service (it should not happen) is shown as "not signed out", never as success', async () => {
    const user = userEvent.setup();
    performExit.mockImplementation(() => Promise.reject(new Error('boom')));
    const button = await open(user);
    await user.click(button());
    expect(await screen.findByRole('alert')).toHaveTextContent('Anda masih masuk.');
    expect(useAuthStore.getState().status).toBe('authenticated');
    expect(screen.queryByText(/boom/)).not.toBeInTheDocument();
  });
});

it('the staff menu of a small screen stays open while the exit runs, so its message is seen; after that it closes again', async () => {
  const user = userEvent.setup();
  const wait = deferred();
  performExit.mockReturnValue(wait.promise);
  const exit = staff();
  const menu = screen.getByRole('button', { name: 'Menu' });
  await user.click(menu);
  await user.click(exit());
  await user.click(screen.getByRole('main'));
  await user.keyboard('{Escape}');
  await user.click(menu);
  expect(menu).toHaveAttribute('aria-expanded', 'true');
  await act(async () => wait.resolve({ ...NOT_STARTED, error: { code: 'NETWORK_ERROR' } }));
  expect(within(document.getElementById(menu.getAttribute('aria-controls'))).getByRole('alert')).toBeInTheDocument();
  await user.click(screen.getByRole('main'));
  expect(menu).toHaveAttribute('aria-expanded', 'false');
});

describe('customer menu specifics', () => {
  it('stays open while the exit runs (a click outside or Escape does not hide the answer), and shows the message in the menu', async () => {
    const user = userEvent.setup();
    const wait = deferred();
    performExit.mockReturnValue(wait.promise);
    const button = await customer(user);
    await user.click(button());
    await user.click(document.body);
    await user.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: /Sedang keluar/ })).toBeInTheDocument();
    await act(async () => wait.resolve({ ...NOT_STARTED, error: { code: 'SIGN_OUT_MARKER_BLOCKED' } }));
    const menu = screen.getByRole('button', { name: 'Keluar' }).closest('[id]');
    expect(within(menu).getByRole('alert')).toBeInTheDocument();
  });

  it('closing the menu forgets the message', async () => {
    const user = userEvent.setup();
    performExit.mockResolvedValue({ ...NOT_STARTED, error: { code: 'X' } });
    const button = await customer(user);
    await user.click(button());
    await screen.findByRole('alert');
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Menu akun' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('is not offered on public pages or to nobody', () => {
    renderApp('/login', { status: 'anonymous' });
    expect(screen.queryByRole('button', { name: /Keluar/ })).not.toBeInTheDocument();
  });
});
