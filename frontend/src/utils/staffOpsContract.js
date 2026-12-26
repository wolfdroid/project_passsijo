import { wordsIn } from '../i18n/translate.js';
import { STAFF_CONTRACT_MESSAGES } from './staffContractMessages.js';
/**
 * The Staff Operations contract (Batch 21c): what the five staff ops operations of backend/docs/openapi.yaml (Staff, read only) send and answer. Pure functions, no React, no store, no network. Strict: an answer that is not what the
 * contract promises is refused as a whole (a TypeError that the service turns into INVALID_RESPONSE); a code of a later contract is never shown as a guess.
 *
 *   GET /staff/ops/service-controls            -> { environment, data: ServiceControl[] }
 *   GET /staff/ops/status                      -> the backlogs, the data check and the pool (read here in full; the landing page still reads only `attention`)
 *   GET /staff/ops/outbox/dead                 -> { data: OutboxEvent[], page, pageSize, total }  (no payload)
 *   PUT /staff/ops/service-controls/{code}     body { action, reason, expiresAt? }  -> ServiceControl + environment
 *   POST /staff/ops/outbox/{id}/replay         body { reason }                       -> OutboxEvent (now RETRY)
 */
import { ATTENTION_CODES } from './staffContract.js';
import { isValidId } from './identifiers.js';

export const SERVICE_CODES = Object.freeze(['ORDER_SUBMISSION', 'SIMULATED_TRANSFERS', 'AI', 'COMMUNITY_POSTING', 'UPLOADS', 'MARKET_DATA']);
export const SERVICE_ACTIONS = Object.freeze(['ENABLE', 'DISABLE']);
export const OUTBOX_STATUSES = Object.freeze(['PENDING', 'PROCESSING', 'RETRY', 'PUBLISHED', 'DEAD']);
export const REASON_MIN = 10;
export const REASON_MAX = 400;

/** Who may switch each service (backend/src/modules/ops/serviceControls.service.js SERVICE_OWNERS, read only): the team that runs it, plus SECURITY_OPS and ADMIN for every service. The server stays the authority. */
export const SERVICE_OWNER_GRANTS = Object.freeze({
  ORDER_SUBMISSION: Object.freeze(['TRADING_OPS']),
  SIMULATED_TRANSFERS: Object.freeze(['TRADING_OPS']),
  MARKET_DATA: Object.freeze(['TRADING_OPS']),
  AI: Object.freeze(['AI_OPS']),
  COMMUNITY_POSTING: Object.freeze([]),
  UPLOADS: Object.freeze([]),
});
export const SERVICE_ALWAYS_GRANTS = Object.freeze(['SECURITY_OPS', 'ADMIN']);

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const UTC_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;
const isInstant = (value) => typeof value === 'string' && value.length <= 40 && UTC_INSTANT.test(value) && !Number.isNaN(Date.parse(value));
const isCount = (value) => Number.isSafeInteger(value) && value >= 0;
const fail = (message) => {
  throw new TypeError(`Invalid staff ops data: ${message}`);
};
const nullableInstant = (value, name) => {
  if (value === null) return null;
  if (!isInstant(value)) fail(name);
  return value;
};
const nullableCount = (value, name) => {
  if (value === null) return null;
  if (!isCount(value)) fail(name);
  return value;
};
/** A short safe text of the server (an error category, a type name): letters, digits and a few separators only, never markup. */
const SAFE_TOKEN = /^[A-Za-z0-9_.:-]{1,80}$/;

/** @returns {{ serviceCode: string, enabled: boolean, lastChange: null | { action: string, effectiveAt: string, expiresAt: string | null, reason: string } }} */
export function normalizeServiceControl(item) {
  if (!isObject(item)) fail('a service control must be an object');
  if (!SERVICE_CODES.includes(item.serviceCode)) fail('serviceCode');
  if (typeof item.enabled !== 'boolean') fail('enabled');
  let lastChange = null;
  if (item.lastChange !== null && item.lastChange !== undefined) {
    const change = item.lastChange;
    if (!isObject(change) || !SERVICE_ACTIONS.includes(change.action) || !isInstant(change.effectiveAt) || typeof change.reason !== 'string' || change.reason.length > 1000) fail('lastChange');
    const expiresAt = change.expiresAt === undefined ? null : nullableInstant(change.expiresAt, 'lastChange.expiresAt');
    lastChange = { action: change.action, effectiveAt: change.effectiveAt, expiresAt, reason: change.reason };
  }
  return { serviceCode: item.serviceCode, enabled: item.enabled, lastChange };
}

/** The list of the six switches, in the order of SERVICE_CODES. A missing, repeated or unknown service refuses the whole answer. */
export function normalizeServiceControls(body) {
  if (!isObject(body) || !Array.isArray(body.data)) fail('the answer must have a data list');
  if (body.data.length !== SERVICE_CODES.length) fail('the answer must hold exactly the six services');
  const byCode = new Map();
  for (const item of body.data) {
    const control = normalizeServiceControl(item);
    if (byCode.has(control.serviceCode)) fail('a service appears twice');
    byCode.set(control.serviceCode, control);
  }
  return SERVICE_CODES.map((code) => byCode.get(code));
}

/** The answer of a PUT: the switch the server now holds, and it must be the one that was asked for. */
export function normalizeChangedControl(body, serviceCode) {
  const control = normalizeServiceControl(body);
  if (control.serviceCode !== serviceCode) fail('the answer is about another service');
  return control;
}

/** @returns {{ asOf: string, attention: string[], unknownAttention: string[], attentionAfterSeconds: number | null, outbox: object, settlements: object, unknownOrders: object, market: object, validation: { violations: number }, databasePool: { open: number, inUse: number, max: number } }} */
export function normalizeOpsStatus(body) {
  if (!isObject(body)) fail('the answer must be an object');
  if (!isInstant(body.asOf)) fail('asOf');
  if (!Array.isArray(body.attention) || body.attention.length > 50) fail('attention must be a list');
  const attention = [];
  const unknownAttention = [];
  for (const code of body.attention) {
    if (typeof code !== 'string') fail('an attention code must be text');
    if (ATTENTION_CODES.includes(code)) {
      if (!attention.includes(code)) attention.push(code);
    } else if (/^[A-Z][A-Z0-9_]{0,63}$/.test(code) && !unknownAttention.includes(code)) unknownAttention.push(code);
  }
  const part = (name) => {
    if (!isObject(body[name])) fail(name);
    return body[name];
  };
  const outbox = part('outbox');
  const settlements = part('settlements');
  const unknownOrders = part('unknownOrders');
  const market = part('market');
  const validation = part('validation');
  const pool = part('databasePool');
  if (!isCount(outbox.due) || !isCount(outbox.expiredClaims) || !isCount(outbox.dead)) fail('outbox');
  if (!isCount(settlements.overdue)) fail('settlements');
  if (!isCount(unknownOrders.count)) fail('unknownOrders');
  if (!isCount(validation.violations)) fail('validation');
  if (!isCount(pool.open) || !isCount(pool.inUse) || !isCount(pool.max)) fail('databasePool');
  const attentionAfterSeconds = body.attentionAfterSeconds === undefined ? null : nullableCount(body.attentionAfterSeconds, 'attentionAfterSeconds');
  return {
    asOf: body.asOf,
    attention,
    unknownAttention,
    attentionAfterSeconds,
    outbox: { due: outbox.due, oldestDueAt: nullableInstant(outbox.oldestDueAt ?? null, 'outbox.oldestDueAt'), oldestDueAgeSeconds: nullableCount(outbox.oldestDueAgeSeconds ?? null, 'outbox.oldestDueAgeSeconds'), expiredClaims: outbox.expiredClaims, dead: outbox.dead },
    settlements: { overdue: settlements.overdue, oldestDueAt: nullableInstant(settlements.oldestDueAt ?? null, 'settlements.oldestDueAt'), oldestDueAgeSeconds: nullableCount(settlements.oldestDueAgeSeconds ?? null, 'settlements.oldestDueAgeSeconds') },
    unknownOrders: { count: unknownOrders.count, oldestSince: nullableInstant(unknownOrders.oldestSince ?? null, 'unknownOrders.oldestSince'), oldestAgeSeconds: nullableCount(unknownOrders.oldestAgeSeconds ?? null, 'unknownOrders.oldestAgeSeconds') },
    market: { newestQuoteAt: nullableInstant(market.newestQuoteAt ?? null, 'market.newestQuoteAt'), newestQuoteAgeSeconds: nullableCount(market.newestQuoteAgeSeconds ?? null, 'market.newestQuoteAgeSeconds') },
    validation: { violations: validation.violations },
    databasePool: { open: pool.open, inUse: pool.inUse, max: pool.max },
  };
}

/** One outbox event as operators see it: no payload. Only the contract's fields are kept (a payload, if one ever arrived, is not copied). */
export function normalizeOutboxEvent(item) {
  if (!isObject(item)) fail('an outbox event must be an object');
  if (!isValidId(item.outboxEventId)) fail('outboxEventId');
  for (const key of ['aggregateType', 'aggregateKey', 'eventType', 'dedupeKey']) if (typeof item[key] !== 'string' || item[key].length === 0 || item[key].length > 300) fail(key);
  if (!OUTBOX_STATUSES.includes(item.status)) fail('status');
  if (!isCount(item.attemptCount)) fail('attemptCount');
  const lastErrorCode = item.lastErrorCode ?? null;
  if (lastErrorCode !== null && (typeof lastErrorCode !== 'string' || !SAFE_TOKEN.test(lastErrorCode))) fail('lastErrorCode');
  if (!isInstant(item.availableAt) || !isInstant(item.createdAt)) fail('availableAt/createdAt');
  return {
    outboxEventId: item.outboxEventId,
    aggregateType: item.aggregateType,
    aggregateKey: item.aggregateKey,
    eventType: item.eventType,
    dedupeKey: item.dedupeKey,
    status: item.status,
    attemptCount: item.attemptCount,
    lastErrorCode,
    lastAttemptAt: nullableInstant(item.lastAttemptAt ?? null, 'lastAttemptAt'),
    availableAt: item.availableAt,
    createdAt: item.createdAt,
  };
}

/** @returns {{ items: object[], page: number, pageSize: number, total: number }} */
export function normalizeDeadOutbox(body) {
  if (!isObject(body) || !Array.isArray(body.data) || body.data.length > 100) fail('the answer must have a data list');
  if (!Number.isSafeInteger(body.page) || body.page < 1 || !Number.isSafeInteger(body.pageSize) || body.pageSize < 1 || !isCount(body.total)) fail('page, pageSize and total');
  const items = body.data.map(normalizeOutboxEvent);
  const ids = new Set(items.map((item) => item.outboxEventId));
  if (ids.size !== items.length) fail('an event appears twice');
  return { items, page: body.page, pageSize: body.pageSize, total: body.total };
}

/** The answer of a replay: the event that was asked for, and it is no longer DEAD. */
export function normalizeReplayedEvent(body, outboxEventId) {
  const event = normalizeOutboxEvent(body);
  if (event.outboxEventId !== outboxEventId) fail('the answer is about another event');
  if (event.status === 'DEAD') fail('a replayed event is not DEAD');
  return event;
}

const utf8Bytes = (text) => new TextEncoder().encode(text).length;

/** The reason as the server reads it: trimmed (z.string().trim()), 10 to 400 characters AND at most 400 bytes. Returns `{ ok, value, problem }`. */
export function checkReason(raw, language = 'id') {
  const say = wordsIn(STAFF_CONTRACT_MESSAGES, language);
  const label = say('label.reason');
  if (typeof raw !== 'string') return { ok: false, value: '', problem: say('required', { label }) };
  const value = raw.trim();
  if (value.length < REASON_MIN) return { ok: false, value, problem: say('min', { label, min: REASON_MIN }) };
  if (value.length > REASON_MAX || utf8Bytes(value) > REASON_MAX) return { ok: false, value, problem: say('max', { label, max: REASON_MAX }) };
  return { ok: true, value, problem: null };
}

/** An expiry as an instant with an offset or Z (the contract's date-time). The input of the form is a local date-time; the caller converts it first. */
const OFFSET_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
export const isOffsetDateTime = (value) => typeof value === 'string' && OFFSET_DATE_TIME.test(value) && !Number.isNaN(Date.parse(value));

/**
 * The body of a PUT as the server accepts it (`action`, `reason`, and `expiresAt` only for DISABLE and only in the future), or the problems found. `now` is milliseconds.
 * @returns {{ ok: true, body: object } | { ok: false, problems: Record<string, string> }}
 */
export function buildServiceChange({ action, reason, expiresAt = null }, now, language = 'id') {
  const say = wordsIn(STAFF_CONTRACT_MESSAGES, language);
  const problems = {};
  if (!SERVICE_ACTIONS.includes(action)) problems.action = say('action');
  const checked = checkReason(reason, language);
  if (!checked.ok) problems.reason = checked.problem;
  const hasExpiry = expiresAt !== null && expiresAt !== undefined && expiresAt !== '';
  if (hasExpiry) {
    if (action !== 'DISABLE') problems.expiresAt = say('expiry.onlyOff');
    else if (!isOffsetDateTime(expiresAt)) problems.expiresAt = say('expiry.invalid');
    else if (Date.parse(expiresAt) <= now) problems.expiresAt = say('expiry.past');
  }
  if (Object.keys(problems).length > 0) return { ok: false, problems };
  return { ok: true, body: { action, reason: checked.value, ...(hasExpiry ? { expiresAt } : {}) } };
}

/** The value of a datetime-local input ("2026-12-20T14:30") read as Jakarta time, the time zone every staff screen shows (Indonesia has no daylight saving), as the date-time with an offset the contract wants. null when it is not a valid local date-time. */
export function jakartaLocalToOffset(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value)) return null;
  const full = value.length === 16 ? `${value}:00+07:00` : `${value}+07:00`;
  return isOffsetDateTime(full) ? full : null;
}

export const isServiceCode = (value) => typeof value === 'string' && SERVICE_CODES.includes(value);
export const isOutboxEventId = (value) => isValidId(value);
