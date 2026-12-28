import { minorToMoney, moneyToMinor } from '../../utils/money.js';
import { MOCK_NOW, MOCK_TODAY, QUOTE_OBSERVED_AT } from './anchor.js';
import { deepFreeze } from './freeze.js';
import { TICK_SIZES, instruments } from './instruments.js';
import { priceLimitsFor } from './priceRules.js';

/**
 * Daily bars (GET /api/v1/instruments/{id}/bars). Shape follows the OpenAPI response:
 * { sessionDate, open, high, low, close, previousClose, lowerLimit, upperLimit, volume, turnover,
 *   isFinal, revisionNo, availableAt }.
 *
 * Contract notes:
 * - Bars are keyed by `sessionDate`, a Jakarta calendar date ("YYYY-MM-DD"), not by a timestamp.
 *   Timestamps (`availableAt`, the response `asOf`) are UTC and end in Z.
 * - All prices are money strings, here whole rupiah on the price step.
 *
 * Window: the 24 weekdays from 2026-11-09 to 2026-12-10 (MOCK_TODAY).
 * ASUMSI: weekdays are all trading days. The settlement calendar (holidays) is NOT DOCUMENTED.
 */

/** The weekdays from `firstDate` up to and including `lastDate`. */
export function weekdaysUntil(lastDate, firstDate = '2026-11-09') {
  const days = [];
  const last = Date.parse(`${lastDate}T00:00:00Z`);
  for (let time = Date.parse(`${firstDate}T00:00:00Z`); time <= last; time += 86_400_000) {
    const weekday = new Date(time).getUTCDay();
    if (weekday !== 0 && weekday !== 6) days.push(new Date(time).toISOString().slice(0, 10));
  }
  return days;
}

export const TRADING_DAYS = Object.freeze(weekdaysUntil(MOCK_TODAY));

// Closes of the 23 finished sessions (09 Nov – 09 Dec 2026), in whole rupiah, on each instrument's price step.
const CLOSES = {
  1: [4700, 4725, 4700, 4750, 4775, 4800, 4775, 4825, 4850, 4875, 4850, 4900, 4925, 4900, 4950, 4975, 5000, 5000, 5075, 5150, 5225, 5300, 5350],
  2: [1180, 1185, 1175, 1190, 1200, 1195, 1210, 1205, 1215, 1220, 1210, 1225, 1230, 1220, 1235, 1240, 1245, 1240, 1250, 1255, 1260, 1270, 1265],
  3: [860, 865, 855, 870, 875, 870, 880, 885, 880, 890, 895, 890, 900, 895, 905, 900, 895, 900, 905, 910, 905, 895, 900],
  4: [3000, 3010, 2990, 3020, 3030, 3020, 3040, 3050, 3040, 3060, 3070, 3060, 3080, 3090, 3080, 3100, 3110, 3090, 3100, 3120, 3110, 3090, 3100],
};

// Today's session (10 Dec 2026), still open at the snapshot: values of the FigCraft prototype.
// Volume is in shares (prototype lots × 100).
const TODAY = {
  1: { open: 5350, high: 5525, low: 5300, close: 5500, volume: 1_248_000 },
  2: { open: 1265, high: 1270, low: 1240, close: 1250, volume: 831_500 },
  3: { open: 900, high: 910, low: 895, close: 900, volume: 302_000 },
  4: { open: 3100, high: 3140, low: 3080, close: 3120, volume: 560_200 },
};

// ASUMSI: volume is in shares. The contract only says `volume: integer`.
const BASE_VOLUME = { 1: 900_000, 2: 650_000, 3: 250_000, 4: 480_000 };

const money = (rupiah) => `${rupiah}.00`;

function buildBars(instrumentId) {
  const tick = Number(TICK_NUMBERS[instrumentId]);
  const closes = CLOSES[instrumentId];
  const today = TODAY[instrumentId];

  return TRADING_DAYS.map((sessionDate, index) => {
    const isToday = index === TRADING_DAYS.length - 1;
    const close = isToday ? today.close : closes[index];
    const previousClose = index === 0 ? close : closes[index - 1];
    const open = isToday ? today.open : previousClose;
    const high = isToday ? today.high : Math.max(open, close) + tick * (index % 3);
    const low = isToday ? today.low : Math.min(open, close) - tick * ((index + 1) % 3);
    const volume = isToday ? today.volume : BASE_VOLUME[instrumentId] + ((index * 37) % 11) * 12_500;
    const limits = priceLimitsFor(money(previousClose), TICK_SIZES[instrumentId]);
    // ASUMSI: turnover = volume × close. The simulator's own turnover rule is NOT DOCUMENTED.
    const turnover = minorToMoney(BigInt(volume) * moneyToMinor(money(close)));

    return {
      sessionDate,
      open: money(open),
      high: money(high),
      low: money(low),
      close: money(close),
      previousClose: money(previousClose),
      lowerLimit: limits.lowerLimit,
      upperLimit: limits.upperLimit,
      volume,
      turnover,
      isFinal: !isToday,
      // ASUMSI: revisionNo and availableAt of finished sessions (16.30 WIB) are invented.
      revisionNo: isToday ? 14 : 1,
      availableAt: isToday ? QUOTE_OBSERVED_AT : `${sessionDate}T09:30:00Z`,
    };
  });
}

const TICK_NUMBERS = Object.fromEntries(Object.entries(TICK_SIZES).map(([id, tick]) => [id, tick.split('.')[0]]));

/** Bars per instrument id, oldest first. */
export const barsByInstrument = deepFreeze(Object.fromEntries(instruments.map(({ instrumentId }) => [instrumentId, buildBars(instrumentId)])));

/** The start of every trading minute of today up to the newest quote: 09.00–12.00 and from 13.30 WIB. */
function minutesOfToday() {
  const starts = [];
  const at = (clock) => Date.parse(`${MOCK_TODAY}T${clock}:00Z`);
  for (const [from, to] of [[at('02:00'), at('05:00')], [at('06:30'), Date.parse(QUOTE_OBSERVED_AT) + 1]]) for (let time = from; time < to; time += 60_000) starts.push(time);
  return starts;
}

/** Today by minute (GET /api/v1/instruments/{id}/minute-bars). ASUMSI: an invented path that opens, tops, bottoms and closes where today's daily bar does. */
function buildMinuteBars(instrumentId) {
  const tick = TICK_NUMBERS[instrumentId];
  const { open, high, low, close } = TODAY[instrumentId];
  const starts = minutesOfToday();
  const stops = [open, low, high, close];
  const onStep = (price) => Math.min(high, Math.max(low, Math.round(price / tick) * tick));
  const priceAt = (index) => {
    const way = (index / starts.length) * (stops.length - 1);
    const leg = Math.min(stops.length - 2, Math.floor(way));
    const isStop = Number.isInteger(way);
    return onStep(stops[leg] + (stops[leg + 1] - stops[leg]) * (way - leg) + (isStop ? 0 : Math.sin(index * 0.6) * tick * 0.9));
  };
  return starts.map((time, index) => {
    const [first, last] = [priceAt(index), priceAt(index + 1)];
    return {
      startsAt: new Date(time).toISOString(),
      open: money(first),
      high: money(onStep(Math.max(first, last) + (index % 4 === 0 ? Number(tick) : 0))),
      low: money(onStep(Math.min(first, last) - (index % 5 === 0 ? Number(tick) : 0))),
      close: money(last),
      isFinal: time + 60_000 <= Date.parse(MOCK_NOW),
    };
  });
}

export const minuteBarsByInstrument = deepFreeze(Object.fromEntries(instruments.map(({ instrumentId }) => [instrumentId, buildMinuteBars(instrumentId)])));

/** The response timestamp of the bars route. */
export const BARS_AS_OF = MOCK_NOW;
