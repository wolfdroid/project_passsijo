import { isValidBusinessDate, parseUtcInstant } from './dates.js';
import { isValidId } from './identifiers.js';
import { isCanonicalMoney } from './money.js';
import { isProfileHandle } from './profileContract.js';

/**
 * Pure helpers that turn the untrusted answers the customer Beranda reads into small, checked shapes (Batch 9b).
 * Source of the contract: backend/docs/openapi.yaml (read only): Account, CashView, Position, performance, Order, Instrument,
 * market indices, ResearchListItem, CommunityPost. Anything the contract does not give is dropped, so the screen can not depend
 * on it; a field that must be there but is missing or of the wrong kind makes the whole answer unreadable (TypeError), never a guess.
 * Money stays a canonical string ("10492500.00"); a nullable amount stays null (never zero); an index level is a decimal string, not money.
 *
 * No React, no store, no network.
 */

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const MAX_TEXT = 4000;

function fail(message) {
  throw new TypeError(`Invalid dashboard data: ${message}`);
}

function list(body, name = 'data') {
  if (!isObject(body) || !Array.isArray(body[name])) fail(`${name} must be a list`);
  return body[name];
}

function object(value, name) {
  if (!isObject(value)) fail(`${name} must be an object`);
  return value;
}

function id(value, name) {
  if (isValidId(value)) return value;
  return fail(`${name} must be a positive whole number`);
}

function text(value, name, { max = MAX_TEXT, optional = false } = {}) {
  if (optional && (value === null || value === undefined)) return null;
  if (typeof value !== 'string' || value.length > max) fail(`${name} must be text`);
  return value;
}

function money(value, name, { nullable = false } = {}) {
  if (nullable && value === null) return null;
  if (!isCanonicalMoney(value)) fail(`${name} must be money`);
  return value;
}

function instant(value, name, { nullable = false } = {}) {
  if (nullable && (value === null || value === undefined)) return null;
  if (typeof value !== 'string' || parseUtcInstant(value) === null) fail(`${name} must be a UTC instant`);
  return value;
}

function whole(value, name) {
  if (!Number.isSafeInteger(value) || value < 0) fail(`${name} must be a whole number`);
  return value;
}

function flag(value, name) {
  if (typeof value !== 'boolean') fail(`${name} must be true or false`);
  return value;
}

/** An index level: a decimal string with up to four decimals (the contract has four). */
function level(value, name) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || !/^-?\d{1,12}(\.\d{1,6})?$/.test(value)) fail(`${name} must be an index level`);
  return value;
}

/** GET /accounts -> accounts the workspace store keeps (a UI-safe subset). */
export function normalizeAccounts(body) {
  return list(body).map((item) => {
    const account = object(item, 'account');
    const run = account.activeRun === null || account.activeRun === undefined ? null : object(account.activeRun, 'activeRun');
    return {
      accountId: id(account.accountId, 'accountId'),
      label: text(account.label, 'label', { max: 200 }),
      mode: text(account.mode, 'mode', { max: 20 }),
      currency: text(account.currency, 'currency', { max: 8 }),
      status: text(account.status, 'status', { max: 20 }),
      activeRun: run && {
        paperRunId: id(run.paperRunId, 'paperRunId'),
        runNumber: run.runNumber === undefined || run.runNumber === null ? null : id(run.runNumber, 'runNumber'),
        startedAt: instant(run.startedAt, 'startedAt'),
        rulesVersion: text(run.rulesVersion, 'rulesVersion', { max: 60, optional: true }) ?? undefined,
        cashAvailabilityPolicy: text(run.cashAvailabilityPolicy, 'cashAvailabilityPolicy', { max: 60, optional: true }) ?? undefined,
      },
    };
  });
}

/** GET /accounts/{id}/performance -> equity, profit/loss and the valuation of each holding. */
export function normalizePerformance(body) {
  const data = object(body, 'performance');
  return {
    asOf: instant(data.asOf, 'asOf'),
    valuationComplete: flag(data.valuationComplete, 'valuationComplete'),
    valuationStale: flag(data.valuationStale, 'valuationStale'),
    settledCash: money(data.settledCash, 'settledCash'),
    unsettledSellReceivables: money(data.unsettledSellReceivables, 'unsettledSellReceivables'),
    unsettledBuyPayables: money(data.unsettledBuyPayables, 'unsettledBuyPayables'),
    marketValue: money(data.marketValue, 'marketValue', { nullable: true }),
    totalEquity: money(data.totalEquity, 'totalEquity', { nullable: true }),
    netContributions: money(data.netContributions, 'netContributions'),
    netProfitLoss: money(data.netProfitLoss, 'netProfitLoss', { nullable: true }),
    realizedProfitLoss: money(data.realizedProfitLoss, 'realizedProfitLoss'),
    unrealizedProfitLoss: money(data.unrealizedProfitLoss, 'unrealizedProfitLoss', { nullable: true }),
    holdings: list(data, 'holdings').map((item) => {
      const holding = object(item, 'holding');
      return {
        instrumentId: id(holding.instrumentId, 'instrumentId'),
        symbol: text(holding.symbol, 'symbol', { max: 40 }),
        totalQuantity: whole(holding.totalQuantity, 'totalQuantity'),
        price: money(holding.price, 'price', { nullable: true }),
        priceAsOf: instant(holding.priceAsOf, 'priceAsOf', { nullable: true }),
        isStale: flag(holding.isStale, 'isStale'),
        marketValue: money(holding.marketValue, 'marketValue', { nullable: true }),
        unrealizedProfitLoss: money(holding.unrealizedProfitLoss, 'unrealizedProfitLoss', { nullable: true }),
      };
    }),
  };
}

/** GET /accounts/{id}/cash */
export function normalizeCash(body) {
  const data = object(body, 'cash');
  return {
    asOf: instant(data.asOf, 'asOf'),
    settledCash: money(data.settledCash, 'settledCash'),
    buyingPower: money(data.buyingPower, 'buyingPower'),
    reservedForBuyOrders: money(data.reservedForBuyOrders, 'reservedForBuyOrders'),
  };
}

/** GET /accounts/{id}/positions */
export function normalizePositions(body) {
  return list(body).map((item) => {
    const position = object(item, 'position');
    return {
      positionId: id(position.positionId, 'positionId'),
      instrumentId: id(position.instrumentId, 'instrumentId'),
      symbol: text(position.symbol, 'symbol', { max: 40 }),
      totalQuantity: whole(position.totalQuantity, 'totalQuantity'),
      // totalQuantity - reservedForSell, as the contract defines it (Batch 10b: Detail saham shows it). Absent stays null, never zero.
      sellableQuantity: position.sellableQuantity === undefined || position.sellableQuantity === null ? null : whole(position.sellableQuantity, 'sellableQuantity'),
      averageCost: money(position.averageCost ?? null, 'averageCost', { nullable: true }),
      asOf: instant(position.asOf, 'asOf', { nullable: true }),
    };
  });
}

const ORDER_SIDES = ['BUY', 'SELL'];

/** GET /orders -> the newest orders. Time shown is the time of submission, else of queueing; null when neither exists. */
export function normalizeOrders(body) {
  return list(body).map((item) => {
    const order = object(item, 'order');
    if (!ORDER_SIDES.includes(order.side)) fail('side must be BUY or SELL');
    return {
      orderId: id(order.orderId, 'orderId'),
      instrumentId: id(order.instrumentId, 'instrumentId'),
      symbol: text(order.symbol, 'symbol', { max: 40 }),
      side: order.side,
      quantity: whole(order.quantity, 'quantity'),
      filledQuantity: order.filledQuantity === undefined || order.filledQuantity === null ? null : whole(order.filledQuantity, 'filledQuantity'),
      limitPrice: money(order.limitPrice, 'limitPrice'),
      status: text(order.status, 'status', { max: 30 }),
      placedAt: instant(order.submittedAt, 'submittedAt', { nullable: true }) ?? instant(order.queuedAt, 'queuedAt', { nullable: true }),
    };
  });
}

/** GET /instruments -> shares per lot of each instrument (null when the rule gives none). */
export function normalizeInstruments(body) {
  return list(body).map((item) => {
    const instrument = object(item, 'instrument');
    const lotSize = instrument.lotSize ?? null;
    if (lotSize !== null && (!Number.isSafeInteger(lotSize) || lotSize < 1)) fail('lotSize must be a positive whole number');
    return { instrumentId: id(instrument.instrumentId, 'instrumentId'), symbol: text(instrument.symbol, 'symbol', { max: 40 }), lotSize };
  });
}

/** GET /market/indices -> the newest level of each index. Only the latest level exists: there is no history in the contract. */
export function normalizeIndices(body) {
  const data = object(body, 'indices');
  return {
    asOf: instant(data.asOf, 'asOf'),
    newestMarketSessionDate: text(data.newestMarketSessionDate ?? null, 'newestMarketSessionDate', { max: 10, optional: true }),
    indices: list(data).map((item) => {
      const index = object(item, 'index');
      return {
        indexId: id(index.indexId, 'indexId'),
        code: text(index.code, 'code', { max: 40 }),
        name: text(index.name, 'name', { max: 200 }),
        sessionDate: text(index.sessionDate ?? null, 'sessionDate', { max: 10, optional: true }),
        close: level(index.close, 'close'),
        previousClose: level(index.previousClose, 'previousClose'),
        isStale: flag(index.isStale, 'isStale'),
      };
    }),
  };
}

/** GET /market/indices/{indexId}/bars -> the closing level of each day, oldest first. A day without a level is left out (there is nothing to draw for it). */
export function normalizeIndexBars(body) {
  const data = object(body, 'index bars');
  return {
    indexId: id(data.indexId, 'indexId'),
    closes: list(data).map((item) => {
      const bar = object(item, 'index bar');
      if (!isValidBusinessDate(bar.sessionDate)) fail('sessionDate must be a business date');
      return { date: bar.sessionDate, close: level(bar.close, 'close') };
    }).filter((bar) => bar.close !== null).sort((a, b) => (a.date < b.date ? -1 : 1)),
  };
}

/** GET /market/summary -> how the stocks did on the newest trading day. The volume is in shares, the value is money. */
export function normalizeMarketSummary(body) {
  const data = object(body, 'market summary');
  if (!isValidBusinessDate(data.sessionDate)) fail('sessionDate must be a business date');
  const counts = Object.fromEntries(['advancers', 'decliners', 'unchanged', 'volume', 'frequency'].map((name) => [name, whole(data[name], name)]));
  return { sessionDate: data.sessionDate, ...counts, value: money(data.value, 'value') };
}

/** GET /research -> title, publisher, version and publication time of each document. */
export function normalizeResearch(body) {
  return list(body).map((item) => {
    const entry = object(item, 'research entry');
    const version = entry.currentVersion === null || entry.currentVersion === undefined ? null : object(entry.currentVersion, 'currentVersion');
    return {
      documentId: id(entry.documentId, 'documentId'),
      title: text(entry.title, 'title', { max: 400 }),
      publisher: text(entry.publisher, 'publisher', { max: 200 }),
      versionNo: version ? whole(version.versionNo, 'versionNo') : null,
      publishedAt: version ? instant(version.publishedAt, 'publishedAt', { nullable: true }) : null,
    };
  });
}

/** GET /feed -> published posts. The text is plain text: it is only ever shown as text, never as HTML. */
export function normalizeFeed(body) {
  return list(body).map((item) => {
    const post = object(item, 'post');
    const author = object(post.author, 'author');
    const content = object(post.content, 'content');
    return {
      postId: id(post.postId, 'postId'),
      authorName: text(author.displayName, 'displayName', { max: 200 }),
      authorHandle: isProfileHandle(author.handle) ? author.handle : null, // only a link: a card without it still says who wrote
      publishedAt: instant(post.publishedAt, 'publishedAt', { nullable: true }),
      title: text(content.title ?? null, 'title', { max: 400, optional: true }),
      body: text(content.body, 'body', { max: 20_000 }),
      replyCount: whole(post.replyCount, 'replyCount'),
    };
  });
}
