// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { resetScenario } from '../../mocks/scenarios.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests } from '../../stores/useAuthStore.js';
import { usePreferencesStore } from '../../stores/usePreferencesStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentLocation, renderApp } from '../../test/routerHelpers.jsx';
import { resetOrderCancelForTests } from './useOrderCancel.js';

/**
 * "Batalkan order" on the order page, through the real route, the hook, the guarded transport and the demo mock API (src/mocks/orderCancellation.js). Seeded order 8 is WORKING, version 3, 3 lots of BNSA.
 * Off (VITE_ENABLE_ORDER_CANCEL missing): the page keeps its disabled button and nothing is ever posted.
 */
setupMockServer();

let posts;
const observe = ({ request }) => {
  if (request.method === 'POST' && /\/cancel$/.test(new URL(request.url).pathname)) posts.push(new URL(request.url).pathname.replace('/api/v1', ''));
};

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  resetOrderCancelForTests();
  resetScenario();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  posts = [];
  server.events.on('request:start', observe);
});
afterEach(() => {
  server.events.removeListener('request:start', observe);
  resetOrderCancelForTests();
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.unstubAllEnvs();
});

const REVIEW = 'Periksa order lagi';
const open = async () => {
  renderApp('/app/orders/8', { user: CUSTOMER });
  return screen.findByRole('button', { name: /^Batalkan sisa|^Cancel the remaining/ });
};

describe('switched off', () => {
  it('keeps the disabled button with its reason, and posts nothing', async () => {
    const button = await open();
    expect(button).toBeDisabled();
    expect(screen.getByText(/Pembatalan order belum tersedia\./)).toBeInTheDocument();
    expect(posts).toEqual([]);
  });
});

describe('switched on (VITE_ENABLE_ORDER_CANCEL=true)', () => {
  beforeEach(() => vi.stubEnv('VITE_ENABLE_ORDER_CANCEL', 'true'));

  it('asks first, then cancels the rest once, shows the confirmed result, and reads the order again', async () => {
    const user = userEvent.setup();
    const button = await open();
    expect(button).toBeEnabled();
    expect(screen.queryByText(/Pembatalan order belum tersedia/)).not.toBeInTheDocument();

    await user.click(button);
    const dialog = await screen.findByRole('dialog', { name: 'Batalkan sisa order?' });
    expect(posts).toEqual([]); // opening the confirmation sends nothing
    await user.click(within(dialog).getByRole('button', { name: 'Tetap aktif' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(posts).toEqual([]);

    await user.click(screen.getByRole('button', { name: /^Batalkan sisa/ }));
    const again = await screen.findByRole('dialog', { name: 'Batalkan sisa order?' });
    await user.click(within(again).getByRole('button', { name: /^Batalkan sisa/ }));
    const result = await screen.findByRole('dialog', { name: 'Pembatalan berhasil dikonfirmasi server.' });
    expect(posts).toEqual(['/orders/8/cancel']);

    await user.click(within(result).getByRole('button', { name: /^Kembali/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Batalkan sisa/ })).not.toBeInTheDocument()); // the order read again is CANCELED: nothing is left to cancel
    expect(screen.getAllByText('Dibatalkan').length).toBeGreaterThan(0);
    expect(posts).toEqual(['/orders/8/cancel']);
  });

  it('an answer that is lost leaves the outcome open: the panel can be hidden but not dismissed, and the page offers its status instead of a new cancel', async () => {
    server.use(http.post('*/api/v1/orders/:orderId/cancel', () => HttpResponse.error()));
    const user = userEvent.setup();
    await user.click(await open());
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /^Batalkan sisa/ }));
    const result = await screen.findByRole('dialog', { name: 'Hasil pembatalan belum pasti' });
    await user.click(within(result).getByRole('button', { name: /^Kembali/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const status = screen.getByRole('button', { name: 'Lihat status pembatalan' });
    expect(screen.getByText(/^Hasil pembatalan order ini belum pasti\./)).toBeInTheDocument();
    await user.click(status);
    expect(await screen.findByRole('dialog', { name: 'Hasil pembatalan belum pasti' })).toBeInTheDocument();
    expect(posts).toEqual(['/orders/8/cancel']); // never sent again by itself
  });

  it('a changed order is refused (VERSION_CONFLICT): the customer reads it again and must confirm again, which is a new request; nothing is retried by itself', async () => {
    let refuse = true;
    server.use(http.post('*/api/v1/orders/:orderId/cancel', () => (refuse ? HttpResponse.json({ error: { code: 'VERSION_CONFLICT', message: 'x', details: [], requestId: 'r' } }, { status: 409 }) : undefined)));
    const user = userEvent.setup();
    await user.click(await open());
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /^Batalkan sisa/ }));
    const result = await screen.findByRole('dialog', { name: 'Pembatalan tidak diproses' });
    expect(within(result).queryByRole('button', { name: 'Coba lagi' })).not.toBeInTheDocument();
    refuse = false;
    await user.click(within(result).getByRole('button', { name: REVIEW }));
    const again = await screen.findByRole('dialog', { name: 'Batalkan sisa order?' });
    expect(posts).toEqual(['/orders/8/cancel']);
    await user.click(within(again).getByRole('button', { name: /^Batalkan sisa/ }));
    expect(await screen.findByRole('dialog', { name: 'Pembatalan berhasil dikonfirmasi server.' })).toBeInTheDocument();
    expect(posts).toEqual(['/orders/8/cancel', '/orders/8/cancel']);
    expect(currentLocation()).toBe('/app/orders/8');
  });

  it('speaks English when the customer chose it', async () => {
    usePreferencesStore.getState().setPreferences({ language: 'en' });
    const user = userEvent.setup();
    await user.click(await open());
    const dialog = await screen.findByRole('dialog', { name: 'Cancel the rest of the order?' });
    await user.click(within(dialog).getByRole('button', { name: /^Cancel the rest|^Cancel remaining|^Cancel/ }));
    expect(await screen.findByRole('dialog', { name: 'The server confirmed the cancellation.' })).toBeInTheDocument();
  });
});
