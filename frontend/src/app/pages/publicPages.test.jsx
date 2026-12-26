// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { resetAuthStoreForTests } from '../../stores/useAuthStore.js';
import { usePreferencesStore } from '../../stores/usePreferencesStore.js';
import { CUSTOMER } from '../../test/authFixtures.js';
import { currentLocation, renderApp } from '../../test/routerHelpers.jsx';

afterEach(() => {
  resetAuthStoreForTests();
  usePreferencesStore.getState().setPreferences({ language: 'id' });
});

const main = () => within(screen.getByRole('main'));

describe('the public front page (/)', () => {
  it('says what BIONS is, what a visitor can do and how to start, and offers both ways in', async () => {
    const user = userEvent.setup();
    renderApp('/');
    expect(screen.getByRole('heading', { level: 1, name: 'Belajar investasi saham tanpa mempertaruhkan uang sungguhan.' })).toBeInTheDocument();
    expect(main().getByRole('img', { name: /grafik harga saham/ })).toHaveAttribute('src', expect.stringContaining('beranda-hero.webp'));
    for (const name of ['Yang bisa Anda lakukan', 'Cara mulai']) expect(main().getByRole('heading', { level: 2, name })).toBeInTheDocument();
    expect(main().getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Latih order', 'Pelajari dari riset', 'Evaluasi hasil', 'Buat akun', 'Lengkapi beberapa langkah', 'Mulai berlatih']);
    expect(main().getAllByRole('link', { name: 'Buat akun' })).toHaveLength(1); // the header has its own pair
    await user.click(main().getByRole('link', { name: 'Masuk' }));
    expect(currentLocation()).toBe('/login');
  });

  it('offers somebody signed in the way back into the app instead, and moves nobody by itself', () => {
    renderApp('/', { user: CUSTOMER });
    expect(currentLocation()).toBe('/');
    expect(main().getAllByRole('link', { name: 'Buka BIONS' })[0]).toHaveAttribute('href', '/app');
    expect(main().queryByRole('link', { name: 'Buat akun' })).not.toBeInTheDocument();
  });

  it('is in English when the language is English', () => {
    usePreferencesStore.getState().setPreferences({ language: 'en' });
    renderApp('/');
    expect(screen.getByRole('heading', { level: 1, name: 'Learn stock investing without risking real money.' })).toBeInTheDocument();
    expect(main().getAllByRole('link', { name: 'Create an account' })[0]).toHaveAttribute('href', '/register');
  });
});

describe('"Lupa kata sandi?" (/forgot-password)', () => {
  it('is reached from the sign-in page', async () => {
    const user = userEvent.setup();
    renderApp('/login');
    await user.click(screen.getByRole('link', { name: 'Lupa sandi?' }));
    expect(currentLocation()).toBe('/forgot-password');
    expect(screen.getByRole('heading', { level: 1, name: 'Lupa kata sandi?' })).toBeInTheDocument();
  });

  it('says plainly that there is no reset yet, asks for nothing, and offers the three things that can be done now', async () => {
    const user = userEvent.setup();
    renderApp('/forgot-password');
    expect(screen.getByText(/Mengatur ulang kata sandi lewat situs ini belum tersedia/)).toBeInTheDocument();
    expect(main().queryAllByRole('textbox')).toHaveLength(0);
    expect(main().queryAllByRole('button')).toHaveLength(0);
    expect(within(main().getAllByRole('list').at(-1)).getAllByRole('listitem')).toHaveLength(3);
    expect(main().getByRole('link', { name: 'Buat akun baru' })).toHaveAttribute('href', '/register');
    await user.click(main().getByRole('link', { name: 'Kembali ke halaman masuk' }));
    expect(currentLocation()).toBe('/login');
  });

  it('staff have their own page: an admin helps, no reset and no new account is offered, and there is a way back', async () => {
    const user = userEvent.setup();
    renderApp('/forgot-password');
    await user.click(main().getByRole('link', { name: 'Lihat langkah untuk staf' }));
    expect(currentLocation()).toBe('/forgot-password/staff');
    expect(screen.getByRole('heading', { level: 1, name: 'Lupa kata sandi staf?' })).toBeInTheDocument();
    expect(main().getByText('Hubungi admin BIONS')).toBeInTheDocument();
    expect(main().queryByRole('link', { name: 'Buat akun baru' })).toBeNull();
    expect(main().queryAllByRole('textbox')).toHaveLength(0);
    expect(main().getByRole('link', { name: 'Kembali ke halaman masuk' })).toHaveAttribute('href', '/login');
    await user.click(main().getByRole('link', { name: 'Lihat langkah untuk nasabah' }));
    expect(currentLocation()).toBe('/forgot-password');
  });

  it('moves somebody already signed in on, as /login does', () => {
    renderApp('/forgot-password', { user: CUSTOMER });
    expect(currentLocation()).toBe('/app');
  });

  it('is in English when the language is English', () => {
    usePreferencesStore.getState().setPreferences({ language: 'en' });
    renderApp('/forgot-password');
    expect(screen.getByRole('heading', { level: 1, name: 'Forgot your password?' })).toBeInTheDocument();
    expect(main().getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/login');
  });
});
