// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BARS_A } from '../../test/marketFixtures.js';
import { StockChartPanel } from './StockChartPanel.jsx';

afterEach(() => vi.restoreAllMocks());

const OPTIONS = [{ id: '1m', label: '1 bln', long: '1 bulan' }, { id: '3m', label: '3 bln', long: '3 bulan' }, { id: '6m', label: '6 bln', long: '6 bulan' }, { id: '1y', label: '1 thn', long: '1 tahun' }];
const rangeOf = (id = '1m', onChange = vi.fn()) => ({ size: 'day', onSize: vi.fn(), id, long: OPTIONS.find((option) => option.id === id).long, options: OPTIONS, onChange });
const ready = (data = BARS_A) => ({ status: 'ready', data });
const show = ({ section = ready(), lastPrice = '5500.00', range = rangeOf() } = {}) => render(<StockChartPanel symbol="BNSA" section={section} lastPrice={lastPrice} range={range} />);
const legend = () => within(screen.getByRole('list', { name: 'Arti tanda grafik' })).getAllByRole('listitem').map((item) => item.textContent);
const plot = () => screen.getByRole('group', { name: /Grafik harga BNSA/ });

describe('the chart panel draws real bars', () => {
  it('one candle and one volume bar per priced bar; the plot has a name, a description with the numbers, and is the only thing drawn (SVG is hidden from assistive technology)', () => {
    const { container } = show();
    expect(container.querySelectorAll('svg[preserveAspectRatio] g')).toHaveLength(24);
    expect(container.querySelectorAll('svg[preserveAspectRatio]')).toHaveLength(2); // candles and volume
    for (const svg of container.querySelectorAll('svg')) expect(svg.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(plot()).toHaveAccessibleName(/rentang 1 bulan.*tombol panah/);
    expect(plot()).toHaveAccessibleDescription(/Grafik lilin harian, 24 sesi.*Dibuka 4\.700,00.*Garis putus-putus: harga terakhir 5\.500,00/);
  });

  it('says in words what a candle is and what the dashed line is (not colour alone), and that the last session still runs', () => {
    show();
    expect(legend()).toEqual(['Naik', 'Turun', 'Harga terakhir', 'Sesi berjalan']);
  });

  it('with no quote price there is no last price line and no claim of one', () => {
    const { container } = show({ lastPrice: null });
    expect(legend()).not.toContain('Harga terakhir');
    expect(plot()).not.toHaveAccessibleDescription(/harga terakhir/);
    expect(container.querySelectorAll('line[stroke-dasharray="4 3"]')).toHaveLength(0);
  });

  it('the volume strip and every figure carry no unit that the contract does not give: no "lot", no "lembar"', () => {
    show();
    const panel = screen.getByRole('region', { name: 'Grafik harga harian' });
    expect(within(panel).getByText('Rata-rata volume')).toBeInTheDocument();
    expect(panel.textContent).not.toMatch(/\blot\b|lembar/);
  });

  it('the four figures come from the bars of the range, named by the range', () => {
    show({ range: rangeOf('3m') });
    expect(screen.getByText('Perubahan 3 bulan')).toBeInTheDocument();
    expect(screen.getByText('+800,00 (+17,02%)')).toBeInTheDocument();
    const figures = document.querySelector('dl');
    expect(within(figures).getByText('5.525,00')).toBeInTheDocument();
    expect(within(figures).getByText('4.650,00')).toBeInTheDocument();
  });
});

describe('the range switch', () => {
  it('has the four ranges, marks the chosen one with aria-pressed, and asks for another with a click', async () => {
    const onChange = vi.fn();
    show({ range: rangeOf('1m', onChange) });
    const group = screen.getByRole('group', { name: 'Rentang grafik' });
    const buttons = within(group).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(['1 bln', '3 bln', '6 bln', '1 thn']);
    expect(buttons.map((button) => button.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false']);
    for (const button of buttons) expect(button).toBeEnabled();
    await userEvent.setup().click(within(group).getByRole('button', { name: '6 bln' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('6m');
  });

  it('stays while loading, failed or empty, so another range can be chosen', () => {
    for (const section of [{ status: 'loading' }, { status: 'error', error: new Error('x'), retry: vi.fn() }, { status: 'empty' }]) {
      const { unmount } = show({ section });
      expect(within(screen.getByRole('group', { name: 'Rentang grafik' })).getAllByRole('button')).toHaveLength(4);
      unmount();
    }
  });
});

describe('the 1-minute view', () => {
  const minute = (at, open, high, low, close, isFinal = true) => ({ startsAt: `2026-12-10T${at}:00.000Z`, open, high, low, close, isFinal });
  const MINUTES = [minute('07:04', '5475.00', '5500.00', '5475.00', '5500.00'), minute('07:05', '5500.00', '5500.00', '5450.00', '5475.00', false)];
  const range = (over = {}) => ({ size: 'minute', onSize: vi.fn(), id: 'h1', options: [{ id: 'h1' }, { id: 'h3' }, { id: 'session' }], onChange: vi.fn(), ...over });

  it('says so in the title, the ranges and the running mark, and shows no volume anywhere (there is none per minute)', async () => {
    const user = userEvent.setup();
    const { container } = show({ section: ready(MINUTES), range: range() });
    const panel = screen.getByRole('region', { name: 'Grafik harga per menit' });
    expect(container.querySelectorAll('svg[preserveAspectRatio] g')).toHaveLength(2);
    expect(container.querySelectorAll('svg[preserveAspectRatio]')).toHaveLength(1); // candles only
    expect(within(screen.getByRole('group', { name: 'Rentang grafik' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['1 jam', '3 jam', '1 sesi']);
    expect(legend()).toEqual(['Naik', 'Turun', 'Harga terakhir', 'Menit berjalan']);
    await user.click(screen.getByRole('button', { name: 'Tabel data' }));
    expect(within(screen.getByRole('table')).getAllByRole('row')[1]).toHaveTextContent(/^14\.04 WIB/);
    expect(panel.textContent).not.toMatch(/volume/i);
  });

  it('a new minute keeps the plot focused; the size switch asks for the other size', async () => {
    const user = userEvent.setup();
    const props = { symbol: 'BNSA', lastPrice: '5475.00', range: range() };
    const { rerender } = render(<StockChartPanel {...props} section={ready(MINUTES.slice(0, 1))} />);
    plot().focus();
    rerender(<StockChartPanel {...props} section={ready(MINUTES)} />);
    expect(plot()).toHaveFocus();
    await user.click(within(screen.getByRole('group', { name: 'Waktu per lilin' })).getByRole('button', { name: '1 hari' }));
    expect(props.range.onSize).toHaveBeenCalledWith('day');
  });

  it('without any price it says so and draws nothing', () => {
    show({ section: ready([]), range: range() });
    expect(screen.getByText('Harga per menit belum tersedia')).toBeInTheDocument();
  });
});

describe('the states of the chart', () => {
  it('loading: the box keeps its height, there is a loading message, and no bars of another range or instrument', () => {
    const { container } = show({ section: { status: 'loading' } });
    expect(screen.getByText('Memuat grafik…')).toBeInTheDocument();
    expect(container.querySelector('svg[preserveAspectRatio]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tabel data' })).not.toBeInTheDocument();
  });

  it('empty bars: "no history", no line, no table toggle', () => {
    const { container } = show({ section: ready([]) });
    expect(screen.getByText('Riwayat harga harian belum tersedia')).toBeInTheDocument();
    expect(container.querySelector('svg[preserveAspectRatio]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tabel data' })).not.toBeInTheDocument();
  });

  it('bars without any price are "no history" too (not a flat line)', () => {
    const unpriced = [{ sessionDate: '2026-12-10', open: null, high: null, low: null, close: null, previousClose: null, volume: 0, isFinal: false }];
    const { container } = show({ section: ready(unpriced) });
    expect(screen.getByText('Riwayat harga harian belum tersedia')).toBeInTheDocument();
    expect(container.querySelector('svg[preserveAspectRatio]')).toBeNull();
  });

  it('unavailable (the server day is missing for this range): it says so, draws nothing, keeps the range switch, and offers a retry', async () => {
    const retry = vi.fn();
    const { container } = show({ section: { status: 'unavailable', retry }, range: rangeOf('1y') });
    expect(screen.getByText('Rentang ini belum dapat ditampilkan')).toBeInTheDocument();
    expect(screen.getByText(/Tanggal acuan dari server belum diterima/)).toBeInTheDocument();
    expect(container.querySelector('svg[preserveAspectRatio]')).toBeNull();
    expect(within(screen.getByRole('group', { name: 'Rentang grafik' })).getAllByRole('button')).toHaveLength(4);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it('error: a safe sentence (never the server text) and its own retry', async () => {
    const retry = vi.fn();
    show({ section: { status: 'error', error: Object.assign(new Error('raw server text'), { status: 500 }), retry } });
    expect(screen.getByText('Grafik tidak dapat dimuat')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/raw server text/);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Coba lagi' }));
    expect(retry).toHaveBeenCalledOnce();
  });
});

describe('the table alternative', () => {
  it('is behind a real toggle that says whether it is open, and holds the SAME bars, oldest first, with their status', async () => {
    const user = userEvent.setup();
    show();
    const toggle = screen.getByRole('button', { name: 'Tabel data' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const table = screen.getByRole('table', { name: /Harga harian BNSA/ });
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Tanggal', 'Dibuka', 'Tertinggi', 'Terendah', 'Ditutup', 'Volume', 'Status']);
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(25);
    expect(rows[1]).toHaveTextContent('9 Nov 2026');
    expect(rows[1]).toHaveTextContent('Final');
    expect(rows[24]).toHaveTextContent('10 Des 2026');
    expect(rows[24]).toHaveTextContent('5.500,00');
    expect(rows[24]).toHaveTextContent('1.248.000');
    expect(rows[24]).toHaveTextContent('Berjalan');
    await user.click(toggle);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('is in a scroll region that the keyboard can reach, and the toggle is reachable before it', async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('button', { name: 'Tabel data' }));
    const region = screen.getByRole('region', { name: /Tabel harga harian BNSA, dapat digeser/ });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('button', { name: 'Tabel data' }).compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('a day without a price is listed as such, never as zero or filled in', async () => {
    const user = userEvent.setup();
    const bars = [...BARS_A.slice(-2), { sessionDate: '2026-12-11', open: null, high: null, low: null, close: null, previousClose: null, volume: 0, isFinal: false }];
    show({ section: ready(bars) });
    await user.click(screen.getByRole('button', { name: 'Tabel data' }));
    const row = within(screen.getByRole('table')).getByRole('row', { name: /11 Des 2026/ });
    expect(within(row).getAllByText('Belum tersedia')).toHaveLength(4);
    expect(row).toHaveTextContent('Belum ada harga');
  });
});

describe('reading one session by pointer and by keyboard', () => {
  it('the readout starts with how to use it; hovering a position reads that session', async () => {
    show();
    expect(screen.getByText(/pakai tombol panah untuk rincian/)).toBeInTheDocument();
    const element = plot();
    element.getBoundingClientRect = () => ({ left: 0, width: 240, top: 0, height: 260, right: 240, bottom: 260 });
    const { fireEvent } = await import('@testing-library/react');
    fireEvent.pointerMove(element, { clientX: 5 }); // the first of 24 candles
    expect(screen.getByText(/^9 Nov 2026: dibuka 4\.700,00/)).toBeInTheDocument();
    fireEvent.pointerMove(element, { clientX: 239 });
    expect(screen.getByText(/^10 Des 2026: dibuka 5\.350,00.*\(sesi masih berjalan\)/)).toBeInTheDocument();
    fireEvent.pointerLeave(element);
    expect(screen.getByText(/pakai tombol panah/)).toBeInTheDocument();
    fireEvent.pointerDown(element, { clientX: 5, pointerType: 'touch' }); // a tap moves no pointer, and its answer stays after the finger lifts
    fireEvent.pointerLeave(element, { pointerType: 'touch' });
    expect(screen.getByText(/^9 Nov 2026: dibuka 4\.700,00/)).toBeInTheDocument();
  });

  it('keyboard: the plot takes focus; Left starts at the last session and moves back, Right moves on, Home and End jump, Escape clears; the readout is announced politely', async () => {
    const user = userEvent.setup();
    show();
    await user.tab(); // the first range button
    plot().focus();
    expect(plot()).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByText(/^10 Des 2026: dibuka 5\.350,00/)).toBeInTheDocument();
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByText(/^9 Des 2026: dibuka 5\.300,00/)).toBeInTheDocument();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByText(/^10 Des 2026/)).toBeInTheDocument();
    await user.keyboard('{Home}');
    expect(screen.getByText(/^9 Nov 2026/)).toBeInTheDocument();
    await user.keyboard('{ArrowLeft}'); // stays on the first
    expect(screen.getByText(/^9 Nov 2026/)).toBeInTheDocument();
    await user.keyboard('{End}');
    expect(screen.getByText(/^10 Des 2026/)).toBeInTheDocument();
    expect(screen.getByText(/^10 Des 2026/).closest('p')).toHaveAttribute('aria-live', 'polite');
    await user.keyboard('{Escape}');
    expect(screen.getByText(/pakai tombol panah/)).toBeInTheDocument();
  });

  it('Tab order: the chart type buttons, the candle size buttons, the range buttons, the plot, then the table toggle; nothing in the SVG is focusable', async () => {
    const user = userEvent.setup();
    const { container } = show();
    for (let step = 0; step < 8; step += 1) await user.tab();
    await user.tab();
    expect(plot()).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Tabel data' })).toHaveFocus();
    expect(container.querySelectorAll('svg [tabindex], svg a, svg button')).toHaveLength(0);
  });

  it('the readout is a separate line of text, so the numbers are never only in the picture', () => {
    show();
    expect(plot().closest('figure')).toContainElement(screen.getByText(/pakai tombol panah/));
  });
});

describe('a panel that keeps no state of its own across data', () => {
  it('another range resets the reading (no session of the old range stays selected)', async () => {
    function Host() {
      const [id, setId] = useState('1m');
      return <StockChartPanel symbol="BNSA" section={ready(id === '1m' ? BARS_A : BARS_A.slice(-5))} lastPrice="5500.00" range={rangeOf(id, setId)} />;
    }
    const user = userEvent.setup();
    render(<Host />);
    plot().focus();
    await user.keyboard('{Home}');
    expect(screen.getByText(/^9 Nov 2026/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '3 bln' }));
    expect(screen.getByText(/pakai tombol panah/)).toBeInTheDocument();
    expect(screen.queryByText(/^9 Nov 2026/)).not.toBeInTheDocument();
  });
});

describe('the chart type switch (candles or a line)', () => {
  const kindGroup = () => screen.getByRole('group', { name: 'Jenis grafik' });

  it('starts on candles, sits on the same row as the range switch, and says the choice in words', () => {
    show();
    const candle = within(kindGroup()).getByRole('button', { name: 'Lilin' });
    const line = within(kindGroup()).getByRole('button', { name: 'Garis' });
    expect(candle).toHaveAttribute('aria-pressed', 'true');
    expect(line).toHaveAttribute('aria-pressed', 'false');
    expect(kindGroup().parentElement.firstElementChild).toBe(kindGroup()); // the left end of the row
    expect(kindGroup().parentElement.parentElement).toContainElement(screen.getByRole('group', { name: 'Rentang grafik' }));
  });

  it('the line view draws one line of the closing prices instead of the candles, and the legend says so', async () => {
    const user = userEvent.setup();
    const { container } = show();
    await user.click(screen.getByRole('button', { name: 'Garis' }));
    expect(screen.getByRole('button', { name: 'Garis' })).toHaveAttribute('aria-pressed', 'true');
    const price = container.querySelectorAll('svg[preserveAspectRatio]')[0];
    expect(price.querySelectorAll('rect')).toHaveLength(0);
    expect(price.querySelectorAll('path[fill="none"]').length).toBeGreaterThan(0);
    expect(legend()).toEqual(['Penutupan', 'Harga terakhir', 'Sesi berjalan']);
    await user.click(screen.getByRole('button', { name: 'Lilin' }));
    expect(price.querySelectorAll('rect').length).toBeGreaterThan(0);
    expect(legend()).toContain('Naik');
  });

  it('the line view is read the same way: the plot still takes the keys and the readout names the session', async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('button', { name: 'Garis' }));
    plot().focus();
    await user.keyboard('{End}');
    expect(screen.getByText(/: dibuka .*, ditutup /)).toBeInTheDocument();
  });
});
