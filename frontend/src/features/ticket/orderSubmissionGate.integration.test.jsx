// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { resetScenario } from '../../mocks/scenarios.js';
import { server } from '../../mocks/server.js';
import { getOrderSubmissionApi } from '../../services/orderTransport.js';
import { UNRESOLVED_MAX_AGE_MS, UNRESOLVED_ORDERS_KEY } from '../../services/unresolvedOrderStore.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER, sessionOf } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { renderApp } from '../../test/routerHelpers.jsx';
import { createSubmissionMock } from '../../test/submissionMock.js';
import { buildPlaceOrderRequest } from '../../utils/placeOrderContract.js';
import { resetOrderSubmissionForTests } from './useOrderSubmission.js';

/**
 * Batch 17b-PM: the switch of order submission (PM-01) and the bounds of the note of an unresolved order (PM-03), through the real route tree, hooks, transports and the mock API. The mock follows the contract; the lost
 * answers are made by src/test/submissionMock.js (TEST MECHANISMS, not API guarantees). jsdom evidence: not a browser, not the real backend, and no real order is ever sent.
 */
setupMockServer();

const FIRST_RENDER_WAIT = { timeout: 5000 }; // F-26: a local wait on ONE first assertion; no global timeout is raised
let requests;
const observe = ({ request }) => {
  const url = new URL(request.url);
  requests.push({ method: request.method, path: url.pathname.replace('/api/v1', ''), key: request.headers.get('idempotency-key') });
};
const reset = () => {
  resetOrderSubmissionForTests();
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  resetScenario();
};
beforeEach(() => {
  reset();
  sessionStorage.clear();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  requests = [];
  server.events.on('request:start', observe);
});
afterEach(() => {
  server.events.removeListener('request:start', observe);
  reset();
  sessionStorage.clear();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const posts = () => requests.filter((r) => r.method === 'POST' && r.path === '/orders');
const estimates = () => requests.filter((r) => r.path === '/orders/estimate');
const receipts = () => requests.filter((r) => r.path.startsWith('/requests/'));
const noted = () => JSON.parse(sessionStorage.getItem(UNRESOLVED_ORDERS_KEY) ?? '[]');
const panel = () => screen.findByRole('region', { name: 'Order BNSA' }, FIRST_RENDER_WAIT);
const price = (p) => within(p).getByRole('textbox', { name: /^Harga limit per lembar/ });
const lots = (p) => within(p).getByRole('textbox', { name: /^Jumlah \(lot\)/ });
const swait = (ms) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const mockOrders = (options) => {
  const mock = createSubmissionMock(options);
  server.use(...mock.handlers);
  return mock;
};
async function openTicket() {
  const view = renderApp('/app/market/1', { user: CUSTOMER });
  const p = await panel();
  await waitFor(() => expect(lots(p)).toBeEnabled());
  return { view, p, user: userEvent.setup() };
}
async function send() {
  const { view, p, user } = await openTicket();
  await user.type(price(p), '5.500');
  await user.type(lots(p), '5');
  await user.click(within(p).getByRole('button', { name: 'Tinjau order beli' }));
  const dialog = await screen.findByRole('dialog', { name: 'Tinjau order beli' });
  const button = await within(dialog).findByRole('button', { name: /^Kirim order/ });
  await waitFor(() => expect(button).toBeEnabled());
  await user.click(button);
  return { view, p, user };
}
const record = (over = {}) => ({
  key: '3f0f6d0e-6a55-4b8e-9a55-0c2f6f3f7a11',
  request: { accountId: 1, paperRunId: 2, instrumentId: 1, side: 'BUY', orderType: 'LIMIT', quantity: 500, limitPrice: '5500.00', timeInForce: 'DAY' },
  label: 'BNSA',
  userId: CUSTOMER.userId,
  savedAt: Date.now(),
  ...over,
});

describe('PM-01: order submission is OFF unless it is explicitly switched on', () => {
  it.each([['missing', undefined], ['false', 'false'], ['empty', '']])('flag %s: the ticket says it is off, the review can not be opened even with a valid order, and no estimate and no POST leave', async (_name, value) => {
    if (value !== undefined) vi.stubEnv('VITE_ENABLE_ORDER_SUBMISSION', value);
    mockOrders();
    const { p, user } = await openTicket();
    expect(within(p).getByText(/Pengiriman order dinonaktifkan di lingkungan ini/)).toBeInTheDocument();
    await user.type(price(p), '5.500');
    await user.type(lots(p), '5');
    const review = within(p).getByRole('button', { name: 'Tinjau order beli' });
    expect(review).toBeDisabled();
    await user.click(review);
    expect(screen.queryByRole('dialog')).toBeNull();
    await swait(50);
    expect(estimates()).toEqual([]);
    expect(posts()).toEqual([]);
  });

  it('with the flag off the service itself refuses: the POST is not made even by a caller that skipped the screen', async () => {
    mockOrders();
    useAuthStore.getState().setSession(sessionOf(CUSTOMER, { accessToken: 'token-gate' }));
    const { request } = buildPlaceOrderRequest({ accountId: 1, paperRunId: 2, instrumentId: 1, side: 'BUY', price: '5500.00', shares: '500' });
    const failure = await getOrderSubmissionApi().placeOrder({ request, idempotencyKey: '3f0f6d0e-6a55-4b8e-9a55-0c2f6f3f7a11', generation: useAuthStore.getState().generation }).then(() => null, (error) => error);
    expect(failure.code).toBe('ORDER_SUBMISSION_DISABLED');
    expect(posts()).toEqual([]);
  });

  it('with the flag explicitly on (mock) the journey is the same as before: one review, one send, one POST with a key', async () => {
    vi.stubEnv('VITE_ENABLE_ORDER_SUBMISSION', 'true');
    mockOrders();
    await send();
    await screen.findByRole('dialog', { name: 'Order diterima untuk diproses.' });
    expect(estimates()).toHaveLength(1);
    expect(posts()).toHaveLength(1);
    expect(posts()[0].key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('the flag off does not hide a note that exists: it is still the customer\'s way to check an order (a READ), and nothing is sent', async () => {
    sessionStorage.setItem(UNRESOLVED_ORDERS_KEY, JSON.stringify([record()]));
    mockOrders();
    const { p, user } = await openTicket();
    expect(within(p).getByText(/Hasil order BNSA belum pasti/)).toBeInTheDocument();
    await user.click(within(p).getByRole('button', { name: 'Lihat status order' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(posts()).toEqual([]);
  });
});

describe('PM-03: the note of an order without an answer is bounded', () => {
  beforeEach(() => vi.stubEnv('VITE_ENABLE_ORDER_SUBMISSION', 'true'));

  it('a note that EXPIRED is not restored: the ticket says so and points at the order list; nothing is sent, nothing is checked by itself, and the record is gone', async () => {
    sessionStorage.setItem(UNRESOLVED_ORDERS_KEY, JSON.stringify([record({ savedAt: Date.now() - UNRESOLVED_MAX_AGE_MS - 60_000 })]));
    mockOrders();
    const { p, user } = await openTicket();
    expect(within(p).getByText(/sudah kedaluwarsa di perangkat ini/)).toBeInTheDocument();
    expect(within(p).getByText(/Periksa Daftar order/)).toBeInTheDocument();
    expect(within(p).queryByRole('button', { name: 'Lihat status order' })).toBeNull();
    expect(noted()).toEqual([]);
    await swait(50);
    expect(posts()).toEqual([]);
    expect(receipts()).toEqual([]);
    await user.click(within(p).getByRole('button', { name: 'Mengerti' }));
    expect(within(p).queryByText(/sudah kedaluwarsa/)).toBeNull();
    // the ticket is free again, and a NEW order is a new intent with a new key (nothing of the expired one is reused)
    await user.type(price(p), '5.500');
    await user.type(lots(p), '5');
    expect(within(p).getByRole('button', { name: 'Tinjau order beli' })).toBeEnabled();
  });

  it('a note that has NOT expired is restored as before (reload recovery) and a record from the future counts as expired', async () => {
    sessionStorage.setItem(UNRESOLVED_ORDERS_KEY, JSON.stringify([record({ savedAt: Date.now() - 60_000 })]));
    mockOrders();
    const view = await openTicket();
    expect(within(view.p).getByText(/Hasil order BNSA belum pasti/)).toBeInTheDocument();
    view.view.unmount();
    reset();
    sessionStorage.setItem(UNRESOLVED_ORDERS_KEY, JSON.stringify([record({ savedAt: Date.now() + 3_600_000 })]));
    const again = await openTicket();
    expect(within(again.p).getByText(/sudah kedaluwarsa/)).toBeInTheDocument();
    expect(posts()).toEqual([]);
  });

  it('storage that refuses the note: the order is still sent ONCE, and the ticket and the result say that a reload would lose the handle', async () => {
    const original = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(name, value) {
      if (name === UNRESOLVED_ORDERS_KEY) throw new DOMException('quota', 'QuotaExceededError');
      return original.call(this, name, value);
    });
    mockOrders({ directive: () => ({ createThenNetworkError: true }) });
    const { p } = await send();
    const dialog = await screen.findByRole('dialog', { name: 'Hasil order belum pasti' });
    expect(within(dialog).getByText(/tidak dapat disimpan di perangkat/)).toBeInTheDocument();
    expect(noted()).toEqual([]);
    expect(posts()).toHaveLength(1);
    expect(within(p).getByText(/Catatan order ini tidak dapat disimpan di perangkat/)).toBeInTheDocument();
  });

  it('an EXPLICIT sign-out clears the note; a session that merely ended keeps it', async () => {
    mockOrders({ directive: () => ({ createThenNetworkError: true }) });
    await send();
    await screen.findByRole('dialog', { name: 'Hasil order belum pasti' });
    expect(noted()).toHaveLength(1);
    act(() => { useAuthStore.getState().endSession('SESSION_ENDED', useAuthStore.getState().generation); });
    expect(noted()).toHaveLength(1);
    expect(noted()[0].userId).toBe(CUSTOMER.userId);

    act(() => { useAuthStore.getState().setSession(sessionOf(CUSTOMER)); });
    act(() => { useAuthStore.getState().endSession('SIGNED_OUT', useAuthStore.getState().generation); });
    expect(noted()).toEqual([]);
    expect(posts()).toHaveLength(1); // nothing was sent by any of it
  });

  it('another user in the tab never sees a note, and an answer that arrives after the session changed is not applied to the new session', async () => {
    mockOrders({ directive: () => ({ delayMs: 120 }) });
    const { view } = await send();
    await waitFor(() => expect(posts()).toHaveLength(1));
    act(() => {
      useAuthStore.getState().clearSession();
      useAuthStore.getState().setSession(sessionOf({ ...CUSTOMER, userId: 99, username: 'orang_lain' }, { accessToken: 'token-other' }));
    });
    await swait(350);
    expect(screen.queryByRole('dialog', { name: 'Order diterima untuk diproses.' })).toBeNull();
    expect(screen.queryByText(/Lihat status order|belum pasti/)).toBeNull();
    expect(posts()).toHaveLength(1);
    view.unmount();
  });
});
