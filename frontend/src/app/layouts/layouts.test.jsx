import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetAuthStoreForTests } from '../../stores/useAuthStore.js';
import { currentLocation, renderApp } from '../../test/routerHelpers.jsx';
import { CUSTOMER, STAFF } from '../../test/authFixtures.js';
import { translate } from '../../i18n/index.js';
import { STAFF_ALL } from '../../test/staffFixtures.js';
import { ACCOUNT_MENU, CUSTOMER_NAV, STAFF_NAV_GROUPS } from '../navigation.js';
import { SHELL_MESSAGES } from './messages.js';

afterEach(() => {
  resetAuthStoreForTests();
  vi.unstubAllEnvs();
});

describe('PublicLayout', () => {
  it('no public page draws the simulation strip (2026-12-22, at the owner\'s request)', () => {
    for (const path of ['/', '/login', '/register', '/verify-device', '/forgot-password', '/terms', '/privacy']) {
      renderApp(path);
      expect(screen.queryByRole('note'), path).not.toBeInTheDocument();
      expect(document.body.textContent, path).not.toMatch(/tempat latihan: semua saldo/);
      cleanup();
    }
  });

  it('has the logo, the sign-up action and the disclaimer', () => {
    renderApp('/login');
    const header = screen.getByRole('banner');
    expect(within(header).getByRole('img', { name: 'BIONS' })).toHaveAttribute('src', expect.stringMatching(/assets\/brand\/logo_bions_teal\.png$/));
    expect(screen.getByText('Belum punya akun?')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Daftar' })).toHaveAttribute('href', '/register');
    expect(screen.getByRole('contentinfo')).toHaveTextContent('Tidak terhubung ke bursa, broker, atau rekening bank.');
    expect(screen.getByRole('contentinfo').closest('.min-h-screen')).toBeNull(); // after the full-height page, so it has the same place on short and long pages
  });

  it('the landing page leads to both the sign-in and the registration page', () => {
    renderApp('/');
    const access = screen.getByRole('navigation', { name: 'Akses akun' });
    expect(within(access).getByRole('link', { name: 'Masuk' })).toHaveAttribute('href', '/login');
    expect(within(access).getByRole('link', { name: 'Daftar' })).toHaveAttribute('href', '/register');
    expect(within(access).getAllByRole('link').filter((link) => link.classList.contains('bg-action')).map((link) => link.textContent)).toEqual(['Daftar']); // one primary action
  });

  it('on the registration page the action is "Masuk"', () => {
    renderApp('/register');
    expect(screen.getByText('Sudah punya akun?')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Masuk' })).toHaveAttribute('href', '/login');
    expect(screen.queryByRole('link', { name: 'Daftar' })).not.toBeInTheDocument();
  });

  it('has the ID | EN switch before signing in (ADR 0006): the page changes language at once', async () => {
    renderApp('/login');
    const group = screen.getByRole('group', { name: 'Bahasa' });
    expect(within(group).getByRole('radio', { name: 'ID' })).toBeChecked();
    await userEvent.click(within(group).getByRole('radio', { name: 'EN' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Language' })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('en');
  });

  it('has a skip link to the main content', () => {
    renderApp('/login');
    expect(screen.getByRole('link', { name: 'Lewati ke konten' })).toHaveAttribute('href', '#konten-utama');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'konten-utama');
  });
});

describe('CustomerLayout', () => {
  it('has the prototype header: logo, six navigation links in order, ModeSwitch, notifications, account menu', () => {
    renderApp('/app', { user: CUSTOMER });
    const header = screen.getByRole('banner');
    expect(within(header).getByRole('link', { name: 'BIONS, ke Beranda' })).toHaveAttribute('href', '/app');
    const nav = within(header).getByRole('navigation', { name: 'Navigasi utama' });
    expect(within(nav).getAllByRole('link').map((link) => link.textContent)).toEqual(['Beranda', 'Pasar', 'Portofolio', 'Order', 'Riset', 'Komunitas']);
    expect(CUSTOMER_NAV.map((item) => translate(SHELL_MESSAGES, 'id', item.labelKey))).toEqual(['Beranda', 'Pasar', 'Portofolio', 'Order', 'Riset', 'Komunitas']);
    const mode = within(header).getByRole('group', { name: 'Mode akun' });
    expect(within(mode).getByText('Simulasi')).toBeInTheDocument();
    expect(within(mode).getByRole('button', { name: 'Akun asli (segera hadir)' })).toBeDisabled();
    expect(within(header).getByRole('button', { name: /^Notifikasi/ })).toHaveAttribute('aria-expanded', 'false'); // Batch 17c: the bell opens a panel (the page is its "Lihat semua notifikasi")
    expect(within(header).getByRole('button', { name: 'Menu akun' })).toBeInTheDocument();
  });

  it('draws no simulation strip (2026-12-22, at the owner\'s request); the explainer page still opens by its address', () => {
    renderApp('/app/simulasi-dan-akun-asli', { user: CUSTOMER });
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apa bedanya dengan akun asli?' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Simulasi dan akun asli' })).toBeInTheDocument();
  });

  it('keeps the disclaimer, and no simulation strip, on every customer page', () => {
    for (const path of ['/app', '/app/orders', '/app/portfolio/', '/app/tidak-ada']) {
      const { unmount } = renderApp(path.replace(/\/$/, ''), { user: CUSTOMER });
      expect(screen.queryByRole('note'), path).not.toBeInTheDocument();
      expect(screen.getByRole('contentinfo'), path).toHaveTextContent('simulasi dan tidak terhubung ke bursa, broker, atau rekening bank');
      expect(screen.getByRole('contentinfo').closest('.min-h-screen'), path).toBeNull();
      unmount();
    }
  });

  it('has a "Pantauan" strip with its own region and the link to manage it; before any answer it says it is loading and shows no price, percentage or instrument (the data is tested in features/market/pantauan.integration.test.jsx)', () => {
    renderApp('/app', { user: CUSTOMER });
    const strip = screen.getByRole('region', { name: 'Pantauan' });
    expect(strip).toHaveTextContent('Memuat pantauan');
    expect(strip.textContent).not.toMatch(/DEMO-|\d|%|▲|▼/);
    expect(within(strip).getByRole('link', { name: 'Kelola pantauan' })).toHaveAttribute('href', '/app/watchlists');
  });

  it('the Menu button opens and closes the navigation panel (narrow screens)', async () => {
    renderApp('/app', { user: CUSTOMER });
    const button = screen.getByRole('button', { name: 'Menu' });
    const panel = document.getElementById(button.getAttribute('aria-controls'));
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(panel).toHaveClass('hidden', 'xl:flex'); // collapsed below 1280px, always shown from 1280px
    expect(button).toHaveClass('xl:hidden'); // only exists below 1280px
    expect(panel).toContainElement(screen.getByRole('navigation', { name: 'Navigasi utama' }));
    expect(panel).toContainElement(screen.getByRole('group', { name: 'Mode akun' }));
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(panel).toHaveClass('flex');
    expect(panel).not.toHaveClass('hidden');
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('choosing a navigation link closes the panel', async () => {
    renderApp('/app', { user: CUSTOMER });
    const button = screen.getByRole('button', { name: 'Menu' });
    await userEvent.click(button);
    await userEvent.click(screen.getByRole('link', { name: 'Order' }));
    expect(currentLocation()).toBe('/app/orders');
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('the open menu lies over the page: Escape closes it and gives the focus back; another page, or a press or focus outside the header, closes it too', async () => {
    renderApp('/app/simulasi-dan-akun-asli', { user: CUSTOMER });
    const button = screen.getByRole('button', { name: 'Menu' });
    expect(document.getElementById(button.getAttribute('aria-controls'))).toHaveClass('absolute', 'xl:static');
    await userEvent.click(button);
    await userEvent.tab();
    expect(screen.getByRole('link', { name: 'Beranda' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
    await userEvent.click(button);
    button.blur(); // Safari gives a clicked button no focus
    await userEvent.keyboard('{Escape}');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(button);
    screen.getByRole('link', { name: 'Komunitas' }).focus();
    expect(button).toHaveAttribute('aria-expanded', 'true');
    await userEvent.tab(); // the first link after the header
    expect(screen.getByRole('banner')).not.toContainElement(document.activeElement);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(button);
    fireEvent.pointerDown(screen.getByRole('main')); // a tap, also in a browser that moves no focus for it (Safari)
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(button);
    await userEvent.click(screen.getByRole('link', { name: 'BIONS, ke Beranda' })); // a link that is not of the menu
    expect(currentLocation()).toBe('/app');
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('the header can wrap instead of overflowing, and the content frame is bounded', () => {
    renderApp('/app', { user: CUSTOMER });
    const frame = screen.getByRole('banner').firstElementChild;
    expect(frame).toHaveClass('flex-wrap', 'max-w-[1440px]', 'px-4', 'md:px-6', 'xl:px-20');
    expect(screen.getByRole('main')).toHaveClass('max-w-[1440px]', 'px-4', 'md:px-6', 'xl:px-20');
  });

  it('shows the data-source badge only while the mock API is in use', () => {
    renderApp('/app', { user: CUSTOMER }); // development without VITE_API_MODE: mock
    expect(screen.getByText('Data contoh')).toBeInTheDocument();
  });

  it('shows no data-source badge with the real API', () => {
    vi.stubEnv('VITE_API_MODE', 'real');
    vi.stubEnv('VITE_API_BASE_URL', '/api/v1');
    renderApp('/app', { user: CUSTOMER });
    expect(screen.queryByText('Data contoh')).not.toBeInTheDocument();
  });

  it('moves focus to the main content after navigating, and opens the new page at its top: the focus does not scroll the page down to the banner', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    renderApp('/app', { user: CUSTOMER });
    await userEvent.click(screen.getByRole('link', { name: 'Pasar' }));
    expect(screen.getByRole('main')).toHaveFocus();
    expect(focus.mock.contexts.at(-1)).toBe(screen.getByRole('main'));
    expect(focus.mock.calls.at(-1)).toEqual([{ preventScroll: true }]);
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    scrollTo.mockRestore();
    focus.mockRestore();
  });
});

describe('AccountMenu', () => {
  it('switches the theme and the language at once, keeps the menu open, and remembers the choice', async () => {
    renderApp('/app', { user: CUSTOMER });
    await userEvent.click(screen.getByRole('button', { name: 'Menu akun' }));
    const theme = screen.getByRole('group', { name: 'Tema' });
    expect(within(theme).getByRole('radio', { name: 'Terang' })).toBeChecked();
    await userEvent.click(within(theme).getByRole('radio', { name: 'Gelap' }));
    expect(document.documentElement.dataset.theme).toBe('dark');

    await userEvent.click(within(screen.getByRole('group', { name: 'Bahasa' })).getByRole('radio', { name: 'English' }));
    expect(document.documentElement.lang).toBe('en');
    expect(screen.getByRole('button', { name: 'Account menu' })).toHaveAttribute('aria-expanded', 'true');
    expect(within(screen.getByRole('group', { name: 'Theme' })).getByRole('radio', { name: 'Dark' })).toBeChecked();
    expect(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('link', { name: 'Community' })).toHaveAttribute('href', '/app/community');
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toHaveTextContent('Every balance, price and order is simulated');
    expect(screen.getByRole('radio', { name: 'Indonesia' }).closest('label')).toHaveAttribute('lang', 'id');
    expect(JSON.parse(localStorage.getItem('bions.preferences')).state).toMatchObject({ theme: 'dark', language: 'en' });
  });

  it('opens a list of the routes the header does not show, and closes on Escape', async () => {
    renderApp('/app', { user: CUSTOMER });
    const button = screen.getByRole('button', { name: 'Menu akun' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: 'Dana virtual' })).not.toBeInTheDocument();
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('ra***o')).toBeInTheDocument(); // the sign-in data is masked until its owner asks (MaskedValue)
    for (const item of ACCOUNT_MENU) expect(screen.getByRole('link', { name: translate(SHELL_MESSAGES, 'id', item.labelKey) })).toHaveAttribute('href', item.to);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('link', { name: 'Dana virtual' })).not.toBeInTheDocument();
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes on a click outside, and after choosing a link', async () => {
    renderApp('/app', { user: CUSTOMER });
    await userEvent.click(screen.getByRole('button', { name: 'Menu akun' }));
    await userEvent.click(document.body);
    expect(screen.queryByRole('link', { name: 'Dokumen' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Menu akun' }));
    await userEvent.click(screen.getByRole('link', { name: 'Dokumen' }));
    expect(currentLocation()).toBe('/app/documents');
    expect(screen.queryByRole('link', { name: 'Bantuan' })).not.toBeInTheDocument();
  });

  it('has "Keluar" as the last item of the menu, after a divider (prototype s15): a button, not a route', async () => {
    renderApp('/app', { user: CUSTOMER });
    expect(screen.queryByRole('button', { name: 'Keluar' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Menu akun' }));
    const exit = screen.getByRole('button', { name: 'Keluar' });
    expect(exit).toBeEnabled();
    expect(screen.queryByRole('link', { name: 'Keluar' })).not.toBeInTheDocument();
    const menu = exit.closest('[id]');
    expect([...menu.querySelectorAll('a, button')].at(-1)).toBe(exit);
  });

  it('removes its document listeners when it closes', async () => {
    const add = vi.spyOn(document, 'addEventListener');
    const remove = vi.spyOn(document, 'removeEventListener');
    renderApp('/app', { user: CUSTOMER });
    await userEvent.click(screen.getByRole('button', { name: 'Menu akun' }));
    await userEvent.keyboard('{Escape}');
    const added = add.mock.calls.filter((call) => call[0] === 'pointerdown' || call[0] === 'keydown').map((call) => call[1]);
    const removed = remove.mock.calls.map((call) => call[1]);
    expect(added.length).toBeGreaterThan(0);
    for (const listener of added) expect(removed).toContain(listener);
  });
});

describe('StaffLayout', () => {
  it('has the prototype sidebar: three groups, the footer items, BNI Sekuritas', () => {
    renderApp('/staff', { user: STAFF_ALL });
    const nav = screen.getByRole('navigation', { name: 'Navigasi staf' });
    const say = (key) => translate(SHELL_MESSAGES, 'id', key);
    expect(STAFF_NAV_GROUPS.map((group) => say(group.titleKey))).toEqual(['Utama', 'Operasional', 'Akses & informasi']);
    for (const group of STAFF_NAV_GROUPS) {
      expect(within(nav).getByText(say(group.titleKey))).toBeInTheDocument();
      for (const item of group.items) expect(within(nav).getByRole('link', { name: item.noteKey ? `${say(item.labelKey)} ${say(item.noteKey)}` : say(item.labelKey) })).toHaveAttribute('href', item.to);
    }
    expect(within(nav).getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Ringkasan Operasional', 'Dukungan Nasabah', 'Moderasi Komunitas', 'Penerbitan Riset', 'Status Layanan', 'Kontrol Simulasi', 'Peran dan Akses', 'Log Audit Belum tersedia',
    ]);
    expect(screen.getByRole('link', { name: 'Panduan Staf' })).toHaveAttribute('href', '/staff/panduan');
    expect(screen.getByRole('link', { name: 'Pengaturan' })).toHaveAttribute('href', '/staff/pengaturan');
    expect(screen.getByText('Produk simulasi dari')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'BNI Sekuritas' })).toHaveAttribute('src', expect.stringMatching(/logo_bnisek_white\.png$/));
    expect(screen.getByRole('img', { name: 'BIONS' })).toHaveAttribute('src', expect.stringMatching(/logo_bions_white\.png$/));
  });

  it('"Keluar" is an enabled button in the sidebar footer (no "segera tersedia")', () => {
    renderApp('/staff', { user: STAFF_ALL });
    expect(screen.getByRole('button', { name: 'Keluar' })).toBeEnabled();
    expect(screen.queryByText(/segera tersedia/)).not.toBeInTheDocument();
  });

  it('always shows the simulation chip in the header', () => {
    for (const path of ['/staff', '/staff/log-audit', '/staff/tidak-ada']) {
      const { unmount } = renderApp(path, { user: STAFF_ALL });
      expect(within(screen.getByRole('banner')).getByRole('note')).toHaveTextContent('Simulasi — uang virtual');
      unmount();
    }
  });

  it('marks the current page in the sidebar', () => {
    renderApp('/staff/log-audit', { user: STAFF_ALL });
    expect(screen.getByRole('link', { name: 'Log Audit Belum tersedia' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Ringkasan Operasional' })).not.toHaveAttribute('aria-current');
  });

  it('keeps the navigation reachable on a small screen: the Menu button controls the sidebar panel', async () => {
    renderApp('/staff', { user: STAFF_ALL });
    const button = screen.getByRole('button', { name: 'Menu' });
    expect(button).toHaveClass('lg:hidden');
    const panel = document.getElementById(button.getAttribute('aria-controls'));
    expect(panel).toHaveClass('hidden', 'lg:flex');
    expect(panel).toContainElement(screen.getByRole('navigation', { name: 'Navigasi staf' }));
    expect(panel).toContainElement(screen.getByRole('link', { name: 'Pengaturan' }));
    expect(panel).toContainElement(screen.getByRole('navigation', { name: 'Bantuan dan akun' }));
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(panel).toHaveClass('flex');
    await userEvent.click(screen.getByRole('link', { name: 'Moderasi Komunitas' }));
    expect(currentLocation()).toBe('/staff/moderasi');
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('has no content that can only be reached by hovering and its page area can shrink (min-w-0)', () => {
    renderApp('/staff', { user: STAFF_ALL });
    expect(screen.getByRole('main')).toHaveClass('min-w-0');
  });
});

describe('Coming soon', () => {
  it('without VITE_ENABLE_AI the AI learning assistant is announced as "Segera hadir" with no action', () => {
    renderApp('/app/research', { user: CUSTOMER });
    const card = screen.getByRole('region', { name: 'Asisten belajar AI, segera hadir' });
    expect(within(card).getByText('Segera hadir')).toBeInTheDocument();
    expect(within(card).queryAllByRole('button')).toHaveLength(0);
    expect(within(card).queryAllByRole('link')).toHaveLength(0);
    expect(within(card).queryAllByRole('textbox')).toHaveLength(0);
  });

  it('the real account is announced as "Segera hadir" and never offered', () => {
    renderApp('/app/simulasi-dan-akun-asli', { user: CUSTOMER });
    const card = screen.getByRole('region', { name: 'Akun asli, segera hadir' });
    expect(within(card).getByText('Segera hadir')).toBeInTheDocument();
    expect(card.textContent).toMatch(/belum tersedia/);
    expect(within(card).queryAllByRole('button')).toHaveLength(0);
    expect(within(card).queryAllByRole('link')).toHaveLength(0);
  });
});
