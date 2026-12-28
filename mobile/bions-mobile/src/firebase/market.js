/**
 * Pasar sintetis untuk mode Firebase. Tidak ada worker yang menulis harga, jadi harga dihitung dari tanggal dan jam:
 * setiap HP mendapat angka yang sama tanpa menyimpan apa pun. Semua fungsi murni; `now` dalam milidetik.
 *
 * Aturannya mengikuti backend: 1 lot 100 lembar, fraksi harga per rentang, batas harian 5%, T+2, dan jam bursa
 * Senin–Kamis 09.00–12.00 dan 13.30–15.50, Jumat 09.00–11.30 dan 14.00–15.50 WIB.
 */
import { fromCents } from '../utils/money';
import { jakartaDate, matchesSearch } from '../utils/market';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const FIRST_DATE = '2025-01-02';
const KNOT_MINUTES = 20;
const MAX_QUOTE_AGE_SECONDS = 120;
/** Libur bertanggal tetap. Ini kalender simulasi, bukan kalender bursa yang sebenarnya. */
const HOLIDAYS = ['01-01', '05-01', '06-01', '08-17', '12-25', '12-31'];
const BANDS = [{ below: 200, tick: 1 }, { below: 500, tick: 2 }, { below: 2000, tick: 5 }, { below: 5000, tick: 10 }, { tick: 25 }];
const BASE_PRICE = { 1: 5500, 2: 1250, 3: 640, 4: 3200 };

/** Kode, nama, dan logo yang sama dengan mode demo web. */
const INSTRUMENTS = [
  ['BNSA', 'PT Bank Nusa Sentosa Tbk (SIM)'],
  ['BMDK', 'PT Bank Mandala Kencana Tbk (SIM)'],
  ['TLNK', 'PT Telenusa Indonesia Tbk (SIM)'],
  ['PNGN', 'PT Pangan Nusantara Tbk (SIM)'],
].map(([symbol, name], index) => ({
  instrumentId: index + 1,
  symbol,
  name,
  status: 'ACTIVE',
  assetType: 'EQUITY',
  currency: 'IDR',
  venueCode: 'SIMX',
  lotSize: 100,
  settlementDays: 2,
}));

const iso = (millis) => new Date(millis).toISOString();
const at = (date, time) => Date.parse(`${date}T${time}:00+07:00`);
const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();
const money = (rupiah) => fromCents(BigInt(rupiah) * 100n);

const isTradingDay = (date) => weekday(date) % 6 !== 0 && !HOLIDAYS.includes(date.slice(5));

/** Hari bursa ke-`count` setelah tanggal ini. */
export function tradingDayAfter(date, count = 1) {
  let next = date;
  for (let left = count; left > 0; ) {
    next = addDays(next, 1);
    if (isTradingDay(next)) left -= 1;
  }
  return next;
}

/** Jam buka hari itu, saat saham dan dana diserahterimakan. */
export const opensAt = (date) => at(date, '09:00');
export const closesAt = (date) => at(date, '16:00');

/** Rentang harga bergerak: [mulai, selesai]. */
const matchingSpans = (date) =>
  weekday(date) === 5
    ? [[at(date, '09:00'), at(date, '11:30')], [at(date, '14:00'), at(date, '15:50')]]
    : [[at(date, '09:00'), at(date, '12:00')], [at(date, '13:30'), at(date, '15:50')]];

export function sessionOn(date) {
  if (!isTradingDay(date)) return { sessionDate: date, isTradingDay: false, opensAt: null, closesAt: null, phases: [] };
  const [first, second] = matchingSpans(date);
  const phase = (phaseCode, start, end, acceptsOrders, allowsMatching) => ({
    phaseCode, startsAt: iso(start), endsAt: iso(end), acceptsOrders, allowsMatching,
  });
  return {
    sessionDate: date,
    isTradingDay: true,
    opensAt: iso(opensAt(date)),
    closesAt: iso(closesAt(date)),
    phases: [
      phase('PRE_OPENING', at(date, '08:45'), first[0], true, false),
      phase('SESSION_1', ...first, true, true),
      phase('BREAK', first[1], second[0], true, false),
      phase('SESSION_2', ...second, true, true),
      phase('PRE_CLOSING', second[1], closesAt(date), false, false),
      phase('POST_TRADING', closesAt(date), at(date, '16:15'), false, false),
    ],
  };
}

/** Sesi tempat order yang dikirim sekarang berlaku. Di luar jam terima order, ia mengantre untuk sesi berikutnya. */
export function orderSession(now) {
  const today = jakartaDate(now);
  if (isTradingDay(today) && now < matchingSpans(today)[1][1]) {
    return { sessionDate: today, isAccepting: now >= at(today, '08:45') };
  }
  return { sessionDate: tradingDayAfter(today), isAccepting: false };
}

// ------------------------------------------------------------------------------------------------------- harga

/** Bilangan acak semu 32-bit yang selalu sama untuk masukan yang sama. */
export function hash(...parts) {
  let value = 2166136261;
  for (const char of parts.join('|')) value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  value = Math.imul(value ^ (value >>> 16), 2246822507);
  value = Math.imul(value ^ (value >>> 13), 3266489909);
  return (value ^ (value >>> 16)) >>> 0;
}

export const tickAt = (rupiah) => BANDS.find((band) => band.below === undefined || rupiah < band.below).tick;
const toStep = (value, round = Math.round) => {
  const tick = tickAt(value);
  return round(value / tick) * tick;
};
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

const history = new Map(); // instrumentId -> Map(tanggal -> hari), diisi maju dari FIRST_DATE

/** Penutupan sebelumnya, batas harga, dan penutupan satu hari bursa. */
export function dayOf(instrumentId, date) {
  if (date < FIRST_DATE || !isTradingDay(date)) return null;
  if (!history.has(instrumentId)) history.set(instrumentId, { days: new Map(), last: null });
  const known = history.get(instrumentId);
  while (!known.days.has(date)) {
    const next = known.last ? tradingDayAfter(known.last.date) : FIRST_DATE;
    const base = BASE_PRICE[instrumentId];
    const previous = known.last?.close ?? base;
    const lower = toStep((previous * 95) / 100, Math.floor);
    const upper = toStep((previous * 105) / 100, Math.ceil);
    const move = ((hash(instrumentId, next, 'close') % 401) - 200) / 10000 + ((base - previous) / base) * 0.04;
    known.last = { date: next, previous, lower, upper, close: clamp(toStep(previous * (1 + move)), lower, upper) };
    known.days.set(next, known.last);
  }
  return known.days.get(date);
}

const matchingMinutes = (date) => matchingSpans(date).reduce((sum, [start, end]) => sum + (end - start) / MINUTE, 0);

/** Menit bursa ke-`index` → waktu. Indeks terakhir adalah harga penutupan. */
function minuteTime(date, index) {
  const [first, second] = matchingSpans(date);
  const firstLength = (first[1] - first[0]) / MINUTE;
  return index < firstLength ? first[0] + index * MINUTE : second[0] + (index - firstLength) * MINUTE;
}

/** Menit bursa terakhir yang sudah lewat, atau -1 sebelum pembukaan. */
function minuteIndex(date, now) {
  const [first, second] = matchingSpans(date);
  if (now < first[0]) return -1;
  const firstLength = (first[1] - first[0]) / MINUTE;
  if (now < second[0]) return Math.min(firstLength - 1, Math.floor((now - first[0]) / MINUTE));
  return Math.min(matchingMinutes(date), firstLength + Math.floor((now - second[0]) / MINUTE));
}

function rawPriceAt(instrumentId, day, index) {
  const total = matchingMinutes(day.date);
  const knots = Math.ceil(total / KNOT_MINUTES);
  const knot = (k) => {
    const trend = day.previous + ((day.close - day.previous) * k) / knots;
    return k >= knots ? day.close : trend + (((hash(instrumentId, day.date, k) % 161) - 80) / 10000) * day.previous;
  };
  const k = Math.floor(index / KNOT_MINUTES);
  if (index >= total) return day.close;
  const from = knot(k);
  return from + ((knot(k + 1) - from) * (index - k * KNOT_MINUTES)) / KNOT_MINUTES;
}
const priceAt = (instrumentId, day, index) => clamp(toStep(rawPriceAt(instrumentId, day, index)), day.lower, day.upper);

/** Harga terakhir yang sudah tercatat. */
function latest(instrumentId, now) {
  let date = jakartaDate(now);
  while (!isTradingDay(date) || minuteIndex(date, now) < 0) date = addDays(date, -1);
  const index = minuteIndex(date, now);
  const day = dayOf(instrumentId, date);
  return { day, price: priceAt(instrumentId, day, index), at: minuteTime(date, index) };
}

/**
 * Menit pertama di sesi `date`, sesudah `after` sampai `now`, yang memenuhi harga limit.
 * @returns {{ price: number, at: number } | null}
 */
export function firstMatch({ instrumentId, date, side, limit, after, now }) {
  const day = dayOf(instrumentId, date);
  const total = matchingMinutes(date);
  for (let index = Math.max(0, minuteIndex(date, after)); index < total; index += 1) {
    const time = minuteTime(date, index);
    if (time > now) return null;
    if (time <= after) continue;
    const price = priceAt(instrumentId, day, index);
    if (side === 'BUY' ? price <= limit : price >= limit) return { price, at: time };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------- jawaban endpoint

export const findInstrument = (instrumentId) => INSTRUMENTS.find((item) => item.instrumentId === instrumentId) ?? null;
/** Data yang tersimpan sebelum 26 Des 2026 masih menyebut DEMO-A sampai DEMO-D. */
export const currentNames = (text) => text.replace(/DEMO-([A-D])/g, (_, letter) => INSTRUMENTS['ABCD'.indexOf(letter)].symbol);
export const isSymbol = (symbol) => INSTRUMENTS.some((item) => item.symbol === symbol);

export function quoteOf(instrumentId, now) {
  const { price, day, at: observed } = latest(instrumentId, now);
  const today = jakartaDate(now);
  const isOpen = isTradingDay(today) && now >= opensAt(today) && now < closesAt(today);
  return {
    instrumentId,
    symbol: findInstrument(instrumentId).symbol,
    synthetic: true,
    lastPrice: money(price),
    bidPrice: money(clamp(price - tickAt(price - 1), day.lower, price)),
    askPrice: money(clamp(price + tickAt(price), price, day.upper)),
    observedAt: iso(observed),
    tradingStatus: isOpen ? 'TRADING' : 'CLOSED',
    isStale: now - observed > MAX_QUOTE_AGE_SECONDS * 1000,
    maxQuoteAgeSeconds: MAX_QUOTE_AGE_SECONDS,
  };
}

export function listInstruments(term, now) {
  return INSTRUMENTS.filter((item) => !term || matchesSearch(item, term)).map((item) => {
    const { day, price } = latest(item.instrumentId, now);
    return { ...item, latestDay: { sessionDate: day.date, lastPrice: money(price), previousClose: money(day.previous) } };
  });
}

export const instrumentDetail = (instrumentId) => ({ ...findInstrument(instrumentId), priceStepRules: { bands: BANDS } });

function barOf(instrumentId, date, now) {
  const day = dayOf(instrumentId, date);
  const index = minuteIndex(date, now);
  const bar = {
    sessionDate: date, open: null, high: null, low: null, close: null, previousClose: money(day.previous),
    lowerLimit: money(day.lower), upperLimit: money(day.upper), volume: 0, isFinal: now >= closesAt(date),
  };
  if (index < 0) return bar;
  // Di antara dua titik harganya lurus, jadi titik-titik itu dan menit terakhir cukup untuk tertinggi dan terendah.
  const prices = [];
  let lots = 0;
  for (let minute = 0; minute < index; minute += KNOT_MINUTES) {
    prices.push(priceAt(instrumentId, day, minute));
    lots += 200 + (hash(instrumentId, date, minute, 'volume') % 1800);
  }
  prices.push(priceAt(instrumentId, day, index));
  return {
    ...bar, open: money(prices[0]), high: money(Math.max(...prices)), low: money(Math.min(...prices)),
    close: money(prices[prices.length - 1]), volume: lots * 100,
  };
}

/** Hari bursa terakhir per menit; harga bergerak dari menit ke menit, jadi penutupan terakhir = harga di quoteOf. */
export function minuteBarsOf(instrumentId, now) {
  const { day } = latest(instrumentId, now);
  const index = minuteIndex(day.date, now);
  const total = matchingMinutes(day.date);
  const data = [];
  for (let minute = 0; minute <= Math.min(index, total - 1); minute += 1) {
    const open = priceAt(instrumentId, day, minute);
    const close = priceAt(instrumentId, day, Math.min(index, minute + 1));
    const startsAt = minuteTime(day.date, minute);
    data.push({
      startsAt: iso(startsAt), open: money(open), high: money(Math.max(open, close)), low: money(Math.min(open, close)),
      close: money(close), isFinal: startsAt + MINUTE <= now,
    });
  }
  return { sessionDate: day.date, data };
}

export function barsOf(instrumentId, from, to, now) {
  const today = jakartaDate(now);
  const last = to < today ? to : today;
  const bars = [];
  for (let date = from < FIRST_DATE ? FIRST_DATE : from; date <= last; date = addDays(date, 1)) {
    if (isTradingDay(date)) bars.push(barOf(instrumentId, date, now));
  }
  return bars;
}
