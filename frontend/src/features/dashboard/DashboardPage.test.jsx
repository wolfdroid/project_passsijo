// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildEquity, buildOrders } from './dashboardModel.js';
import { empty, failed, instruments, loading, performance, ready, sections } from '../../test/dashboardSections.js';
import { DashboardPage } from './DashboardPage.jsx';

afterEach(() => vi.restoreAllMocks());
const show = (over) => render(<DashboardPage sections={sections(over)} />);
const card = (name) => screen.getByRole('region', { name });

describe('the Beranda follows the FigCraft frame (prototype "Beranda · Nav atas")', () => {
  it('has one h1 "Beranda" and the sections in the order of the frame', () => {
    show();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Beranda' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['Total ekuitas', 'Indeks komposit simulasi', 'Order terbaru', 'Posisi saham', 'Langkah berikutnya', 'Riset terbaru', 'Diskusi komunitas']);
    expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual(['Pelajari dulu', 'Latih order', 'Evaluasi hasilnya']);
  });

  it('the account box is information (no button, no chevron) and says which account and run', () => {
    show();
    const box = screen.getByRole('group', { name: 'Akun yang ditampilkan' });
    expect(within(box).getByText('Akun simulasi utama')).toBeInTheDocument();
    expect(within(box).getByText('Run 2, aktif sejak 1 Des 2026')).toBeInTheDocument();
    expect(within(box).queryByRole('button')).not.toBeInTheDocument();
  });

  it('without an account the hero keeps its title and shows no account box (never an invented one)', () => {
    show({ hero: loading() });
    expect(screen.getByRole('heading', { level: 1, name: 'Beranda' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Akun yang ditampilkan' })).not.toBeInTheDocument();
  });

  it('the equity card shows the total, the profit in words with the time, and where the money is', () => {
    show();
    const equity = card('Total ekuitas');
    expect(within(equity).getByText('Rp10.492.500,00')).toBeInTheDocument();
    expect(within(equity).getByText('+Rp492.500,00')).toBeInTheDocument();
    expect(equity).toHaveTextContent('Per 10 Des 2026, 14.06 WIB');
    const figures = () => within(equity).getAllByRole('definition').map((figure) => figure.previousSibling.textContent + ' ' + figure.textContent);
    expect(figures()).toEqual(['Daya beli Rp4.892.500,00', 'Nilai saham Rp5.500.000,00']);
    expect(within(equity).getByText('Dana ditahan')).toHaveTextContent('Rp100.000,00');
  });

  it('nothing held for an order: no row of zero', () => {
    show({ equity: ready(buildEquity({ performance, cash: { buyingPower: '4992500.00', reservedForBuyOrders: '0.00' } })) });
    expect(within(card('Total ekuitas')).queryByText('Dana ditahan')).not.toBeInTheDocument();
  });

  it('an unvalued holding: no total and no profit are shown as numbers; the total is said to be unavailable', () => {
    const incomplete = buildEquity({ performance: { ...performance, marketValue: null, totalEquity: null, netProfitLoss: null, valuationComplete: false }, cash: null });
    show({ equity: ready(incomplete) });
    const equity = card('Total ekuitas');
    expect(within(equity).getAllByText('Belum tersedia').length).toBeGreaterThanOrEqual(2); // the total and the stock value
    expect(within(equity).queryByText('Rp10.492.500,00')).not.toBeInTheDocument();
    expect(within(equity).getByText('Nilai belum lengkap karena ada saham yang belum punya harga')).toBeInTheDocument();
    expect(within(equity).queryByText(/Laba|Rugi/)).not.toBeInTheDocument();
  });

  it('stale prices are said so, with their time', () => {
    const stale = buildEquity({ performance: { ...performance, valuationStale: true }, cash: null });
    show({ equity: ready(stale) });
    expect(within(card('Total ekuitas')).getByText(/Sebagian harga saham sudah lama/)).toBeInTheDocument();
  });

  it('the index card shows the last close, its change and the as-of notice', () => {
    show();
    const index = card('Indeks komposit simulasi');
    expect(within(index).getAllByText('1.248,37')).toHaveLength(2); // the level, and the top of the chart
    expect(within(index).getByText(/\+19,85 \(\+1,62%\)/)).toBeInTheDocument();
    expect(within(index).getByText('Penutupan 2 Mar 2026')).toBeInTheDocument();
    expect(within(index).getByText('Penutupan indeks dari 26 Feb 2026 (1.230,00) sampai 2 Mar 2026 (1.248,37). Tertinggi 1.248,37, terendah 1.228,52.')).toBeInTheDocument();
    expect(within(index).getByText('Data indeks terakhir per 2 Mar 2026. Angka ini bisa berbeda dengan kondisi simulasi hari ini.')).toBeInTheDocument();
  });

  it('the index history: another range cuts the same levels again; one level is not drawn as a line; without a history there is no chart', async () => {
    const closes = [{ date: '2025-06-02', close: '1000.0000' }, { date: '2025-06-03', close: '1300.0000' }, { date: '2026-03-02', close: '1248.3700' }];
    const view = show({ indexHistory: ready(closes) });
    const index = card('Indeks komposit simulasi');
    expect(within(index).getByText('Belum ada riwayat pada rentang ini')).toBeInTheDocument(); // one month back there is only the newest level
    await userEvent.setup().click(within(index).getByRole('radio', { name: '1 thn' }));
    expect(within(index).getByText(/dari 2 Jun 2025 \(1\.000,00\) sampai 2 Mar 2026/)).toBeInTheDocument();
    view.unmount();
    show({ indexHistory: empty() });
    expect(within(card('Indeks komposit simulasi')).queryByRole('radio')).not.toBeInTheDocument();
  });

  it('the market of the day: stocks up, down and unchanged, with value, volume and trades; a day without prices has no summary', () => {
    const view = show();
    const index = card('Indeks komposit simulasi');
    for (const [term, value] of [['Naik', '2'], ['Turun', '1'], ['Tetap', '1'], ['Nilai transaksi', 'Rp9.915.254.000,00'], ['Volume', '2.941.700 lembar'], ['Frekuensi', '1.131 kali']]) {
      expect(within(index).getByText(term).parentElement.querySelector('dd').textContent.replace(/\s/g, ' '), term).toContain(value);
    }
    view.unmount();
    show({ marketSummary: empty() });
    expect(within(card('Indeks komposit simulasi')).queryByText('Naik')).not.toBeInTheDocument();
  });

  it('the index card has no control that can not be used and no row that never has a value', () => {
    show();
    const index = card('Indeks komposit simulasi');
    expect(within(index).queryByRole('button')).not.toBeInTheDocument();
    expect(within(index).queryByText('Belum tersedia')).not.toBeInTheDocument();
  });

  it('without a previous close the change is said to be unavailable, not computed', () => {
    show({ index: ready({ code: 'X', title: 'Indeks', close: 1248.37, sessionDate: '2026-03-02', isStale: false, change: null, percent: null }) });
    const index = card('Indeks');
    expect(within(index).getByText('Perubahan belum tersedia')).toBeInTheDocument();
    expect(within(index).queryByText(/\+/)).not.toBeInTheDocument();
    expect(within(index).queryByText(/Data indeks terakhir per/)).not.toBeInTheDocument(); // not stale: no notice
  });

  it('positions are a real table with captions and headers, with the profit and its direction in words', () => {
    show();
    const table = within(card('Posisi saham')).getByRole('table', { name: 'Saham yang dimiliki pada run aktif' });
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Saham', 'Lot', 'Harga rata-rata', 'Harga terakhir', 'Nilai pasar', 'Laba/rugi']);
    const row = within(table).getByRole('row', { name: /AAA-1/ });
    for (const text of ['1.000 lembar', '10', '5.007,50', '5.500,00', '5.500.000,00', '+492.500,00']) expect(within(row).getByText(text)).toBeInTheDocument();
    expect(within(row).getByText('naik', { exact: false })).toBeInTheDocument();
  });

  it('a position without a price, value or lot size shows them as unavailable, never as zero', () => {
    show({ positions: ready([{ id: '5', ticker: 'AAA-1', shares: 1000, lots: null, averagePrice: '5007.50', lastPrice: null, marketValue: null, unrealizedProfitLoss: null }]) });
    const row = within(card('Posisi saham')).getByRole('row', { name: /AAA-1/ });
    expect(within(row).getAllByText('Belum tersedia')).toHaveLength(4);
    expect(within(row).queryByText(/^0/)).not.toBeInTheDocument();
  });

  it('orders show side, lots, limit, time and a status in words (an unknown status is not a success)', () => {
    show();
    const items = within(card('Order terbaru')).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(within(items[0]).getByText('Beli AAA-1')).toBeInTheDocument();
    expect(within(items[0]).getByText('5 lot, limit 5.500,00')).toBeInTheDocument();
    expect(within(items[0]).getByText('10 Des 2026, 14.06 WIB')).toBeInTheDocument();
    expect(within(items[0]).getByText('Terisi sebagian')).toBeInTheDocument();
    expect(within(items[0]).getByRole('progressbar', { name: 'Terisi 2 dari 5 lot' })).toBeInTheDocument();
    expect(within(items[1]).getByText('Ditolak')).toBeInTheDocument();
    expect(within(items[2]).getByText('Kedaluwarsa')).toBeInTheDocument();
    expect(within(items[2]).getByText('Belum tersedia')).toBeInTheDocument(); // no time on the order
  });

  it('an order without lot rules shows shares; an unknown status is said so', () => {
    show({ orders: ready(buildOrders({ orders: [{ orderId: 3, instrumentId: 9, symbol: 'ZZZ', side: 'BUY', quantity: 500, limitPrice: '10.00', status: 'SOMETHING_NEW', placedAt: null }], instruments })) });
    const item = within(card('Order terbaru')).getByRole('listitem');
    expect(within(item).getByText('500 lembar, limit 10,00')).toBeInTheDocument();
    expect(within(item).getByText('Status belum dikenal')).toBeInTheDocument();
  });

  it('research and community rows show their text; the AI assistant is announced, not offered, in a build without it', () => {
    show();
    const research = card('Riset terbaru');
    expect(within(research).getByText('Membaca order limit')).toBeInTheDocument();
    expect(within(research).getByText('Tim Riset BIONS, 8 Des 2026, versi 2')).toBeInTheDocument();
    expect(within(research).getByText('Asisten belajar AI').closest('a')).toBeNull();
    expect(within(research).getByText('Segera hadir')).toBeInTheDocument();
    const community = card('Diskusi komunitas');
    expect(within(community).getByText(/Nadia P\./)).toBeInTheDocument();
    expect(within(community).getByText('8 balasan')).toBeInTheDocument();
  });

  it('post text is shown as text, never as markup', () => {
    const { container } = show({ community: ready([{ id: '9', author: 'X', initials: 'X', when: null, tone: 'teal', replies: 0, text: '<img src=x onerror=alert(1)><b>tebal</b>' }]) });
    expect(within(card('Diskusi komunitas')).getByText('<img src=x onerror=alert(1)><b>tebal</b>')).toBeInTheDocument();
    expect(container.querySelector('main img[src="x"], b')).toBeNull();
  });
});

describe('a card per state (loading, error, empty, stale), each on its own', () => {
  it('loading: the card keeps its title, says it is loading, and shows no figures', () => {
    show({ positions: loading(), equity: loading() });
    const positions = card('Posisi saham');
    expect(within(positions).getByText('Memuat posisi…')).toBeInTheDocument();
    expect(positions).toHaveAttribute('aria-busy', 'true');
    expect(within(positions).queryByRole('table')).not.toBeInTheDocument();
    expect(within(card('Total ekuitas')).queryByText(/Rp/)).not.toBeInTheDocument();
  });

  it('error: one card shows a safe sentence and a retry, the other cards are untouched', async () => {
    const section = failed();
    show({ orders: section });
    const orders = card('Order terbaru');
    expect(within(orders).getByRole('alert')).toHaveTextContent('Data belum dapat dimuat. Coba lagi sebentar lagi.');
    expect(orders.textContent).not.toMatch(/raw server text|SERVICE_UNAVAILABLE|503/);
    await userEvent.setup().click(within(orders).getByRole('button', { name: 'Coba lagi' }));
    expect(section.retry).toHaveBeenCalledTimes(1);
    expect(within(card('Posisi saham')).getByRole('table')).toBeInTheDocument(); // partial failure: the rest goes on
    expect(within(card('Total ekuitas')).getByText('Rp10.492.500,00')).toBeInTheDocument();
    expect(within(card('Riset terbaru')).getByText('Membaca order limit')).toBeInTheDocument();
  });

  it('several cards can fail at once without hiding the ones that worked', () => {
    show({ equity: failed(), index: failed({ status: 429, code: 'TOO_MANY_REQUESTS' }), community: failed({ status: 500, code: 'X', requestId: 'req-123' }) });
    expect(within(card('Indeks komposit simulasi')).getByText(/Terlalu banyak permintaan/)).toBeInTheDocument();
    expect(within(card('Diskusi komunitas')).getByText(/Kode rujukan|req-123/)).toBeInTheDocument();
    expect(within(card('Posisi saham')).getByRole('table')).toBeInTheDocument();
    expect(within(card('Order terbaru')).getAllByRole('listitem')).toHaveLength(3);
  });

  it('empty: each card says so in words and shows no zero row', () => {
    show({ positions: empty(), orders: empty(), research: empty(), community: empty(), equity: empty({ reason: 'noAccount' }) });
    expect(screen.getByText('Belum ada saham di portofolio')).toBeInTheDocument();
    expect(screen.getByText('Belum ada order pada simulasi ini')).toBeInTheDocument();
    expect(screen.getByText('Belum ada riset yang terbit')).toBeInTheDocument();
    expect(screen.getByText('Belum ada diskusi')).toBeInTheDocument();
    expect(screen.getByText('Belum ada akun simulasi')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('stale: data that stays after a failed refresh is kept and marked, with a way to refresh', async () => {
    const stale = ready(sections().orders.data, { stale: true });
    show({ orders: stale });
    const orders = card('Order terbaru');
    expect(within(orders).getByText(/Pembaruan terakhir gagal/)).toBeInTheDocument();
    expect(within(orders).getAllByRole('listitem')).toHaveLength(3);
    await userEvent.setup().click(within(orders).getByRole('button', { name: 'Muat ulang' }));
    expect(stale.retry).toHaveBeenCalledTimes(1);
  });
});

describe('navigation and deferred interactions (hotspots of the prototype)', () => {
  const hrefs = () => Object.fromEntries(screen.getAllByRole('link').map((link) => [link.textContent.trim(), link.getAttribute('href')]));

  it('each link of the frame goes to the route its hotspot names, with numeric ids from the data', () => {
    show();
    const links = hrefs();
    expect(links['Lihat portofolio']).toBe('/app/portfolio');
    expect(links['Semua order']).toBe('/app/orders');
    expect(links['Buka Riset']).toBe('/app/research');
    expect(links['Buka Pasar']).toBe('/app/market');
    expect(links['Buka Portofolio']).toBe('/app/portfolio');
    expect(links['Semua riset']).toBe('/app/research');
    expect(links['Buka komunitas']).toBe('/app/community');
    expect(links['Membaca order limit']).toBe('/app/research/101');
    for (const href of Object.values(links)) expect(href).toMatch(/^\/app\//);
  });

  it('the links stay available while a card loads or fails', () => {
    show({ positions: failed(), orders: loading() });
    expect(screen.getByRole('link', { name: 'Lihat portofolio' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Semua order' })).toBeInTheDocument();
  });

  it('the page itself fetches nothing, stores nothing and shows no token', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { container } = show();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(container.textContent).not.toMatch(/token|bearer|cookie|password|sandi/i);
  });

  it('pictures are decorative: empty alt', () => {
    const { container } = show();
    const images = [...container.querySelectorAll('img')];
    expect(images.length).toBe(4);
    for (const image of images) expect(image.getAttribute('alt')).toBe('');
  });
});

describe('hardening (Batch 9c): states inside a card', () => {
  it('a state inside a card has no panel of its own and no extra h2: the heading outline stays one level per card', () => {
    show({ positions: failed(), orders: empty(), research: loading(), equity: loading() });
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['Total ekuitas', 'Indeks komposit simulasi', 'Order terbaru', 'Posisi saham', 'Langkah berikutnya', 'Riset terbaru', 'Diskusi komunitas']);
    const positions = card('Posisi saham');
    expect(within(positions).getByRole('heading', { level: 3, name: 'Data tidak dapat dimuat' })).toBeInTheDocument();
    expect(within(positions).getByRole('alert').className).not.toMatch(/shadow-card|rounded-card/); // not a card inside a card
    expect(within(card('Order terbaru')).getByRole('heading', { level: 3, name: 'Belum ada order pada simulasi ini' })).toBeInTheDocument();
  });

  it('a loading card has an accessible status and keeps a minimum height so the page does not jump', () => {
    show({ positions: loading(), orders: loading(), community: loading() });
    const positions = card('Posisi saham');
    expect(within(positions).getByRole('status')).toHaveTextContent('Memuat posisi…');
    expect(positions).toHaveAttribute('aria-busy', 'true');
    expect(positions.querySelector('[class*="min-h-"]')).not.toBeNull();
    expect(card('Posisi saham').textContent).not.toMatch(/Rp|\b0\b/);
  });

  it('the account has no run: the account-scoped cards say so instead of loading for ever', () => {
    show({ equity: empty({ reason: 'noRun' }), positions: empty({ reason: 'noRun' }) });
    expect(within(card('Total ekuitas')).getByText('Belum ada run simulasi aktif')).toBeInTheDocument();
    expect(within(card('Posisi saham')).getByText('Belum ada run simulasi aktif')).toBeInTheDocument();
    expect(screen.queryByText('Memuat posisi…')).not.toBeInTheDocument();
  });

  it('the failed "Coba lagi" is a real button reachable by keyboard and asks once per press', async () => {
    const section = failed();
    show({ orders: section });
    const user = userEvent.setup();
    await user.tab();
    let reached = false;
    for (let i = 0; i < 40 && !reached; i += 1) {
      reached = document.activeElement?.textContent === 'Coba lagi';
      if (!reached) await user.tab();
    }
    expect(reached).toBe(true);
    await user.keyboard('{Enter}');
    expect(section.retry).toHaveBeenCalledTimes(1);
  });
});

describe('the total equity fits a 320px card', () => {
  it('the amount steps down below 360px so it does not leave its card (measured in a browser at 320px)', () => {
    show();
    const amount = within(card('Total ekuitas')).getByText('Rp10.492.500,00').parentElement; // MoneyText's outer span carries the size
    expect(amount.className).toMatch(/max-\[359px\]:text-\[22px\]/);
    expect(amount.className).toMatch(/text-display-sm/); // the 9a sizes stay for 360px and up
    expect(amount.className).toMatch(/md:text-display/);
  });
});

describe('the positions table keeps each header and cell on one line', () => {
  it('no header or cell wraps, and no fixed minimum width makes the table scroll on a tablet', () => {
    show();
    const table = within(card('Posisi saham')).getByRole('table');
    expect(table.className).toMatch(/whitespace-nowrap/);
    expect(table.className).not.toMatch(/min-w-/);
  });
});

describe('hardening (Batch 9c): touch targets', () => {
  it('every link and button of the cards is at least 44px high by class (min-h-11)', () => {
    const { container } = show();
    const controls = [...container.querySelectorAll('a, button')];
    expect(controls.length).toBeGreaterThan(8);
    for (const control of controls) {
      const wholeRow = control.className.includes('flex gap-3'); // a post row: its own text is taller than 44px
      expect(wholeRow || /min-h-11|py-/.test(control.className), control.textContent).toBe(true);
    }
  });
});

describe('hardening (Batch 9c): a retry on the wire', () => {
  it('the error stays while the retry runs, and the button is busy and cannot be pressed again', async () => {
    const section = { ...failed(), retrying: true };
    show({ orders: section });
    const button = within(card('Order terbaru')).getByRole('button', { name: /Memuat ulang/ });
    expect(button).toHaveAttribute('aria-busy', 'true');
    await userEvent.setup().click(button);
    expect(section.retry).not.toHaveBeenCalled();
  });
});

describe('hardening (Batch 9c): stale prices, tables and contradictions', () => {
  it('a holding whose price is old says so, with the time the contract gives', () => {
    show({ positions: ready([{ id: '5', ticker: 'AAA-1', shares: 1000, lots: 10, averagePrice: '5007.50', lastPrice: '5500.00', marketValue: '5500000.00', unrealizedProfitLoss: '492500.00', priceStale: true, priceAsOf: '2026-12-10T07:05:00Z' }]) });
    const mark = within(card('Posisi saham')).getByText(/Harga lama/);
    expect(mark.textContent).toBe('Harga lama, per 10 Des 2026, 14.05 WIB');
    expect(mark.querySelector('time')).toHaveAttribute('datetime', '2026-12-10T07:05:00Z');
  });

  it('a price that is not old gets no stale mark', () => {
    show();
    expect(within(card('Posisi saham')).queryByText(/Harga lama/)).not.toBeInTheDocument();
  });

  it('the table sits in a region with a name; it fits at every width, so it is not a stop for the keyboard', () => {
    show();
    const region = within(card('Posisi saham')).getByRole('region', { name: 'Tabel posisi saham' });
    expect(region).not.toHaveAttribute('tabindex');
    expect(region).toHaveClass('lg:overflow-x-auto'); // on a phone and a tablet the rows are stacked
    expect(within(region).getByRole('table')).toBeInTheDocument();
  });

  it('numbers that contradict the contract\'s own identities: the card says so; the figures stay as given', () => {
    const wrong = buildEquity({ performance: { ...performance, totalEquity: '9999999.00' }, cash: null });
    show({ equity: ready(wrong) });
    const equity = card('Total ekuitas');
    expect(within(equity).getByText(/tidak sesuai dengan rumus yang ditetapkan layanan/)).toBeInTheDocument();
    expect(within(equity).getByText('Rp9.999.999,00')).toBeInTheDocument();
  });
});
