// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OrderDetailPage } from './OrderDetailPage.jsx';
import { ORDER_DETAIL_PREVIEW } from '../../test/ordersFixtures.js';

afterEach(() => vi.restoreAllMocks());
const data = ORDER_DETAIL_PREVIEW[1042];
const show = (over = {}) => render(<OrderDetailPage {...data} {...over} />);
const withOrder = (over) => ({ order: { ...data.order, ...over } });
const card = (name) => screen.getByRole('region', { name });

describe('the order detail follows the FigCraft frame (prototype "Detail order 1042")', () => {
  it('has one h1 "Order / 1042" with a link back to the list, and the sections in order', () => {
    show();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const h1 = screen.getByRole('heading', { level: 1 });
    expect(h1).toHaveTextContent('Order / 1042');
    expect(within(h1).getByRole('link', { name: 'Order' })).toHaveAttribute('href', '/app/orders');
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
      'Beli BNSA', 'Ringkasan order', 'Dana untuk order ini', 'Isian (fill)', 'Riwayat kejadian',
    ]);
  });

  it('the identity: side and instrument in words, the status badge, when it was sent and until when it holds', () => {
    show();
    const header = card('Beli BNSA');
    expect(within(header).getByText('Terisi sebagian')).toBeInTheDocument();
    expect(header.textContent).toMatch(/Order 1042, dikirim 10 Des 2026, 14\.06 WIB\./);
    expect(header.textContent).toMatch(/Berlaku sampai 10 Des 2026, 15\.50 WIB\./);
  });

  it('"Batalkan sisa 3 lot" is drawn and DISABLED with its reason; the filled part is said not to be cancelled; nothing is sent', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    show();
    const button = screen.getByRole('button', { name: 'Batalkan sisa 3 lot' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(/Pembatalan order belum tersedia\. 2 lot yang sudah terisi tidak ikut dibatalkan\./);
    await userEvent.setup().click(button);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); // no confirmation that looks as if it could cancel
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toMatch(/berhasil dibatalkan|dibatalkan\.$/);
  });

  it('the summary: filled of ordered as a bar (with a name and values) and in words, and the terms of the order', () => {
    show();
    const summary = card('Ringkasan order');
    expect(within(summary).getByText('Terisi 2 dari 5 lot')).toBeInTheDocument();
    expect(within(summary).getByText('Sisa 3 lot masih aktif di pasar')).toBeInTheDocument();
    const bar = within(summary).getByRole('progressbar', { name: 'Terisi 2 dari 5 lot' });
    expect(bar).toHaveAttribute('aria-valuenow', '200');
    expect(bar).toHaveAttribute('aria-valuemax', '500');
    expect(bar.firstElementChild).toHaveStyle({ width: '40%' });
    for (const [label, value] of [['Jenis order', 'Limit, hari ini'], ['Harga limit', '5.500,00'], ['Jumlah', '5 lot (500 lembar)'], ['Harga rata-rata terisi', '5.500,00'], ['Biaya terpakai', 'Rp1.650,00'], ['Versi order', '4']]) {
      expect(within(summary).getByText(label).nextSibling).toHaveTextContent(value);
    }
  });

  it('the average price and the fees are "Belum tersedia" when they are not given (nothing is calculated from the fills)', () => {
    show({ summary: null });
    const summary = card('Ringkasan order');
    expect(within(summary).getByText('Harga rata-rata terisi').nextSibling).toHaveTextContent('Belum tersedia');
    expect(within(summary).getByText('Biaya terpakai').nextSibling).toHaveTextContent('Belum tersedia');
  });

  it('the funds: held, used (with the real minus sign) and still held; the sentence says it returns on cancel or expiry and does not state a settlement hour', () => {
    show();
    const funds = card('Dana untuk order ini');
    expect(within(funds).getByText('Ditahan saat dikirim').nextSibling).toHaveTextContent('Rp2.754.125,00');
    expect(within(funds).getByText('Terpakai untuk 2 lot terisi').nextSibling).toHaveTextContent('\u2212Rp1.101.650,00');
    expect(within(funds).getByText('Masih ditahan untuk 3 lot').nextSibling).toHaveTextContent('Rp1.652.475,00');
    expect(funds.textContent).toMatch(/kembali ke daya beli jika sisa order dibatalkan atau kedaluwarsa/);
    expect(funds.textContent).not.toMatch(/08\.00|T\+2/); // the contract names no settlement hour
  });

  it('funds that are not given say so, with no amounts', () => {
    show({ funds: null });
    const funds = card('Dana untuk order ini');
    expect(funds).toHaveTextContent('Rincian dana untuk order ini belum tersedia.');
    expect(funds.textContent).not.toMatch(/Rp/);
  });

  it('the fills are a real table (caption, headers, one row per fill) with the quantity in lots, the price, the value and the fee', () => {
    show();
    const fills = card('Isian (fill)');
    const table = within(fills).getByRole('table', { name: /Isian order: waktu, jumlah, harga, nilai, dan biaya/ });
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Waktu', 'Jumlah', 'Harga', 'Nilai', 'Biaya']);
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveTextContent('10 Des 2026, 14.08 WIB');
    for (const text of ['1 lot', '5.500,00', '550.000,00', '825,00']) expect(rows[1]).toHaveTextContent(text);
    expect(rows[2]).toHaveTextContent('10 Des 2026, 14.11 WIB');
    expect(within(fills).getByRole('region', { name: /Tabel isian order, dapat digeser/ })).toHaveAttribute('tabindex', '0');
  });

  it('a fill without a value or a fee says "Belum tersedia" (the contract\'s fill has neither); a quantity that is not whole lots is in shares', () => {
    show({ fills: [{ id: 9, executedAt: '2026-12-10T07:08:00Z', quantity: 150, price: '5500.00', value: null, fee: null }] });
    const row = within(card('Isian (fill)')).getAllByRole('row')[1];
    expect(row).toHaveTextContent('150 lembar');
    expect(within(row).getAllByText('Belum tersedia')).toHaveLength(2);
    expect(row.textContent).not.toMatch(/550\.000|825,00/); // neither the prototype's value nor its fee, and none is calculated
  });

  it('no fills is different from fills not available: one says there are none, the other says they are not available', () => {
    const { unmount } = show({ fills: [] });
    expect(card('Isian (fill)')).toHaveTextContent('Belum ada isian untuk order ini.');
    expect(within(card('Isian (fill)')).queryByRole('table')).not.toBeInTheDocument();
    unmount();
    show({ fills: null });
    expect(card('Isian (fill)')).toHaveTextContent('Isian order ini belum tersedia.');
  });

  it('the history is an ordered list, newest first, each with its time (read out with its date) and its words', () => {
    show();
    const events = card('Riwayat kejadian');
    const list = within(events).getByRole('list', { name: 'Kejadian order, terbaru di atas' });
    const items = within(list).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      '14.1110 Des 2026, 14.11 WIBTerisi 1 lot di 5.500,00',
      '14.0810 Des 2026, 14.08 WIBTerisi 1 lot di 5.500,00',
      '14.0610 Des 2026, 14.06 WIBAktif di pasar',
      '14.0610 Des 2026, 14.06 WIBOrder diterima, dana ditahan',
      '14.0610 Des 2026, 14.06 WIBDikirim',
    ]);
    expect(list.tagName).toBe('OL');
    expect(items[0].querySelector('time')).toHaveAttribute('datetime', '2026-12-10T07:11:00Z');
  });

  it('no events is different from the history not available', () => {
    const { unmount } = show({ events: [] });
    expect(card('Riwayat kejadian')).toHaveTextContent('Belum ada kejadian untuk order ini.');
    unmount();
    show({ events: null });
    expect(card('Riwayat kejadian')).toHaveTextContent('Riwayat kejadian order ini belum tersedia.');
  });
});

describe('the order by its status', () => {
  it('a canceled order that was partly filled: the status is "Dibatalkan" (never renamed), and a sentence from the FILLED QUANTITY says what was canceled and that the filled part stays; no cancel button', () => {
    show({ ...withOrder({ status: 'CANCELED' }), funds: { held: '2754125.00', used: '1101650.00', remaining: '0.00', usedLabel: 'Terpakai untuk 2 lot terisi', remainingLabel: 'Masih ditahan' } });
    expect(within(card('Beli BNSA')).getByText('Dibatalkan')).toBeInTheDocument();
    expect(card('Beli BNSA').textContent).not.toMatch(/Dibatalkan sebagian/);
    expect(screen.getByRole('status')).toHaveTextContent('Sisa 3 lot sudah dibatalkan. 2 lot yang terisi tetap berlaku.');
    expect(screen.queryByRole('button', { name: /Batalkan/ })).not.toBeInTheDocument();
    expect(within(card('Ringkasan order')).getByText('Sisa 3 lot dibatalkan')).toBeInTheDocument();
    expect(within(card('Dana untuk order ini')).getByText('Masih ditahan').nextSibling).toHaveTextContent('Rp0,00');
  });

  it('a canceled order with NO fill says "Dibatalkan" and no sentence about a filled part', () => {
    show(withOrder({ status: 'CANCELED', filledQuantity: 0 }));
    expect(within(card('Beli BNSA')).getByText('Dibatalkan')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByText(/yang terisi tetap berlaku/)).not.toBeInTheDocument();
  });

  it.each([['FILLED', 'Terisi'], ['REJECTED', 'Ditolak'], ['EXPIRED', 'Kedaluwarsa']])('%s: "%s", no cancel button (a finished order has none)', (status, label) => {
    show(withOrder({ status, filledQuantity: status === 'FILLED' ? 500 : 0 }));
    expect(within(card('Beli BNSA')).getByText(label)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Batalkan/ })).not.toBeInTheDocument();
  });

  it.each(['QUEUED', 'PENDING_ACK', 'WORKING'])('%s: the cancel button is there (disabled) for the open part', (status) => {
    show(withOrder({ status, filledQuantity: 0 }));
    expect(screen.getByRole('button', { name: 'Batalkan sisa 5 lot' })).toBeDisabled();
  });

  it('UNKNOWN: "Hasil belum pasti", said in a note: it is not taken for a success or a failure; no cancel button', () => {
    show(withOrder({ status: 'UNKNOWN' }));
    const header = card('Beli BNSA');
    expect(within(header).getByText('Hasil belum pasti')).toBeInTheDocument();
    expect(within(header).getByRole('note')).toHaveTextContent('Order tidak dianggap berhasil atau gagal.');
    expect(screen.queryByRole('button', { name: /Batalkan/ })).not.toBeInTheDocument();
  });

  it('a status that is not known: "Status belum dikenal" and a note, no cancel button, no crash, no claim of what it was', () => {
    show(withOrder({ status: 'SOMETHING_NEW' }));
    const header = card('Beli BNSA');
    expect(within(header).getByText('Status belum dikenal')).toBeInTheDocument();
    expect(within(header).getByRole('note')).toHaveTextContent('Status order ini belum dikenali. Order tidak dianggap berhasil atau gagal.');
    expect(screen.queryByRole('button', { name: /Batalkan/ })).not.toBeInTheDocument();
    expect(card('Ringkasan order').textContent).not.toMatch(/masih aktif di pasar|dibatalkan|kedaluwarsa/);
  });

  it('a SELL order says "Jual"', () => {
    show(withOrder({ side: 'SELL', symbol: 'TLNK' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Jual TLNK' })).toBeInTheDocument();
  });
});

describe('what is not given is not made up', () => {
  it('without a time of sending or an expiry the sentence says so or leaves it out', () => {
    show(withOrder({ submittedAt: null, expiresAt: null }));
    const header = card('Beli BNSA');
    expect(header.textContent).toMatch(/dikirim Belum tersedia\./);
    expect(header.textContent).not.toMatch(/Berlaku sampai/);
  });

  it('a filled quantity above the ordered one (a wrong answer) shows no bar and no remainder', () => {
    show(withOrder({ filledQuantity: 900 }));
    const summary = card('Ringkasan order');
    expect(within(summary).queryByRole('progressbar')).not.toBeInTheDocument();
    expect(summary).toHaveTextContent('Jumlah terisi belum tersedia.');
    expect(screen.queryByRole('button', { name: /Batalkan/ })).not.toBeInTheDocument();
  });

  it('an unknown lot size shows shares, never a rounded lot', () => {
    show(withOrder({ lotSize: null }));
    expect(within(card('Ringkasan order')).getByText('Terisi 200 dari 500 lembar')).toBeInTheDocument();
    expect(card('Ringkasan order')).toHaveTextContent('500 lembar');
  });

  it('a long instrument code and a large amount do not break the cards', () => {
    show({ ...withOrder({ symbol: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ-0123456789', limitPrice: '123456789012.00' }), summary: { averageFillPrice: '123456789012.00', feesPaid: '99999999999.00' } });
    expect(screen.getByRole('heading', { level: 2 , name: /Beli ABCDEFGHIJKLMNOPQRSTUVWXYZ/ })).toBeInTheDocument();
    expect(screen.getAllByText('123.456.789.012,00').length).toBeGreaterThan(0);
  });

  it('a negative or very large amount of funds is shown exactly', () => {
    show({ funds: { held: '99999999999999.00', used: '0.01', remaining: '99999999999998.99' } });
    const funds = card('Dana untuk order ini');
    expect(funds.textContent).toMatch(/Rp99\.999\.999\.999\.999,00/);
    expect(funds.textContent).toMatch(/\u2212Rp0,01/);
  });
});

describe('quiet by construction', () => {
  it('fetches nothing, stores nothing, shows no token, has no form or input, and every picture is decorative', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { container } = show();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(container.textContent).not.toMatch(/token|bearer|cookie|password|sandi/i);
    expect(container.querySelectorAll('input, form, select, textarea, [type="submit"]')).toHaveLength(0);
    for (const image of container.querySelectorAll('img')) expect(image.getAttribute('alt')).toBe('');
  });

  it('the only control that looks like an action is disabled; the only link goes back to the list', () => {
    show();
    for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled();
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/app/orders']);
  });
});
