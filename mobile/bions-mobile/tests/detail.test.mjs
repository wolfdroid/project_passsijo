import test from 'node:test';
import assert from 'node:assert/strict';
import {
  percentOf,
  shareOf,
  signedPercent,
  priceChange,
  toCents,
  fromCents,
  formatPrice,
  formatInteger,
} from '../src/utils/money.js';
import {
  sessionState,
  isMatchingNow,
  isPriceDelayed,
  dayChange,
  latestPricedBar,
  cleanSearch,
  matchesSearch,
  tradingRulesRows,
  formatDuration,
  periodRange,
  jakartaDate,
  barForDate,
  chartPoints,
  chartSummary,
  tickForPrice,
} from '../src/utils/market.js';
import { formatPriceTimeWib, formatShortDate, formatTimeWib } from '../src/utils/datetime.js';
import { texts } from '../src/i18n/texts.js';

test('priceChange follows (last − prevClose) ÷ prevClose × 100 with BigInt', () => {
  assert.deepEqual(priceChange('5500.00', '5350.00'), { sign: 1, absolute: '+150,00', percent: '+2,80%' });
  assert.deepEqual(priceChange('5425.00', '5475.00'), { sign: -1, absolute: '−50,00', percent: '−0,91%' });
  assert.deepEqual(priceChange('900.00', '900.00'), { sign: 0, absolute: '0,00', percent: '0,00%' });
  assert.equal(priceChange(null, '5000.00'), null);
  assert.equal(priceChange('5000.00', null), null);
  assert.equal(priceChange('5000.00', '0.00'), null);
});

test('cents round-trip and price formatting without cents', () => {
  assert.equal(toCents('5425.50'), 542550n);
  assert.equal(toCents('-0.05'), -5n);
  assert.equal(fromCents(542550n), '5425.50');
  assert.equal(fromCents(-5n), '-0.05');
  assert.equal(formatPrice('4320.00', { cents: false }), '4.320');
  assert.equal(formatPrice('4320.50', { cents: false }), '4.320,50');
  assert.equal(formatInteger(12480), '12.480');
});

test('period ranges use the Jakarta calendar and stay within 366 days', () => {
  const now = Date.parse('2026-12-16T18:00:00Z'); // 01.00 WIB on 17 Dec
  assert.equal(jakartaDate(now), '2026-12-17');
  assert.deepEqual(periodRange('1M', now), { from: '2026-11-18', to: '2026-12-17' });
  const year = periodRange('1Y', now);
  assert.equal(year.from, '2025-12-18');
  const days = (Date.parse(year.to) - Date.parse(year.from)) / 86400000 + 1;
  assert.ok(days <= 366, String(days));
});

const bars = [
  { sessionDate: '2026-12-07', open: null, high: null, low: null, close: null, previousClose: '5400.00' },
  {
    sessionDate: '2026-12-08',
    open: '5400.00',
    high: '5550.00',
    low: '5325.00',
    close: '5475.00',
    previousClose: '5400.00',
  },
  {
    sessionDate: '2026-12-16',
    open: '5525.00',
    high: '5575.00',
    low: '5075.00',
    close: '5425.00',
    previousClose: '5475.00',
  },
];

test('chart skips days without prices; range and today bar from real-shaped bars', () => {
  assert.deepEqual(
    chartPoints(bars).map((p) => p.date),
    ['2026-12-08', '2026-12-16'],
  );
  const summary = chartSummary(chartPoints(bars));
  assert.deepEqual([summary.high, summary.low], ['5575.00', '5075.00']);
  assert.equal(chartSummary([]), null);
  const day = { openCents: null, highCents: null, lowCents: null, volume: 0 };
  assert.deepEqual(chartSummary([{ ...day, open: '100.00', close: '104.00', volume: 3 }, { ...day, open: '104.00', close: '110.00', volume: 4 }]), {
    change: { sign: 1, absolute: '+10,00', percent: '+10,00%' }, high: null, low: null, averageVolume: 4,
  });
  assert.equal(barForDate(bars, '2026-12-16').previousClose, '5475.00');
  assert.equal(barForDate(bars, '2026-12-17'), null);
  assert.equal(formatShortDate('2026-12-08'), '8 Des');
});

/** Tuesday 22 Dec 2026 with the seeded phases (WIB = UTC+7). */
const phase = (phaseCode, from, to, allowsMatching) => ({
  phaseCode,
  startsAt: `2026-12-22T${from}:00Z`,
  endsAt: `2026-12-22T${to}:00Z`,
  acceptsOrders: phaseCode !== 'POST_TRADING',
  allowsMatching,
});
const tradingDay = {
  sessionDate: '2026-12-22',
  isTradingDay: true,
  opensAt: '2026-12-22T02:00:00Z',
  closesAt: '2026-12-22T09:00:00Z',
  phases: [
    phase('PRE_OPENING', '01:45', '02:00', false),
    phase('SESSION_1', '02:00', '05:00', true),
    phase('BREAK', '05:00', '06:30', false),
    phase('SESSION_2', '06:30', '08:50', true),
    phase('PRE_CLOSING', '08:50', '09:00', false),
    phase('POST_TRADING', '09:00', '09:15', false),
  ],
};
const holiday = { sessionDate: '2026-12-19', isTradingDay: false, opensAt: null, closesAt: null, phases: [] };
const at = (time) => Date.parse(`2026-12-22T${time}:00Z`);

test('sessionState shows the lunch break from the server phases, then the second session', () => {
  assert.equal(sessionState(tradingDay, at('04:59')).kind, 'open');
  const lunch = sessionState(tradingDay, at('05:00'));
  assert.deepEqual([lunch.kind, lunch.resumesAt, lunch.minutesLeft], ['break', '2026-12-22T06:30:00Z', 90]);
  const second = sessionState(tradingDay, at('06:30'));
  assert.deepEqual([second.kind, second.minutesLeft], ['open', 150]);
  assert.equal(sessionState(tradingDay, at('09:05')).kind, 'after');
});

test('orders match only in the two sessions; without session data prices count as moving', () => {
  const times = ['01:50', '03:00', '05:30', '07:00', '08:55', '09:05'];
  assert.deepEqual(
    times.map((time) => isMatchingNow(tradingDay, at(time))),
    [false, true, false, true, false, false],
  );
  assert.equal(isMatchingNow(holiday, at('03:00')), false);
  assert.equal(isMatchingNow(null, at('03:00')), true);
});

test('dayChange: the latest trading day, on a holiday too; never across two days or from a late price', () => {
  const day = { sessionDate: '2026-12-18', previousClose: '5000.00' };
  const friday = { lastPrice: '5100.00', observedAt: '2026-12-18T08:49:00Z', isStale: true };
  assert.equal(dayChange(friday, day, holiday, Date.parse('2026-12-19T03:00:00Z')).percent, '+2,00%');

  const today = { sessionDate: '2026-12-22', previousClose: '5100.00' };
  const live = { lastPrice: '5049.00', observedAt: '2026-12-22T04:59:00Z', isStale: false };
  assert.equal(dayChange(live, today, tradingDay, at('05:00')).percent, '−1,00%');
  assert.equal(dayChange(friday, today, tradingDay, at('01:50')), null, 'yesterday’s price, today’s bar');

  const late = { ...live, isStale: true };
  assert.equal(isPriceDelayed(late, tradingDay, at('05:30')), false, 'lunch break');
  assert.equal(dayChange(late, today, tradingDay, at('05:30')).percent, '−1,00%');
  assert.equal(isPriceDelayed(late, tradingDay, at('07:00')), true);
  assert.equal(dayChange(late, today, tradingDay, at('07:00')), null);
  assert.equal(dayChange(null, today, tradingDay, at('07:00')), null);
  assert.equal(dayChange(live, null, tradingDay, at('07:00')), null);
});

test('latestPricedBar skips a day without a price yet', () => {
  const opened = { sessionDate: '2026-12-17', close: null, previousClose: '5425.00' };
  assert.equal(latestPricedBar([...bars, opened]).sessionDate, '2026-12-16');
  assert.equal(latestPricedBar([opened]), null);
  assert.equal(latestPricedBar(undefined), null);
});

test('price time names the day when it is not today', () => {
  assert.equal(formatPriceTimeWib('2026-12-22T04:59:00Z', at('05:30')), '11.59 WIB');
  assert.equal(formatPriceTimeWib('2026-12-18T08:49:00Z', at('05:30')), '18 Des, 15.49 WIB');
  assert.equal(formatPriceTimeWib('', at('05:30')), '');
});

test('trading rules name the day of the price limits', () => {
  const rows = (sessionDate) =>
    tradingRulesRows({
      instrument: { lotSize: 100, settlementDays: 2 },
      lastPrice: '5000.00',
      limits: { lower: '4000.00', upper: '6000.00', sessionDate },
      now: at('05:30'),
    });
  assert.ok(rows('2026-12-22').some((row) => row.label === 'Rentang harga hari ini' && row.value === '4.000 sampai 6.000'));
  assert.ok(rows('2026-12-23').some((row) => row.label === 'Rentang harga 23 Des'));
});

test('stock search keeps only what the server accepts and matches like the server', () => {
  assert.equal(cleanSearch('bank/% (persero) & co.'), 'bank (persero) & co.');
  assert.equal(cleanSearch('a'.repeat(60)).length, 50);
  const item = { symbol: 'SBNI', name: 'Simulasi Bank Nusantara' };
  assert.equal(matchesSearch(item, 'sb'), true);
  assert.equal(matchesSearch(item, 'bank'), true);
  assert.equal(matchesSearch(item, 'BNI'), false, 'a code matches from its start');
});

test('signedPercent formats the server’s return percentage', () => {
  assert.deepEqual(signedPercent('5.23'), { sign: 1, text: '+5,23%' });
  assert.deepEqual(signedPercent('-3.10'), { sign: -1, text: '−3,10%' });
  assert.deepEqual(signedPercent('0.00'), { sign: 0, text: '0,00%' });
  assert.equal(signedPercent(null), null);
  assert.equal(signedPercent(undefined), null);
});

test('tick comes from server bands, compared in cents', () => {
  const rules = {
    bands: [
      { below: 200, tick: 1 },
      { below: 500, tick: 2 },
      { below: 2000, tick: 5 },
      { below: 5000, tick: 10 },
      { tick: 25 },
    ],
  };
  assert.equal(tickForPrice(rules, '199.00'), 1);
  assert.equal(tickForPrice(rules, '200.00'), 2);
  assert.equal(tickForPrice(rules, '4999.99'), 10);
  assert.equal(tickForPrice(rules, '5425.00'), 25);
  assert.equal(tickForPrice(undefined, '5425.00'), null);
});

test('percentOf rounds half up with BigInt and keeps the sign', () => {
  assert.deepEqual(percentOf('505230.00', '3184770.00'), { sign: 1, text: '+15,86%' });
  assert.deepEqual(percentOf('-76828.00', '552828.00'), { sign: -1, text: '−13,90%' });
  assert.deepEqual(percentOf('0.00', '1000.00'), { sign: 0, text: '0,00%' });
  assert.equal(percentOf(null, '1000.00'), null);
  assert.equal(percentOf('10.00', '0.00'), null);
});

test('shareOf splits into per-mille parts and ignores empty or negative values', () => {
  assert.deepEqual(shareOf(['1.00', '3.00']), [250, 750]);
  assert.deepEqual(shareOf(['5.00', null, '-2.00']), [1000, 0, 0]);
  assert.equal(shareOf(['0.00', null]), null);
});

test('sessionState: holiday, before, open with progress, after; formatDuration', () => {
  const day = { isTradingDay: true, opensAt: '2026-12-22T02:00:00Z', closesAt: '2026-12-22T09:00:00Z' };
  assert.equal(sessionState(null).kind, 'unknown');
  assert.equal(sessionState({ isTradingDay: false, opensAt: null, closesAt: null }).kind, 'holiday');
  const before = sessionState(day, Date.parse('2026-12-22T01:30:00Z'));
  assert.deepEqual([before.kind, before.minutesLeft], ['before', 30]);
  const open = sessionState(day, Date.parse('2026-12-22T05:30:00Z'));
  assert.deepEqual([open.kind, open.progress, open.minutesLeft], ['open', 500, 210]);
  assert.equal(sessionState(day, Date.parse('2026-12-22T09:00:00Z')).kind, 'after');
  assert.equal(formatDuration(130), '2 jam 10 menit');
  assert.equal(formatDuration(45), '45 menit');
  assert.equal(formatDuration(120), '2 jam');
});
