import { isValidBusinessDate, parseUtcInstant } from './dates.js';
import { isValidId } from './identifiers.js';
import { isCanonicalMoney, moneyToMinor } from './money.js';
import { normalizePriceSteps } from './priceSteps.js';

/**
 * Pure helpers that turn the untrusted answers of the market endpoints into small, checked shapes (Batch 10b).
 * Source of the contract: backend/docs/openapi.yaml (read only): GET /instruments (page, pageSize, total), GET /instruments/{id}, GET /instruments/{id}/quote, GET /market/sessions/today.
 * Anything the contract does not give is dropped; a field that must be there but is missing or of the wrong kind makes the whole answer unreadable
 * (TypeError), never a guess. Money stays a canonical string; a nullable field stays null (never zero).
 *
 * The price steps (`priceStepRules`, schema PriceStepRules) are read on the single-instrument route only. Not taken on purpose: `priceLimit` (it is a method, not a range: today's limits come with the daily bar and with the
 * order estimate), bid and ask (no screen needs them).
 *
 * No React, no store, no network.
 */

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const MAX_PAGE_SIZE = 100;
const INSTRUMENT_STATUSES = ['ACTIVE', 'SUSPENDED', 'DELISTED'];
const TRADING_STATUSES = ['TRADING', 'HALTED', 'SUSPENDED', 'CLOSED'];

function fail(message) {
  throw new TypeError(`Invalid market data: ${message}`);
}

function object(value, name) {
  if (!isObject(value)) fail(`${name} must be an object`);
  return value;
}

function id(value, name) {
  if (isValidId(value)) return value;
  return fail(`${name} must be a positive whole number`);
}

function text(value, name, max = 400) {
  if (typeof value !== 'string' || value.length === 0 || value.length > max) fail(`${name} must be text`);
  return value;
}

function oneOf(value, name, allowed) {
  if (!allowed.includes(value)) fail(`${name} is not a known value`);
  return value;
}

function wholeOrNull(value, name, { min = 0 } = {}) {
  if (value === null || value === undefined) return null;
  if (!Number.isSafeInteger(value) || value < min) fail(`${name} must be a whole number`);
  return value;
}

/** One Instrument (list item or single route). `lotSize` and `settlementDays` stay null when the contract says null. */
function instrumentOf(item) {
  const instrument = object(item, 'instrument');
  return {
    instrumentId: id(instrument.instrumentId, 'instrumentId'),
    symbol: text(instrument.symbol, 'symbol', 40),
    name: text(instrument.name, 'name', 200),
    status: oneOf(instrument.status, 'status', INSTRUMENT_STATUSES),
    lotSize: wholeOrNull(instrument.lotSize, 'lotSize', { min: 1 }),
    settlementDays: wholeOrNull(instrument.settlementDays, 'settlementDays'),
  };
}

/** `latestDay` of a list item: the figures of the stock's newest trading day. Null when the stock has no daily bar yet; a price it does not have stays null. Volume is in shares. */
function latestDayOf(value) {
  if (value === null || value === undefined) return null;
  const day = object(value, 'latestDay');
  const [previousClose, high, low] = ['previousClose', 'high', 'low'].map((name) => {
    const price = day[name] ?? null;
    if (price !== null && !isCanonicalMoney(price)) fail(`${name} must be money`);
    return price;
  });
  return { previousClose, high, low, volume: wholeOrNull(day.volume, 'volume') };
}

/** GET /instruments?page&pageSize&q -> the page of instruments and the paging the server reports. */
export function normalizeInstrumentPage(body) {
  const data = object(body, 'instrument page');
  if (!Array.isArray(data.data)) fail('data must be a list');
  const page = data.page;
  const pageSize = data.pageSize;
  if (!Number.isSafeInteger(page) || page < 1) fail('page must be a whole number of at least 1');
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) fail('pageSize must be a whole number from 1 to 100');
  const total = data.total;
  if (!Number.isSafeInteger(total) || total < 0) fail('total must be a whole number');
  const items = data.data.map((item) => ({ ...instrumentOf(item), latestDay: latestDayOf(item.latestDay) }));
  if (items.length > pageSize) fail('a page holds more than pageSize instruments');
  if (new Set(items.map((item) => item.instrumentId)).size !== items.length) fail('an instrument is listed twice');
  return { items, page, pageSize, total };
}

/** GET /instruments/{id}: the instrument with its price steps (null when the server has no rule in force). */
export function normalizeInstrument(body) {
  return { ...instrumentOf(body), priceSteps: normalizePriceSteps(body.priceStepRules) };
}

/** GET /instruments/{id}/quote -> the last price and how fresh it is. There is no change or percentage field in the contract. */
export function normalizeQuote(body) {
  const quote = object(body, 'quote');
  if (!isCanonicalMoney(quote.lastPrice)) fail('lastPrice must be money');
  if (typeof quote.observedAt !== 'string' || parseUtcInstant(quote.observedAt) === null) fail('observedAt must be a UTC instant');
  if (typeof quote.isStale !== 'boolean') fail('isStale must be true or false');
  return {
    instrumentId: id(quote.instrumentId, 'instrumentId'),
    symbol: text(quote.symbol, 'symbol', 40),
    lastPrice: quote.lastPrice,
    observedAt: quote.observedAt,
    tradingStatus: oneOf(quote.tradingStatus, 'tradingStatus', TRADING_STATUSES),
    isStale: quote.isStale,
    ageSeconds: wholeOrNull(quote.ageSeconds, 'ageSeconds'),
    maxQuoteAgeSeconds: wholeOrNull(quote.maxQuoteAgeSeconds, 'maxQuoteAgeSeconds'),
  };
}

/**
 * GET /market/sessions/today -> do prices move right now (`isMatching`), and how long until the next phase starts or this one ends (`msToNextPhase`, null when none is left today).
 * Both on the SERVER's clock (`asOf`). A day without trading has no phases.
 */
export function normalizeMarketPhase(body) {
  const day = object(body, 'trading day');
  const instant = (value, name) => parseUtcInstant(value)?.getTime() ?? fail(`${name} must be a UTC instant`);
  if (!Array.isArray(day.phases)) fail('phases must be a list');
  const now = instant(day.asOf, 'asOf');
  const phases = day.phases.map((item) => {
    const phase = object(item, 'phase');
    if (typeof phase.allowsMatching !== 'boolean') fail('allowsMatching must be true or false');
    return { startsAt: instant(phase.startsAt, 'startsAt'), endsAt: instant(phase.endsAt, 'endsAt'), allowsMatching: phase.allowsMatching };
  });
  const changes = phases.flatMap((phase) => [phase.startsAt, phase.endsAt]).filter((time) => time > now);
  return {
    isMatching: phases.some((phase) => phase.allowsMatching && phase.startsAt <= now && now < phase.endsAt),
    msToNextPhase: changes.length === 0 ? null : Math.min(...changes) - now,
  };
}

const MAX_BARS = 400; // the contract allows 366 days in one request
const MAX_MINUTES = 24 * 60; // one day

/** Open, high, low and close of one bar: all money that do not contradict each other, or all null. */
function pricesOf(bar) {
  const prices = ['open', 'high', 'low', 'close'].map((name) => {
    const value = bar[name];
    if (value === null || value === undefined) return null;
    if (!isCanonicalMoney(value)) fail(`${name} must be money`);
    return value;
  });
  const missing = prices.filter((price) => price === null).length;
  if (missing !== 0 && missing !== 4) fail('a bar with some prices missing');
  if (missing === 0) {
    const [o, h, l, c] = prices.map(moneyToMinor);
    if (l > h || l > o || l > c || h < o || h < c) fail('the prices of a bar contradict each other');
  }
  const [open, high, low, close] = prices;
  return { open, high, low, close };
}

/**
 * GET /instruments/{id}/minute-bars -> the one-minute bars of the newest trading day, oldest first. Every bar has its four prices (a minute without a price has no bar); no volume.
 * An empty list is an answer too: the stock has no price yet.
 */
export function normalizeMinuteBars(body) {
  const data = object(body, 'minute bars');
  if (!Array.isArray(data.data)) fail('data must be a list');
  if (data.data.length > MAX_MINUTES) fail('too many bars');
  const bars = data.data.map((item) => {
    const bar = object(item, 'bar');
    if (typeof bar.startsAt !== 'string' || parseUtcInstant(bar.startsAt) === null) fail('startsAt must be a UTC instant');
    const prices = pricesOf(bar);
    if (prices.close === null) fail('a minute without a price');
    if (typeof bar.isFinal !== 'boolean') fail('isFinal must be true or false');
    return { startsAt: bar.startsAt, ...prices, isFinal: bar.isFinal };
  });
  for (let index = 1; index < bars.length; index += 1) if (parseUtcInstant(bars[index].startsAt) <= parseUtcInstant(bars[index - 1].startsAt)) fail('the minutes are not in order');
  return { instrumentId: id(data.instrumentId, 'instrumentId'), bars };
}

/**
 * GET /instruments/{id}/bars -> the daily bars, oldest first (the server orders them; an answer that is not strictly ascending by date is sorted, and a date listed
 * twice is refused: the contract says only the newest revision of a day is returned). A bar is either complete (open, high, low, close all money) or has NO price
 * at all (the contract: "Prices are null on a day without any price yet"); a bar with some prices missing, or with prices that contradict each other (low above
 * open, close or high; high below open or close), makes the whole answer unreadable. Nothing is repaired, no price is generated, null never becomes zero.
 *
 * The answer also carries `from` and `to` (see the end): `to` is the server's own "today" when the request had no `to`.
 *
 * `volume` is a whole number the server gives as 0 when it has no volume (the backend maps an empty volume to 0), so 0 can not be told from "none".
 * Its unit is NOT in the OpenAPI contract (the database comment says shares): it is kept as a bare number.
 */
export function normalizeBars(body) {
  const data = object(body, 'bars');
  if (!Array.isArray(data.data)) fail('data must be a list');
  if (data.data.length > MAX_BARS) fail('too many bars');
  const bars = data.data.map((item) => {
    const bar = object(item, 'bar');
    if (typeof bar.sessionDate !== 'string' || !isValidBusinessDate(bar.sessionDate)) fail('sessionDate must be a business date');
    const { open, high, low, close } = pricesOf(bar);
    const previousClose = bar.previousClose === null || bar.previousClose === undefined ? null : bar.previousClose;
    if (previousClose !== null && !isCanonicalMoney(previousClose)) fail('previousClose must be money');
    const [lowerLimit, upperLimit] = ['lowerLimit', 'upperLimit'].map((name) => {
      const value = bar[name] ?? null;
      if (value !== null && !isCanonicalMoney(value)) fail(`${name} must be money`);
      return value;
    });
    if (lowerLimit !== null && upperLimit !== null && moneyToMinor(lowerLimit) > moneyToMinor(upperLimit)) fail('the price limits of a bar contradict each other');
    if (!Number.isSafeInteger(bar.volume) || bar.volume < 0) fail('volume must be a whole number');
    if (typeof bar.isFinal !== 'boolean') fail('isFinal must be true or false');
    return { sessionDate: bar.sessionDate, open, high, low, close, previousClose, lowerLimit, upperLimit, volume: bar.volume, isFinal: bar.isFinal };
  });
  bars.sort((a, b) => (a.sessionDate < b.sessionDate ? -1 : a.sessionDate > b.sessionDate ? 1 : 0));
  for (let index = 1; index < bars.length; index += 1) if (bars[index].sessionDate === bars[index - 1].sessionDate) fail('a session is listed twice');
  // `from` and `to` of the answer: the dates the server really used. When the request had no `to`, the contract's `to` is TODAY (Jakarta) on the SERVER's clock, so it is
  // the one documented source of the server's day; it stays null when the answer does not give a business date (the ranges that need it are then unavailable).
  const date = (value) => (typeof value === 'string' && isValidBusinessDate(value) ? value : null);
  const from = date(data.from);
  const to = date(data.to);
  const dated = from !== null && to !== null && from <= to; // both or neither: half an answer about the dates is not trusted
  return { instrumentId: id(data.instrumentId, 'instrumentId'), bars, from: dated ? from : null, to: dated ? to : null };
}

/**
 * GET /watchlists -> the customer's watchlists, oldest first, each with its items in their sort order and the newest quote of each (schemas Watchlist, WatchlistItem).
 * A watchlist belongs to the USER (the contract has no account or run on it). The quote of an item is the server's own, nested in the item, so a price can only ever belong to
 * the item it came with. `quote` is null when there is none, and `lastPrice` null when the quote has no price: both stay null (never zero). There is no previous close or
 * change on an item: none is made up. An item listed twice in one list, or a list with more items than the contract allows (50), makes the answer unreadable.
 */
const MAX_WATCHLISTS = 10;
const MAX_ITEMS = 50;

function watchQuote(value) {
  if (value === null || value === undefined) return null;
  const quote = object(value, 'quote');
  if (quote.lastPrice !== null && quote.lastPrice !== undefined && !isCanonicalMoney(quote.lastPrice)) fail('lastPrice must be money');
  if (typeof quote.observedAt !== 'string' || parseUtcInstant(quote.observedAt) === null) fail('observedAt must be a UTC instant');
  if (typeof quote.isStale !== 'boolean') fail('isStale must be true or false');
  return {
    lastPrice: quote.lastPrice ?? null,
    observedAt: quote.observedAt,
    tradingStatus: typeof quote.tradingStatus === 'string' ? text(quote.tradingStatus, 'tradingStatus', 40) : null,
    ageSeconds: wholeOrNull(quote.ageSeconds, 'ageSeconds'),
    isStale: quote.isStale,
  };
}

export function normalizeWatchlists(body) {
  const data = object(body, 'watchlists');
  if (!Array.isArray(data.data)) fail('data must be a list');
  if (data.data.length > MAX_WATCHLISTS) fail('too many watchlists');
  const lists = data.data.map((entry) => {
    const list = object(entry, 'watchlist');
    if (!Array.isArray(list.items)) fail('items must be a list');
    if (list.items.length > MAX_ITEMS) fail('too many items in a watchlist');
    const items = list.items.map((raw) => {
      const item = object(raw, 'watchlist item');
      return {
        instrumentId: id(item.instrumentId, 'instrumentId'),
        symbol: text(item.symbol, 'symbol', 40),
        name: text(item.name, 'name', 200),
        status: text(item.status, 'status', 40),
        quote: watchQuote(item.quote),
      };
    });
    if (new Set(items.map((item) => item.instrumentId)).size !== items.length) fail('an instrument is listed twice in a watchlist');
    return { watchlistId: id(list.watchlistId, 'watchlistId'), name: text(list.name, 'name', 200), items };
  });
  if (new Set(lists.map((list) => list.watchlistId)).size !== lists.length) fail('a watchlist is listed twice');
  return lists;
}
