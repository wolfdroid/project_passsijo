/**
 * Validasi form order beli dan jual (guide §12.2, §13.1, §13.4). Fungsi murni, tanpa React.
 *
 * Validasi klien hanya UX; server yang menentukan. Semua uang dihitung dalam sen BigInt.
 * Kode isu sama dengan `details[].issue` dari server supaya pesannya satu sumber.
 */
import { fromCents, toCents } from './money';
import { tickForPrice } from './market';

/** Nilai order maksimum per order (guide §13.4). */
export const MAX_ORDER_VALUE = '1000000000.00';

/** Batas panjang isian supaya BigInt tidak menerima angka yang jelas tidak masuk akal. */
export const PRICE_MAX_DIGITS = 9;
export const LOTS_MAX_DIGITS = 7;

/**
 * Sisakan angka saja (titik ribuan dan karakter lain dibuang). Hasil tetap string. Sen yang ikut tertempel
 * ("1.000.000,00") dibuang bersama komanya; kalau tidak, jumlahnya menjadi seratus kali lipat.
 * @param {string} text
 * @param {number} maxDigits
 * @returns {string}
 */
export function onlyDigits(text, maxDigits) {
  return String(text ?? '')
    .replace(/,\d{0,2}\s*$/, '')
    .replace(/\D/g, '')
    .replace(/^0+(?=\d)/, '')
    .slice(0, maxDigits);
}

/** "5500" (rupiah bulat) → 550000n sen. Null bila kosong. */
function rupiahDigitsToCents(digits) {
  return digits ? BigInt(digits) * 100n : null;
}

/** Fraksi harga dalam sen untuk harga (sen) ini, atau null bila aturan tidak ada. */
function tickCents(stepRules, cents) {
  const tick = tickForPrice(stepRules, fromCents(cents));
  return tick == null ? null : BigInt(tick) * 100n;
}

/**
 * Harga sah terdekat di bawah dan di atas harga ini.
 * @returns {{ below: bigint, above: bigint } | null}
 */
function nearestSteps(stepRules, cents) {
  const tick = tickCents(stepRules, cents);
  if (tick == null) return null;
  const below = cents - (cents % tick);
  const belowTick = tickCents(stepRules, below) ?? tick;
  return { below, above: cents % tick === 0n ? cents : below + belowTick };
}

/**
 * Harga berikutnya untuk tombol tambah/kurang: naik/turun satu fraksi, atau ke fraksi terdekat
 * bila harga belum sah. Hasil berupa angka rupiah (string).
 *
 * @param {any} stepRules `priceStepRules` dari GET /instruments/{id}
 * @param {string} priceDigits
 * @param {1|-1} direction
 * @returns {string}
 */
export function stepPrice(stepRules, priceDigits, direction) {
  const cents = rupiahDigitsToCents(priceDigits) ?? 0n;
  const minimum = tickCents(stepRules, 0n) ?? 100n;
  if (cents <= 0n) return String(minimum / 100n);
  const steps = nearestSteps(stepRules, cents);
  if (!steps) {
    const next = cents + BigInt(direction) * 100n;
    return String((next < 100n ? 100n : next) / 100n);
  }
  const isOnStep = steps.below === cents;
  let next;
  if (direction === 1) next = isOnStep ? cents + (tickCents(stepRules, cents) ?? 100n) : steps.above;
  else next = isOnStep ? cents - (tickCents(stepRules, cents - 1n) ?? 100n) : steps.below;
  if (next < minimum) next = minimum;
  return String(next / 100n);
}

/**
 * Jumlah lot berikutnya untuk tombol tambah/kurang. Minimal 1 lot.
 * @param {string} lotsDigits
 * @param {1|-1} direction
 * @returns {string}
 */
export function stepLots(lotsDigits, direction) {
  const lots = lotsDigits ? BigInt(lotsDigits) : 0n;
  const next = lots + BigInt(direction);
  return String(next < 1n ? 1n : next).slice(0, LOTS_MAX_DIGITS);
}

/**
 * @typedef {{ code: string, tick?: string, below?: string, above?: string, lower?: string, upper?: string,
 *   value?: string, buyingPower?: string, max?: string, sellableLots?: string }} OrderIssue
 * @typedef {{ priceIssue: OrderIssue|null, lotsIssue: OrderIssue|null, isValid: boolean,
 *   tick: string|null, quantity: number|null, value: string|null, limitPrice: string|null }} BuyOrderCheck
 */

/**
 * Validasi order beli. Pembungkus `checkOrder` dengan side BUY.
 * @param {Omit<Parameters<typeof checkOrder>[0], 'side'>} input
 * @returns {BuyOrderCheck}
 */
export function checkBuyOrder(input) {
  return checkOrder({ ...input, side: 'BUY' });
}

/**
 * Validasi sebagai derived state (guide §12.2): lot, fraksi harga, batas harga, nilai maksimum, lalu
 * daya beli (BUY) atau saham yang bisa dijual (SELL, `sellableQuantity` dari /positions: saham
 * yang dimiliki dan tidak ditahan). Biaya tidak dihitung di sini (tarif tidak boleh di-hardcode, guide §13.4),
 * jadi lolos daya beli di sini belum berarti lolos di server.
 *
 * @param {object} input
 * @param {'BUY'|'SELL'} input.side
 * @param {string} input.priceDigits Harga limit dalam rupiah bulat (string angka).
 * @param {string} input.lotsDigits Jumlah lot (string angka).
 * @param {number} input.lotSize Lembar per lot dari instrumen.
 * @param {any} [input.stepRules] `priceStepRules` dari server. Tanpa aturan, fraksi tidak dicek.
 * @param {{ lower: string, upper: string } | null} [input.limits] Batas harga yang berlaku. Null: dicek server.
 * @param {string|null} [input.buyingPower] BUY: dari GET /cash. Null: dicek server.
 * @param {number|null} [input.sellableQuantity] SELL: lembar yang bisa dijual. Null: dicek server.
 * @param {string} [input.maxOrderValue]
 * @returns {BuyOrderCheck}
 */
export function checkOrder({
  side,
  priceDigits,
  lotsDigits,
  lotSize,
  stepRules,
  limits = null,
  buyingPower = null,
  sellableQuantity = null,
  maxOrderValue = MAX_ORDER_VALUE,
}) {
  const priceCents = rupiahDigitsToCents(priceDigits);
  const lots = lotsDigits ? BigInt(lotsDigits) : null;
  let priceIssue = null;
  let lotsIssue = null;
  let tick = null;

  if (priceCents === null) priceIssue = { code: 'PRICE_REQUIRED' };
  else if (priceCents <= 0n) priceIssue = { code: 'PRICE_ZERO' };
  else {
    const tickValue = tickCents(stepRules, priceCents);
    tick = tickValue == null ? null : fromCents(tickValue);
    const steps = nearestSteps(stepRules, priceCents);
    const lower = toCents(limits?.lower ?? null);
    const upper = toCents(limits?.upper ?? null);
    if (steps && steps.below !== priceCents) {
      priceIssue = { code: 'INVALID_PRICE_STEP', tick, below: fromCents(steps.below), above: fromCents(steps.above) };
    } else if (lower !== null && upper !== null && (priceCents < lower || priceCents > upper)) {
      priceIssue = { code: 'PRICE_OUTSIDE_LIMIT', lower: limits.lower, upper: limits.upper };
    }
  }

  if (lots === null) lotsIssue = { code: 'LOTS_REQUIRED' };
  else if (lots <= 0n) lotsIssue = { code: 'LOTS_ZERO' };

  const shares = lots !== null && lots > 0n ? lots * BigInt(lotSize) : null;
  const valueCents = shares !== null && priceCents !== null && priceCents > 0n ? shares * priceCents : null;
  const value = valueCents === null ? null : fromCents(valueCents);

  if (!lotsIssue && valueCents !== null) {
    const max = toCents(maxOrderValue);
    const power = toCents(buyingPower);
    if (max !== null && valueCents > max) lotsIssue = { code: 'ORDER_VALUE_TOO_LARGE', value, max: maxOrderValue };
    else if (side === 'BUY' && power !== null && valueCents > power) {
      lotsIssue = { code: 'INSUFFICIENT_BUYING_POWER', value, buyingPower };
    } else if (side === 'SELL' && sellableQuantity !== null && shares > BigInt(sellableQuantity)) {
      lotsIssue = { code: 'INSUFFICIENT_SHARES', sellableLots: String(BigInt(sellableQuantity) / BigInt(lotSize)) };
    }
  }

  return {
    priceIssue,
    lotsIssue,
    isValid: !priceIssue && !lotsIssue,
    tick,
    quantity: shares === null ? null : Number(shares),
    value,
    limitPrice: priceCents === null || priceCents <= 0n ? null : fromCents(priceCents),
  };
}

/**
 * Batas harga sesi yang akan menerima order, untuk cek klien. Berlaku sampai sesi itu tutup, karena order
 * setelahnya masuk ke sesi berikutnya yang batasnya berbeda.
 *
 * @param {{ lowerLimit?: string|null, upperLimit?: string|null, sessionDate?: string } | null | undefined} source
 *   Bar hari ini, atau jawaban GET /orders/estimate.
 * @param {string|null|undefined} validUntil Jam tutup sesi itu (UTC).
 * @param {number} [now]
 * @returns {{ lower: string, upper: string, sessionDate: string } | null}
 */
export function activePriceLimits(source, validUntil, now = Date.now()) {
  if (!source?.lowerLimit || !source?.upperLimit) return null;
  const ends = Date.parse(validUntil ?? '');
  if (Number.isNaN(ends) || now >= ends) return null;
  return { lower: source.lowerLimit, upper: source.upperLimit, sessionDate: source.sessionDate };
}

/**
 * Lot terbanyak untuk pilihan cepat "Maks" (BigInt, tanpa pembulatan ke atas).
 * Beli: daya beli ÷ (harga × lembar per lot), dibatasi nilai order maksimum; biaya belum dihitung,
 * jadi server tetap memeriksa di Tinjau. Jual: lembar yang bisa dijual ÷ lembar per lot.
 *
 * @param {{ side: 'BUY'|'SELL', priceDigits: string, lotSize: number,
 *   buyingPower?: string|null, sellableQuantity?: number|null }} input
 * @returns {string|null} Jumlah lot (string), atau null bila belum bisa dihitung atau kurang dari 1 lot.
 */
export function maxLots({ side, priceDigits, lotSize, buyingPower = null, sellableQuantity = null }) {
  const size = BigInt(lotSize || 0);
  if (size <= 0n) return null;
  let lots;
  if (side === 'SELL') {
    if (sellableQuantity == null) return null;
    lots = BigInt(Math.floor(sellableQuantity)) / size;
  } else {
    const price = rupiahDigitsToCents(priceDigits);
    const cash = toCents(buyingPower);
    if (price === null || price <= 0n || cash === null || cash <= 0n) return null;
    const cap = toCents(MAX_ORDER_VALUE);
    const budget = cash < cap ? cash : cap;
    lots = budget / (price * size);
  }
  if (lots < 1n) return null;
  return String(lots).slice(0, LOTS_MAX_DIGITS);
}
