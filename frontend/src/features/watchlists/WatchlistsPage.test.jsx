// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { WatchlistsPage } from './WatchlistsPage.jsx';

const item = (over = {}) => ({ id: 1, symbol: 'TST-1', name: 'Saham uji 1', last: '100.00', observedAt: '2026-12-10T07:05:00Z', stale: false, suspended: null, ...over });
const card = (over = {}) => ({ watchlistId: 1, name: 'Pantauan Utama', items: [item(), item({ id: 2, symbol: 'TST-2', name: 'Saham uji 2', last: null, stale: true })], ...over });
const handlers = () => ({ onDismissNotice: vi.fn(), onRecheck: vi.fn(), onCreateDefault: vi.fn(), onAdd: vi.fn(), onRemove: vi.fn(), onOpenPicker: vi.fn(), onClosePicker: vi.fn(), onPickerPage: vi.fn() });
const view = (over = {}) => ({ lists: { status: 'ready', cards: [card()], error: null, errorMessage: null, stale: false, retry: vi.fn(), retrying: false }, picker: null, busy: null, notice: null, ...handlers(), ...over });

describe('WatchlistsPage (presentation: draws what it is given)', () => {
  it('draws the list as a table with the item\'s own price, "Belum tersedia" for a missing price, "Data lama", and no change figure', () => {
    render(<WatchlistsPage view={view()} />);
    expect(screen.getByRole('heading', { name: 'Kelola pantauan', level: 1 })).toBeInTheDocument();
    const region = screen.getByRole('region', { name: 'Pantauan Utama' });
    expect(within(region).getByText('2 saham')).toBeInTheDocument();
    const rows = within(region).getAllByRole('row').slice(1);
    expect(within(rows[0]).getByText('100,00')).toBeInTheDocument();
    expect(within(region).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Saham', 'Harga terakhir', 'Aksi']);
    expect(within(rows[1]).getByText('Belum tersedia', { selector: '.sr-only' })).toBeInTheDocument();
    expect(within(rows[1]).getByText('Data lama')).toBeInTheDocument();
    expect(region.textContent).not.toMatch(/[+%▲▼]/);
    expect(within(rows[0]).getByRole('link', { name: /TST-1/ })).toHaveAttribute('href', '/app/market/1');
  });

  it('every write button has an accessible name that says what and on which list, and calls only its callback', async () => {
    const v = view();
    render(<WatchlistsPage view={v} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Hapus TST-1 dari Pantauan Utama' }));
    expect(v.onRemove).toHaveBeenCalledWith(1, { id: 1, symbol: 'TST-1' });
    await user.click(screen.getByRole('button', { name: 'Tambah saham ke Pantauan Utama' }));
    expect(v.onOpenPicker).toHaveBeenCalledWith(1);
  });

  it('while a write runs every write button waits and the page says so', () => {
    render(<WatchlistsPage view={view({ busy: { kind: 'add', watchlistId: 1, instrumentId: 3 } })} />);
    for (const button of screen.getAllByRole('button', { name: /^Hapus / })) expect(button).toBeDisabled();
    expect(screen.getByText('Menambahkan saham…')).toBeInTheDocument();
  });

  it('empty: a button that makes the list, and no list is made by drawing it', async () => {
    const v = view({ lists: { status: 'empty', cards: [], error: null, errorMessage: null, retry: vi.fn() } });
    render(<WatchlistsPage view={v} />);
    expect(v.onCreateDefault).not.toHaveBeenCalled();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Buat daftar Pantauan Utama' }));
    expect(v.onCreateDefault).toHaveBeenCalledTimes(1);
  });

  it('a list with no stock says so; several lists are several cards', () => {
    render(<WatchlistsPage view={view({ lists: { status: 'ready', cards: [card({ items: [] }), card({ watchlistId: 2, name: 'Bank' })], error: null, stale: false, retry: vi.fn() } })} />);
    expect(screen.getByText('Daftar ini belum berisi saham.')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Bank' })).toBeInTheDocument();
  });

  it('loading and error states; the error has a retry and no raw text', async () => {
    const { rerender } = render(<WatchlistsPage view={view({ lists: { status: 'loading', cards: null } })} />);
    expect(screen.getByText('Memuat pantauan…')).toBeInTheDocument();
    const retry = vi.fn();
    rerender(<WatchlistsPage view={view({ lists: { status: 'error', cards: null, error: { requestId: 'r-9' }, errorMessage: 'Data belum dapat dimuat. Coba lagi sebentar lagi.', retry, retrying: false } })} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Kode referensi: r-9');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(retry).toHaveBeenCalled();
  });

  it('an uncertain notice says "Belum pasti" with a manual "Periksa lagi"; a success notice does not', async () => {
    const v = view({ notice: { tone: 'uncertain', text: 'Belum dapat dipastikan.', recheck: true } });
    const { rerender } = render(<WatchlistsPage view={v} />);
    await userEvent.setup().click(within(screen.getByRole('alert')).getByRole('button', { name: 'Periksa lagi' }));
    expect(v.onRecheck).toHaveBeenCalled();
    rerender(<WatchlistsPage view={view({ notice: { tone: 'success', text: 'Selesai.', recheck: false } })} />);
    expect(screen.getByRole('status')).toHaveTextContent('Berhasil: Selesai.');
    expect(screen.queryByRole('button', { name: 'Periksa lagi' })).toBeNull();
  });

  it('the picker lists instruments with "Tambah" or "Sudah ada", pages them, and has no search box', async () => {
    const v = view({ picker: { watchlistId: 1, status: 'ready', listName: 'Pantauan Utama', page: 1, pageCount: 2, total: 25, rows: [{ id: 5, symbol: 'TST-5', name: 'Lima', note: null, listed: false }, { id: 1, symbol: 'TST-1', name: 'Satu', note: 'Dihentikan', listed: true }], retry: vi.fn() } });
    render(<WatchlistsPage view={v} />);
    const picker = screen.getByRole('region', { name: 'Pilih saham untuk Pantauan Utama' });
    expect(within(picker).queryByRole('searchbox')).toBeNull();
    expect(within(picker).getByText('Sudah ada')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(within(picker).getByRole('button', { name: 'Tambah TST-5 ke Pantauan Utama' }));
    expect(v.onAdd).toHaveBeenCalledWith(1, { id: 5, symbol: 'TST-5' });
    await user.click(within(picker).getByRole('button', { name: 'Berikutnya' }));
    expect(v.onPickerPage).toHaveBeenCalledWith(2);
    expect(within(picker).getByRole('button', { name: 'Sebelumnya' })).toBeDisabled();
    await user.click(within(picker).getByRole('button', { name: 'Selesai' }));
    expect(v.onClosePicker).toHaveBeenCalled();
  });
});
