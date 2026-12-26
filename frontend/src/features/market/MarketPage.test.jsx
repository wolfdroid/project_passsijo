// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IndexSummaryCards } from './IndexSummaryCards.jsx';
import { MarketPage } from './MarketPage.jsx';
import { MARKET_PREVIEW } from '../../test/marketFixtures.js';
import { PriceChange } from './PriceChange.jsx';

afterEach(() => vi.restoreAllMocks());
const quotes = (over = {}) => ({ loading: false, failed: 0, retry: vi.fn(), ...over });
const listOf = (rows = MARKET_PREVIEW.rows, { page = 1, pageCount = 3, total = 25, ...rest } = {}) => ({
  status: 'ready', stale: false, error: null, retry: vi.fn(),
  data: { rows, page, pageCount, total, from: rows.length ? (page - 1) * 10 + 1 : 0, to: (page - 1) * 10 + rows.length, quotes: quotes() },
  ...rest,
});
const indicesOf = (indices = MARKET_PREVIEW.indices) => ({ status: 'ready', data: { indices }, error: null, retry: vi.fn() });
const show = ({ hero = MARKET_PREVIEW.account, indices = indicesOf(), list = listOf(), page = 1, onPageChange = vi.fn() } = {}) => render(<MarketPage hero={hero} indices={indices} list={list} page={page} onPageChange={onPageChange} />);
const card = (name) => screen.getByRole('region', { name });

describe('Pasar follows the FigCraft frame (prototype "Pasar")', () => {
  it('has one h1 "Pasar", the sentence, the account box (information only), and the sections in order', () => {
    show();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Pasar' })).toBeInTheDocument();
    expect(screen.getByText('Instrumen sintetis di pasar simulasi BIONS.')).toBeInTheDocument();
    const box = screen.getByRole('group', { name: 'Akun yang ditampilkan' });
    expect(within(box).getByText('Akun simulasi utama')).toBeInTheDocument();
    expect(within(box).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
      'Indeks komposit simulasi (SIMCOMP)', 'Indeks sektor bank simulasi (SIMBANK)', 'Indeks 30 saham simulasi (SIM30)', 'Daftar saham',
    ]);
  });

  it('the index cards show the level, the exact change with its direction in words, and the stale note with the date', () => {
    show();
    const cards = within(screen.getByRole('region', { name: 'Indeks pasar simulasi' })).getAllByRole('listitem');
    expect(cards).toHaveLength(3);
    expect(within(cards[0]).getByText('1.248,37')).toBeInTheDocument();
    expect(within(cards[0]).getByText(/\+19,85 \(\+1,62%\)/)).toBeInTheDocument();
    expect(within(cards[1]).getByText('842,10')).toBeInTheDocument();
    expect(within(cards[1]).getByText(/\u22122,96 \(\u22120,35%\)/)).toBeInTheDocument();
    expect(within(cards[1]).getByText('turun', { exact: false })).toBeInTheDocument();
    expect(within(cards[2]).getByText(/\+9,65 \(\+0,88%\)/)).toBeInTheDocument();
    for (const item of cards) expect(within(item).getByText('Penutupan 2 Mar 2026, data belum diperbarui')).toBeInTheDocument();
  });

  it('an index without a previous level says the change is not available (nothing is computed)', () => {
    render(<IndexSummaryCards section={indicesOf([{ code: 'X', name: 'Indeks X', close: '100.0000', previousClose: null, sessionDate: null, isStale: false }])} />);
    expect(screen.getByText('Perubahan belum tersedia')).toBeInTheDocument();
    expect(screen.getByText('100,00')).toBeInTheDocument();
    expect(screen.queryByText(/Penutupan/)).not.toBeInTheDocument();
  });

  it('the list card: title, the time of the prices, the two views, and a filter box that is disabled with its reason', () => {
    show();
    const list = card('Daftar saham');
    expect(list.textContent).toMatch(/Harga sintetis terakhir tiap saham/);
    const group = within(list).getByRole('group', { name: 'Tampilan daftar' });
    expect(within(group).getByText('Semua saham')).toHaveAttribute('aria-current', 'true');
    expect(within(group).getByRole('button', { name: 'Pantauan saya' })).toBeDisabled();
    const search = within(list).getByRole('searchbox', { name: 'Cari saham' });
    expect(search).toBeDisabled();
    expect(within(list).getByText('Pencarian saham belum tersedia.')).toBeInTheDocument();
  });

  it('the table is a real table with a caption, the seven columns, and one row per instrument', () => {
    show();
    const table = within(card('Daftar saham')).getByRole('table', { name: /Daftar saham simulasi dengan harga terakhir/ });
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Saham', 'Harga terakhir', 'Perubahan', 'Tertinggi', 'Terendah', 'Volume (lot)', 'Pantau']);
    expect(within(table).getAllByRole('row')).toHaveLength(8);
    const row = within(table).getByRole('row', { name: /BNSA/ });
    for (const text of ['PT Bank Nusa Sentosa Tbk (SIM)', '5.500,00', '5.525,00', '5.300,00', '12.480']) expect(within(row).getByText(text)).toBeInTheDocument();
    expect(within(row).getByText('+2,80%')).toBeInTheDocument();
    expect(within(row).getByText('naik', { exact: false })).toBeInTheDocument();
  });

  it('numbers are the exact change of the last price against the previous close; flat is a dash with a word; down has the real minus sign', () => {
    show();
    const table = within(card('Daftar saham')).getByRole('table');
    expect(within(within(table).getByRole('row', { name: /BMDK/ })).getByText('\u22121,19%')).toBeInTheDocument();
    const flat = within(table).getByRole('row', { name: /TLNK/ });
    expect(within(flat).getByText('0,00%')).toBeInTheDocument();
    expect(within(flat).getByText('tetap', { exact: false })).toBeInTheDocument();
    expect(within(within(table).getByRole('row', { name: /PNGN/ })).getByText('+0,65%')).toBeInTheDocument();
    expect(within(within(table).getByRole('row', { name: /DEMO-F/ })).getByText('+1,33%')).toBeInTheDocument();
  });

  it('a suspended instrument says so in words; a watched star is said in words too', () => {
    show();
    const table = within(card('Daftar saham')).getByRole('table');
    expect(within(within(table).getByRole('row', { name: /DEMO-G/ })).getByText('Dihentikan sementara')).toBeInTheDocument();
    expect(within(within(table).getByRole('row', { name: /BNSA/ })).getByText('Ada di pantauan')).toBeInTheDocument();
    expect(within(within(table).getByRole('row', { name: /DEMO-E/ })).getByText('Tidak ada di pantauan')).toBeInTheDocument();
    expect(within(table).queryAllByRole('button')).toHaveLength(0); // a star is information here, not a control that pretends to work
  });

  it('the table scrolls inside a keyboard-reachable region with a name; it does not widen the page', () => {
    show();
    const region = within(card('Daftar saham')).getByRole('region', { name: 'Tabel daftar saham, dapat digeser ke samping' });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(region.className).toMatch(/overflow-x-auto/);
    expect(within(region).getByRole('table').className).toMatch(/whitespace-nowrap/);
  });

  it('the footer says what is shown and which page; "Sebelumnya" is disabled on the first page, "Berikutnya" asks for the next one', async () => {
    const onPageChange = vi.fn();
    show({ onPageChange });
    const list = card('Daftar saham');
    expect(within(list).getByText('Menampilkan 1–7 dari 25 saham, halaman 1 dari 3')).toBeInTheDocument();
    expect(within(list).getByRole('button', { name: 'Sebelumnya' })).toBeDisabled();
    await userEvent.setup().click(within(list).getByRole('button', { name: 'Berikutnya' }));
    expect(onPageChange).toHaveBeenCalledExactlyOnceWith(2);
  });

  it('on the last page "Berikutnya" is disabled and "Sebelumnya" asks for the page before', async () => {
    const onPageChange = vi.fn();
    show({ list: listOf(MARKET_PREVIEW.rows.slice(0, 5), { page: 3, pageCount: 3, total: 25 }), page: 3, onPageChange });
    const list = card('Daftar saham');
    expect(within(list).getByText('Menampilkan 21–25 dari 25 saham, halaman 3 dari 3')).toBeInTheDocument();
    expect(within(list).getByRole('button', { name: 'Berikutnya' })).toBeDisabled();
    await userEvent.setup().click(within(list).getByRole('button', { name: 'Sebelumnya' }));
    expect(onPageChange).toHaveBeenCalledExactlyOnceWith(2);
  });

  it('every row opens its detail through a real link on its code, and nothing else navigates', () => {
    show();
    const links = within(card('Daftar saham')).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([1, 2, 3, 4, 5, 6, 7].map((id) => `/app/market/${id}`));
    for (const link of links) expect(link).toHaveAccessibleName(/^(BNSA|BMDK|TLNK|PNGN|DEMO-[E-G])/);
  });

  it('keyboard: Tab reaches the scroll region, then each ticker link in order, then the enabled paging button, and never a disabled control', async () => {
    show();
    const user = userEvent.setup();
    const region = within(card('Daftar saham')).getByRole('region', { name: /Tabel daftar saham/ });
    await user.tab();
    expect(region).toHaveFocus();
    const links = within(card('Daftar saham')).getAllByRole('link');
    for (const link of links) {
      await user.tab();
      expect(link).toHaveFocus();
    }
    await user.tab(); // the first page: "Sebelumnya" is disabled and skipped, so "Berikutnya" is next
    expect(within(card('Daftar saham')).getByRole('button', { name: 'Berikutnya' })).toHaveFocus();
    for (const disabled of within(card('Daftar saham')).getAllByRole('button').filter((button) => button.disabled)) expect(disabled).not.toHaveFocus();
  });

  it('pictures are decorative; the page fetches nothing and stores nothing', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { container } = show();
    for (const image of container.querySelectorAll('img')) expect(image.getAttribute('alt')).toBe('');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(container.textContent).not.toMatch(/token|bearer|cookie|password|sandi/i);
  });

  it('a long name does not break the row: it stays in its cell (no clipping classes)', () => {
    const rows = [{ ...MARKET_PREVIEW.rows[0], name: 'Saham sintetis dengan nama perusahaan yang sangat panjang sekali untuk menguji baris tabel' }];
    show({ list: listOf(rows) });
    expect(screen.getByText(/nama perusahaan yang sangat panjang/)).toBeInTheDocument();
  });

  it('a very large price keeps its grouping and does not become scientific notation', () => {
    const rows = [{ ...MARKET_PREVIEW.rows[0], last: '123456789012.00', previous: '123456789000.00', high: '123456789012.00', low: '1.00', volumeLots: 1234567890 }];
    show({ list: listOf(rows) });
    expect(screen.getAllByText('123.456.789.012,00').length).toBeGreaterThan(0);
    expect(screen.getByText('1.234.567.890')).toBeInTheDocument();
  });
});

describe('Pasar says what each read is doing (Batch 10b)', () => {
  it('a row without a price, change, high, low, volume or watch status shows a dash with "Belum tersedia", never a zero', () => {
    const rows = [{ id: 1, symbol: 'AAA-1', name: 'Saham A', last: '5500.00', previous: null, high: null, low: null, volumeLots: null, watched: null }];
    show({ list: listOf(rows) });
    const row = within(card('Daftar saham')).getByRole('row', { name: /AAA-1/ });
    expect(within(row).getByText('5.500,00')).toBeInTheDocument();
    expect(within(row).getAllByText('Belum tersedia').length).toBeGreaterThanOrEqual(4);
    expect(within(row).getByText(/Perubahan belum tersedia/)).toBeInTheDocument();
    expect(row.textContent.replace('5.500,00', '')).not.toMatch(/\b0\b|0,00/);
  });

  it('a price still loading says so for the row; one that failed is a dash; a stale one says "Data lama"', () => {
    const rows = [
      { id: 1, symbol: 'AAA-1', name: 'A', last: null, previous: null, high: null, low: null, volumeLots: null, watched: null },
      { id: 2, symbol: 'BBB-2', name: 'B', last: '900.00', observedAt: '2026-12-10T07:05:00Z', stale: true, previous: null, high: null, low: null, volumeLots: null, watched: null },
    ];
    const loading = listOf(rows);
    loading.data.quotes = quotes({ loading: true });
    const { unmount } = show({ list: loading });
    expect(within(within(card('Daftar saham')).getByRole('row', { name: /AAA-1/ })).getByText('Memuat harga')).toBeInTheDocument();
    expect(within(within(card('Daftar saham')).getByRole('row', { name: /BBB-2/ })).getByText('Data lama')).toBeInTheDocument();
    unmount();
    const failed = listOf(rows);
    failed.data.quotes = quotes({ failed: 1 });
    show({ list: failed });
    expect(within(within(card('Daftar saham')).getByRole('row', { name: /AAA-1/ })).queryByText('Memuat harga')).not.toBeInTheDocument();
    expect(screen.getByText('Harga 1 saham di halaman ini belum dapat dimuat.')).toBeInTheDocument();
  });

  it('prices that failed offer one retry of the prices; the rest of the page stays', async () => {
    const retry = vi.fn();
    const list = listOf();
    list.data.quotes = quotes({ failed: 7, retry });
    show({ list });
    expect(screen.getByText('Harga semua saham di halaman ini belum dapat dimuat.')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(retry).toHaveBeenCalledOnce();
    expect(within(card('Daftar saham')).getAllByRole('row')).toHaveLength(8);
  });

  it('loading: the title and structure stay, no rows and no old numbers; the paging buttons wait', () => {
    show({ list: { status: 'loading', data: null, retry: vi.fn() }, page: 2 });
    const list = card('Daftar saham');
    expect(within(list).getByText('Memuat daftar saham…')).toBeInTheDocument();
    expect(within(list).queryByRole('table')).not.toBeInTheDocument();
    expect(within(list).getByText('Memuat halaman 2…')).toBeInTheDocument();
    for (const name of ['Sebelumnya', 'Berikutnya']) expect(within(list).getByRole('button', { name })).toBeDisabled();
  });

  it('error: a safe sentence and one retry; the server text is never shown', async () => {
    const retry = vi.fn();
    show({ list: { status: 'error', data: null, error: Object.assign(new Error('boom stack trace'), { status: 500 }), retry } });
    const list = card('Daftar saham');
    expect(within(list).getByText('Daftar saham tidak dapat dimuat')).toBeInTheDocument();
    expect(list.textContent).not.toMatch(/boom|stack/);
    await userEvent.setup().click(within(list).getByRole('button', { name: 'Coba lagi' }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it('an empty catalog and a page beyond the last are told apart; the second offers the first page', async () => {
    const { unmount } = show({ list: { status: 'empty', reason: 'catalog', data: null, retry: vi.fn() } });
    expect(screen.getByText('Belum ada saham yang dapat ditampilkan.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ke halaman pertama' })).not.toBeInTheDocument();
    unmount();
    const onPageChange = vi.fn();
    show({ list: { status: 'empty', reason: 'range', data: { ...listOf([]).data, page: 9, pageCount: 3, total: 25 }, retry: vi.fn() }, page: 9, onPageChange });
    expect(screen.getByText('Halaman ini tidak berisi saham.')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Ke halaman pertama' }));
    expect(onPageChange).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('the index cards: loading, failed (own retry), and empty are said in one panel; the list is not affected', async () => {
    const retry = vi.fn();
    const { unmount } = show({ indices: { status: 'loading', data: null } });
    expect(screen.getByText('Memuat indeks…')).toBeInTheDocument();
    unmount();
    const view = show({ indices: { status: 'error', data: null, error: Object.assign(new Error('x'), { status: 503 }), retry } });
    expect(screen.getByText('Indeks tidak dapat dimuat')).toBeInTheDocument();
    await userEvent.setup().click(within(screen.getByRole('region', { name: 'Indeks pasar simulasi' })).getByRole('button', { name: 'Coba lagi' }));
    expect(retry).toHaveBeenCalledOnce();
    expect(within(card('Daftar saham')).getByRole('table')).toBeInTheDocument();
    view.unmount();
    show({ indices: { status: 'empty', data: { indices: [] } } });
    expect(screen.getByText('Belum ada indeks untuk ditampilkan.')).toBeInTheDocument();
  });

  it('without a known account there is no account box; the hero is otherwise the same', () => {
    show({ hero: null });
    expect(screen.queryByRole('group', { name: 'Akun yang ditampilkan' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Pasar' })).toBeInTheDocument();
  });
});

describe('PriceChange', () => {
  it('says nothing is available when it cannot be computed (never zero or a guess)', () => {
    render(<PriceChange last="100.00" previous={null} />);
    expect(screen.getByText(/Perubahan belum tersedia/)).toBeInTheDocument();
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
  });

  it('with the amount: "+150,00 (+2,80%)"', () => {
    render(<PriceChange last="5500.00" previous="5350.00" withAmount />);
    expect(screen.getByText('+150,00 (+2,80%)')).toBeInTheDocument();
  });
});
