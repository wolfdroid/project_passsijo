import { describe, expect, it } from 'vitest';
import { BARS_A } from '../../test/marketFixtures.js';
import { buildChart, describeBar, isUp } from './chartModel.js';

const bar = (sessionDate, open, high, low, close, volume = 1000, isFinal = true) => ({ sessionDate, open, high, low, close, previousClose: null, volume, isFinal });
const none = (sessionDate) => ({ sessionDate, open: null, high: null, low: null, close: null, previousClose: null, volume: 0, isFinal: false });

describe('the candlestick chart model', () => {
  it('no bars, no chart (nothing is generated)', () => {
    expect(buildChart([])).toBeNull();
    expect(buildChart(null)).toBeNull();
  });

  it('bars without any price give no chart (a day with no price is not a flat line)', () => {
    expect(buildChart([none('2026-12-09'), none('2026-12-10')])).toBeNull();
  });

  it('a candle goes up when it closed at or above its open', () => {
    expect(isUp(bar('d', '100.00', '110.00', '90.00', '100.00'))).toBe(true);
    expect(isUp(bar('d', '100.00', '110.00', '90.00', '99.99'))).toBe(false);
  });

  it('the candle direction and the wick follow open, close, high and low (the exact prices, not rounded)', () => {
    const chart = buildChart([bar('2026-12-09', '100.00', '120.00', '90.00', '110.00'), bar('2026-12-10', '110.00', '115.00', '95.00', '100.00')]);
    expect(chart.candles.map((candle) => candle.up)).toEqual([true, false]);
    for (const candle of chart.candles) {
      expect(candle.high).toBeLessThan(candle.low); // 0 is the top
      expect(candle.high).toBeLessThanOrEqual(Math.min(candle.open, candle.close));
      expect(candle.low).toBeGreaterThanOrEqual(Math.max(candle.open, candle.close));
    }
  });

  it('the figures under the chart are exact: change from the first open to the last close, the highest high, the lowest low, the average volume (a bare number)', () => {
    const chart = buildChart(BARS_A);
    expect(chart.summary.change).toEqual({ amount: '800.00', percent: '+17,02%', direction: 'up' });
    expect(chart.summary.highest).toBe('5525.00');
    expect(chart.summary.lowest).toBe('4650.00');
    expect(chart.summary.sessions).toBe(24);
    expect(chart.summary.averageVolume).toBe(Math.round(BARS_A.reduce((sum, item) => sum + item.volume, 0) / 24));
    expect(chart.summary.inProgress).toBe(true); // the last bar is not final
  });

  it('the axis holds every high and low on a multiple of 25 and has at least two ticks', () => {
    const { axis } = buildChart(BARS_A);
    expect(axis.low).toBeLessThanOrEqual(4650);
    expect(axis.high).toBeGreaterThanOrEqual(5525);
    expect(axis.low % 25).toBe(0);
    expect(axis.ticks.length).toBeGreaterThanOrEqual(2);
    expect(axis.ticks[0]).toBe(axis.high);
    expect(axis.ticks.at(-1)).toBe(axis.low);
  });

  it('positions are on a 0..100 scale and a higher price is nearer the top', () => {
    const chart = buildChart(BARS_A);
    for (const candle of chart.candles) {
      for (const key of ['open', 'close', 'high', 'low']) {
        expect(candle[key]).toBeGreaterThanOrEqual(-0.0001);
        expect(candle[key]).toBeLessThanOrEqual(100.0001);
      }
      expect(candle.high).toBeLessThanOrEqual(candle.low);
      expect(candle.x).toBeGreaterThan(0);
      expect(candle.x).toBeLessThan(100);
    }
  });

  it('the last price line comes from the QUOTE, not from the last bar, and the axis makes room for it', () => {
    const without = buildChart(BARS_A);
    expect(without.lastY).toBeNull();
    const withQuote = buildChart(BARS_A, { lastPrice: '5400.00' });
    expect(withQuote.lastPrice).toBe('5400.00');
    expect(withQuote.lastY).not.toBe(withQuote.candles.at(-1).close); // the bar closed at 5.500
    const far = buildChart(BARS_A, { lastPrice: '9000.00' });
    expect(far.axis.high).toBeGreaterThanOrEqual(9000);
    expect(far.lastY).toBeGreaterThanOrEqual(0);
    expect(far.lastY).toBeLessThanOrEqual(100);
    expect(withQuote.text).toMatch(/harga terakhir 5\.400,00/);
  });

  it('volume bars scale to the largest volume; the largest reaches 100; no volume at all is a height of 0, not a division by zero', () => {
    const chart = buildChart(BARS_A);
    expect(Math.max(...chart.volumes.map((volume) => volume.height))).toBe(100);
    expect(Math.min(...chart.volumes.map((volume) => volume.height))).toBeGreaterThan(0);
    const flat = buildChart([bar('2026-12-10', '100.00', '100.00', '100.00', '100.00', 0)]);
    expect(flat.volumes[0].height).toBe(0);
  });

  it('the date labels start at the first session and end at the last, without two on top of each other', () => {
    const chart = buildChart(BARS_A);
    expect(chart.xLabels[0].index).toBe(0);
    expect(chart.xLabels.at(-1).index).toBe(23);
    const gaps = chart.xLabels.slice(1).map((label, i) => label.index - chart.xLabels[i].index);
    for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(4);
    expect(chart.xLabels[0].text).toBe('9 Nov');
  });

  it('a bar without prices in the middle is left out of the drawing but never turned into a price', () => {
    const chart = buildChart([bar('2026-12-08', '100.00', '110.00', '90.00', '105.00'), none('2026-12-09'), bar('2026-12-10', '105.00', '120.00', '100.00', '115.00')]);
    expect(chart.candles).toHaveLength(2);
    expect(chart.rows.map((row) => row.sessionDate)).toEqual(['2026-12-08', '2026-12-10']);
  });

  it('a text summary says the dates, the open, the close, the high and the low, and that the last session is still running', () => {
    const { text } = buildChart(BARS_A);
    expect(text).toContain('24 sesi');
    expect(text).toContain('9 Nov 2026');
    expect(text).toContain('10 Des 2026');
    expect(text).toMatch(/Dibuka 4\.700,00, ditutup 5\.500,00 \(sesi terakhir masih berjalan\), tertinggi 5\.525,00, terendah 4\.650,00/);
  });

  it('prices that lie close together get a finer axis, but never finer than the price step of the stock', () => {
    const stepOf = (low, high) => { const { ticks } = buildChart([bar('2026-12-01', low, high, low, high)]).axis; return ticks[0] - ticks[1]; };
    expect(stepOf('900.00', '910.00')).toBe(5); // step Rp5 at this price
    expect(stepOf('150.00', '153.00')).toBe(1);
    expect(stepOf('145.00', '200.00')).toBe(20);
    expect(stepOf('5000.00', '5025.00')).toBe(25);
  });

  it('a whole session by minute: a few labels, the first with its day, no volume', () => {
    const minutes = Array.from({ length: 320 }, (_, index) => ({ startsAt: new Date(Date.parse('2026-12-10T02:00:00Z') + index * 60_000).toISOString(), open: '900.00', high: '905.00', low: '900.00', close: '905.00', isFinal: true }));
    const chart = buildChart(minutes);
    expect(chart.xLabels.map((label) => label.text)).toEqual(['10 Des, 09.00', '10.47', '12.34', '14.19']);
    expect(chart.volumes).toEqual([]);
    expect(chart.summary.averageVolume).toBeNull();
    expect(describeBar(minutes[0])).toBe('10 Des 2026, 09.00 WIB: dibuka 900,00, tertinggi 905,00, terendah 900,00, ditutup 905,00');
  });

  it('a single flat bar does not divide by zero', () => {
    const chart = buildChart([bar('2026-12-10', '100.00', '100.00', '100.00', '100.00')]);
    expect(chart).not.toBeNull();
    for (const candle of chart.candles) expect(Number.isFinite(candle.high)).toBe(true);
  });

  it('describeBar reads one session in words, with its volume as a bare number and the running flag', () => {
    expect(describeBar(BARS_A.at(-1))).toBe('10 Des 2026: dibuka 5.350,00, tertinggi 5.525,00, terendah 5.300,00, ditutup 5.500,00, volume 1.248.000 (sesi masih berjalan)');
    expect(describeBar(BARS_A[0])).not.toMatch(/berjalan|lot|lembar/);
  });
});
