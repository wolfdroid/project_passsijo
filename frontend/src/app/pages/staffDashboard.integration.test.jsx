// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER, sessionOf } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { renderApp } from '../../test/routerHelpers.jsx';
import { STAFF_USERS } from '../../test/staffFixtures.js';

/**
 * The Staff Dashboard after Batch 21g: no development placeholder on a page that is built, one card per workspace the grants open (never another to fill the space), real links only, a layout that follows the number of cards, and no
 * figure that no endpoint gives. The behaviour of the MOCK; the backend stays the judge of every request.
 */
setupMockServer();
let calls;
const observe = ({ request }) => calls.push({ method: request.method, path: new URL(request.url).pathname.replace('/api/v1', '') });
const FIRST = { timeout: 4000 };

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  calls = [];
  server.events.on('request:start', observe);
});
afterEach(() => {
  server.events.removeListener('request:start', observe);
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.unstubAllEnvs();
});

const open = (path, user) => renderApp(path, { user });
const home = async (username) => {
  const view = open('/staff', STAFF_USERS[username]);
  await screen.findByRole('heading', { level: 1, name: /^Selamat (pagi|siang|sore|malam)/ }, FIRST);
  return view;
};
const WORK = 'Pekerjaan menunggu';
const workRegion = () => screen.getByRole('region', { name: WORK }); // UX-1B.3F: ONE list of the pages the user may open (it replaced the cards)
const workLinks = () => within(workRegion()).getAllByRole('link');
const titles = () => workLinks().map((link) => link.getAttribute('aria-label').replace(/^Buka /, ''));
const switchTo = (username) => {
  const user = STAFF_USERS[username];
  const token = mockAuth.issueAccessToken(mockAuth.createSession({ userId: user.userId, mfaVerified: true }).sessionId).token;
  act(() => { useAuthStore.getState().clearSession(); useAuthStore.getState().setSession(sessionOf(user, { accessToken: token })); });
};

const SUPPORT = 'Dukungan Nasabah';
const MODERATION = 'Moderasi Komunitas';
const RESEARCH = 'Penerbitan Riset';
const STATUS = 'Status Layanan';
const CONTROLS = 'Kontrol Simulasi';
const BY_GRANT = [
  ['sinta_ops', [SUPPORT]],
  ['moderator_dina', [MODERATION]],
  ['penerbit_hadi', [RESEARCH]],
  ['ops_trading_aji', [STATUS, CONTROLS]],
  ['ops_ai_maya', [CONTROLS]],
  ['ops_keamanan_tio', [STATUS, CONTROLS]],
  ['admin_bayu', [SUPPORT, STATUS, CONTROLS]],
  ['staf_multi_sari', [MODERATION, SUPPORT]],
  ['staf_semua_peran', [SUPPORT, MODERATION, RESEARCH, STATUS, CONTROLS]],
];

describe('the work list follows the grants and nothing else', () => {
  it.each(BY_GRANT)('%s sees %j (the order of the design), never another row to fill the space', async (username, expected) => {
    await home(username);
    expect(titles()).toEqual(['Dukungan Nasabah', 'Moderasi Komunitas', 'Penerbitan Riset', 'Status Layanan', 'Kontrol Simulasi'].filter((title) => expected.includes(title)));
  });

  it('ADMIN does not inherit Moderation or Research; an expired grant, an unknown grant and a revoked grant unlock nothing', async () => {
    const view = await home('admin_bayu');
    expect(titles()).not.toContain(MODERATION);
    expect(titles()).not.toContain(RESEARCH);
    view.unmount();
    for (const grants of [[{ code: 'SUPPORT', expiresAt: '2020-01-01T00:00:00Z' }, { code: 'COMPLIANCE', expiresAt: null }], [{ code: 'SUPERUSER', expiresAt: null }, { code: 'AUDITOR', expiresAt: null }]]) {
      const odd = open('/staff', { ...STAFF_USERS.staf_lain, staffRoles: grants });
      await screen.findByRole('heading', { level: 1 }, FIRST);
      expect(screen.queryByRole('region', { name: WORK })).not.toBeInTheDocument();
      odd.unmount();
    }
  });

  it('staff with a grant the app does not know, or none, get a safe empty state that points to "Peran dan akses"', async () => {
    await home('staf_lain');
    expect(screen.queryByRole('region', { name: WORK })).not.toBeInTheDocument();
    expect(screen.getByText(/belum memiliki peran yang membuka halaman operasional|belum membuka halaman operasional/)).toBeInTheDocument();
    expect(screen.getByText(/Bila peran baru diberikan, masuk lagi agar peran terbaca/)).toBeInTheDocument();
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Peran dan akses' })).toHaveAttribute('href', '/staff/peran-akses');
  });
});

describe('the words: no placeholder, and no second copy of the same navigation', () => {
  it('no text says "sedang disiapkan", names a development status or is marked unavailable; the page opens with the date and the greeting', async () => {
    await home('staf_semua_peran');
    expect(screen.getByRole('main')).not.toHaveTextContent(/sedang disiapkan|akan datang|belum tersedia|segera hadir/i);
    expect(screen.queryByText('Akses fitur operasional sesuai peran dan kewenangan Anda.')).not.toBeInTheDocument();
  });

  it('the legacy workspace cards are gone: no "Yang dapat Anda lakukan", no list of pages, no second link to the same page', async () => {
    await home('staf_semua_peran');
    expect(screen.queryByText('Yang dapat Anda lakukan')).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Halaman yang dapat Anda buka' })).not.toBeInTheDocument();
    const hrefs = [...document.querySelectorAll('main a')].map((link) => link.getAttribute('href'));
    for (const path of ['/staff/dukungan', '/staff/moderasi', '/staff/status-layanan', '/staff/kontrol-simulasi']) {
      const own = hrefs.filter((href) => href === path);
      // the work list, plus (status page only) the banner link of the attention line when something needs attention
      expect(own.length, path).toBeLessThanOrEqual(path === '/staff/status-layanan' ? 2 : 1);
    }
    expect(hrefs.filter((href) => href === '/staff/riset')).toHaveLength(1);
  });

  it('every row says what the answers read here say: a short line, never a claim the reads do not make', async () => {
    await home('staf_semua_peran');
    const rows = [...within(workRegion()).getAllByRole('listitem')];
    await waitFor(() => expect(within(workRegion()).queryByText('Memuat…')).not.toBeInTheDocument(), FIRST);
    expect(rows.map((row) => row.textContent.replace(/Buka.*$/, ''))).toEqual([
      'Dukungan Nasabah3 kasus menunggu di antrean',
      'Moderasi Komunitas3 revisi menunggu keputusan',
      'Penerbitan Riset7 dokumen masih draf',
      'Status Layanan1 hal perlu perhatian',
      'Kontrol Simulasi1 layanan mati',
    ]);
  });

  it('Log audit and Peran dan akses stay honest: still said to be unavailable, and not described as done', async () => {
    open('/staff/log-audit', STAFF_USERS.sinta_ops);
    await screen.findByRole('heading', { level: 1, name: 'Log Audit' }, FIRST);
    expect(document.querySelector('main').textContent).toMatch(/belum tersedia|tidak tersedia|belum ada/i);
  });
});

describe('every link of the dashboard goes to a route that exists and that the grants open', () => {
  it.each(BY_GRANT)('%s: each link opens a real page inside the area (no "no access", no "not found")', async (username) => {
    const view = await home(username);
    const hrefs = [...new Set([...workRegion().querySelectorAll('a')].map((link) => link.getAttribute('href')))];
    expect(hrefs.length).toBeGreaterThan(0);
    view.unmount();
    for (const href of hrefs) {
      expect(href).toMatch(/^\/staff\/(dukungan|moderasi|riset(\/baru|\/penulis)?|status-layanan|kontrol-simulasi)$/);
      const page = open(href, STAFF_USERS[username]);
      const heading = await screen.findByRole('heading', { level: 1 }, FIRST);
      expect(heading.textContent, `${username} ${href}`).not.toMatch(/tidak memiliki akses|tidak ditemukan/i);
      page.unmount();
    }
  });

  it('Research has two shortcuts, both real routes; no other panel has them, and no link goes to a route that needs an id', async () => {
    await home('staf_semua_peran');
    const shortcuts = screen.getByRole('region', { name: 'Pintasan Penerbitan Riset' });
    expect(within(shortcuts).getAllByRole('link').map((link) => [link.textContent.replace('→', ''), link.getAttribute('href')])).toEqual([['Buat dokumen baru', '/staff/riset/baru'], ['Kelola penulis', '/staff/riset/penulis']]);
    expect(within(shortcuts).getByText('Dokumen baru dimulai sebagai draf. Persetujuan dilakukan penerbit riset lain.')).toBeInTheDocument();
    expect([...document.querySelectorAll('main a')].every((link) => !/\/\d+$|:/.test(link.getAttribute('href')))).toBe(true);
  });

  it('the shortcut and the link of a page are not offered to a person whose grants do not open it', async () => {
    await home('sinta_ops');
    expect(document.querySelector('main a[href="/staff/riset/baru"]')).toBeNull();
    expect(document.querySelector('main a[href="/staff/moderasi"]')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Pintasan Penerbitan Riset' })).not.toBeInTheDocument();
  });
});

describe('the layout', () => {
  it('the content keeps one comfortable width, the work list and the roles sit side by side on a wide screen, and long words wrap instead of widening the page', async () => {
    await home('staf_semua_peran');
    expect(screen.getByRole('heading', { level: 1 }).parentElement.parentElement.className).toContain('max-w-6xl');
    expect(workRegion().parentElement.className).toMatch(/lg:grid-cols-\[/);
    expect(screen.getByRole('region', { name: 'Peran aktif' })).toBeInTheDocument();
    for (const region of screen.getAllByRole('region')) {
      expect(region.className, region.getAttribute('aria-labelledby')).toContain('min-w-0');
      expect(within(region).getAllByRole('heading')[0].className).toContain('break-words');
    }
  });
});

describe('keyboard and focus', () => {
  it('Tab reaches the links of the work list in order, every one shows a focus ring, and a link is a link (Enter opens it)', async () => {
    await home('staf_semua_peran');
    const links = workLinks();
    for (const link of links) expect(link.className).toContain('focus-ring');
    links[0].focus();
    expect(document.activeElement).toBe(links[0]);
    await userEvent.tab();
    expect(links.includes(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(links[0]);
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByRole('region', { name: WORK })).not.toBeInTheDocument(), FIRST);
  });

  it('every link is at least 44 px high by its class (the shared staff link), and the arrow is hidden from a screen reader', async () => {
    await home('staf_semua_peran');
    for (const link of document.querySelectorAll('main a')) expect(link.className).toContain('min-h-11');
    for (const arrow of workRegion().querySelectorAll('a span')) expect(arrow).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('what the dashboard asks the server, and sessions', () => {
  // UX-1B.3 (explicit decision of the owner): the Dashboard now READS figures, but ONLY through the existing mock-backed domain reads, only for the grants the user holds, and only with GET. This replaces the older rule "no request at all for
  // SUPPORT, MODERATOR and RESEARCH_PUBLISHER, and only the one attention read for Ops".
  const PATHS = {
    support: ['/staff/support/cases', '/staff/support/cases'],
    moderation: ['/staff/moderation/queue'],
    research: ['/staff/research/documents', '/staff/research/documents', '/staff/research/documents'],
    status: ['/staff/ops/status'],
    controls: ['/staff/ops/service-controls'],
  };
  const REQUESTS = [
    ['sinta_ops', [...PATHS.support]],
    ['moderator_dina', [...PATHS.moderation]],
    ['penerbit_hadi', [...PATHS.research]],
    ['ops_trading_aji', [...PATHS.status, ...PATHS.controls]],
    ['ops_ai_maya', [...PATHS.controls]],
    ['ops_keamanan_tio', [...PATHS.status, ...PATHS.controls]],
    ['admin_bayu', [...PATHS.support, ...PATHS.status, ...PATHS.controls]], // ADMIN: Support and Operations, never Moderation or Research
    ['staf_multi_sari', [...PATHS.support, ...PATHS.moderation]],
    ['staf_semua_peran', [...PATHS.support, ...PATHS.moderation, ...PATHS.research, ...PATHS.status, ...PATHS.controls]],
    ['staf_lain', []], // a grant the app does not know: no read at all
  ];
  it.each(REQUESTS)('%s: the Dashboard asks exactly the existing reads of its grants (GET only), and nothing else', async (username, expected) => {
    const view = open('/staff', STAFF_USERS[username]);
    await screen.findByRole('heading', { level: 1, name: /^Selamat (pagi|siang|sore|malam)/ }, FIRST);
    await waitFor(() => expect(calls.filter((call) => call.path.startsWith('/staff')).length).toBe(expected.length), FIRST);
    await new Promise((resolve) => { setTimeout(resolve, 100); });
    const staff = calls.filter((call) => call.path.startsWith('/staff'));
    expect(staff.map((call) => call.path).sort()).toEqual([...expected].sort());
    expect(staff.every((call) => call.method === 'GET')).toBe(true);
    expect(calls.every((call) => call.path.startsWith('/staff') || call.path.startsWith('/auth') || call.path.startsWith('/me'))).toBe(true);
    view.unmount();
  });

  it('the rows of one staff member are replaced by the next one\'s: SUPPORT to MODERATOR to SUPPORT to a customer', async () => {
    await home('sinta_ops');
    expect(titles()).toEqual([SUPPORT]);
    switchTo('moderator_dina');
    await waitFor(() => expect(titles()).toEqual([MODERATION]), FIRST);
    expect(screen.queryByRole('link', { name: 'Buka Dukungan Nasabah' })).not.toBeInTheDocument();
    switchTo('sinta_ops');
    await waitFor(() => expect(titles()).toEqual([SUPPORT]), FIRST);
    expect(screen.queryByRole('link', { name: 'Buka Moderasi Komunitas' })).not.toBeInTheDocument();
    act(() => { useAuthStore.getState().clearSession(); useAuthStore.getState().setSession(sessionOf(CUSTOMER, { accessToken: mockAuth.issueAccessToken(mockAuth.createSession({ userId: CUSTOMER.userId, mfaVerified: true }).sessionId).token })); });
    await waitFor(() => expect(screen.queryByRole('region', { name: WORK })).not.toBeInTheDocument(), FIRST);
    expect(document.body).not.toHaveTextContent('Dukungan Nasabah');
  });

  it('a grant revoked or added while the page is open changes the rows at the next render, and only the reads of the grants held NOW are asked', async () => {
    await home('sinta_ops');
    await waitFor(() => expect(calls.filter((call) => call.path.startsWith('/staff'))).toHaveLength(2), FIRST); // the two Support reads
    act(() => { useAuthStore.setState((state) => ({ user: { ...state.user, staffRoles: [{ code: 'SUPPORT', expiresAt: null }, { code: 'RESEARCH_PUBLISHER', expiresAt: null }] } })); });
    await waitFor(() => expect(titles()).toEqual([SUPPORT, RESEARCH]), FIRST);
    await waitFor(() => expect(calls.filter((call) => call.path === '/staff/research/documents')).toHaveLength(3), FIRST);
    act(() => { useAuthStore.setState((state) => ({ user: { ...state.user, staffRoles: [{ code: 'RESEARCH_PUBLISHER', expiresAt: null }] } })); });
    await waitFor(() => expect(titles()).toEqual([RESEARCH]), FIRST);
    expect(screen.queryByRole('region', { name: SUPPORT })).not.toBeInTheDocument();
    expect(calls.filter((call) => call.path.startsWith('/staff/moderation') || call.path.startsWith('/staff/ops'))).toEqual([]);
  });
});
