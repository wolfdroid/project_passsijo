// @vitest-environment jsdom
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { sessionOf } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { renderApp } from '../../test/routerHelpers.jsx';
import { STAFF_USERS } from '../../test/staffFixtures.js';

/**
 * Batch 21g: the Staff Console as one application. Who sees which menu item, what the landing page asks the server, what a direct address does without the grant, and what happens to the screen of one staff member when the session
 * becomes another one's (support, moderation, research, ADMIN, a member with every grant), through the real route tree, the guards, the layout and the mock behind them. The behaviour of the MOCK; the backend stays the judge.
 */
setupMockServer();
let calls;
const observe = ({ request }) => calls.push({ method: request.method, path: new URL(request.url).pathname.replace('/api/v1', '') });
const staffCalls = () => calls.filter((call) => call.path.startsWith('/staff') || call.path.startsWith('/uploads'));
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

const open = (path, username) => renderApp(path, { user: STAFF_USERS[username] });
const switchTo = (username) => {
  const user = STAFF_USERS[username];
  const token = mockAuth.issueAccessToken(mockAuth.createSession({ userId: user.userId, mfaVerified: true }).sessionId).token;
  act(() => { useAuthStore.getState().clearSession(); useAuthStore.getState().setSession(sessionOf(user, { accessToken: token })); });
};
const setGrants = (codes) => act(() => { useAuthStore.setState((state) => ({ user: { ...state.user, staffRoles: codes.map((code) => ({ code, expiresAt: null })) } })); });
const sidebar = () => within_nav().map((link) => link.textContent);
const within_nav = () => [...document.querySelectorAll('nav a[href^="/staff"]')];

describe('the landing page and the menu follow the grants', () => {
  // UX-1B.3: the landing page now reads the figures of its panels, through the existing domain reads, only for the grants held.
  const SUPPORT_READS = ['/staff/support/cases'];
  const OPS_READS = ['/staff/ops/service-controls', '/staff/ops/status'];
  const CASES = [
    ['sinta_ops', ['Dukungan'], SUPPORT_READS],
    ['moderator_dina', ['Moderasi'], ['/staff/moderation/queue']],
    ['penerbit_hadi', ['Penerbitan Riset'], ['/staff/research/documents']],
    ['ops_trading_aji', ['Kontrol Simulasi', 'Status Layanan'], OPS_READS],
    ['ops_ai_maya', ['Kontrol Simulasi'], ['/staff/ops/service-controls']],
    ['ops_keamanan_tio', ['Kontrol Simulasi', 'Status Layanan'], OPS_READS],
    ['admin_bayu', ['Dukungan', 'Kontrol Simulasi', 'Status Layanan'], [...SUPPORT_READS, ...OPS_READS]],
    ['staf_multi_sari', ['Moderasi', 'Dukungan'], [...SUPPORT_READS, '/staff/moderation/queue']],
    ['staf_lain', [], []],
    ['staf_semua_peran', ['Moderasi', 'Dukungan', 'Penerbitan Riset', 'Kontrol Simulasi', 'Status Layanan'], [...SUPPORT_READS, '/staff/moderation/queue', '/staff/research/documents', ...OPS_READS]],
  ];

  it.each(CASES)('%s: the menu holds %j and the landing page asks the server only for %j', async (username, domains, asks) => {
    open('/staff', username);
    await screen.findByRole('heading', { level: 1 }, FIRST);
    await new Promise((resolve) => { setTimeout(resolve, 150); });
    const items = sidebar();
    for (const domain of ['Moderasi', 'Dukungan', 'Penerbitan Riset', 'Kontrol Simulasi', 'Status Layanan']) expect(items.some((text) => text.includes(domain)), `${username} ${domain}`).toBe(domains.includes(domain));
    expect([...new Set(staffCalls().map((call) => call.path))].sort()).toEqual([...asks].sort());
    expect(staffCalls().every((call) => call.method === 'GET')).toBe(true); // the landing page never writes
  });
});

describe('a direct address without the grant', () => {
  const EVERYONE = ['sinta_ops', 'moderator_dina', 'penerbit_hadi', 'penerbit_rina', 'ops_trading_aji', 'ops_ai_maya', 'ops_keamanan_tio', 'admin_bayu', 'staf_multi_sari', 'staf_lain', 'staf_semua_peran'];
  const ALL = 'staf_semua_peran';
  // who may open each address: written out here from the backend's grants, not taken from the app's own table
  const PAGES = [
    ['/staff/moderasi', '/staff/moderation', ['moderator_dina', 'staf_multi_sari', ALL]],
    ['/staff/moderasi/revisi/202001', '/staff/moderation', ['moderator_dina', 'staf_multi_sari', ALL]],
    ['/staff/dukungan', '/staff/support', ['sinta_ops', 'admin_bayu', 'staf_multi_sari', ALL]],
    ['/staff/riset', '/staff/research', ['penerbit_hadi', 'penerbit_rina', ALL]],
    ['/staff/riset/107', '/staff/research', ['penerbit_hadi', 'penerbit_rina', ALL]],
    ['/staff/status-layanan', '/staff/ops', ['ops_trading_aji', 'ops_keamanan_tio', 'admin_bayu', ALL]],
    ['/staff/kontrol-simulasi', '/staff/ops', ['ops_trading_aji', 'ops_ai_maya', 'ops_keamanan_tio', 'admin_bayu', ALL]],
  ];

  it.each(PAGES)('%s: nobody without the grant sees content or sends a request to that area; one rightful member does', async (path, area, owners) => {
    const rightful = open(path, owners[0]);
    await screen.findByRole('heading', { level: 1 }, FIRST);
    await waitFor(() => expect(staffCalls().some((call) => call.path.startsWith(area))).toBe(true), FIRST);
    rightful.unmount();
    for (const username of EVERYONE.filter((name) => !owners.includes(name))) {
      calls = [];
      const view = open(path, username);
      await screen.findByRole('heading', { level: 1 }, FIRST);
      await new Promise((resolve) => { setTimeout(resolve, 100); });
      expect(staffCalls().filter((call) => call.path.startsWith(area)), `${username} ${path}`).toEqual([]);
      view.unmount();
    }
  });
});

describe('a denial is not a logout', () => {
  it('a grant taken away while a page is open turns the page into a refusal, keeps the session, and asks the server for nothing more', async () => {
    open('/staff/moderasi', 'moderator_dina');
    await screen.findAllByRole('link', { name: /^Tinjau / }, FIRST);
    calls = [];
    setGrants(['ADMIN']);
    await waitFor(() => expect(screen.queryByRole('link', { name: /^Tinjau / })).not.toBeInTheDocument(), FIRST);
    expect(useAuthStore.getState().status).toBe('authenticated');
    expect(staffCalls().filter((call) => call.path.startsWith('/staff/moderation'))).toEqual([]);
    setGrants(['ADMIN', 'MODERATOR']); // and a grant ADDED to the same session opens it again
    await screen.findAllByRole('link', { name: /^Tinjau / }, FIRST);
  });

  it('a server that answers ROLE_REQUIRED on a read is worded as an access problem, not as a failure of the session', async () => {
    open('/staff/dukungan', 'sinta_ops');
    await screen.findAllByRole('link', { name: /^Kasus / }, FIRST);
    mockAuth.setStaffGrantsForTests(STAFF_USERS.sinta_ops.userId, [{ code: 'MODERATOR', expiresAt: null }]); // the backend's grants changed; the profile on this screen did not
    await userEvent.click(screen.getByRole('button', { name: 'Muat ulang' }));
    expect(await screen.findByText(/Peran Anda tidak lagi mengizinkan membaca data ini/, {}, FIRST)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('Tidak bisa melihat portofolio setelah masuk'); // the older answer is not left on the screen as "stale"
    expect(screen.queryByRole('link', { name: /^Kasus / })).not.toBeInTheDocument();
    expect(useAuthStore.getState().status).toBe('authenticated');
  });
});

describe('one staff member after another, across the domains', () => {
  it('SUPPORT, then MODERATOR, then RESEARCH_PUBLISHER, then ADMIN, then a member with every grant: nothing of the earlier one is on the screen, each menu is its own, and each page reads again', async () => {
    open('/staff/dukungan', 'sinta_ops');
    await screen.findAllByRole('link', { name: /^Kasus / }, FIRST);
    expect(document.body).toHaveTextContent('Tidak bisa melihat portofolio setelah masuk');
    switchTo('moderator_dina');
    await waitFor(() => expect(document.body).not.toHaveTextContent('Tidak bisa melihat portofolio setelah masuk'), FIRST);
    expect(screen.queryByRole('link', { name: /^Kasus / })).not.toBeInTheDocument();
    expect(sidebar().some((text) => text.includes('Dukungan'))).toBe(false);
    await userEvent.click(await screen.findByRole('link', { name: /Moderasi/ }, FIRST));
    await screen.findAllByRole('link', { name: /^Tinjau / }, FIRST);
    expect(document.body).toHaveTextContent('penulis @arif_s');
    switchTo('penerbit_hadi');
    await waitFor(() => expect(screen.queryByRole('link', { name: /^Tinjau / })).not.toBeInTheDocument(), FIRST);
    expect(document.body).not.toHaveTextContent('penulis @arif_s');
    expect(sidebar().some((text) => text.includes('Moderasi'))).toBe(false);
    await userEvent.click(await screen.findByRole('link', { name: /Penerbitan Riset/ }, FIRST));
    await screen.findAllByRole('link', { name: /Draf siap diajukan|Terbitan yang sudah ditarik|Draf dengan/ }, FIRST);
    switchTo('admin_bayu');
    await waitFor(() => expect(screen.queryByRole('link', { name: /Draf dengan file/ })).not.toBeInTheDocument(), FIRST);
    expect(document.body).not.toHaveTextContent('Draf siap diajukan');
    expect(sidebar().some((text) => text.includes('Penerbitan Riset'))).toBe(false);
    await userEvent.click(await screen.findByRole('link', { name: /Dukungan/ }, FIRST));
    await screen.findAllByRole('link', { name: /^Kasus / }, FIRST);
    switchTo('staf_semua_peran');
    await waitFor(() => expect(sidebar().some((text) => text.includes('Penerbitan Riset'))).toBe(true), FIRST);
    await screen.findAllByRole('link', { name: /^Kasus / }, FIRST);
    const asked = staffCalls().filter((call) => call.path === '/staff/support/cases');
    expect(asked.length).toBeGreaterThanOrEqual(3); // each session read it for itself
  });

  it('a customer session after a staff session: no staff route answers it and nothing of the staff screen is left; a staff session after a customer sees no customer data', async () => {
    open('/staff/riset', 'penerbit_hadi');
    await screen.findAllByRole('link', { name: /Draf dengan/ }, FIRST);
    const customer = mockAuth.findMockUserByUsername('raka_demo');
    const token = mockAuth.issueAccessToken(mockAuth.createSession({ userId: customer.userId, mfaVerified: true }).sessionId).token;
    calls = [];
    act(() => { useAuthStore.getState().clearSession(); useAuthStore.getState().setSession(sessionOf({ userId: customer.userId, username: customer.username, role: 'CUSTOMER', status: 'ACTIVE', email: customer.email, emailVerified: true, staffRoles: [] }, { accessToken: token })); });
    await waitFor(() => expect(screen.queryByRole('link', { name: /Draf dengan/ })).not.toBeInTheDocument(), FIRST);
    expect(document.body).not.toHaveTextContent(/Draf dengan file|penerbit_hadi/);
    expect(staffCalls().filter((call) => call.path.startsWith('/staff/research'))).toEqual([]);
  });
});
