/**
 * The ranges of the chart (FigCraft: 1 bln, 3 bln, 6 bln, 1 thn) and how each becomes the queries the contract has (Batch 10c).
 *
 * Which day is "today" is the SERVER's to say, never this device's (Batch 10c follow-up): a request with no `from` and no `to` is answered by the contract as the 30 days
 * up to today (Jakarta, server clock), and the answer carries the `to` it used. So:
 *
 *   1 bln   the default request itself (no parameters): 30 days, no date computed here at all
 *   3 bln, 6 bln, 1 thn   `from` and `to` of that answer: `to` is the server's day, `from` is counted back from it
 *
 * A range counts calendar days with both ends included: 30, 90, 180 and 365 days, so the longest is 364 days apart. The backend refuses a range 366 or more days apart
 * (and the contract says at most 366 days), so a range here is always inside the limit, whatever the device clock says, because the device clock is not involved.
 *
 * These are the ranges of the 1-day candles. The 1-minute candles have their own (MINUTE_RANGES): a part of the newest trading day, cut from one answer.
 */
export const CHART_RANGES = Object.freeze([
  Object.freeze({ id: '1m', label: '1 bln', long: '1 bulan', days: 30 }),
  Object.freeze({ id: '3m', label: '3 bln', long: '3 bulan', days: 90 }),
  Object.freeze({ id: '6m', label: '6 bln', long: '6 bulan', days: 180 }),
  Object.freeze({ id: '1y', label: '1 thn', long: '1 tahun', days: 365 }),
]);
/** How much time one candle holds. */
export const CANDLE_SIZES = Object.freeze(['minute', 'day']);
/** The last `bars` minutes that have a price (so the lunch break leaves no hole); Infinity is the whole trading day. */
export const MINUTE_RANGES = Object.freeze([
  Object.freeze({ id: 'h1', bars: 60 }),
  Object.freeze({ id: 'h3', bars: 180 }),
  Object.freeze({ id: 'session', bars: Infinity }),
]);
export const DEFAULT_RANGE_ID = '1m';
export const MAX_RANGE_DAYS = 366; // the contract: at most 366 days per request (inclusive, so at most 365 days apart)

export const rangeById = (id) => CHART_RANGES.find((range) => range.id === id) ?? CHART_RANGES[0];

/** Whether the range is the contract's own default (30 days up to today): it needs no date from us. */
export const isDefaultRange = (range) => range.id === DEFAULT_RANGE_ID;

/** "YYYY-MM-DD" minus `days` calendar days, with no time zone involved (UTC arithmetic on a date-only value). */
export function shiftBusinessDate(date, days) {
  return new Date(Date.parse(`${date}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
}

/** The `from` of a range that ends on `serverToday` (the `to` the server answered): `days` days counted with that day included. */
export const rangeFrom = (range, serverToday) => shiftBusinessDate(serverToday, range.days - 1);
