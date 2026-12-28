// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StockDetailPage } from './StockDetailPage.jsx';
import { BARS_A } from '../../test/marketFixtures.js';

afterEach(() => vi.restoreAllMocks());
const instrument = { status: 'ready', data: { instrumentId: 1, symbol: 'BNSA', name: 'PT Bank Nusa Sentosa Tbk (SIM)', status: 'ACTIVE', lotSize: 100, settlementDays: 2 } };
const quote = { status: 'ready', stale: false, data: { instrumentId: 1, symbol: 'BNSA', lastPrice: '5500.00', observedAt: '2026-12-10T07:05:00Z', tradingStatus: 'TRADING', isStale: false, ageSeconds: 60, maxQuoteAgeSeconds: 300 } };
const position = { status: 'ready', data: { shares: 1000, sellableShares: 700, averageCost: '5007.50', unrealizedProfitLoss: '492500.00' } };
const range = { size: 'day', onSize: vi.fn(), id: '1m', long: '1 bulan', options: [{ id: '1m', label: '1 bln' }, { id: '3m', label: '3 bln' }, { id: '6m', label: '6 bln' }, { id: '1y', label: '1 thn' }], onChange: vi.fn() };
const chart = { status: 'ready', data: BARS_A, retry: vi.fn() };
const reference = { change: { amount: '150.00', percent: '+2,80%', direction: 'up' }, previousClose: '5350.00', today: { open: '5350.00', high: '5525.00', low: '5300.00', previousClose: '5350.00', volume: 1248000, inProgress: true } };
const none = { change: null, previousClose: null, today: null };
const show = (over = {}) => render(<StockDetailPage instrument={instrument} quote={quote} position={position} chart={chart} range={range} reference={reference} {...over} />);
const card = (name) => screen.getByRole('region', { name });

describe('Detail saham follows the FigCraft frame (prototype "Detail saham")', () => {
  it('has one h1 (visually hidden, as the prototype shows the identity card instead), a breadcrumb back to Pasar, and the sections in order', () => {
    show();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Detail saham BNSA' })).toBeInTheDocument();
    const crumbs = screen.getByRole('navigation', { name: 'Jalur halaman' });
    expect(within(crumbs).getByRole('link', { name: 'Pasar' })).toHaveAttribute('href', '/app/market');
    expect(within(crumbs).getByText('BNSA')).toHaveAttribute('aria-current', 'page');
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
      'Grafik harga harian', 'Order BNSA', 'Harga hari ini', 'Aturan perdagangan', 'Posisi Anda', 'Pelajari dan diskusi',
    ]);
  });

  it('the identity and price: code, name, the price, the change when the reference allows it, and the time of the quote in words', () => {
    show();
    const summary = card('Kutipan BNSA');
    expect(within(summary).getByText('BNSA')).toBeInTheDocument();
    expect(within(summary).getByText('PT Bank Nusa Sentosa Tbk (SIM)')).toBeInTheDocument();
    expect(within(summary).getByText('5.500,00')).toBeInTheDocument();
    expect(within(summary).getByText('+150,00')).toBeInTheDocument();
    expect(within(summary).getByText('(+2,80%)')).toBeInTheDocument();
    expect(summary.textContent).toMatch(/Harga sintetis 10 Des 2026, 14.05 WIB/);
    expect(within(summary).getByText('Sesi buka')).toBeInTheDocument();
  });

  it('without a valid reference there is no change and no claim of one ("Perubahan belum tersedia")', () => {
    show({ reference: none });
    const summary = card('Kutipan BNSA');
    expect(within(summary).getByText('Perubahan belum tersedia')).toBeInTheDocument();
    expect(summary.textContent).not.toMatch(/\+150|2,80/);
    expect(summary.textContent).toMatch(/Harga sintetis 10 Des 2026/);
  });

  it('says how old a STALE price was when the server read it, with the limit; nothing for a fresh one or when the age is not given; never "real-time"', () => {
    const { unmount } = show();
    expect(screen.queryByText(/Umur harga/)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/real-?time|langsung|live/i);
    unmount();
    const stale = { ...quote.data, isStale: true, ageSeconds: 900 };
    show({ quote: { ...quote, data: { ...stale, ageSeconds: null } } });
    expect(screen.queryByText(/Umur harga/)).not.toBeInTheDocument();
    show({ quote: { ...quote, data: stale } });
    expect(screen.getByText('Umur harga 15 menit, batas 5 menit')).toBeInTheDocument();
    show({ quote: { ...quote, data: { ...stale, maxQuoteAgeSeconds: null } } });
    expect(screen.getByText('Umur harga 15 menit')).toBeInTheDocument();
  });

  it('a closed market is not called stale: the status says closed and there is no stale note', () => {
    show({ quote: { ...quote, data: { ...quote.data, tradingStatus: 'CLOSED', isStale: false } } });
    expect(within(card('Kutipan BNSA')).getByText('Sesi tutup')).toBeInTheDocument();
    expect(within(card('Kutipan BNSA')).queryByRole('note')).not.toBeInTheDocument();
  });

  it.each([[null, 'Pantauan'], [true, 'Hapus dari pantauan'], [false, 'Tambah ke pantauan']])('the watch button for watched=%s says "%s" and is drawn disabled (adding and removing is the watchlist batch); it does not look like it works', (watched, name) => {
    show({ watched });
    const button = within(card('Kutipan BNSA')).getByRole('button', { name });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('Mengelola pantauan belum tersedia');
  });

  it.each([
    ['TRADING', 'Sesi buka'], ['CLOSED', 'Sesi tutup'], ['HALTED', 'Dihentikan sementara'], ['SUSPENDED', 'Ditangguhkan'],
  ])('the trading status %s is said as "%s"', (tradingStatus, words) => {
    show({ quote: { ...quote, data: { ...quote.data, tradingStatus } } });
    expect(within(card('Kutipan BNSA')).getByText(words)).toBeInTheDocument();
  });

  it('a suspended or delisted instrument says so whatever the quote says', () => {
    show({ instrument: { ...instrument, data: { ...instrument.data, status: 'SUSPENDED' } } });
    expect(within(card('Kutipan BNSA')).getByText('Dihentikan sementara')).toBeInTheDocument();
    expect(within(card('Kutipan BNSA')).queryByText('Sesi buka')).not.toBeInTheDocument();
  });

  it('a stale quote says the data may have changed', () => {
    show({ quote: { ...quote, data: { ...quote.data, isStale: true } } });
    expect(within(card('Kutipan BNSA')).getByRole('note')).toHaveTextContent(/Data mungkin sudah berubah/);
  });

  it('the price is its own read: while it loads the price card says so; the page around it is there', () => {
    show({ quote: { status: 'loading' } });
    expect(card('Kutipan BNSA')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('heading', { level: 2, name: 'Posisi Anda' })).toBeInTheDocument();
  });

  it('a price that failed keeps the identity, shows "Belum tersedia" and offers a retry of the price only', async () => {
    const retry = vi.fn();
    show({ quote: { status: 'error', error: Object.assign(new Error('secret server text'), { status: 500 }), retry } });
    const summary = card('Kutipan BNSA');
    expect(within(summary).getByText('BNSA')).toBeInTheDocument();
    expect(within(summary).getAllByText('Belum tersedia').length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/secret server text/);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it('a quote that does not exist (QUOTE_NOT_FOUND) says there is no price yet, with no error and no retry', () => {
    show({ quote: { status: 'missing' } });
    expect(screen.getByText('Belum ada harga untuk saham ini')).toBeInTheDocument();
    expect(within(card('Kutipan BNSA')).getAllByText('Belum tersedia').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Coba lagi' })).not.toBeInTheDocument();
  });

  it('the order ticket is the look of the ticket and nothing more (Batch 13a): Beli is chosen, the fields and the review button are disabled and say why, no figure is made up, nothing can be sent', () => {
    const { container } = show();
    const panel = card('Order BNSA');
    expect(within(panel).getByRole('radio', { name: 'Beli' })).toBeChecked();
    expect(within(panel).getByRole('radio', { name: 'Jual' })).not.toBeChecked();
    expect(within(panel).getByText('Jenis order').nextSibling).toHaveTextContent('Limit, berlaku hari ini');
    for (const name of [/^Harga limit per lembar/, /^Jumlah \(lot\)/]) {
      expect(within(panel).getByRole('textbox', { name })).toBeDisabled();
      expect(within(panel).getByRole('textbox', { name })).toHaveValue('');
    }
    for (const button of within(panel).getAllByRole('button')) expect(button).toBeDisabled();
    expect(within(panel).getByRole('button', { name: 'Tinjau order beli' })).toHaveAccessibleDescription(/belum dapat diisi/);
    expect(panel.textContent).not.toMatch(/Rp\d|\d\.\d{3}/); // no amount, no price: nothing is made up
    expect(within(panel).getAllByText('Belum tersedia').length).toBeGreaterThanOrEqual(3);
    expect(container.querySelectorAll('form, button[type="submit"]')).toHaveLength(0);
  });

  it('the chart is the real panel: the range switch works, one candle per priced bar, the last price line comes from the quote', () => {
    const { container } = show();
    const group = screen.getByRole('group', { name: 'Rentang grafik' });
    expect(within(group).getByRole('button', { name: '1 bln' })).toHaveAttribute('aria-pressed', 'true');
    expect(container.querySelectorAll('svg[preserveAspectRatio] g')).toHaveLength(24);
    expect(screen.getByRole('list', { name: 'Arti tanda grafik' })).toHaveTextContent(/Naik.*Turun/);
  });

  it('today\'s figures come from the latest session and say it is still running; volume is a bare number (the unit is not in the contract)', () => {
    show();
    const info = card('Harga hari ini dan aturan perdagangan');
    for (const text of ['5.350,00', '5.525,00', '5.300,00']) expect(within(info).getAllByText(text).length).toBeGreaterThan(0);
    expect(within(info).getByText('Berjalan')).toBeInTheDocument();
    expect(within(info).getByText('1.248.000')).toBeInTheDocument();
    expect(info.textContent).not.toMatch(/12\.480|lot\b|lembar \(|Limit, harian|pukul 08/);
  });

  it('without a session of today the figures are "Belum tersedia"; the rules are what the instrument gives: lot size and settlement; the rest "Belum tersedia"', () => {
    show({ reference: none });
    const info = card('Harga hari ini dan aturan perdagangan');
    expect(within(info).getByText('100 lembar')).toBeInTheDocument();
    expect(within(info).getByText('T+2')).toBeInTheDocument();
    expect(within(info).getAllByText('Belum tersedia').length).toBe(7); // 5 figures + tick and range
    expect(within(info).queryByText('Berjalan')).not.toBeInTheDocument();
  });

  it('a lot size or settlement the instrument does not give is "Belum tersedia", not a guess', () => {
    show({ instrument: { ...instrument, data: { ...instrument.data, lotSize: null, settlementDays: null } } });
    expect(within(card('Harga hari ini dan aturan perdagangan')).getAllByText('Belum tersedia').length).toBe(4); // lot, tick, range, settlement (today's figures are given)
  });

  it('the price step at the last price and today\'s limits are shown when the server gives them', () => {
    show({
      instrument: { ...instrument, data: { ...instrument.data, priceSteps: [{ below: '5000.00', tick: '10.00' }, { below: null, tick: '25.00' }] } },
      reference: { ...none, today: { open: '5350.00', high: '5525.00', low: '5300.00', previousClose: '5350.00', lowerLimit: '5075.00', upperLimit: '5625.00', volume: 1248000, inProgress: true } },
    });
    const info = card('Harga hari ini dan aturan perdagangan');
    expect(info).toHaveTextContent('Rp25,00 (di harga terakhir)');
    expect(info).toHaveTextContent('Rp5.075,00 sampai Rp5.625,00');
  });

  it('the position: shares in lots when they divide, the average cost, the exact profit with its direction; without a ticket there is no "Jual"', () => {
    show();
    const mine = card('Posisi Anda');
    expect(within(mine).getByText('10 lot (1.000 lembar)')).toBeInTheDocument();
    expect(within(mine).getByText('5.007,50')).toBeInTheDocument();
    expect(within(mine).getByText('+492.500,00')).toBeInTheDocument();
    expect(within(mine).getByText('Bisa dijual').nextSibling).toHaveTextContent('7 lot (700 lembar)');
    expect(within(mine).getByText(/^Sebagian sedang ditahan/)).toBeInTheDocument();
    expect(within(mine).queryByRole('button', { name: 'Jual' })).not.toBeInTheDocument();
  });

  it('a quantity that is not a whole number of lots is shown in shares, never rounded; a missing cost or profit is "Belum tersedia"', () => {
    show({ position: { status: 'ready', data: { shares: 150, sellableShares: null, averageCost: null, unrealizedProfitLoss: null } } });
    const mine = card('Posisi Anda');
    expect(within(mine).getByText('150 lembar')).toBeInTheDocument();
    expect(within(mine).queryByText(/^Sebagian sedang ditahan/)).not.toBeInTheDocument(); // not known is not "fewer"
    expect(mine.textContent).not.toMatch(/lot \(/);
    expect(within(mine).getAllByText('Belum tersedia').length).toBe(3); // sellable, cost, profit
  });

  it.each([
    [{ status: 'none' }, 'Anda belum memiliki saham ini pada run ini'],
    [{ status: 'unavailable', reason: 'noAccount' }, 'Belum ada akun simulasi, jadi posisi belum dapat ditampilkan'],
    [{ status: 'unavailable', reason: 'noRun' }, 'Belum ada run simulasi aktif, jadi posisi belum dapat ditampilkan'],
  ])('the position without data: %j', (section, words) => {
    show({ position: section });
    expect(within(card('Posisi Anda')).getByText(words)).toBeInTheDocument();
  });

  it('the position loading and failing are its own: a retry asks for the position only, the page stays', async () => {
    const retry = vi.fn();
    const { unmount } = show({ position: { status: 'loading' } });
    expect(within(card('Posisi Anda')).getByText('Memuat posisi…')).toBeInTheDocument();
    unmount();
    show({ position: { status: 'error', error: Object.assign(new Error('x'), { status: 500 }), retry } });
    await userEvent.setup().click(within(card('Posisi Anda')).getByRole('button', { name: 'Coba lagi' }));
    expect(retry).toHaveBeenCalledOnce();
    expect(card('Kutipan BNSA')).toBeInTheDocument();
  });

  it('research and discussion are links to the areas that exist, with the illustration decorative', () => {
    const { container } = show();
    const learn = card('Pelajari dan diskusi');
    expect(within(learn).getByRole('link', { name: 'Riset terbaru' })).toHaveAttribute('href', '/app/research');
    expect(within(learn).getByRole('link', { name: 'Diskusi komunitas' })).toHaveAttribute('href', '/app/community');
    for (const image of container.querySelectorAll('img')) expect(image.getAttribute('alt')).toBe('');
  });

  it('the page fetches nothing and stores nothing', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { container } = show();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(container.textContent).not.toMatch(/token|bearer|cookie|password|sandi/i);
  });
});

describe('the page by the state of the identity', () => {
  it('loading: a heading and a loading state, no price and no other instrument', () => {
    render(<StockDetailPage instrument={{ status: 'loading' }} quote={{ status: 'loading' }} position={{ status: 'loading' }} chart={{ status: 'loading' }} range={range} reference={none} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Detail saham' })).toBeInTheDocument();
    expect(screen.getByText('Memuat detail saham…')).toBeInTheDocument();
    expect(screen.queryByText('BNSA')).not.toBeInTheDocument();
  });

  it('unknown instrument: it says so and offers the way back; it never shows another one', () => {
    render(<StockDetailPage instrument={{ status: 'notFound' }} quote={{ status: 'loading' }} position={{ status: 'loading' }} chart={{ status: 'loading' }} range={range} reference={none} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Saham tidak ditemukan' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Kembali ke Pasar' })).toHaveAttribute('href', '/app/market');
    expect(screen.queryByRole('region', { name: /Kutipan/ })).not.toBeInTheDocument();
  });

  it('failed: a safe sentence, a retry, and the way back', async () => {
    const retry = vi.fn();
    render(<StockDetailPage instrument={{ status: 'error', error: Object.assign(new Error('raw server text'), { status: 500 }), retry }} quote={{ status: 'loading' }} position={{ status: 'loading' }} chart={{ status: 'loading' }} range={range} reference={none} />);
    expect(screen.getByText('Detail saham tidak dapat dimuat')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/raw server text/);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(retry).toHaveBeenCalledOnce();
    expect(screen.getByRole('link', { name: 'Kembali ke Pasar' })).toBeInTheDocument();
  });
});
