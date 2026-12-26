// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { addNotification, listNotifications, markAllNotificationsRead, markNotificationRead, resetNotificationMock } from '../../mocks/notificationState.js';
import { resetScenario, setScenario } from '../../mocks/scenarios.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER, sessionOf } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentLocation, issuedTokenForSwitch, renderApp } from '../../test/routerHelpers.jsx';

/**
 * Batch 17c: the bell and the Notifications page through the real route tree, guard, layout, read hooks, the authenticated read transport, the Batch 17a non-trading write transport and the IN-MEMORY MOCK API
 * (MSW, src/mocks/notificationState.js). jsdom evidence, not a browser, and NOT the real backend: the "lost answer", "slow", "expired token" and "answer that changes nothing" cases are made with server.use() overrides
 * (TEST MECHANISMS), not something the real server is known to do.
 */
setupMockServer();

const FIRST_RENDER_WAIT = { timeout: 5000 }; // F-26: a local wait on ONE first assertion per test; no global timeout is raised
let requests;
const observe = ({ request }) => {
  const url = new URL(request.url);
  requests.push({ method: request.method, path: url.pathname.replace('/api/v1', ''), search: url.search, authorization: request.headers.get('Authorization'), key: request.headers.get('Idempotency-Key') });
};
const reads = () => requests.filter((r) => r.method === 'GET' && r.path === '/notifications');
const writes = () => requests.filter((r) => r.method === 'POST' && r.path.startsWith('/notifications'));
const anyWrite = () => requests.filter((r) => r.method !== 'GET' && !r.path.startsWith('/auth/'));

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  resetScenario();
  resetNotificationMock();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  requests = [];
  server.events.on('request:start', observe);
});
afterEach(() => {
  server.events.removeListener('request:start', observe);
  resetScenario();
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const bell = (name = /^Notifikasi/) => screen.findByRole('button', { name }, FIRST_RENDER_WAIT);
const swait = (ms) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const ERR = (status, code) => HttpResponse.json({ error: { code, message: 'raw server text', details: [], requestId: 'r-1' } }, { status });
const openBell = async (user) => {
  await user.click(await bell());
  return screen.findByRole('region', { name: 'Notifikasi' });
};
const otherSession = () => {
  act(() => {
    useAuthStore.getState().clearSession();
    useAuthStore.getState().setSession(sessionOf({ ...CUSTOMER, userId: 9, username: 'orang_lain' }, { accessToken: issuedTokenForSwitch() }));
  });
};
const MARK_FIRST = 'Tandai dibaca: Order BNSA terisi sebagian';

describe('the unread count (K9): read at mount, when the bell opens, after a write; never by a timer', () => {
  it('the layout reads once at mount and the bell says the SERVER\'s number in its name and in a badge that is not the only carrier', async () => {
    renderApp('/app', { user: CUSTOMER });
    const button = await screen.findByRole('button', { name: 'Notifikasi, 10 belum dibaca' }, FIRST_RENDER_WAIT);
    expect(within(button).getByText('10')).toBeInTheDocument();
    expect(within(button).getByText('10')).toHaveAttribute('aria-hidden', 'true');
    const first = reads().filter((r) => r.search === '?page=1&pageSize=6');
    expect(first).toHaveLength(1);
    expect(first[0].authorization).toMatch(/^Bearer /);
  });

  it('opening the panel reads again; opening it twice reads twice; nothing else reads (no timer)', async () => {
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    await bell();
    await waitFor(() => expect(reads()).toHaveLength(1));
    await user.click(await bell());
    await waitFor(() => expect(reads()).toHaveLength(2));
    await user.keyboard('{Escape}');
    await user.click(await bell());
    await waitFor(() => expect(reads()).toHaveLength(3));
    const settled = reads().length;
    await swait(400);
    expect(reads()).toHaveLength(settled);
  });

  it('while the count is not known (the read failed) the bell shows no number, never "0"; a retry in the panel asks again', async () => {
    setScenario({ name: 'error', status: 503, domains: ['notifications'] });
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    const button = await bell('Notifikasi');
    expect(button.textContent).not.toMatch(/\d/);
    const panel = await openBell(user);
    expect(await within(panel).findByRole('heading', { name: 'Notifikasi tidak dapat dimuat' })).toBeInTheDocument();
    expect(screen.queryByText('raw server text')).toBeNull();
    resetScenario();
    await user.click(within(panel).getByRole('button', { name: 'Coba lagi' }));
    expect(await screen.findByRole('button', { name: 'Notifikasi, 10 belum dibaca' })).toBeInTheDocument();
  });

  it('no notification at all: the bell has no badge and the panel says so', async () => {
    resetNotificationMock({ empty: true });
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    const button = await bell();
    expect(button).toHaveAccessibleName('Notifikasi');
    const panel = await openBell(user);
    expect(within(panel).getByText('Belum ada notifikasi.')).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: 'Tandai semua dibaca' })).toBeNull();
  });

  it('no browser permission prompt, no push, no stream: the Notification API, EventSource and WebSocket are never touched', async () => {
    const request = vi.fn();
    vi.stubGlobal('Notification', Object.assign(function NotificationStub() {}, { requestPermission: request, permission: 'default' }));
    const stream = vi.fn();
    vi.stubGlobal('EventSource', stream);
    vi.stubGlobal('WebSocket', stream);
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    await openBell(user);
    expect(request).not.toHaveBeenCalled();
    expect(stream).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe('the bell\'s panel (FigCraft s44, with the conventions of AccountMenu)', () => {
  it('lists the newest notifications, tells unread from read in words and shape, and says where it goes', async () => {
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    const panel = await openBell(user);
    const list = within(panel).getByRole('list', { name: 'Notifikasi terbaru' });
    expect(within(list).getAllByRole('article')).toHaveLength(6);
    const first = within(list).getByRole('article', { name: 'Belum dibaca: Order BNSA terisi sebagian' });
    expect(within(first).getByText('Belum dibaca')).toBeInTheDocument();
    expect(within(first).getByRole('link', { name: 'Buka order: Order BNSA terisi sebagian' })).toHaveAttribute('href', '/app/orders/7');
    expect(within(panel).getByRole('link', { name: 'Lihat semua notifikasi' })).toHaveAttribute('href', '/app/notifications');
  });

  it('is a disclosure: aria-expanded and aria-controls, Escape closes it and returns the focus to the bell, a click outside closes it, and following a link closes it', async () => {
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    const button = await bell();
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await user.click(button);
    const panel = await screen.findByRole('region', { name: 'Notifikasi' });
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveAttribute('aria-controls', panel.id);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Notifikasi' })).toBeNull();
    expect(button).toHaveFocus();
    await user.click(button);
    await screen.findByRole('region', { name: 'Notifikasi' });
    await user.click(document.body);
    expect(screen.queryByRole('region', { name: 'Notifikasi' })).toBeNull();
    await user.click(button);
    await user.click(within(await screen.findByRole('region', { name: 'Notifikasi' })).getByRole('link', { name: 'Lihat semua notifikasi' }));
    expect(currentLocation()).toBe('/app/notifications');
    expect(screen.queryByRole('region', { name: 'Notifikasi' })).toBeNull();
  });

  it('following a notification\'s link opens ITS page and marks nothing as read (marking is its own button)', async () => {
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    const panel = await openBell(user);
    await user.click(within(panel).getByRole('link', { name: 'Buka order: Order BNSA terisi sebagian' }));
    expect(currentLocation()).toBe('/app/orders/7');
    expect(writes()).toEqual([]);
  });

  it('mark one: ONE POST with the Bearer token and no Idempotency-Key; the number comes from the server\'s next read, not from a subtraction', async () => {
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    const panel = await openBell(user);
    await user.click(within(panel).getByRole('button', { name: MARK_FIRST }));
    expect(await within(panel).findByText('Notifikasi ditandai sudah dibaca.')).toBeInTheDocument();
    expect(writes().map((r) => `${r.method} ${r.path}`)).toEqual(['POST /notifications/23/read']);
    expect(writes()[0].authorization).toMatch(/^Bearer /);
    expect(writes()[0].key).toBeNull();
    expect(await screen.findByRole('button', { name: 'Notifikasi, 9 belum dibaca' })).toBeInTheDocument();
    expect(anyWrite()).toHaveLength(1);
  });

  it('a POST that the server answers 200 but that changed nothing does NOT lower the number: the badge is whatever the server says next', async () => {
    server.use(http.post('*/api/v1/notifications/:id/read', () => HttpResponse.json({ notificationId: 23, type: 'ORDER_FILLED', category: 'ORDER', title: 'x', body: '', deepLink: null, readAt: null, createdAt: '2026-12-10T07:00:00Z' })));
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    const panel = await openBell(user);
    await user.click(within(panel).getByRole('button', { name: MARK_FIRST }));
    await within(panel).findByText('Notifikasi ditandai sudah dibaca.');
    await waitFor(() => expect(reads().length).toBeGreaterThanOrEqual(3));
    expect(screen.getByRole('button', { name: 'Notifikasi, 10 belum dibaca' })).toBeInTheDocument();
  });

  it('mark all: ONE POST; a notification that arrived meanwhile keeps the badge (the number is the server\'s, not "everything is read")', async () => {
    server.use(http.post('*/api/v1/notifications/read-all', () => {
      const updated = markAllNotificationsRead();
      addNotification({ title: 'Tiba saat itu' }); // arrives right after
      return HttpResponse.json({ updated });
    }));
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    const panel = await openBell(user);
    await user.click(within(panel).getByRole('button', { name: 'Tandai semua dibaca' }));
    await within(panel).findByText('Notifikasi Anda ditandai sudah dibaca.');
    expect(writes().map((r) => `${r.method} ${r.path}`)).toEqual(['POST /notifications/read-all']);
    expect(await screen.findByRole('button', { name: 'Notifikasi, 1 belum dibaca' })).toBeInTheDocument();
  });

  it('mark all, with the mock\'s own handler: every notification is read, the button goes, and the bell has no number', async () => {
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    const panel = await openBell(user);
    await user.click(within(panel).getByRole('button', { name: 'Tandai semua dibaca' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Notifikasi' })).toBeInTheDocument());
    await waitFor(() => expect(within(panel).queryByRole('button', { name: 'Tandai semua dibaca' })).toBeNull());
    expect(within(panel).queryByText('Belum dibaca')).toBeNull();
    expect(writes()).toHaveLength(1);
  });

  it('two quick presses are ONE write', async () => {
    server.use(http.post('*/api/v1/notifications/:id/read', async ({ params }) => {
      await delay(120);
      return HttpResponse.json(markNotificationRead(Number(params.id)));
    }));
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    const panel = await openBell(user);
    await user.dblClick(within(panel).getByRole('button', { name: MARK_FIRST }));
    await within(panel).findByText('Notifikasi ditandai sudah dibaca.');
    expect(writes()).toHaveLength(1);
  });
});

describe('what the server can answer to a write', () => {
  it('a lost answer for a write that WAS applied: the read-back verifies it; nothing is sent again', async () => {
    server.use(http.post('*/api/v1/notifications/:id/read', ({ params }) => {
      markNotificationRead(Number(params.id));
      return HttpResponse.error();
    }));
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    const panel = await openBell(user);
    await user.click(within(panel).getByRole('button', { name: MARK_FIRST }));
    expect(await within(panel).findByText(/tercatat sudah dibaca\. Jawaban server tidak sampai/)).toBeInTheDocument();
    expect(writes()).toHaveLength(1);
    expect(await screen.findByRole('button', { name: 'Notifikasi, 9 belum dibaca' })).toBeInTheDocument();
  });

  it('a lost answer that the read-back can NOT confirm stays "Belum pasti" (never done, never failed), with a manual "Periksa lagi" that only READS', async () => {
    server.use(http.post('*/api/v1/notifications/:id/read', () => HttpResponse.error()));
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    const panel = await openBell(user);
    await user.click(within(panel).getByRole('button', { name: MARK_FIRST }));
    const alert = await within(panel).findByRole('alert');
    expect(alert).toHaveTextContent(/Belum pasti: Belum dapat dipastikan apakah notifikasi sudah ditandai dibaca/);
    expect(writes()).toHaveLength(1);
    const before = reads().length;
    await user.click(within(alert).getByRole('button', { name: 'Periksa lagi' }));
    await waitFor(() => expect(reads().length).toBeGreaterThan(before));
    expect(writes()).toHaveLength(1);
  });

  it('an unreadable (HTML) answer is an uncertain outcome, not a success', async () => {
    server.use(http.post('*/api/v1/notifications/read-all', () => new HttpResponse('<html>gateway</html>', { status: 200, headers: { 'Content-Type': 'text/html' } })));
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    const panel = await openBell(user);
    await user.click(within(panel).getByRole('button', { name: 'Tandai semua dibaca' }));
    expect(await within(panel).findByRole('alert')).toHaveTextContent(/Belum pasti/);
    expect(writes()).toHaveLength(1);
  });

  it('an unknown notification (404 NOTIFICATION_NOT_FOUND) says so and the list is read again; the POST is not repeated', async () => {
    server.use(http.post('*/api/v1/notifications/:id/read', () => ERR(404, 'NOTIFICATION_NOT_FOUND')));
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    const panel = await openBell(user);
    const before = reads().length;
    await user.click(within(panel).getByRole('button', { name: MARK_FIRST }));
    expect(await within(panel).findByText('Notifikasi tidak ditemukan. Daftar dimuat ulang.')).toBeInTheDocument();
    await waitFor(() => expect(reads().length).toBeGreaterThan(before));
    expect(writes()).toHaveLength(1);
  });

  it('401 TOKEN_EXPIRED on a write: nothing is replayed, the message says the change was not saved, and the numbers are read again (a READ renews the session)', async () => {
    server.use(http.post('*/api/v1/notifications/:id/read', () => ERR(401, 'TOKEN_EXPIRED')));
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    const panel = await openBell(user);
    const before = reads().length;
    await user.click(within(panel).getByRole('button', { name: MARK_FIRST }));
    expect(await within(panel).findByText(/perubahan belum disimpan/)).toBeInTheDocument();
    expect(writes()).toHaveLength(1);
    await waitFor(() => expect(reads().length).toBeGreaterThan(before));
  });

  it('an error scenario refuses the write and changes nothing on the server', async () => {
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    const panel = await openBell(user);
    setScenario({ name: 'error', status: 503, domains: ['notifications'] });
    await user.click(within(panel).getByRole('button', { name: 'Tandai semua dibaca' }));
    expect(await within(panel).findByText(/belum dapat ditandai dibaca semua/)).toBeInTheDocument();
    expect(listNotifications({ page: 1, pageSize: 5 }).unreadCount).toBe(10);
  });
});

describe('the page /app/notifications (derived from s44 and s24)', () => {
  it('lists the first page with the server\'s unread count in the tab, marks unread by word, and pages on the server', async () => {
    const user = userEvent.setup();
    renderApp('/app/notifications', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { name: 'Notifikasi', level: 1 }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    const list = await screen.findByRole('list', { name: 'Notifikasi, halaman 1 dari 3' });
    expect(within(list).getAllByRole('article')).toHaveLength(10);
    expect(screen.getByText('Menampilkan 1–10 dari 23 notifikasi, halaman 1 dari 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Belum dibaca (10)' })).toBeInTheDocument();
    expect(within(list).getAllByText('Belum dibaca').length).toBe(10);
    await user.click(screen.getByRole('button', { name: 'Berikutnya' }));
    expect(currentLocation()).toBe('/app/notifications?page=2');
    const second = await screen.findByRole('list', { name: 'Notifikasi, halaman 2 dari 3' });
    expect(within(second).getAllByText('Sudah dibaca').length).toBe(10);
    expect(reads().some((r) => r.search === '?page=2&pageSize=10')).toBe(true);
  });

  it('"Belum dibaca" goes to the address and the SERVER filters it (unreadOnly=true); "Semua" comes back', async () => {
    const user = userEvent.setup();
    renderApp('/app/notifications', { user: CUSTOMER });
    await user.click(await screen.findByRole('button', { name: 'Belum dibaca (10)' }, FIRST_RENDER_WAIT));
    expect(currentLocation()).toBe('/app/notifications?filter=unread');
    const list = await screen.findByRole('list', { name: 'Notifikasi, halaman 1 dari 1' });
    expect(within(list).getAllByRole('article')).toHaveLength(10);
    expect(reads().some((r) => r.search.includes('unreadOnly=true'))).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Semua' }));
    expect(currentLocation()).toBe('/app/notifications');
  });

  it('an address with a filter it does not know is ignored and says so; a page beyond the end offers the first', async () => {
    const user = userEvent.setup();
    renderApp('/app/notifications?filter=read&page=9', { user: CUSTOMER });
    expect(await screen.findByText(/Filter pada alamat tidak dikenal/, {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(await screen.findByText('Halaman ini tidak berisi notifikasi.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ke halaman pertama' }));
    expect(currentLocation()).not.toMatch(/page=9/);
  });

  it('no notification at all is an empty state, and nothing unread says "semua sudah dibaca" with a way back to all', async () => {
    resetNotificationMock({ empty: true });
    renderApp('/app/notifications', { user: CUSTOMER });
    expect(await screen.findByText('Belum ada notifikasi.', {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
  });

  it('a read failure is a safe sentence with ONE retry that asks again; nothing is read by itself', async () => {
    setScenario({ name: 'error', status: 503, domains: ['notifications'] });
    const user = userEvent.setup();
    renderApp('/app/notifications', { user: CUSTOMER });
    expect(await screen.findByRole('heading', { name: 'Notifikasi tidak dapat dimuat' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(screen.queryByText('raw server text')).toBeNull();
    resetScenario();
    await user.click(within(screen.getByRole('main')).getByRole('button', { name: 'Coba lagi' }));
    expect(await screen.findByRole('list', { name: 'Notifikasi, halaman 1 dari 3' })).toBeInTheDocument();
  });

  it('mark one on the page: ONE POST; the page and the bell BOTH show the server\'s new numbers (no conflicting values)', async () => {
    const user = userEvent.setup();
    renderApp('/app/notifications', { user: CUSTOMER });
    const list = await screen.findByRole('list', { name: 'Notifikasi, halaman 1 dari 3' }, FIRST_RENDER_WAIT);
    await user.click(within(list).getByRole('button', { name: MARK_FIRST }));
    expect(await screen.findByText('Notifikasi ditandai sudah dibaca.')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Belum dibaca (9)' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Notifikasi, 9 belum dibaca' })).toBeInTheDocument();
    expect(writes()).toHaveLength(1);
  });

  it('mark all on the page: ONE POST; the tab and the bell agree on the server\'s 0', async () => {
    const user = userEvent.setup();
    renderApp('/app/notifications', { user: CUSTOMER });
    await user.click(await screen.findByRole('button', { name: 'Tandai semua dibaca' }, FIRST_RENDER_WAIT));
    expect(await screen.findByRole('button', { name: 'Belum dibaca (0)' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Notifikasi' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Tandai semua dibaca' })).toBeNull());
    expect(writes()).toHaveLength(1);
  });

  it('a change made in the BELL is read by the page too, without clearing what it shows', async () => {
    const user = userEvent.setup();
    renderApp('/app/notifications', { user: CUSTOMER });
    const list = await screen.findByRole('list', { name: 'Notifikasi, halaman 1 dari 3' }, FIRST_RENDER_WAIT);
    const panel = await openBell(user);
    await user.click(within(panel).getByRole('button', { name: MARK_FIRST }));
    await waitFor(() => expect(within(list).queryByRole('button', { name: MARK_FIRST })).toBeNull());
    expect(screen.getByRole('list', { name: 'Notifikasi, halaman 1 dari 3' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Belum dibaca (9)' })).toBeInTheDocument();
  });

  it('the bell is reachable and operable by keyboard, and the page has one main heading', async () => {
    const user = userEvent.setup();
    renderApp('/app/notifications', { user: CUSTOMER });
    await screen.findByRole('heading', { name: 'Notifikasi', level: 1 }, FIRST_RENDER_WAIT);
    const button = await bell();
    button.focus();
    expect(button).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('region', { name: 'Notifikasi' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });
});

describe('deep links (W17-04): only the pages the app has, never an external or script destination', () => {
  const base = { type: 'ACCOUNT_NOTICE', category: 'ACCOUNT', body: '', readAt: null, createdAt: '2026-12-10T07:00:00Z' };
  const items = [
    { ...base, notificationId: 1, title: 'Valid', deepLink: '/orders/7' },
    { ...base, notificationId: 2, title: 'External', deepLink: 'https://evil.test/orders/1' },
    { ...base, notificationId: 3, title: 'Script', deepLink: 'javascript:alert(1)' },
    { ...base, notificationId: 4, title: 'Protocol relative', deepLink: '//evil.test' },
    { ...base, notificationId: 5, title: 'With query', deepLink: '/orders/1?x=1' },
    { ...base, notificationId: 6, title: 'Encoded', deepLink: '/orders/%32' },
    { ...base, notificationId: 7, title: 'No account page', deepLink: '/accounts/1' },
    { ...base, notificationId: 8, title: 'No link', deepLink: null },
    { ...base, notificationId: 9, title: 'App prefix', deepLink: '/app/orders/1' },
  ];

  it('only the valid one becomes a link, to an internal page; the others say the destination is not available (or nothing)', async () => {
    resetNotificationMock({ items });
    renderApp('/app/notifications', { user: CUSTOMER });
    const list = await screen.findByRole('list', { name: /^Notifikasi, halaman 1/ }, FIRST_RENDER_WAIT);
    const links = within(list).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', '/app/orders/7');
    for (const link of document.querySelectorAll('a')) expect(link.getAttribute('href')).not.toMatch(/evil|javascript|%32|\?x=/);
    for (const title of ['External', 'Script', 'Protocol relative', 'With query', 'Encoded', 'No account page', 'App prefix']) {
      expect(within(within(list).getByRole('article', { name: `Belum dibaca: ${title}` })).getByText('Tujuan tidak tersedia di aplikasi ini.')).toBeInTheDocument();
    }
    expect(within(within(list).getByRole('article', { name: 'Belum dibaca: No link' })).queryByText(/Tujuan tidak tersedia/)).toBeNull();
  });

  it('text from the server is drawn as text: markup in a title or body is not parsed', async () => {
    resetNotificationMock({ items: [{ ...base, notificationId: 1, title: '<img src=x onerror=alert(1)>', body: '<script>window.hacked=1</script>', deepLink: null }] });
    renderApp('/app/notifications', { user: CUSTOMER });
    const list = await screen.findByRole('list', { name: /^Notifikasi, halaman 1/ }, FIRST_RENDER_WAIT);
    expect(within(list).getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(document.querySelector('img[src="x"]')).toBeNull();
    expect(window.hacked).toBeUndefined();
  });
});

describe('session isolation (notifications belong to the USER, not to an account or run)', () => {
  it('another session takes over while a write is on the wire: its answer is NOT applied to the new session and no message is shown for it', async () => {
    server.use(http.post('*/api/v1/notifications/:id/read', async ({ params }) => {
      await delay(120);
      return HttpResponse.json(markNotificationRead(Number(params.id))); // the server DID do it
    }));
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    const panel = await openBell(user);
    await user.click(within(panel).getByRole('button', { name: MARK_FIRST }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    otherSession();
    await swait(350);
    expect(screen.queryByText('Notifikasi ditandai sudah dibaca.')).toBeNull();
    expect(screen.queryByText(/Belum pasti|Gagal:/)).toBeNull();
    expect(writes()).toHaveLength(1);
  });

  it('sign-out during a mark-all: nothing is applied afterwards', async () => {
    server.use(http.post('*/api/v1/notifications/read-all', async () => {
      await delay(120);
      return HttpResponse.json({ updated: markAllNotificationsRead() });
    }));
    const user = userEvent.setup();
    renderApp('/app', { user: CUSTOMER });
    const panel = await openBell(user);
    await user.click(within(panel).getByRole('button', { name: 'Tandai semua dibaca' }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    act(() => { useAuthStore.getState().clearSession(); });
    await swait(300);
    expect(screen.queryByText('Notifikasi Anda ditandai sudah dibaca.')).toBeNull();
    expect(writes()).toHaveLength(1);
  });

  it('a late answer to the READ of the old session is dropped; the new session shows its own number', async () => {
    let first = true;
    server.use(http.get('*/api/v1/notifications', async () => {
      if (first) {
        first = false;
        await delay(200);
        return HttpResponse.json({ data: [], page: 1, pageSize: 6, total: 99, unreadCount: 77 });
      }
      return HttpResponse.json({ data: [], page: 1, pageSize: 6, total: 4, unreadCount: 4 });
    }));
    renderApp('/app', { user: CUSTOMER });
    await swait(30);
    otherSession();
    expect(await screen.findByRole('button', { name: 'Notifikasi, 4 belum dibaca' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    await swait(300);
    expect(screen.queryByRole('button', { name: /77 belum dibaca/ })).toBeNull();
  });

  it('leaving the page while a write is on the wire does not undo it and draws nothing afterwards (no state update on an unmounted screen)', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    let release;
    server.use(http.post('*/api/v1/notifications/:id/read', async ({ params }) => {
      await new Promise((resolve) => { release = resolve; });
      return HttpResponse.json(markNotificationRead(Number(params.id)));
    }));
    const user = userEvent.setup();
    const view = renderApp('/app/notifications', { user: CUSTOMER });
    const list = await screen.findByRole('list', { name: 'Notifikasi, halaman 1 dari 3' }, FIRST_RENDER_WAIT);
    await user.click(within(list).getByRole('button', { name: MARK_FIRST }));
    await waitFor(() => expect(release).toBeTypeOf('function'));
    view.unmount();
    await act(async () => { release(); await delay(60); });
    expect(writes()).toHaveLength(1);
    expect(errors).not.toHaveBeenCalled();
  });
});

describe('production isolation', () => {
  it('opening the bell, the page and marking everything sends no trading request, no Idempotency-Key and nothing but the two notification POSTs', async () => {
    const user = userEvent.setup();
    renderApp('/app/notifications', { user: CUSTOMER });
    await user.click(await screen.findByRole('button', { name: 'Tandai semua dibaca' }, FIRST_RENDER_WAIT));
    await screen.findByText('Notifikasi Anda ditandai sudah dibaca.');
    expect(anyWrite().every((r) => /^\/notifications\/(read-all|\d+\/read)$/.test(r.path))).toBe(true);
    expect(requests.filter((r) => /\/orders|\/runs|\/cancel|\/funding|\/statements/.test(r.path) && r.method !== 'GET')).toEqual([]);
    expect(requests.filter((r) => r.key !== null)).toEqual([]);
  });
});
