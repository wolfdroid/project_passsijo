import { readFileSync } from 'node:fs';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { resetAuthStoreForTests } from '../../stores/useAuthStore.js';
import { usePreferencesStore } from '../../stores/usePreferencesStore.js';
import { renderApp } from '../../test/routerHelpers.jsx';
import { STAFF_ALL, STAFF_USERS } from '../../test/staffFixtures.js';
import { STAFF_FOOTER_NAV, STAFF_NAV_GROUPS } from '../navigation.js';
import { translate } from '../../i18n/index.js';
import { SHELL_MESSAGES } from './messages.js';
import { staffPageTitleKey } from './staffPageTitle.js';

afterEach(() => {
  resetAuthStoreForTests();
  usePreferencesStore.getState().resetPreferences();
});

const staffPageTitle = (path) => translate(SHELL_MESSAGES, 'id', staffPageTitleKey(path));

// the links of the two navigation landmarks of the sidebar (the brand link is not a menu item)
const sidebarLinks = () => screen.getAllByRole('navigation').flatMap((nav) => within(nav).queryAllByRole('link')).map((link) => link.textContent.trim());

describe('Staff navigation (UX-1B.1): labels of the final FigCraft pages, routes and keys unchanged', () => {
  it('keeps every URL and every permission key of the previous menu', () => {
    const items = [...STAFF_NAV_GROUPS.flatMap((group) => group.items), ...STAFF_FOOTER_NAV];
    expect(Object.fromEntries(items.map((item) => [item.page, item.to]))).toEqual({
      dashboard: '/staff',
      support: '/staff/dukungan',
      moderation: '/staff/moderasi',
      research: '/staff/riset',
      serviceStatus: '/staff/status-layanan',
      serviceControls: '/staff/kontrol-simulasi',
      access: '/staff/peran-akses',
      auditLog: '/staff/log-audit',
      guide: '/staff/panduan',
      settings: '/staff/pengaturan',
    });
  });

  it('shows the FigCraft groups Utama, Operasional, Akses & informasi, Bantuan and Akun', () => {
    renderApp('/staff', { user: STAFF_ALL });
    const sidebar = within(screen.getByRole('complementary'));
    for (const title of ['Utama', 'Operasional', 'Akses & informasi', 'Bantuan', 'Akun']) expect(sidebar.getByText(title)).toBeInTheDocument();
    expect(sidebarLinks()).toEqual([
      'Ringkasan Operasional', 'Dukungan Nasabah', 'Moderasi Komunitas', 'Penerbitan Riset', 'Status Layanan', 'Kontrol Simulasi', 'Peran dan Akses', 'Log Audit Belum tersedia', 'Panduan Staf', 'Pengaturan',
    ]);
  });

  it('the EN switch of the header changes the whole menu, the page title and the frame to English', async () => {
    renderApp('/staff/dukungan', { user: STAFF_ALL });
    await userEvent.click(within(screen.getByRole('banner')).getByRole('radio', { name: 'EN' }));
    const sidebar = within(screen.getByRole('complementary'));
    for (const title of ['Main', 'Operations', 'Access & information', 'Help', 'Account']) expect(sidebar.getByText(title)).toBeInTheDocument();
    expect(sidebarLinks()).toEqual([
      'Operations Overview', 'Customer Support', 'Community Moderation', 'Research Publishing', 'Service Status', 'Simulation Control', 'Roles and Access', 'Audit Log Not available yet', 'Staff Guide', 'Settings',
    ]);
    expect(within(screen.getByRole('banner')).getByText('Customer Support')).toBeInTheDocument();
    expect(sidebar.getByRole('button', { name: 'Sign out' })).toBeEnabled();
  });

  it('keeps the Audit Log placeholder reachable and says it is not available yet', () => {
    renderApp('/staff', { user: STAFF_ALL });
    const link = screen.getByRole('link', { name: 'Log Audit Belum tersedia' });
    expect(link).toHaveAttribute('href', '/staff/log-audit');
    expect(link).not.toHaveAttribute('aria-disabled');
  });

  it('ADMIN does not get Moderasi Komunitas or Penerbitan Riset: ADMIN is not a superuser', () => {
    renderApp('/staff', { user: STAFF_USERS.admin_bayu });
    const links = sidebarLinks();
    expect(links).toContain('Dukungan Nasabah');
    expect(links).toContain('Kontrol Simulasi');
    expect(links).not.toContain('Moderasi Komunitas');
    expect(links).not.toContain('Penerbitan Riset');
  });

  it('a staff member with no operational grant sees only the shared pages, and no empty "Operasional" group', () => {
    renderApp('/staff', { user: STAFF_USERS.staf_lain });
    expect(sidebarLinks()).toEqual(['Ringkasan Operasional', 'Peran dan Akses', 'Log Audit Belum tersedia', 'Panduan Staf', 'Pengaturan']);
    expect(within(screen.getByRole('complementary')).queryByText('Operasional')).not.toBeInTheDocument();
  });

  it.each([
    ['moderator_dina', ['Moderasi Komunitas'], ['Dukungan Nasabah', 'Penerbitan Riset', 'Status Layanan', 'Kontrol Simulasi']],
    ['penerbit_hadi', ['Penerbitan Riset'], ['Dukungan Nasabah', 'Moderasi Komunitas', 'Kontrol Simulasi']],
    ['ops_ai_maya', ['Kontrol Simulasi'], ['Status Layanan', 'Dukungan Nasabah']],
  ])('%s: the menu follows the grants', (username, shown, hidden) => {
    renderApp('/staff', { user: STAFF_USERS[username] });
    const links = sidebarLinks();
    for (const label of shown) expect(links).toContain(label);
    for (const label of hidden) expect(links).not.toContain(label);
  });

  it('marks the current page, also on a nested page, and only that one', () => {
    renderApp('/staff/riset/baru', { user: STAFF_ALL });
    const current = within(screen.getByRole('complementary')).getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page');
    expect(current.map((link) => link.textContent)).toEqual(['Penerbitan Riset']);
  });
});

describe('Staff layout (UX-1B.1)', () => {
  it('titles the header with the current page, and the page keeps the only h1', () => {
    expect(staffPageTitle('/staff')).toBe('Ringkasan Operasional');
    expect(staffPageTitle('/staff/')).toBe('Ringkasan Operasional');
    expect(staffPageTitle('/staff/dukungan/12')).toBe('Dukungan Nasabah');
    expect(staffPageTitle('/staff/panduan')).toBe('Panduan Staf');
    expect(staffPageTitle('/staff/tidak-ada')).toBe('Konsol Staf');
    renderApp('/staff/dukungan', { user: STAFF_ALL });
    const header = within(screen.getByRole('banner'));
    expect(header.getByText('Dukungan Nasabah')).toBeInTheDocument();
    expect(header.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('keeps the simulation chip and a non-interactive avatar: no profile dropdown, no notification bell', () => {
    renderApp('/staff', { user: STAFF_ALL });
    const header = within(screen.getByRole('banner'));
    expect(header.getByRole('note')).toHaveTextContent('Simulasi — uang virtual');
    expect(header.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Sembunyikan navigasi']);
    expect(header.queryAllByRole('link')).toHaveLength(0);
    expect(header.queryByText(/notifikasi/i)).not.toBeInTheDocument();
  });

  it('has the navigation landmarks, the skip link, and a working Keluar button', () => {
    renderApp('/staff', { user: STAFF_ALL });
    expect(screen.getByRole('navigation', { name: 'Navigasi staf' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Bantuan dan akun' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Lewati ke konten' })).toHaveAttribute('href', '#konten-utama');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'konten-utama');
    expect(screen.getByRole('button', { name: 'Keluar' })).toBeEnabled();
  });

  it('the Menu button opens and closes the panel, and Escape closes it and returns focus to the button', async () => {
    const user = userEvent.setup();
    renderApp('/staff', { user: STAFF_ALL });
    const button = screen.getByRole('button', { name: 'Menu' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await user.click(button);
    await user.tab();
    expect(screen.getByRole('link', { name: 'Ringkasan Operasional' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
  });

  it('the open menu lies over the page: another page, or focus that leaves the sidebar, closes it', async () => {
    const user = userEvent.setup();
    renderApp('/staff/dukungan', { user: STAFF_ALL });
    const button = screen.getByRole('button', { name: 'Menu' });
    expect(document.getElementById(button.getAttribute('aria-controls'))).toHaveClass('absolute', 'lg:static');
    await user.click(button);
    await user.click(screen.getByRole('link', { name: 'BIONS, ke Ringkasan staf' })); // a link that is not of the menu
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await user.click(button);
    screen.getByRole('button', { name: 'Keluar' }).focus();
    expect(button).toHaveAttribute('aria-expanded', 'true');
    await user.tab();
    expect(screen.getByRole('complementary')).not.toContainElement(document.activeElement);
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('the button in the header hides the sidebar from 1024px and shows it again; below that width nothing changes', async () => {
    const user = userEvent.setup();
    renderApp('/staff', { user: STAFF_ALL });
    const sidebar = screen.getByRole('complementary');
    expect(sidebar).not.toHaveClass('lg:invisible');
    const hide = screen.getByRole('button', { name: 'Sembunyikan navigasi' });
    expect(hide).toHaveAttribute('aria-controls', sidebar.id);
    expect(hide).toHaveClass('max-lg:hidden');
    expect(hide).toHaveAttribute('data-tip', 'Sembunyikan navigasi'); // the tooltip says what the button does now
    expect(hide).not.toHaveAttribute('title');
    await user.click(hide);
    expect(sidebar).toHaveClass('lg:invisible');
    expect(sidebar.parentElement).toHaveClass('lg:grid-cols-[0px_minmax(0,1fr)]');
    await user.click(screen.getByRole('button', { name: 'Tampilkan navigasi' }));
    expect(sidebar).not.toHaveClass('lg:invisible');
    expect(sidebar.parentElement).toHaveClass('lg:grid-cols-[272px_minmax(0,1fr)]');
  });

  it('every link and button of the sidebar uses the light focus ring, also the footer ones', () => {
    renderApp('/staff', { user: STAFF_ALL });
    for (const control of within(screen.getByRole('complementary')).getAllByRole('link').concat(within(screen.getByRole('complementary')).getAllByRole('button'))) {
      expect(control).toHaveClass('focus-ring-light');
    }
  });

  it('keeps the sidebar from 1024px (lg) and the Menu button below it; long labels may wrap', () => {
    const source = readFileSync('src/app/layouts/StaffLayout.jsx', 'utf8');
    expect(source).toContain('lg:grid-cols-[272px_minmax(0,1fr)]');
    renderApp('/staff', { user: STAFF_ALL });
    expect(screen.getByRole('button', { name: 'Menu' })).toHaveClass('lg:hidden');
    expect(screen.getByRole('main')).toHaveClass('min-w-0');
    expect(screen.getByRole('link', { name: 'Dukungan Nasabah' }).className).toMatch(/min-h-11/);
    expect(screen.getByRole('link', { name: 'Dukungan Nasabah' }).querySelector('span.min-w-0').className).toMatch(/break-words/);
  });
});
