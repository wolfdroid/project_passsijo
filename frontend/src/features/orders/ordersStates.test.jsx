// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ORDERS_PREVIEW } from '../../test/ordersFixtures.js';
import { OrderDetailScreen } from './OrderDetailScreen.jsx';
import { OrderFilter } from './OrderFilter.jsx';
import { OrdersPage } from './OrdersPage.jsx';

afterEach(() => vi.restoreAllMocks());

const ready = (rows = ORDERS_PREVIEW.rows, { page = 1, pageCount = 3, total = 25 } = {}) => ({
  status: 'ready', stale: false, error: null, retry: vi.fn(),
  data: { rows, page, pageCount, total, from: rows.length ? (page - 1) * 10 + 1 : 0, to: (page - 1) * 10 + rows.length, runNumber: 2 },
});
const show = (over = {}) => render(<OrdersPage hero={ORDERS_PREVIEW.account} list={ready()} page={1} status={null} onPageChange={vi.fn()} onStatusChange={vi.fn()} {...over} />);
const list = () => screen.getByRole('region', { name: 'Daftar order' });

describe('the order list by the state of its read', () => {
  it('loading: the heading, the views and the filter stay; there is no table, no old number, and the paging waits', () => {
    show({ list: { status: 'loading', data: null, retry: vi.fn() }, page: 2 });
    expect(screen.getByRole('heading', { level: 1, name: 'Order' })).toBeInTheDocument();
    expect(within(list()).getByText('Memuat order…')).toBeInTheDocument();
    expect(within(list()).queryByRole('table')).not.toBeInTheDocument();
    expect(within(list()).getByText('Memuat halaman 2…')).toBeInTheDocument();
    expect(within(list()).getByRole('combobox', { name: 'Status' })).toBeInTheDocument();
    for (const name of ['Sebelumnya', 'Berikutnya']) expect(within(list()).getByRole('button', { name })).toBeDisabled();
  });

  it('error: a safe sentence (never the server text) and one retry', async () => {
    const retry = vi.fn();
    show({ list: { status: 'error', data: null, error: Object.assign(new Error('boom stack trace'), { status: 500 }), retry } });
    expect(within(list()).getByText('Daftar order tidak dapat dimuat')).toBeInTheDocument();
    expect(list().textContent).not.toMatch(/boom|stack/);
    await userEvent.setup().click(within(list()).getByRole('button', { name: 'Coba lagi' }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it.each([
    ['none', 'Belum ada order pada run ini.'],
    ['filtered', 'Tidak ada order dengan status ini.'],
    ['noAccount', 'Belum ada akun simulasi.'],
    ['noRun', 'Belum ada run simulasi aktif.'],
  ])('empty (%s) says "%s", with no table', (reason, words) => {
    show({ list: { status: 'empty', reason, data: null, retry: vi.fn() } });
    expect(within(list()).getByText(words)).toBeInTheDocument();
    expect(within(list()).queryByRole('table')).not.toBeInTheDocument();
  });

  it('empty because of a filter offers to show all orders; empty for another reason does not', async () => {
    const onStatusChange = vi.fn();
    const { unmount } = show({ list: { status: 'empty', reason: 'filtered', data: null, retry: vi.fn() }, status: 'FILLED', onStatusChange });
    await userEvent.setup().click(within(list()).getByRole('button', { name: 'Tampilkan semua order' }));
    expect(onStatusChange).toHaveBeenCalledExactlyOnceWith(null);
    unmount();
    show({ list: { status: 'empty', reason: 'none', data: null, retry: vi.fn() } });
    expect(within(list()).queryByRole('button', { name: 'Tampilkan semua order' })).not.toBeInTheDocument();
  });

  it('a page beyond the last is told apart and offers the first page', async () => {
    const onPageChange = vi.fn();
    show({ list: { status: 'empty', reason: 'range', retry: vi.fn(), data: { rows: [], page: 9, pageCount: 3, total: 25, from: 0, to: 0, runNumber: 2 } }, page: 9, onPageChange });
    expect(within(list()).getByText('Halaman ini tidak berisi order.')).toBeInTheDocument();
    expect(within(list()).getByText('Daftar hanya sampai halaman 3.')).toBeInTheDocument();
    await userEvent.setup().click(within(list()).getByRole('button', { name: 'Ke halaman pertama' }));
    expect(onPageChange).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('paging: "Sebelumnya" is disabled on the first page; "Berikutnya" asks for the next; the last page disables it; the footer says what is shown', async () => {
    const onPageChange = vi.fn();
    const first = show({ onPageChange });
    expect(within(list()).getByText('Menampilkan 1–4 dari 25 order di run 2, halaman 1 dari 3')).toBeInTheDocument();
    expect(within(list()).getByRole('button', { name: 'Sebelumnya' })).toBeDisabled();
    await userEvent.setup().click(within(list()).getByRole('button', { name: 'Berikutnya' }));
    expect(onPageChange).toHaveBeenCalledExactlyOnceWith(2);
    first.unmount();
    show({ list: ready(ORDERS_PREVIEW.rows, { page: 3, pageCount: 3 }), page: 3, onPageChange });
    expect(within(list()).getByRole('button', { name: 'Berikutnya' })).toBeDisabled();
    await userEvent.setup().click(within(list()).getByRole('button', { name: 'Sebelumnya' }));
    expect(onPageChange).toHaveBeenLastCalledWith(2);
  });

  it('a stale list (a refresh failed after data was shown) says so', () => {
    show({ list: { ...ready(), stale: true } });
    expect(within(list()).getByText('Pembaruan terakhir gagal. Daftar di bawah mungkin sudah tidak terbaru.')).toBeInTheDocument();
  });

  it('an address with a filter the screen does not know is said so, once, above the list', () => {
    show({ invalidStatus: true });
    expect(screen.getAllByText('Filter status pada alamat tidak dikenal, jadi diabaikan. Daftar menampilkan semua order.')).toHaveLength(1);
    show({ invalidStatus: false });
  });

  it('the filter and the views agree: with a status "Semua" is a button that clears it; without one it is the current view', async () => {
    const onStatusChange = vi.fn();
    const first = show({ status: 'FILLED', onStatusChange });
    expect(within(list()).getByRole('combobox', { name: 'Status' })).toHaveValue('FILLED');
    await userEvent.setup().click(within(list()).getByRole('button', { name: 'Semua' }));
    expect(onStatusChange).toHaveBeenCalledExactlyOnceWith(null);
    first.unmount();
    show({ status: null });
    expect(within(list()).getByText('Semua')).toHaveAttribute('aria-current', 'true');
  });
});

describe('the status filter', () => {
  it('offers "Semua status" and the nine statuses of the contract, in words (CANCELED is "Dibatalkan"), and nothing else', () => {
    render(<OrderFilter value={null} onChange={vi.fn()} />);
    const options = within(screen.getByRole('combobox', { name: 'Status' })).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([
      'Semua status', 'Dalam antrean', 'Menunggu konfirmasi', 'Menunggu', 'Terisi sebagian', 'Terisi', 'Dibatalkan', 'Ditolak', 'Kedaluwarsa', 'Hasil belum pasti',
    ]);
    expect(options.map((option) => option.getAttribute('value'))).toEqual(['', 'QUEUED', 'PENDING_ACK', 'WORKING', 'PARTIALLY_FILLED', 'FILLED', 'CANCELED', 'REJECTED', 'EXPIRED', 'UNKNOWN']);
  });

  it('reports the chosen status (or null for "Semua status") and is a 44 px control with a name', async () => {
    const onChange = vi.fn();
    render(<OrderFilter value="FILLED" onChange={onChange} />);
    const select = screen.getByRole('combobox', { name: 'Status' });
    expect(select).toHaveValue('FILLED');
    expect(select.className).toMatch(/min-h-11/);
    await userEvent.setup().selectOptions(select, 'REJECTED');
    expect(onChange).toHaveBeenLastCalledWith('REJECTED');
    await userEvent.setup().selectOptions(select, '');
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});

describe('the order detail by the state of its read', () => {
  it('loading: a heading and a loading state, nothing of an order', () => {
    render(<OrderDetailScreen section={{ status: 'loading' }} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Detail order' })).toBeInTheDocument();
    expect(screen.getByText('Memuat detail order…')).toBeInTheDocument();
  });

  it('not found: the heading says so, one sentence for a missing order and for one of another context, and the way back', () => {
    render(<OrderDetailScreen section={{ status: 'notFound' }} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Order tidak ditemukan' })).toBeInTheDocument();
    expect(screen.getByText('Order ini tidak ada pada akun dan run yang ditampilkan.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Kembali ke daftar order' })).toHaveAttribute('href', '/app/orders');
  });

  it('failed: a safe sentence, a retry and the way back', async () => {
    const retry = vi.fn();
    render(<OrderDetailScreen section={{ status: 'error', error: Object.assign(new Error('raw server text'), { status: 500 }), retry }} />);
    expect(screen.getByText('Detail order tidak dapat dimuat')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/raw server text/);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(retry).toHaveBeenCalledOnce();
    expect(screen.getByRole('link', { name: 'Kembali ke daftar order' })).toBeInTheDocument();
  });

  it.each([['noAccount', 'Belum ada akun simulasi, jadi order belum dapat ditampilkan.'], ['noRun', 'Belum ada run simulasi aktif, jadi order belum dapat ditampilkan.']])('unavailable (%s) says so', (reason, words) => {
    render(<OrderDetailScreen section={{ status: 'unavailable', reason }} />);
    expect(screen.getByText(words)).toBeInTheDocument();
  });

  it('ready: the detail, with the parts the contract does not give as "belum tersedia" (summary, funds, fills, history)', () => {
    const order = { id: 7, side: 'BUY', symbol: 'BMDK', status: 'WORKING', quantity: 500, lotSize: 100, limitPrice: '1250.00', filledQuantity: 0, version: 3, orderType: 'LIMIT', timeInForce: 'DAY', submittedAt: '2026-12-10T03:00:00Z', expiresAt: '2026-12-10T09:00:00Z' };
    render(<OrderDetailScreen section={{ status: 'ready', data: { order } }} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Order / 0007');
    expect(screen.getByText('Rincian dana untuk order ini belum tersedia.')).toBeInTheDocument();
    expect(screen.getByText('Isian order ini belum tersedia.')).toBeInTheDocument();
    expect(screen.getByText('Riwayat kejadian order ini belum tersedia.')).toBeInTheDocument();
    for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled();
  });
});
