// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { resetScenario } from '../../mocks/scenarios.js';
import { server } from '../../mocks/server.js';
import { UNRESOLVED_ORDERS_KEY } from '../../services/unresolvedOrderStore.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests, useWorkspaceStore } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER } from '../../test/authFixtures.js';
import { createFakeLockManager, installLocks } from '../../test/fakeLocks.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentLocation, renderApp } from '../../test/routerHelpers.jsx';
import { createSubmissionMock } from '../../test/submissionMock.js';
import { resetOrderSubmissionForTests } from './useOrderSubmission.js';

/**
 * Batch 14e: an order from the ticket to the order page, through the real route tree, hooks, transports and the mock API. Where an answer has to be lost or refused the POST is answered by src/test/submissionMock.js
 * (test mechanisms, not API guarantees). jsdom evidence, not a browser and not the real backend.
 */
setupMockServer();

let requests;
const observe = ({ request }) => {
  const url = new URL(request.url);
  requests.push({ method: request.method, path: url.pathname.replace('/api/v1', ''), search: url.search, key: request.headers.get('idempotency-key') });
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
  vi.stubEnv('VITE_ENABLE_ORDER_SUBMISSION', 'true'); // Batch 17b-PM: order submission is OFF unless it is explicitly switched on; this file tests the journey with it on (the off state: orderSubmissionGate.integration.test.jsx)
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

const panel = () => screen.findByRole('region', { name: 'Order BNSA' });
const price = (p) => within(p).getByRole('textbox', { name: /^Harga limit per lembar/ });
const lots = (p) => within(p).getByRole('textbox', { name: /^Jumlah \(lot\)/ });
const posts = () => requests.filter((r) => r.method === 'POST' && r.path === '/orders');
const estimates = () => requests.filter((r) => r.path === '/orders/estimate');
const noted = () => JSON.parse(sessionStorage.getItem(UNRESOLVED_ORDERS_KEY) ?? '[]');
const line = (root, label) => within(root).getByText(label).nextSibling;

async function openTicket({ accessToken } = {}) {
  const view = renderApp('/app/market/1', { user: CUSTOMER, accessToken });
  const p = await panel();
  await waitFor(() => expect(lots(p)).toBeEnabled());
  return { view, p, user: userEvent.setup() };
}
async function review({ side = 'beli', priceText = '5.500', lotsText = '5' } = {}) {
  const { view, p, user } = await openTicket();
  if (side === 'jual') await user.click(within(p).getByRole('radio', { name: 'Jual' }));
  await user.type(price(p), priceText);
  await user.type(lots(p), lotsText);
  await user.click(within(p).getByRole('button', { name: `Tinjau order ${side}` }));
  const dialog = await screen.findByRole('dialog', { name: `Tinjau order ${side}` });
  return { view, p, user, dialog };
}
async function send(options) {
  const opened = await review(options);
  const button = await within(opened.dialog).findByRole('button', { name: /^Kirim order/ });
  await waitFor(() => expect(button).toBeEnabled());
  await opened.user.click(button);
  return opened;
}
const useSubmissionMock = (options) => {
  const mock = createSubmissionMock(options);
  server.use(...mock.handlers);
  return mock;
};
const button = (name) => screen.findByRole('button', { name });

describe('review: one exact order, checked by the server', () => {
  it('BUY: asks for the estimate once, shows value, fees and the cash it would hold, and sends nothing yet', async () => {
    const { dialog } = await review();
    await waitFor(() => expect(line(dialog, 'Total dana ditahan')).toHaveTextContent('Rp2.754.125,00'));
    expect(line(dialog, 'Perkiraan nilai order')).toHaveTextContent('Rp2.750.000,00');
    expect(line(dialog, 'Biaya')).toHaveTextContent('Rp4.125,00');
    expect(line(dialog, 'Daya beli')).toHaveTextContent('Rp3.427.155,50');
    expect(estimates().map((r) => r.search)).toEqual(['?accountId=1&paperRunId=2&instrumentId=1&side=BUY&quantity=500&limitPrice=5500.00']);
    expect(posts()).toEqual([]);
  });

  it('"Ubah order" goes back to the ticket with the figures; changing a value drops them, and the next review asks again', async () => {
    const { dialog, p, user } = await review();
    await waitFor(() => expect(line(dialog, 'Biaya')).toHaveTextContent('Rp4.125,00'));
    await user.click(within(dialog).getByRole('button', { name: 'Ubah order' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(line(p, 'Biaya')).toHaveTextContent('Rp4.125,00');
    await user.clear(lots(p));
    await user.type(lots(p), '4');
    expect(line(p, 'Biaya')).toHaveTextContent('Dihitung saat ditinjau');
    await user.click(within(p).getByRole('button', { name: 'Tinjau order beli' }));
    const again = await screen.findByRole('dialog');
    await waitFor(() => expect(line(again, 'Perkiraan nilai order')).toHaveTextContent('Rp2.200.000,00'));
    expect(estimates()).toHaveLength(2);
    expect(posts()).toEqual([]);
  });

  it.each([
    ['a price outside today\'s limits', { priceText: '6.000' }, /Isi antara Rp5\.075,00 dan Rp5\.625,00/, 'price'],
    ['more than the buying power', { lotsText: '7' }, /Daya beli tidak cukup: butuh Rp3\.855\.775,00 termasuk biaya, tersedia Rp3\.427\.155,50/, 'lots'],
  ])('%s: the server\'s refusal is in the dialog and stays at its field until that value changes; it cannot be sent', async (_name, over, message, field) => {
    const { dialog, p, user } = await review(over);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(within(dialog).getByRole('button', { name: 'Kirim order beli' })).toBeDisabled();
    await user.keyboard('{Escape}');
    const input = field === 'price' ? price(p) : lots(p);
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription(expect.stringMatching(message));
    await user.type(input, '{Backspace}');
    expect(input).not.toHaveAccessibleDescription(expect.stringMatching(message));
    expect(posts()).toEqual([]);
  });

  it('a check that fails can be repeated, and only then the order can be sent', async () => {
    let broken = true;
    server.use(http.get('*/api/v1/orders/estimate', () => (broken ? HttpResponse.json({ error: { code: 'SERVICE_PAUSED', message: 'raw server text', details: [], requestId: 'r' } }, { status: 503 }) : undefined)));
    const { dialog, user } = await review();
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('dihentikan sementara oleh pengelola');
    expect(dialog.textContent).not.toMatch(/raw server text/);
    expect(within(dialog).queryByRole('button', { name: /^Kirim/ })).not.toBeInTheDocument();
    broken = false;
    await user.click(within(dialog).getByRole('button', { name: 'Periksa lagi' }));
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Kirim order beli' })).toBeEnabled());
  });

  it('another account closes the review and empties the ticket: what was reviewed for A is never sent for B', async () => {
    const { dialog } = await review();
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Kirim order beli' })).toBeEnabled());
    act(() => {
      useWorkspaceStore.getState().setAccounts([{ accountId: 1, activeRun: { paperRunId: 2 } }, { accountId: 9, activeRun: { paperRunId: 90 } }]);
      useWorkspaceStore.getState().selectAccount(9);
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(price(await panel())).toHaveValue('');
    expect(posts()).toEqual([]);
  });
});

describe('sending an order the server accepts', () => {
  it('sends once with a key, says it is received (not filled), reads cash and positions again, and opens the order', async () => {
    const { user } = await send();
    const result = await screen.findByRole('dialog', { name: 'Order diterima untuk diproses.' });
    expect(result).toHaveTextContent('Itu belum berarti order terisi');
    expect(line(result, 'Dana ditahan (menurut server)')).toHaveTextContent('Rp2.754.125,00');
    expect(posts()).toHaveLength(1);
    expect(posts()[0].key).toMatch(/^[0-9a-f-]{36}$/);
    expect(noted()).toEqual([]);
    await waitFor(() => expect(requests.filter((r) => /\/cash$/.test(r.path))).toHaveLength(2));
    expect(requests.filter((r) => /\/positions$/.test(r.path))).toHaveLength(2);
    await user.click(within(result).getByRole('button', { name: 'Lihat detail order' }));
    await waitFor(() => expect(currentLocation()).toBe('/app/orders/1001'));
    expect(await screen.findByText(/Menunggu konfirmasi|Aktif di bursa|Menunggu/)).toBeInTheDocument();
  });

  it('"Kembali" leaves an empty ticket with the new buying power, ready for the next order', async () => {
    const { p, user } = await send();
    await user.click(await button('Kembali ke BNSA'));
    expect(price(p)).toHaveValue('');
    expect(lots(p)).toHaveValue('');
    expect(await within(p).findByText('Rp673.030,50')).toBeInTheDocument(); // 3.427.155,50 less 2.754.125,00
    expect(within(p).getByRole('button', { name: 'Tinjau order beli' })).toBeDisabled();
    expect(posts()).toHaveLength(1);
  });

  it('SELL: holds shares, and what can be sold goes down', async () => {
    const { p, user } = await send({ side: 'jual', lotsText: '2' });
    const result = await screen.findByRole('dialog', { name: 'Order diterima untuk diproses.' });
    expect(line(result, 'Saham ditahan (menurut server)')).toHaveTextContent('200 lembar');
    await user.click(within(result).getByRole('button', { name: 'Kembali ke BNSA' }));
    expect(await within(p).findByText('500 lembar')).toBeInTheDocument(); // 700 less 200; the side stays Jual
  });

  it('a double press sends one order', async () => {
    const { dialog, user } = await review();
    const press = within(dialog).getByRole('button', { name: 'Kirim order beli' });
    await waitFor(() => expect(press).toBeEnabled());
    await user.dblClick(press);
    await screen.findByRole('dialog', { name: 'Order diterima untuk diproses.' });
    expect(posts()).toHaveLength(1);
  });
});

describe('sending an order the server refuses', () => {
  it('says no order was made, keeps the ticket as it was and can be changed and sent as a NEW order', async () => {
    useSubmissionMock({ directive: ({ index }) => (index === 0 ? { refuse: { status: 409, code: 'INSUFFICIENT_BUYING_POWER' } } : undefined) });
    const { p, user } = await send();
    const result = await screen.findByRole('dialog', { name: 'Order tidak dibuat' });
    expect(noted()).toEqual([]);
    await user.click(within(result).getByRole('button', { name: 'Kembali ke BNSA' }));
    expect(price(p)).toHaveValue('5.500');
    await user.click(within(p).getByRole('button', { name: 'Tinjau order beli' }));
    const again = await screen.findByRole('dialog', { name: 'Tinjau order beli' });
    await waitFor(() => expect(within(again).getByRole('button', { name: 'Kirim order beli' })).toBeEnabled());
    await user.click(within(again).getByRole('button', { name: 'Kirim order beli' }));
    await screen.findByRole('dialog', { name: 'Order diterima untuk diproses.' });
    expect(new Set(posts().map((r) => r.key)).size).toBe(2);
  });
});

describe('a sign-in that expired while the review was open', () => {
  it('the order is refused before anything is made; "Coba lagi" renews the sign-in with a READ and sends the SAME order once', async () => {
    const restoreLocks = installLocks(createFakeLockManager()); // jsdom has no Web Locks, and without them the app ends the session instead of renewing it
    const expiredTokens = new Set();
    const mock = useSubmissionMock({ expiredTokens });
    server.use(http.get('*/api/v1/orders/estimate', ({ request }) => (expiredTokens.has((request.headers.get('authorization') ?? '').slice(7)) ? HttpResponse.json({ error: { code: 'TOKEN_EXPIRED', message: 'x', details: [], requestId: 'r' } }, { status: 401 }) : undefined)));
    const { sessionId } = mockAuth.createSession({ userId: CUSTOMER.userId });
    mockAuth.setRefreshCookie(mockAuth.issueRefreshToken(sessionId));
    const { dialog, user } = await review();
    const press = within(dialog).getByRole('button', { name: 'Kirim order beli' });
    await waitFor(() => expect(press).toBeEnabled());
    expiredTokens.add(useAuthStore.getState().accessToken);
    await user.click(press);
    expect(await screen.findByRole('dialog', { name: 'Perlu masuk lagi' })).toHaveTextContent('Tidak ada order yang dibuat.');
    expect(requests.some((r) => r.path === '/auth/refresh')).toBe(false); // the order itself never renews and repeats
    await user.click(await button('Coba lagi'));
    await screen.findByRole('dialog', { name: 'Order diterima untuk diproses.' });
    expect(requests.filter((r) => r.path === '/auth/refresh')).toHaveLength(1);
    expect(mock.created).toHaveLength(1);
    expect(posts()).toHaveLength(2);
    expect(new Set(posts().map((r) => r.key)).size).toBe(1);
    restoreLocks();
  });
});

describe('an order whose answer was lost: never two orders', () => {
  it('the order WAS made: the ticket is closed for new orders, and the check finds it (one order, one POST)', async () => {
    const mock = useSubmissionMock({ directive: () => ({ createThenNetworkError: true }) });
    const { p, user } = await send();
    expect(await screen.findByRole('dialog', { name: 'Hasil order belum pasti' })).toHaveTextContent('Jangan kirim order yang sama lagi');
    expect(screen.queryByRole('button', { name: 'Kirim ulang order ini' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lepaskan catatan' })).not.toBeInTheDocument(); // not before a check
    expect(noted()).toHaveLength(1);
    await user.click(await button('Kembali ke BNSA'));
    expect(p).toHaveTextContent('Hasil order BNSA belum pasti');
    expect(within(p).queryByRole('button', { name: /^Tinjau order/ })).not.toBeInTheDocument();
    await user.click(within(p).getByRole('button', { name: 'Lihat status order' }));
    await user.click(await button('Periksa status'));
    expect(await screen.findByRole('dialog', { name: 'Order diterima untuk diproses.' })).toHaveTextContent('dipastikan lewat pemeriksaan ulang');
    expect(mock.created).toHaveLength(1);
    expect(mock.calls).toHaveLength(1);
    expect(noted()).toEqual([]);
  });

  it('the order was NOT made: after the check it is sent again with the SAME key', async () => {
    const mock = useSubmissionMock({ directive: ({ index }) => (index === 0 ? { networkError: true } : undefined) });
    const { user } = await send();
    await user.click(await button('Periksa status'));
    expect(await screen.findByText(/Itu belum berarti order tidak ada/)).toBeInTheDocument();
    await user.click(await button('Kirim ulang order ini'));
    await screen.findByRole('dialog', { name: 'Order diterima untuk diproses.' });
    expect(mock.created).toHaveLength(1);
    expect(new Set(posts().map((r) => r.key)).size).toBe(1);
  });

  it('a resend that the server cannot take now stays uncertain: the first send may still have made the order', async () => {
    useSubmissionMock({ directive: ({ index }) => (index === 0 ? { networkError: true } : { refuse: { status: 503, code: 'SERVICE_PAUSED', stored: false } }) });
    const { user } = await send();
    await user.click(await button('Periksa status'));
    await user.click(await button('Kirim ulang order ini'));
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(await screen.findByText(/Server sedang tidak tersedia/)).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Hasil order belum pasti' })).toBeInTheDocument();
    expect(screen.queryByText(/Tidak ada order yang dibuat/)).not.toBeInTheDocument();
    expect(noted()).toHaveLength(1);
  });

  it('"Lepaskan catatan" after a check opens the ticket again, and nothing is sent by it', async () => {
    useSubmissionMock({ directive: () => ({ networkError: true }) });
    const { p, user } = await send();
    await user.click(await button('Periksa status'));
    await user.click(await button('Lepaskan catatan'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(within(p).getByRole('button', { name: 'Tinjau order beli' })).toBeEnabled();
    expect(noted()).toEqual([]);
    expect(posts()).toHaveLength(1);
  });

  it('a page RELOAD keeps it: the ticket says so and the check still finds the order', async () => {
    const mock = useSubmissionMock({ directive: () => ({ createThenNetworkError: true }) });
    const { view } = await send();
    await screen.findByRole('dialog', { name: 'Hasil order belum pasti' });
    view.unmount();
    const sameToken = useAuthStore.getState().accessToken; // a reload keeps the session: the receipt of the order belongs to this token
    reset(); // everything in memory is gone; the tab's storage is not
    const { p, user } = await openTicket({ accessToken: sameToken });
    expect(p).toHaveTextContent('Hasil order BNSA belum pasti');
    await user.click(within(p).getByRole('button', { name: 'Lihat status order' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Halaman dimuat ulang sebelum ada jawaban');
    await user.click(await button('Periksa status'));
    await screen.findByRole('dialog', { name: 'Order diterima untuk diproses.' });
    expect(mock.created).toHaveLength(1);
    expect(mock.calls).toHaveLength(1);
  });

  it('another user in the same tab never sees it, and their sign-in removes it', async () => {
    useSubmissionMock({ directive: () => ({ createThenNetworkError: true }) });
    const { view } = await send();
    await screen.findByRole('dialog', { name: 'Hasil order belum pasti' });
    view.unmount();
    reset();
    renderApp('/app/market/1', { user: { ...CUSTOMER, userId: CUSTOMER.userId + 100 } });
    const p = await panel();
    await waitFor(() => expect(lots(p)).toBeEnabled());
    expect(within(p).getByRole('button', { name: 'Tinjau order beli' })).toBeInTheDocument();
    expect(p).not.toHaveTextContent('belum pasti');
    expect(noted()).toEqual([]);
  });

  it('signing out while it is unresolved shows nothing of it on the login page', async () => {
    useSubmissionMock({ directive: () => ({ createThenNetworkError: true }) });
    await send();
    await screen.findByRole('dialog', { name: 'Hasil order belum pasti' });
    act(() => useAuthStore.getState().clearSession());
    await waitFor(() => expect(currentLocation()).toMatch(/^\/login/));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe('');
  });
});

describe('no secure random generator (a page that is not https)', () => {
  it('sends nothing and says why in the review', async () => {
    const { dialog, user } = await review();
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Kirim order beli' })).toBeEnabled());
    vi.spyOn(globalThis.crypto, 'randomUUID').mockImplementation(() => { throw new Error('not secure'); });
    await user.click(within(dialog).getByRole('button', { name: 'Kirim order beli' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('tidak ada yang terkirim');
    expect(posts()).toEqual([]);
  });
});
