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

/** UX-1B.8: the shared Staff pages (Peran dan Akses, Panduan Staf, Pengaturan, Log Audit): their headings, words, links and read-only nature. */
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

const pageMain = () => within(main());
const h1s = () => pageMain().getAllByRole('heading', { level: 1 });
const staffCalls = () => calls.filter((path) => path.startsWith('/staff'));
const cellsOf = (row) => within(row).getAllByRole('cell').map((cell) => (cell.textContent.includes('Ya') ? 'Ya' : 'Tidak'));
const rowsOfTable = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);

describe.each([
  ['/staff/peran-akses', 'Peran dan Akses'],
  ['/staff/panduan', 'Panduan Staf'],
  ['/staff/pengaturan', 'Pengaturan'],
  ['/staff/log-audit', 'Log Audit'],
])('UX-1B.8 shared page %s', (path, title) => {
  it('has ONE page heading with the words of the menu, said to assistive technology only (the layout header is the visible title), a heading order without a gap, and no request', async () => {
    open(path, 'staf_semua_peran');
    await screen.findByRole('heading', { level: 1, name: title }, FIRST);
    expect(h1s()).toHaveLength(1);
    expect(h1s()[0]).toHaveClass('sr-only');
    expect(screen.getByRole('banner')).toHaveTextContent(title);
    let last = 1;
    for (const heading of pageMain().getAllByRole('heading')) {
      const level = Number(heading.tagName.slice(1));
      expect(level - last, `${heading.textContent} jumps from h${last} to h${level}`).toBeLessThanOrEqual(1);
      last = level;
    }
    expect(staffCalls()).toEqual([]);
  });

  it('is the one current page of the sidebar', async () => {
    open(path, 'staf_semua_peran');
    await screen.findByRole('heading', { level: 1, name: title }, FIRST);
    const current = screen.getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page');
    expect([...new Set(current.map((link) => link.getAttribute('href')))]).toEqual([path]);
  });
});

describe('UX-1B.8 Peran dan Akses', () => {
  it('draws the table of roles and modules from the permission table: seven roles, five modules, "Ya" only where the server accepts the role', async () => {
    open('/staff/peran-akses', 'staf_multi_sari');
    await screen.findByRole('heading', { level: 1, name: 'Peran dan Akses' }, FIRST);
    expect(within(screen.getByRole('table')).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Peran', 'Dukungan Nasabah', 'Moderasi Komunitas', 'Penerbitan Riset', 'Status Layanan', 'Kontrol Simulasi']);
    const rows = rowsOfTable();
    expect(rows.map((row) => within(row).getByRole('rowheader').textContent.replace('(peran Anda)', ''))).toEqual(['Dukungan', 'Moderator', 'Penerbit riset', 'Operasi trading', 'Operasi AI', 'Keamanan', 'Admin']);
    expect(rows.map(cellsOf)).toEqual([
      ['Ya', 'Tidak', 'Tidak', 'Tidak', 'Tidak'],
      ['Tidak', 'Ya', 'Tidak', 'Tidak', 'Tidak'],
      ['Tidak', 'Tidak', 'Ya', 'Tidak', 'Tidak'],
      ['Tidak', 'Tidak', 'Tidak', 'Ya', 'Ya'],
      ['Tidak', 'Tidak', 'Tidak', 'Tidak', 'Ya'],
      ['Tidak', 'Tidak', 'Tidak', 'Ya', 'Ya'],
      ['Ya', 'Tidak', 'Tidak', 'Ya', 'Ya'],
    ]);
  });

  it('says ADMIN is not full access, and the Admin row has no "Ya" for Moderasi and Penerbitan Riset', async () => {
    open('/staff/peran-akses', 'admin_bayu');
    await screen.findByRole('heading', { level: 1, name: 'Peran dan Akses' }, FIRST);
    expect(pageMain().getByText(/Admin bukan akses penuh: hanya Dukungan Nasabah, Status Layanan, dan Kontrol Simulasi\./)).toBeInTheDocument();
    const admin = rowsOfTable().find((row) => within(row).getByRole('rowheader').textContent.startsWith('Admin'));
    expect(cellsOf(admin)).toEqual(['Ya', 'Tidak', 'Tidak', 'Ya', 'Ya']); // the columns: Dukungan, Moderasi, Riset, Status, Kontrol
  });

  it('marks the roles of the person with "(peran Anda)" and no other, shows no form or action, and the table can be scrolled by keyboard', async () => {
    open('/staff/peran-akses', 'staf_multi_sari');
    await screen.findByRole('heading', { level: 1, name: 'Peran dan Akses' }, FIRST);
    const marked = within(screen.getByRole('table')).getAllByRole('rowheader').filter((cell) => cell.textContent.includes('(peran Anda)')).map((cell) => cell.textContent.replace('(peran Anda)', '').trim());
    expect(marked).toEqual(['Dukungan', 'Moderator']);
    expect(pageMain().queryAllByRole('button')).toEqual([]);
    expect(pageMain().queryAllByRole('textbox')).toEqual([]);
    expect(screen.getByRole('region', { name: /Tabel peran dan modul/ })).toHaveAttribute('tabindex', '0');
    expect(pageMain().getByText('Belum tersedia')).toBeInTheDocument();
    expect(staffCalls()).toEqual([]);
  });

  it('an unknown code is shown as "Peran lain" and is not a marked role of the table', async () => {
    open('/staff/peran-akses', 'staf_lain');
    await screen.findByRole('heading', { level: 1, name: 'Peran dan Akses' }, FIRST);
    expect(pageMain().getByText(/Peran lain:/)).toHaveTextContent('Peran lain: COMPLIANCE');
    expect(within(screen.getByRole('table')).queryByText('(peran Anda)')).not.toBeInTheDocument();
  });
});

describe('UX-1B.8 Panduan Staf', () => {
  it('says "izin baca", never "hibah", and does not describe approval as publication or an unavailable feature as working', async () => {
    open('/staff/panduan', 'staf_semua_peran');
    await screen.findByRole('heading', { level: 1, name: 'Panduan Staf' }, FIRST);
    const text = document.querySelector('main').textContent;
    expect(text).not.toMatch(/hibah/i);
    expect(text).toContain('izin baca');
    expect(text).toContain('Menyetujui versi riset tidak menerbitkannya');
    expect(text).toContain('belum tentu berhasil atau gagal');
    expect(text).toContain('hanya berkas yang lolos pemindaian yang dapat diunduh');
    expect(text).toContain('Log audit dan pengelolaan peran belum bisa dipakai');
    expect(text).not.toMatch(/Admin (dapat|bisa) (membuka|mengakses) semua/);
    expect(within(pageMain().getByRole('list', { name: 'Hal yang perlu diingat' })).getAllByRole('listitem')).toHaveLength(4);
  });

  it('links to a menu only when the person may open it: every menu for all roles, none for an unknown role', async () => {
    const { unmount } = open('/staff/panduan', 'staf_semua_peran');
    await screen.findByRole('heading', { level: 1, name: 'Panduan Staf' }, FIRST);
    expect(pageMain().getAllByRole('link').map((link) => link.getAttribute('href')).sort()).toEqual(['/staff/dukungan', '/staff/kontrol-simulasi', '/staff/moderasi', '/staff/riset', '/staff/status-layanan']);
    unmount();
    open('/staff/panduan', 'staf_lain');
    await screen.findByRole('heading', { level: 1, name: 'Panduan Staf' }, FIRST);
    expect(pageMain().queryAllByRole('link')).toEqual([]);
    expect(pageMain().getAllByText('Tidak dibuka peran Anda')).toHaveLength(5);
  });

  it('an ADMIN is not offered Moderasi or Penerbitan riset', async () => {
    open('/staff/panduan', 'admin_bayu');
    await screen.findByRole('heading', { level: 1, name: 'Panduan Staf' }, FIRST);
    expect(pageMain().getAllByRole('link').map((link) => link.getAttribute('aria-label')).sort()).toEqual(['Buka Dukungan', 'Buka Kontrol simulasi', 'Buka Status layanan']);
  });
});

describe('UX-1B.8 Pengaturan, Log Audit, avatar and the cards', () => {
  it('Pengaturan says in words that nothing can be changed, with no control that suggests a saved change', async () => {
    open('/staff/pengaturan', 'staf_semua_peran');
    await screen.findByRole('heading', { level: 1, name: 'Pengaturan' }, FIRST);
    expect(pageMain().getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Tampilkan Nama pengguna']); // it only unmasks the own name
    for (const role of ['textbox', 'switch', 'checkbox', 'radio', 'combobox']) expect(pageMain().queryAllByRole(role)).toEqual([]);
    expect(pageMain().getByText(/Belum ada pengaturan yang bisa diubah/)).toBeInTheDocument();
    expect(staffCalls()).toEqual([]);
  });

  it('Log Audit invents no record: no table, list, filter, field, time or action, and says it is not available', async () => {
    open('/staff/log-audit', 'staf_semua_peran');
    await screen.findByRole('heading', { level: 1, name: 'Log Audit' }, FIRST);
    for (const role of ['table', 'button', 'combobox', 'textbox', 'listitem']) expect(pageMain().queryAllByRole(role)).toEqual([]);
    expect(pageMain().getByText('Belum tersedia')).toBeInTheDocument();
    expect(pageMain().getByRole('heading', { level: 2, name: 'Log audit belum bisa dibaca dari konsol' })).toBeInTheDocument();
    expect(document.querySelector('main').textContent).not.toMatch(/\b20\d\d\b|WIB/);
    expect(staffCalls()).toEqual([]);
  });

  it('the avatar of the header is decoration, not a control, and Keluar stays in the sidebar', async () => {
    open('/staff/pengaturan', 'staf_semua_peran');
    await screen.findByRole('heading', { level: 1, name: 'Pengaturan' }, FIRST);
    const header = within(screen.getByRole('banner'));
    expect(header.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Sembunyikan navigasi']);
    expect(header.queryAllByRole('link')).toEqual([]);
    expect(screen.getAllByRole('button', { name: /Keluar/ }).length).toBeGreaterThan(0);
  });

  it('the guide says "izin baca", not "hibah akses"', async () => {
    open('/staff/panduan', 'penerbit_hadi');
    await screen.findByRole('heading', { level: 1, name: 'Panduan Staf' }, FIRST);
    expect(document.body).toHaveTextContent('Izin baca dokumen riset');
    expect(document.body).not.toHaveTextContent(/hibah/i);
  });
});
