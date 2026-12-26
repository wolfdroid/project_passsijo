// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OrdersPage } from './OrdersPage.jsx';
import { ORDERS_PREVIEW } from '../../test/ordersFixtures.js';

afterEach(() => vi.restoreAllMocks());
const listOf = (rows = ORDERS_PREVIEW.rows, { page = 1, pageCount = 1, total = rows.length, ...rest } = {}) => ({
  status: 'ready', stale: false, error: null, retry: vi.fn(),
  data: { rows, page, pageCount, total, from: rows.length ? (page - 1) * 10 + 1 : 0, to: (page - 1) * 10 + rows.length, runNumber: 2 },
  ...rest,
});
// `data` keeps the 11a shape for the tests of the table itself: { account, runLabel, rows }
const show = (data = ORDERS_PREVIEW, over = {}) => render(
  <OrdersPage hero={data.account} list={listOf(data.rows)} page={1} status={null} onPageChange={vi.fn()} onStatusChange={vi.fn()} {...over} />,
);
const list = () => screen.getByRole('region', { name: 'Daftar order' });
const table = () => within(list()).getByRole('table', { name: /Daftar order dengan waktu/ });
const order = (over = {}) => ({ id: 5, placedAt: '2026-12-10T07:06:00Z', side: 'BUY', symbol: 'BNSA', name: 'A', quantity: 500, lotSize: 100, limitPrice: '5500.00', filledQuantity: 0, status: 'WORKING', note: null, ...over });

describe('the order list follows the FigCraft frame (prototype "Daftar order")', () => {
  it('has one h1 "Order", the sentence, the account box (information only), and the list card', () => {
    show();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Order' })).toBeInTheDocument();
    expect(screen.getByText('Semua order di run aktif, terbaru di atas.')).toBeInTheDocument();
    const box = screen.getByRole('group', { name: 'Akun yang ditampilkan' });
    expect(within(box).getByText('Akun simulasi utama')).toBeInTheDocument();
    expect(within(box).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Daftar order' })).toBeInTheDocument();
  });

  it('without a known account there is no account box', () => {
    show({ ...ORDERS_PREVIEW, account: null });
    expect(screen.queryByRole('group', { name: 'Akun yang ditampilkan' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Order' })).toBeInTheDocument();
  });

  it('is a real table with a caption, the eight columns of the prototype, and one row per order', () => {
    show();
    expect(within(table()).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Waktu', 'Order', 'Saham', 'Jumlah', 'Harga limit', 'Terisi', 'Status', 'Aksi']);
    expect(within(table()).getAllByRole('row')).toHaveLength(5);
    expect(table().querySelector('thead')).not.toBeNull();
    expect(table().querySelector('tbody')).not.toBeNull();
  });

  it('shows each order\'s time over two lines, its number, its side and instrument in words, quantity, limit price, filled, and status', () => {
    show();
    const row = within(table()).getByRole('row', { name: /1042/ });
    expect(within(row).getByText('10 Des 2026')).toBeInTheDocument();
    expect(within(row).getByText('14.06 WIB')).toBeInTheDocument();
    expect(within(row).getByRole('rowheader')).toHaveTextContent('1042');
    expect(within(row).getByText('Beli BNSA')).toBeInTheDocument();
    expect(within(row).getByText('5 lot')).toBeInTheDocument();
    expect(within(row).getByText('5.500,00')).toBeInTheDocument();
    expect(within(row).getByText('2 dari 5 lot')).toBeInTheDocument();
    expect(within(row).getByText('Terisi sebagian')).toBeInTheDocument();
  });

  it('a number below 1000 keeps its leading zero ("0987"); a note under the instrument (reason) is shown when there is one', () => {
    show();
    expect(within(within(table()).getByRole('row', { name: /0987/ })).getByRole('rowheader')).toHaveTextContent('0987');
    const rejected = within(table()).getByRole('row', { name: /1031/ });
    expect(within(rejected).getByText('Jual TLNK')).toBeInTheDocument();
    expect(within(rejected).getByText('Tidak ada TLNK yang bisa dijual')).toBeInTheDocument();
    expect(within(rejected).getByText('Ditolak')).toBeInTheDocument();
    expect(within(within(table()).getByRole('row', { name: /1019/ })).getByText('Kedaluwarsa')).toBeInTheDocument();
    expect(within(within(table()).getByRole('row', { name: /0987/ })).getByText('Terisi')).toBeInTheDocument();
  });

  it('the side is a WORD ("Beli", "Jual") as well as a colour, and a status is a word in a badge', () => {
    show();
    const text = list().textContent;
    expect(text).toMatch(/Beli BNSA/);
    expect(text).toMatch(/Jual TLNK/);
    for (const word of ['Terisi sebagian', 'Ditolak', 'Kedaluwarsa', 'Terisi']) expect(within(list()).getAllByText(word).length).toBeGreaterThan(0);
  });

  it('every row opens its detail through a real link with its own name; nothing else in the row navigates', () => {
    show();
    const links = within(table()).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/app/orders/1042', '/app/orders/1031', '/app/orders/1019', '/app/orders/987']);
    expect(links.map((link) => link.textContent)).toEqual(['Lihat detail order 1042', 'Lihat detail order 1031', 'Lihat detail order 1019', 'Lihat detail order 0987']);
    for (const link of links) expect(link.className).toMatch(/min-h-11/);
    for (const row of within(table()).getAllByRole('row').slice(1)) expect(row.getAttribute('onclick')).toBeNull();
  });

  it('the views: "Semua" is the current one; "Terbuka" and "Selesai" (groups of statuses, not in the contract) are disabled with their reason, and claim no count', () => {
    show();
    const views = within(list()).getByRole('group', { name: 'Tampilan daftar' });
    expect(within(views).getByText('Semua')).toHaveAttribute('aria-current', 'true');
    for (const name of ['Terbuka', 'Selesai']) {
      const button = within(views).getByRole('button', { name });
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute('title', 'Penyaringan kelompok status belum tersedia');
    }
    expect(views.textContent).not.toMatch(/\d/);
  });

  it('claims nothing it does not do: no "diperbarui otomatis", no filter field, no search, no form, no input', () => {
    const { container } = show();
    expect(container.textContent).not.toMatch(/diperbarui otomatis|real-?time|langsung/i);
    expect(container.querySelectorAll('input, form, textarea')).toHaveLength(0); // the status select is the one control of the filter
  });

  it('the footer says what is shown, of how many, in which run and which page', () => {
    show();
    expect(within(list()).getByText('Menampilkan 1–4 dari 4 order di run 2, halaman 1 dari 1')).toBeInTheDocument();
  });

  it('the table scrolls inside a keyboard-reachable region with a name and does not widen the page', () => {
    show();
    const region = within(list()).getByRole('region', { name: 'Tabel daftar order, dapat digeser ke samping' });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(region.className).toMatch(/overflow-x-auto/);
    expect(region.className).toMatch(/\brelative\b/);
  });

  it('keyboard: Tab reaches the current view, the status filter, then the scroll region, then each "Lihat detail" in order, and never a disabled control', async () => {
    show();
    const user = userEvent.setup();
    await user.tab();
    expect(within(list()).getByRole('button', { name: 'Semua' })).toHaveFocus();
    await user.tab();
    expect(within(list()).getByRole('combobox', { name: 'Status' })).toHaveFocus(); // the filters come first, before the table
    await user.tab();
    expect(within(list()).getByRole('region', { name: /Tabel daftar order/ })).toHaveFocus();
    for (const link of within(table()).getAllByRole('link')) {
      await user.tab();
      expect(link).toHaveFocus();
    }
  });

  it('an unknown status is "Status belum dikenal" (neutral), never a success or a failure, and does not break the row', () => {
    show({ ...ORDERS_PREVIEW, rows: [order({ status: 'SETTLED_X' }), order({ id: 6, status: 'UNKNOWN' })] });
    const rows = within(table()).getAllByRole('row').slice(1);
    expect(within(rows[0]).getByText('Status belum dikenal')).toBeInTheDocument();
    expect(within(rows[0]).queryByText(/Terisi|Ditolak|Dibatalkan/)).toBeInTheDocument === undefined;
    expect(rows[0].textContent).not.toMatch(/Terisi\b(?! 0)|Ditolak|Dibatalkan|Kedaluwarsa/);
    expect(within(rows[1]).getByText('Hasil belum pasti')).toBeInTheDocument();
  });

  it('a quantity that is not a whole number of lots is in shares, never a rounded lot; an unknown lot size is shares', () => {
    show({ ...ORDERS_PREVIEW, rows: [order({ quantity: 150, filledQuantity: 50 }), order({ id: 6, lotSize: null })] });
    const rows = within(table()).getAllByRole('row').slice(1);
    expect(within(rows[0]).getByText('150 lembar')).toBeInTheDocument();
    expect(within(rows[0]).getByText('50 dari 150 lembar')).toBeInTheDocument();
    expect(within(rows[1]).getByText('500 lembar')).toBeInTheDocument();
  });

  it('a time the order does not have is "Belum tersedia", never a made-up time', () => {
    show({ ...ORDERS_PREVIEW, rows: [order({ placedAt: null })] });
    expect(within(table()).getByText('Belum tersedia')).toBeInTheDocument();
  });

  it('a very large limit price keeps its grouping; a long instrument note and a long number do not break the row', () => {
    show({ ...ORDERS_PREVIEW, rows: [order({ id: 123456789, limitPrice: '123456789012.00', note: 'Catatan yang sangat panjang sekali untuk menguji baris tabel order agar tidak merusak tata letak halaman' })] });
    expect(screen.getByText('123.456.789.012,00')).toBeInTheDocument();
    expect(screen.getByText(/Catatan yang sangat panjang/)).toBeInTheDocument();
    expect(within(table()).getByRole('rowheader')).toHaveTextContent('123456789');
  });

  it('pictures are decorative; the page fetches nothing, stores nothing, and shows no token', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { container } = show();
    for (const image of container.querySelectorAll('img')) expect(image.getAttribute('alt')).toBe('');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(container.textContent).not.toMatch(/token|bearer|cookie|password|sandi/i);
  });
});
