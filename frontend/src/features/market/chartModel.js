import { sentences, translate } from '../../i18n/translate.js';
import { formatBusinessDate, formatInstant, formatTime } from '../../utils/dates.js';
import { MARKET_MESSAGES } from './messages.js';
import { formatIDR, moneyToMinor } from '../../utils/money.js';
import { NUMBER_ID as NUMBER } from './format.js';
import { computePriceChange } from '../../utils/priceChange.js';

/**
 * Pure model of the candlestick chart (Batch 10a, 10c). It turns bars of one day (`sessionDate`) or of one minute (`startsAt`, no volume) with canonical money strings into positions on a 0..100 scale,
 * the axis, and the figures under the chart. Prices are compared with exact integers (BigInt) and shown with formatIDR; the 0..100 positions are drawing
 * numbers only and are never shown. Nothing is generated: with no bars there is no chart.
 */
const toNumber = (money) => Number(moneyToMinor(money)) / 100;

/** A candle goes up when it closed at or above its open (the prototype draws it hollow), down when below (filled). */
export const isUp = (bar) => moneyToMinor(bar.close) >= moneyToMinor(bar.open);

const PRICE_STEPS = [[200, 1], [500, 2], [2000, 5], [5000, 10]]; // below this price the price step is this (25 from Rp5.000)

function axisOf(bars, lastPrice) {
  const lows = bars.map((bar) => toNumber(bar.low));
  const highs = bars.map((bar) => toNumber(bar.high));
  if (lastPrice !== null) { // the last price line must lie on the chart
    lows.push(toNumber(lastPrice));
    highs.push(toNumber(lastPrice));
  }
  const min = Math.min(...lows);
  const max = Math.max(...highs);
  const raw = (max - min) / 4; // four intervals on a multiple of 25; on a smaller step when the prices lie closer together (a cheap stock, one hour), never smaller than a price step
  const priceStep = PRICE_STEPS.find(([below]) => min < below)?.[1] ?? 25;
  const step = Math.max(priceStep, [1, 2, 5, 10, 20].find((size) => size >= raw) ?? Math.ceil(raw / 25) * 25);
  const low = Math.floor(min / step) * step;
  const high = low + step * Math.max(1, Math.ceil((max - low) / step)); // never a zero-height axis (one flat bar)
  const ticks = [];
  for (let tick = high; tick >= low; tick -= step) ticks.push(tick);
  return { low, high, ticks };
}

const money = (value) => formatIDR(value, { symbol: false });

const isMinute = (bar) => bar.startsAt !== undefined;
/** The bar's own moment: the day, or the start of the minute. */
export const barKey = (bar) => bar.startsAt ?? bar.sessionDate;
const whenOf = (bar, language) => (isMinute(bar) ? formatInstant(bar.startsAt, { language }) : formatBusinessDate(bar.sessionDate, { language }));
/** The same, short, under the axis: a day without its year; a clock time, the first one with its day. */
function shortWhen(bar, index, language) {
  if (!isMinute(bar)) return whenOf(bar, language).replace(/ \d{4}$/, '');
  return (index === 0 ? whenOf(bar, language).replace(/ \d{4},/, ',') : formatTime(bar.startsAt, { language })).replace(/ WIB$/, '');
}

/** One bar in words, for the readout under the chart and for a screen reader. */
export function describeBar(bar, language = 'id') {
  const say = (key, values) => translate(MARKET_MESSAGES, language, key, values);
  const size = isMinute(bar) ? '.minute' : '';
  return say(`bar.text${size}`, {
    date: whenOf(bar, language), open: money(bar.open), high: money(bar.high), low: money(bar.low), close: money(bar.close),
    volume: isMinute(bar) ? '' : NUMBER.format(bar.volume), running: bar.isFinal ? '' : say(`bar.running${size}`),
  });
}

/**
 * @param {{ sessionDate?: string, startsAt?: string, open: string | null, high: string | null, low: string | null, close: string | null, volume?: number, isFinal: boolean }[]} bars all of one size, oldest first, as the service gives them
 *   (a bar without prices is left out of the drawing: a day with no price is not a flat candle)
 * @param {{ lastPrice?: string | null }} options the last price of the quote (a line on the chart); it is NOT a price of any bar
 * @returns {null | { axis, candles, volumes, xLabels, lastY, lastPrice, rows, summary, text, lineUp }}
 */
export function buildChart(bars, { lastPrice = null, language = 'id' } = {}) {
  const priced = Array.isArray(bars) ? bars.filter((bar) => bar.close !== null) : [];
  if (priced.length === 0) return null;
  const axis = axisOf(priced, lastPrice);
  const span = axis.high - axis.low;
  const y = (price) => ((axis.high - price) / span) * 100;
  const n = priced.length;
  const x = (index) => ((index + 0.5) / n) * 100;
  const perMinute = isMinute(priced[0]);
  const maxVolume = perMinute ? 0 : Math.max(...priced.map((bar) => bar.volume));

  const candles = priced.map((bar, index) => ({
    date: barKey(bar),
    x: x(index),
    width: (100 / n) * 0.5,
    up: isUp(bar),
    inProgress: !bar.isFinal,
    open: y(toNumber(bar.open)),
    close: y(toNumber(bar.close)),
    high: y(toNumber(bar.high)),
    low: y(toNumber(bar.low)),
  }));
  const volumes = perMinute ? [] : priced.map((bar, index) => ({ date: bar.sessionDate, x: x(index), width: (100 / n) * 0.5, up: isUp(bar), height: maxVolume === 0 ? 0 : (bar.volume / maxVolume) * 100 }));

  // Labels: the first bar, a few more evenly apart (at least five bars; wider for minutes, whose first label names the day too), and the last (the one before is dropped when it would sit on top of the last).
  const every = Math.max(5, Math.ceil(n / (perMinute ? 3 : 5)));
  const picks = priced.map((_, index) => index).filter((index) => index === 0 || index === n - 1 || index % every === 0);
  const labelIndexes = picks.filter((index, position) => !(position > 0 && position === picks.length - 2 && n - 1 - index < every * 0.8));
  const xLabels = labelIndexes.map((index) => ({ index, x: x(index), text: shortWhen(priced[index], index, language) }));

  const first = priced[0];
  const last = priced[n - 1];
  let highest = first.high;
  let lowest = first.low;
  for (const bar of priced) {
    if (moneyToMinor(bar.high) > moneyToMinor(highest)) highest = bar.high;
    if (moneyToMinor(bar.low) < moneyToMinor(lowest)) lowest = bar.low;
  }
  const averageVolume = perMinute ? null : Math.round(priced.reduce((sum, bar) => sum + bar.volume, 0) / n);
  // The change of the PERIOD: the first open to the last close of the bars drawn. It is not the change of today (the last bar may still be running).
  const change = computePriceChange(last.close, first.open);

  const summary = { change, highest, lowest, averageVolume, from: barKey(first), to: barKey(last), sessions: n, inProgress: !last.isFinal };
  const say = (key, values) => translate(MARKET_MESSAGES, language, key, values);
  const size = perMinute ? '.minute' : '';
  const text = sentences(say(`chart.text${size}`, {
    count: n, from: whenOf(first, language), to: whenOf(last, language), open: money(first.open),
    close: money(last.close), running: last.isFinal ? '' : say(`chart.textRunning${size}`), high: money(highest), low: money(lowest),
  }), lastPrice !== null && say('chart.textLast', { price: money(lastPrice) }));

  // The colour of the line view: up when the last close is at or above the first open of the period (the same change as the summary).
  const lineUp = moneyToMinor(last.close) >= moneyToMinor(first.open);
  return { axis, candles, volumes, xLabels, lastY: lastPrice === null ? null : y(toNumber(lastPrice)), lastPrice, rows: priced, summary, text, lineUp };
}
