/**
 * Akun simulasi di mode Firebase: kas, order, posisi, dan transfer milik satu pengguna. Fungsi murni atas data
 * dokumen `users/{uid}`; tidak ada jaringan di sini. Saldo tidak disimpan, tetapi selalu dihitung dari transfer dan
 * isian, jadi tidak bisa berselisih dengan riwayatnya.
 *
 * Paket Spark tidak punya Cloud Functions, sehingga tidak ada worker. Yang seharusnya dikerjakan worker (order
 * diterima, terisi, kedaluwarsa) dihitung `advance()` dari harga dan jam setiap kali data dibaca.
 *
 * Kode penolakan dan urutannya mengikuti POST /orders di backend.
 */
import { texts } from '../i18n/texts';
import { jakartaDate } from '../utils/market';
import { fromCents, toCents } from '../utils/money';
import { fail, invalid } from './failure';
import { closesAt, dayOf, findInstrument, firstMatch, opensAt, orderSession, quoteOf, tickAt, tradingDayAfter } from './market';

export const STARTING_CASH = '10000000.00';
const DAILY_TOP_UP_LIMIT = toCents('100000000.00');
const MAX_ORDER_VALUE = toCents('1000000000.00');
const FEE_PER_TEN_THOUSAND = 15n;
const ACKNOWLEDGE_MS = 2000;
const KEPT_OUTCOMES = 50;
const KEPT_NOTIFICATIONS = 100;
const OPEN = ['QUEUED', 'PENDING_ACK', 'WORKING'];
const MONEY = /^\d{1,15}\.\d{2}$/;

const iso = (millis) => new Date(millis).toISOString();
const feeOf = (value) => (value * FEE_PER_TEN_THOUSAND + 5000n) / 10000n;
const total = (values) => values.reduce((sum, value) => sum + value, 0n);
const isId = (value) => Number.isSafeInteger(value) && value > 0;

function nextId(user) {
  user.lastId = (user.lastId ?? 0) + 1;
  return user.lastId;
}

export function notify(user, now, { type, category, title, body, deepLink }) {
  const row = { notificationId: nextId(user), type, category, title, body, deepLink, readAt: null, createdAt: iso(now) };
  user.notifications = [row, ...(user.notifications ?? [])].slice(0, KEPT_NOTIFICATIONS);
}

/** Buka akun simulasi dengan modal awal virtual. */
export function openAccount(user, now) {
  user.account = {
    accountId: user.userId, label: 'Akun simulasi utama', createdAt: iso(now),
    paperRunId: 1, runNumber: 1, startedAt: iso(now), startingCash: STARTING_CASH,
  };
  user.orders = [];
  user.transfers = [];
  notify(user, now, {
    type: 'ACCOUNT_APPROVED', category: 'ACCOUNT', deepLink: '/home',
    title: texts.firebase.accountReadyTitle, body: texts.firebase.accountReadyBody,
  });
  return user.account;
}

// ------------------------------------------------------------------------------------------- order seiring waktu

function change(order, status, eventType, when) {
  order.status = status;
  order.version += 1;
  order.events.push({ sequenceNo: order.events.length + 1, eventType, occurredAt: iso(when), reasonCode: null });
}

function fill(user, order, { price, at }) {
  const value = BigInt(price) * 100n * BigInt(order.quantity);
  change(order, 'FILLED', 'FILL', at);
  order.filledQuantity = order.quantity;
  order.fill = {
    fillId: nextId(user), quantity: order.quantity, price: fromCents(BigInt(price) * 100n), executedAt: iso(at),
    value: fromCents(value), fees: fromCents(feeOf(value)), dueAt: iso(opensAt(tradingDayAfter(order.sessionDate, 2))),
  };
  notify(user, at, {
    type: 'ORDER_FILLED', category: 'ORDER', deepLink: `/orders/${order.orderId}`,
    title: texts.firebase.orderFilledTitle(order.symbol),
    body: texts.firebase.orderFilledBody(order.quantity / findInstrument(order.instrumentId).lotSize),
  });
}

/** Majukan semua order terbuka sampai `now`. @returns {boolean} true bila ada yang berubah. */
export function advance(user, now) {
  let changed = false;
  for (const order of user.orders ?? []) {
    if (!OPEN.includes(order.status)) continue;
    const version = order.version;
    const submitted = Date.parse(order.submittedAt);
    const active = order.status === 'QUEUED' ? opensAt(order.sessionDate) : submitted + ACKNOWLEDGE_MS;
    if (order.status !== 'WORKING' && now >= active) change(order, 'WORKING', 'ACK', active);
    if (order.status === 'WORKING') {
      const match = firstMatch({
        instrumentId: order.instrumentId, date: order.sessionDate, side: order.side,
        limit: Number(order.limitPrice), after: submitted, now,
      });
      if (match) fill(user, order, match);
      else if (now >= closesAt(order.sessionDate)) {
        change(order, 'EXPIRED', 'EXPIRED', closesAt(order.sessionDate));
        notify(user, closesAt(order.sessionDate), {
          type: 'ORDER_EXPIRED', category: 'ORDER', deepLink: `/orders/${order.orderId}`,
          title: texts.firebase.orderExpiredTitle(order.symbol), body: texts.firebase.orderExpiredBody,
        });
      }
    }
    if (order.version !== version) changed = true;
  }
  return changed;
}

/** Pemberitahuan yang akan muncul setelah `now` bila order terbuka dibiarkan. `user` tidak diubah. */
export function upcomingNotices(user, now) {
  const future = JSON.parse(JSON.stringify(user));
  const ends = (user.orders ?? []).filter((order) => OPEN.includes(order.status)).map((order) => closesAt(order.sessionDate));
  if (ends.length === 0) return [];
  advance(future, Math.max(...ends));
  return future.notifications
    .filter((item) => Date.parse(item.createdAt) > now)
    .map(({ title, body, deepLink, createdAt }) => ({ title, body, deepLink, createdAt }));
}

// -------------------------------------------------------------------------------------------- kas, posisi, kinerja

const filledOrders = (user) =>
  (user.orders ?? []).filter((order) => order.fill).sort((a, b) => a.fill.executedAt.localeCompare(b.fill.executedAt));
const isSettled = (order, now) => Date.parse(order.fill.dueAt) <= now;
/** Uang yang berpindah: beli = nilai + biaya, jual = nilai − biaya. */
const netOf = ({ side, fill: { value, fees } }) => (side === 'BUY' ? toCents(value) + toCents(fees) : toCents(value) - toCents(fees));
const reservedCash = (order) => {
  const value = toCents(order.limitPrice) * BigInt(order.quantity);
  return OPEN.includes(order.status) && order.side === 'BUY' ? value + feeOf(value) : 0n;
};

function cashOf(user, now) {
  const done = (user.transfers ?? []).filter((item) => item.status === 'COMPLETED');
  const moved = (direction) => total(done.filter((item) => item.direction === direction).map((item) => toCents(item.amount)));
  const contributions = toCents(user.account.startingCash) + moved('TOP_UP') - moved('WITHDRAW');
  const sum = (side, settled) =>
    total(filledOrders(user).filter((order) => order.side === side && isSettled(order, now) === settled).map(netOf));
  const settled = contributions + sum('SELL', true) - sum('BUY', true);
  const payables = sum('BUY', false);
  const reserved = total((user.orders ?? []).map(reservedCash));
  return { contributions, settled, payables, receivables: sum('SELL', false), reserved, power: settled - payables - reserved };
}

function holdingsOf(user, now) {
  const holdings = new Map();
  let realized = 0n;
  for (const order of filledOrders(user)) {
    const item = holdings.get(order.instrumentId) ?? { instrumentId: order.instrumentId, symbol: order.symbol, quantity: 0, settled: 0, cost: 0n, pending: [] };
    const settled = isSettled(order, now);
    if (order.side === 'BUY') {
      item.quantity += order.quantity;
      item.cost += netOf(order);
      if (settled) item.settled += order.quantity;
    } else {
      const cost = (item.cost * BigInt(order.quantity)) / BigInt(item.quantity);
      realized += netOf(order) - cost;
      item.cost -= cost;
      item.quantity -= order.quantity;
      if (settled) item.settled -= order.quantity;
    }
    if (!settled) item.pending.push({ side: order.side, quantity: order.quantity, grossValue: order.fill.value, dueAt: order.fill.dueAt });
    holdings.set(order.instrumentId, item);
  }
  for (const item of holdings.values()) {
    item.reserved = (user.orders ?? [])
      .filter((order) => OPEN.includes(order.status) && order.side === 'SELL' && order.instrumentId === item.instrumentId)
      .reduce((sum, order) => sum + order.quantity, 0);
    item.sellable = Math.max(0, item.quantity - item.reserved);
  }
  return { holdings: [...holdings.values()].filter((item) => item.quantity > 0 || item.pending.length > 0), realized };
}

export function cashView(user, now) {
  const cash = cashOf(user, now);
  return {
    accountId: user.account.accountId, paperRunId: user.account.paperRunId, currency: 'IDR',
    settledCash: fromCents(cash.settled), reservedForBuyOrders: fromCents(cash.reserved),
    unsettledBuyPayables: fromCents(cash.payables), unsettledSellReceivables: fromCents(cash.receivables),
    buyingPower: fromCents(cash.power), withdrawableCash: fromCents(cash.power), asOf: iso(now),
  };
}

export const positionsView = (user, now) =>
  holdingsOf(user, now).holdings.map((item) => ({
    positionId: item.instrumentId, instrumentId: item.instrumentId, symbol: item.symbol,
    name: findInstrument(item.instrumentId).name, totalQuantity: item.quantity, settledQuantity: item.settled,
    reservedForSell: item.reserved, sellableQuantity: item.sellable,
    averageCost: item.quantity > 0 ? fromCents(item.cost / BigInt(item.quantity)) : null, pendingSettlements: item.pending,
  }));

/** Dibulatkan setengah menjauhi nol, sama dengan simpleReturnPercent di server (portfolio/valuation.rules.js). */
export const returnPercent = (profit, contributions) =>
  contributions > 0n
    ? fromCents((profit * 20000n + (profit < 0n ? -contributions : contributions)) / (2n * contributions))
    : null;

export function performanceView(user, now) {
  const cash = cashOf(user, now);
  const { holdings, realized } = holdingsOf(user, now);
  const rows = holdings.filter((item) => item.quantity > 0).map((item) => {
    const quote = quoteOf(item.instrumentId, now);
    const value = toCents(quote.lastPrice) * BigInt(item.quantity);
    return { item, quote, value };
  });
  const marketValue = total(rows.map((row) => row.value));
  const cost = total(rows.map((row) => row.item.cost));
  const equity = cash.settled + cash.receivables - cash.payables + marketValue;
  const profit = equity - cash.contributions;
  return {
    accountId: user.account.accountId, paperRunId: user.account.paperRunId, currency: 'IDR', asOf: iso(now),
    valuationComplete: true, valuationStale: false, settledCash: fromCents(cash.settled),
    unsettledSellReceivables: fromCents(cash.receivables), unsettledBuyPayables: fromCents(cash.payables),
    marketValue: fromCents(marketValue), totalEquity: fromCents(equity), netContributions: fromCents(cash.contributions),
    netProfitLoss: fromCents(profit), realizedProfitLoss: fromCents(realized), unrealizedProfitLoss: fromCents(marketValue - cost),
    returnPercent: returnPercent(profit, cash.contributions),
    holdings: rows.map(({ item, quote, value }) => ({
      instrumentId: item.instrumentId, symbol: item.symbol, totalQuantity: item.quantity, settledQuantity: item.settled,
      price: quote.lastPrice, priceAsOf: quote.observedAt, isStale: false, marketValue: fromCents(value),
      carryingCost: fromCents(item.cost), unrealizedProfitLoss: fromCents(value - item.cost),
    })),
  };
}

// ------------------------------------------------------------------------------------------ hasil per permintaan

/**
 * Jalankan satu niat paling banyak sekali per Idempotency-Key. Hasilnya ikut tersimpan di dokumen yang sama dengan
 * perubahan saldonya, jadi keduanya selalu berhasil atau gagal bersama.
 *
 * @returns {{ value?: any, failure?: any }} failure: penolakan 409 yang ikut disimpan.
 */
export function once(user, { key, operation, fingerprint, now }, run) {
  if (!key) fail(400, 'IDEMPOTENCY_KEY_REQUIRED');
  const print = JSON.stringify(fingerprint);
  const earlier = (user.outcomes ?? []).find((item) => item.key === key);
  if (earlier) {
    if (earlier.operation !== operation || earlier.fingerprint !== print) fail(409, 'IDEMPOTENCY_KEY_REUSED');
    const { error } = earlier.response;
    if (error) fail(earlier.httpStatus, error.code, error.details);
    return { value: earlier.response };
  }
  const keep = (httpStatus, response) => {
    const row = { key, operation, fingerprint: print, httpStatus, response, completedAt: iso(now) };
    user.outcomes = [row, ...(user.outcomes ?? [])].slice(0, KEPT_OUTCOMES);
  };
  try {
    const value = run();
    keep(200, value);
    return { value };
  } catch (failure) {
    if (failure.status !== 409) throw failure;
    keep(409, { error: { code: failure.code, message: failure.code, details: failure.details ?? null } });
    return { failure };
  }
}

export function outcomeView(user, key, operation) {
  const found = (user.outcomes ?? []).find((item) => item.key === key && item.operation === operation);
  if (!found) fail(404, 'REQUEST_NOT_FOUND');
  const { httpStatus, response, completedAt } = found;
  return { operation, idempotencyKey: key, outcome: response.error ? 'REJECTED' : 'COMPLETED', httpStatus, response, completedAt };
}

// -------------------------------------------------------------------------------------------------------- order

export function requireAccount(user, accountId, paperRunId) {
  if (!user.account || user.account.accountId !== accountId) fail(404, 'ACCOUNT_NOT_FOUND');
  if (paperRunId !== undefined && user.account.paperRunId !== paperRunId) fail(409, 'PAPER_RUN_CLOSED');
}

/** Semua pemeriksaan order. @returns {object} Estimasi, bentuk GET /orders/estimate. */
export function assessOrder(user, order, now) {
  const { accountId, paperRunId, instrumentId, side, quantity, limitPrice } = order;
  if (!isId(quantity)) invalid('quantity', 'INVALID_VALUE');
  if (!['BUY', 'SELL'].includes(side)) invalid('side', 'INVALID_VALUE');
  if (typeof limitPrice !== 'string' || !MONEY.test(limitPrice) || toCents(limitPrice) <= 0n) invalid('limitPrice', 'INVALID_VALUE');
  requireAccount(user, accountId, paperRunId);
  const instrument = findInstrument(instrumentId) ?? fail(404, 'INSTRUMENT_NOT_FOUND');
  if (quantity % instrument.lotSize !== 0) invalid('quantity', 'INVALID_LOT_MULTIPLE', { lotSize: instrument.lotSize });

  const price = toCents(limitPrice);
  const priceStep = fromCents(BigInt(tickAt(Number(limitPrice))) * 100n);
  if (price % toCents(priceStep) !== 0n) invalid('limitPrice', 'INVALID_PRICE_STEP', { priceStep });
  const { sessionDate, isAccepting } = orderSession(now);
  const day = dayOf(instrumentId, sessionDate);
  const [lowerLimit, upperLimit, referencePrice] = [day.lower, day.upper, day.previous].map((value) => fromCents(BigInt(value) * 100n));
  if (price < toCents(lowerLimit) || price > toCents(upperLimit)) {
    invalid('limitPrice', 'PRICE_OUTSIDE_LIMIT', { lowerLimit, upperLimit, referencePrice });
  }
  const gross = price * BigInt(quantity);
  const fees = feeOf(gross);
  if (gross > MAX_ORDER_VALUE) invalid('quantity', 'ORDER_VALUE_TOO_LARGE', { maxOrderValue: fromCents(MAX_ORDER_VALUE) });
  if (side === 'BUY') {
    const available = cashOf(user, now).power;
    if (gross + fees > available) fail(409, 'INSUFFICIENT_BUYING_POWER', { required: fromCents(gross + fees), available: fromCents(available) });
  } else {
    const available = holdingsOf(user, now).holdings.find((item) => item.instrumentId === instrumentId)?.sellable ?? 0;
    if (quantity > available) fail(409, 'INSUFFICIENT_SHARES', { required: quantity, available });
  }
  return {
    accountId, paperRunId, instrumentId, symbol: instrument.symbol, side, orderType: 'LIMIT', quantity, limitPrice, timeInForce: 'DAY',
    grossValue: fromCents(gross), estimatedFees: fromCents(fees), estimatedTotal: fromCents(side === 'BUY' ? gross + fees : gross - fees),
    lotSize: instrument.lotSize, priceStep, referencePrice, lowerLimit, upperLimit,
    firstStatus: isAccepting ? 'PENDING_ACK' : 'QUEUED', sessionDate, expiresAt: iso(closesAt(sessionDate)), asOf: iso(now),
  };
}

const summaryView = (order) => {
  const { events, fill: filled, ...summary } = order;
  return summary;
};

export function placeOrder(user, order, now) {
  const estimate = assessOrder(user, order, now);
  const at = iso(now);
  const isQueued = estimate.firstStatus === 'QUEUED';
  const placed = {
    orderId: nextId(user), accountId: order.accountId, paperRunId: order.paperRunId, instrumentId: order.instrumentId,
    symbol: estimate.symbol, side: order.side, orderType: 'LIMIT', quantity: order.quantity, limitPrice: order.limitPrice,
    timeInForce: 'DAY', status: estimate.firstStatus, version: 1, sessionDate: estimate.sessionDate, expiresAt: estimate.expiresAt,
    submittedAt: at, queuedAt: isQueued ? at : null, cancelRequestedAt: null, terminalReasonCode: null, filledQuantity: 0,
    events: [{ sequenceNo: 1, eventType: 'SUBMITTED', occurredAt: at, reasonCode: null }],
  };
  if (isQueued) placed.events.push({ sequenceNo: 2, eventType: 'QUEUED', occurredAt: at, reasonCode: null });
  user.orders = [placed, ...(user.orders ?? [])];
  return {
    ...summaryView(placed), reservedCash: fromCents(reservedCash(placed)),
    reservedQuantity: order.side === 'SELL' ? order.quantity : 0, estimatedFees: estimate.estimatedFees, createdAt: at,
  };
}

const findOrder = (user, orderId) => (user.orders ?? []).find((order) => order.orderId === orderId) ?? fail(404, 'ORDER_NOT_FOUND');

export function cancelOrder(user, orderId, expectedVersion, now) {
  const order = findOrder(user, orderId);
  if (!OPEN.includes(order.status)) fail(409, 'ORDER_NOT_CANCELABLE');
  if (expectedVersion !== undefined && expectedVersion !== order.version) fail(409, 'VERSION_CONFLICT');
  order.cancelRequestedAt = iso(now);
  change(order, 'CANCELED', 'CANCEL_CONFIRMED', now);
  return summaryView(order);
}

export function orderList(user, { paperRunId, group }) {
  const all = (user.orders ?? []).filter((order) => !paperRunId || order.paperRunId === paperRunId);
  const open = all.filter((order) => OPEN.includes(order.status));
  const finished = all.filter((order) => !OPEN.includes(order.status));
  const rows = group === 'OPEN' ? open : group === 'FINISHED' ? finished : all;
  return { rows: rows.map(summaryView), counts: { all: all.length, open: open.length, finished: finished.length } };
}

export function orderDetail(user, orderId, now) {
  const order = findOrder(user, orderId);
  const filled = order.fill;
  const isOpen = OPEN.includes(order.status);
  const settled = filled && isSettled(order, now);
  return {
    ...summaryView(order),
    fillSummary: {
      filledQuantity: order.filledQuantity, averagePrice: filled?.price ?? null, filledValue: filled?.value ?? '0.00',
      fees: filled?.fees ?? '0.00', netAmount: filled ? fromCents(netOf(order)) : '0.00',
    },
    reservation: {
      status: isOpen ? 'ACTIVE' : 'RELEASED', reservedCash: fromCents(reservedCash(order)),
      reservedQuantity: isOpen && order.side === 'SELL' ? order.quantity : 0,
    },
    fills: filled
      ? [{
          fillId: filled.fillId, quantity: filled.quantity, price: filled.price, executedAt: filled.executedAt, value: filled.value,
          fees: filled.fees, charges: [],
          settlement: { status: settled ? 'SETTLED' : 'PENDING', dueAt: filled.dueAt, settledAt: settled ? filled.dueAt : null },
        }]
      : [],
    events: order.events,
  };
}

// ------------------------------------------------------------------------------------------------- dana virtual

export function transfer(user, { direction, amount }, now) {
  const at = iso(now);
  const row = {
    transferId: nextId(user), direction, amount, status: 'COMPLETED', simulatedBankLabel: 'Dompet demo (SIM)', failureCode: null,
    failureMessage: null, completedAt: at, failedAt: null, createdAt: at,
  };
  const record = (item) => {
    user.transfers = [item, ...(user.transfers ?? [])];
  };
  const refuse = (code, details) => {
    record({ ...row, status: 'FAILED', failureCode: code, failureMessage: code, completedAt: null, failedAt: at });
    fail(409, code, details);
  };
  const cents = toCents(amount);
  if (direction === 'TOP_UP') {
    const isToday = (item) => jakartaDate(Date.parse(item.createdAt)) === jakartaDate(now);
    const used = total(
      (user.transfers ?? [])
        .filter((item) => item.direction === 'TOP_UP' && item.status === 'COMPLETED' && isToday(item))
        .map((item) => toCents(item.amount)),
    );
    if (used + cents > DAILY_TOP_UP_LIMIT) {
      refuse('TOP_UP_LIMIT_REACHED', { dailyLimit: fromCents(DAILY_TOP_UP_LIMIT), usedToday: fromCents(used), requested: amount });
    }
  } else {
    const available = cashOf(user, now).power;
    if (cents > available) refuse('INSUFFICIENT_FUNDS', { requested: amount, available: fromCents(available < 0n ? 0n : available) });
  }
  record(row);
  return { ...row, accountId: user.account.accountId, paperRunId: user.account.paperRunId };
}

export function checkTransfer({ direction, amount }) {
  if (!['TOP_UP', 'WITHDRAW'].includes(direction)) invalid('direction', 'INVALID_VALUE');
  if (typeof amount !== 'string' || !MONEY.test(amount) || toCents(amount) <= 0n) invalid('amount', 'INVALID_VALUE');
}
