// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { setupMockServer } from '../../test/mockServer.js';
import { renderApp } from '../../test/routerHelpers.jsx';
import { STAFF_USERS } from '../../test/staffFixtures.js';

/** "Panduan staf" and "Pengaturan" (FigCraft "Staf · Panduan staf" / "Staf · Pengaturan"): built pages, plain and read only, open to every staff member, and they ask the server for nothing. */
setupMockServer();
let calls;
const observe = ({ request }) => calls.push(new URL(request.url).pathname.replace('/api/v1', ''));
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
const main = () => screen.getByRole('main');

describe('Panduan staf', () => {
  it.each(['sinta_ops', 'moderator_dina', 'staf_semua_peran'])('%s reads the guide: no placeholder, the five menus with their roles, and the three rules', async (username) => {
    open('/staff/panduan', username);
    await screen.findByRole('heading', { level: 1, name: 'Panduan Staf' }, FIRST);
    expect(within(main()).queryByText('Halaman ini sedang disiapkan.')).not.toBeInTheDocument();
    const menus = within(screen.getByRole('list', { name: 'Menu dan peran yang membukanya' })).getAllByRole('listitem');
    expect(menus.map((item) => within(item).getAllByText(/./)[0].textContent)).toEqual(['Moderasi', 'Dukungan', 'Penerbitan riset', 'Kontrol simulasi', 'Status layanan']);
    const [moderation, support, research, controls, status] = menus.map((item) => item.textContent);
    expect(moderation).toContain('Moderator');
    expect(support).toContain('Dukungan, Admin');
    expect(research).toContain('Penerbit riset');
    expect(controls).toContain('Operasi trading, Operasi AI, Keamanan, Admin');
    expect(status).toContain('Operasi trading, Keamanan, Admin');
    expect(status).not.toContain('Operasi AI');
    const rules = within(screen.getByRole('list', { name: 'Aturan penting' })).getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
    expect(rules).toEqual(['Admin bukan akses penuh', 'Riset diperiksa dua orang', 'Jika akses ditolak']);
    expect(within(main()).getByRole('status')).toHaveTextContent('data simulasi');
  });

  it('offers nothing to press, links only to menus this person may open, and asks the server for nothing', async () => {
    open('/staff/panduan', 'sinta_ops');
    await screen.findByRole('heading', { level: 1, name: 'Panduan Staf' }, FIRST);
    expect(within(main()).queryAllByRole('button')).toHaveLength(0);
    const links = within(main()).queryAllByRole('link');
    expect(links.map((link) => link.getAttribute('aria-label'))).toEqual(['Buka Dukungan']);
    expect(links[0]).toHaveAttribute('href', '/staff/dukungan');
    expect(calls.filter((path) => path.startsWith('/staff'))).toEqual([]);
  });
});

describe('Pengaturan', () => {
  it('shows the account of the session: the user name, the active roles as words, and how the session is protected', async () => {
    open('/staff/pengaturan', 'staf_multi_sari');
    await screen.findByRole('heading', { level: 1, name: 'Pengaturan' }, FIRST);
    expect(within(main()).queryByText('Halaman ini sedang disiapkan.')).not.toBeInTheDocument();
    expect(within(main()).getByText('st***i')).toBeInTheDocument(); // masked until asked
    expect(within(main()).queryByText('staf_multi_sari')).toBeNull();
    const roles = within(screen.getByRole('list', { name: 'Peran aktif' })).getAllByRole('listitem').map((item) => item.textContent);
    expect(roles).toEqual(expect.arrayContaining(['Dukungan', 'Moderator']));
    expect(roles).toHaveLength(2);
    expect(within(main()).getByText('Verifikasi dua langkah')).toBeInTheDocument();
    expect(within(main()).getByText(/Belum ada pengaturan yang bisa diubah/)).toBeInTheDocument();
  });

  it('is read only: no field or switch, no button but the one that shows the masked user name, and no request to the staff API', async () => {
    open('/staff/pengaturan', 'staf_semua_peran');
    await screen.findByRole('heading', { level: 1, name: 'Pengaturan' }, FIRST);
    expect(within(main()).getAllByRole('button').map((button) => button.getAttribute('aria-pressed'))).toEqual(['false']); // "Tampilkan" of the masked user name
    expect(within(main()).queryAllByRole('textbox')).toHaveLength(0);
    expect(within(main()).queryAllByRole('switch')).toHaveLength(0);
    expect(within(main()).queryAllByRole('checkbox')).toHaveLength(0);
    expect(calls.filter((path) => path.startsWith('/staff'))).toEqual([]);
  });

  it('is reachable from the sidebar footer, and the guide too', async () => {
    open('/staff', 'sinta_ops');
    await screen.findByRole('heading', { level: 1, name: /^Selamat (pagi|siang|sore|malam)/ }, FIRST);
    expect(screen.getByRole('link', { name: 'Pengaturan' })).toHaveAttribute('href', '/staff/pengaturan');
    expect(screen.getByRole('link', { name: 'Panduan Staf' })).toHaveAttribute('href', '/staff/panduan');
  });
});
