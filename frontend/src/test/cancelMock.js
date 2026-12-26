import { delay, http, HttpResponse } from 'msw';
import { apiPath, errorResponse, jsonResponse } from '../mocks/http.js';
import { parseRouteId } from '../utils/identifiers.js';

/**
 * A MOCK of POST /orders/{orderId}/cancel, GET /requests/{key}?operation=CANCEL_ORDER and GET /orders/{orderId} for the isolated tests of Batch 15b (tests only; nothing in the application imports this file, and the normal mock API has NO cancel
 * handler: src/mocks/handlers/orders.js is read only).
 *
 * WHERE EACH BEHAVIOUR COMES FROM (so no test mistakes the mock for the real server):
 *  - OpenAPI (backend/docs/openapi.yaml): the path, the `Idempotency-Key` header (UUID, required), the optional strict body `{ expectedVersion }`, `200` with the Order, `404 ORDER_NOT_FOUND`, `409 ORDER_NOT_CANCELABLE` and `409 VERSION_CONFLICT`, the same key
 *    with the same request replaying the first answer with `Idempotency-Replayed: true` (also a stored 409), the same key with another request giving `409 IDEMPOTENCY_KEY_REUSED`, a refusal that is NOT stored for the temporary codes
 *    (`ORDER_STATUS_UNCERTAIN`), `GET /requests/{key}` with a required `operation` query whose enum has CANCEL_ORDER, and its 404 REQUEST_NOT_FOUND ("this user's").
 *  - BACKEND CODE ONLY (modules/trading/trading.service.js cancelOrder; read, never run; NOT a public contract): the open statuses QUEUED, PENDING_ACK, WORKING, PARTIALLY_FILLED; a finished status gives ORDER_NOT_CANCELABLE whatever the version; UNKNOWN gives the
 *    temporary ORDER_STATUS_UNCERTAIN; the version is compared only for an open order; a PENDING_ACK order is first acknowledged (version + 1) and then cancelled (version + 1); the fills stay; `cancelRequestedAt` is set and `terminalReasonCode` is CUSTOMER_CANCEL;
 *    a 404 for an order of another user; a receipt that is stored for a 200 and for a stored 409 but not for the temporary answers; the receipt's `resourceType` 'trade_order' and `resourceKey` the order id.
 *  - TEST MECHANISM, NOT AN API GUARANTEE: the `directive` function (it makes a call answer 503, a lost connection, a slow answer, an unreadable answer, an answer about another order, a version conflict that is not stored, ...), the `readDirective` function,
 *    `setOrder` (the order "moves on" as if a fill had happened), the order ids, the dates, and the empty `details` of the errors. Nothing here proves how the real server behaves beyond what the OpenAPI says.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const OPEN = ['QUEUED', 'PENDING_ACK', 'WORKING', 'PARTIALLY_FILLED'];
const FINAL = ['FILLED', 'CANCELED', 'REJECTED', 'EXPIRED'];
const NOW = '2026-12-17T05:00:00Z';

/** A well-formed order for the tests (an Order of the OpenAPI schema). Quantities are in SHARES. */
export const makeOrder = (over = {}) => ({
  orderId: 1042, accountId: 1, paperRunId: 2, instrumentId: 3, symbol: 'BNSA', side: 'BUY', orderType: 'LIMIT', quantity: 500, limitPrice: '5500.00', timeInForce: 'DAY',
  status: 'PARTIALLY_FILLED', version: 4, sessionDate: '2026-12-17', expiresAt: '2026-12-17T09:00:00Z', submittedAt: '2026-12-17T04:00:00Z', queuedAt: null, cancelRequestedAt: null, terminalReasonCode: null, filledQuantity: 200, ...over,
});

const fingerprintOf = (orderId, body) => JSON.stringify(['CANCEL_ORDER', orderId, body?.expectedVersion ?? null]);

/**
 * @param {object} [options]
 * @param {object[]} [options.orders] the orders the mock holds (makeOrder)
 * @param {string | null} [options.owner] the Bearer token that owns the orders; another token sees 404 (as for an order of another user). Null: every token.
 * @param {(call: { key: string, orderId: number, body: object, index: number }) => object | undefined} [options.directive] TEST MECHANISM for a POST. One of
 *   `{ refuse: { status, code, stored } }`, `{ networkError: true }`, `{ cancelThenNetworkError: true }` (the order IS cancelled, the answer is lost), `{ delayMs }`, `{ unreadable: true }`, `{ otherOrder: true }` (a 200 for another order),
 *   `{ notCanceled: true }` (a 200 whose order is not CANCELED), `{ fewerFills: true }` (a 200 whose order shows fewer fills), `{ temporaryVersionConflict: true }` (a VERSION_CONFLICT that is NOT stored: the race with the worker of the backend code),
 *   `{ refuseThenStore: true }` is not offered: stored refusals come from the order's state.
 * @param {(call: { key: string | null, orderId?: number, index: number, kind: 'receipt' | 'order' }) => object | undefined} [options.readDirective] TEST MECHANISM for the two reads: `{ networkError }`, `{ delayMs }`, `{ hide: true }` (404),
 *   `{ receipt: 'wrongOperation' | 'wrongKey' | 'badBody' | 'badResource' | 'otherOrder' | 'notCanceled' | 'storedRefusalUnknown' | 'status200Rejected' | 'unknownOutcome' }`, `{ order: 'missing' | 'other' | 'unreadable' | 'stale' }`, `{ status: 503 }`.
 * @param {Set<string>} [options.expiredTokens] Bearer tokens the mock calls expired (401 TOKEN_EXPIRED)
 */
export function createCancelMock({ orders = [makeOrder()], owner = null, directive, readDirective, expiredTokens = new Set() } = {}) {
  const held = new Map(orders.map((order) => [order.orderId, { ...order }]));
  const snapshots = new Map(); // orderId -> the order as it was before its last change (for `order: 'stale'`)
  const receipts = new Map(); // key -> { fingerprint, status, body, owner, orderId }
  const calls = []; // every POST that reached the mock past the auth and key checks
  const reads = []; // every GET the mock answered

  const tokenOf = (request) => (request.headers.get('authorization') ?? '').replace(/^Bearer /, '');
  const authFailure = (token) => {
    if (!token) return errorResponse({ status: 401, code: 'AUTH_REQUIRED', message: 'Please sign in.' });
    if (expiredTokens.has(token)) return errorResponse({ status: 401, code: 'TOKEN_EXPIRED', message: 'Your sign-in has expired.' });
    return null;
  };
  const visible = (orderId, token) => (held.has(orderId) && (owner === null || owner === token) ? held.get(orderId) : null);

  /** The order "moves on" (as if a fill or an expiry had happened): its version goes up by one. A TEST MECHANISM. */
  function setOrder(orderId, patch) {
    const current = held.get(orderId);
    snapshots.set(orderId, { ...current });
    held.set(orderId, { ...current, ...patch, version: patch.version ?? current.version + 1 });
  }

  const postHandler = http.post(apiPath('/orders/:orderId/cancel'), async ({ request, params }) => {
    const token = tokenOf(request);
    const failed = authFailure(token);
    if (failed) return failed;
    const key = request.headers.get('idempotency-key');
    if (!key) return errorResponse({ status: 400, code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'Send an Idempotency-Key header (a UUID) with this request.' });
    if (!UUID.test(key)) return errorResponse({ status: 400, code: 'IDEMPOTENCY_KEY_INVALID', message: 'The Idempotency-Key header must be a UUID.' });
    const orderId = parseRouteId(params.orderId);
    if (orderId === null) return errorResponse({ status: 400, code: 'VALIDATION_FAILED', message: 'Please check the highlighted fields.' });

    const rawText = await request.text().catch(() => '');
    let body;
    try {
      body = rawText === '' ? undefined : JSON.parse(rawText);
    } catch {
      return errorResponse({ status: 400, code: 'MALFORMED_JSON', message: 'The request body is not valid JSON.' });
    }
    // The body is optional in the OpenAPI, but this mock REFUSES an absent body: what the real server does with no body at all was never observed (CAN-10), so a test that sends none must fail here, loudly.
    if (body === undefined) return errorResponse({ status: 400, code: 'VALIDATION_FAILED', message: 'The body is missing (the mock does not guess what the server does).' });
    const keys = body !== null && typeof body === 'object' && !Array.isArray(body) ? Object.keys(body) : null;
    const versionOk = keys !== null && keys.every((name) => name === 'expectedVersion') && (body.expectedVersion === undefined || (Number.isInteger(body.expectedVersion) && body.expectedVersion >= 0));
    if (!versionOk) return errorResponse({ status: 400, code: 'VALIDATION_FAILED', message: 'Please check the highlighted fields.' });

    calls.push({ key: key.toLowerCase(), orderId, body, headers: Object.fromEntries(request.headers.entries()), rawBody: rawText, index: calls.length });
    const call = { key: key.toLowerCase(), orderId, body, index: calls.length - 1 };

    const receipt = receipts.get(call.key);
    if (receipt) {
      if (receipt.fingerprint !== fingerprintOf(orderId, body)) return errorResponse({ status: 409, code: 'IDEMPOTENCY_KEY_REUSED', message: 'This Idempotency-Key was already used for a different request.' });
      return HttpResponse.json(receipt.body, { status: receipt.status, headers: { 'Idempotency-Replayed': 'true' } });
    }

    const plan = directive?.(call) ?? {};
    if (plan.delayMs) await delay(plan.delayMs);
    if (plan.networkError) return HttpResponse.error();
    if (plan.refuse) {
      const { status, code, stored = status === 409 } = plan.refuse;
      if (stored) receipts.set(call.key, { fingerprint: fingerprintOf(orderId, body), status, body: { error: { code, message: 'refused', details: [] } }, owner: token, orderId });
      return errorResponse({ status, code, message: 'refused' });
    }

    const order = visible(orderId, token);
    if (!order) return errorResponse({ status: 404, code: 'ORDER_NOT_FOUND', message: 'Order not found.' });
    const store409 = (code, details = []) => {
      receipts.set(call.key, { fingerprint: fingerprintOf(orderId, body), status: 409, body: { error: { code, message: 'refused', details } }, owner: token, orderId });
      return errorResponse({ status: 409, code, message: 'refused', details });
    };
    // [backend code] a finished order is refused BEFORE the version is compared, and the refusal is stored
    if (FINAL.includes(order.status)) return store409('ORDER_NOT_CANCELABLE');
    if (order.status === 'UNKNOWN') return errorResponse({ status: 409, code: 'ORDER_STATUS_UNCERTAIN', message: 'We are still confirming this order.' }); // temporary: not stored
    if (!OPEN.includes(order.status)) return store409('ORDER_NOT_CANCELABLE');
    if (plan.temporaryVersionConflict) return errorResponse({ status: 409, code: 'VERSION_CONFLICT', message: 'The order changed in the meantime.' }); // temporary: not stored
    if (body.expectedVersion !== undefined && order.version !== body.expectedVersion) return store409('VERSION_CONFLICT');

    snapshots.set(orderId, { ...order });
    let version = order.version;
    if (order.status === 'PENDING_ACK') version += 1; // [backend code, OpenAPI text] acknowledged first
    version += 1;
    const cancelled = { ...order, status: 'CANCELED', version, cancelRequestedAt: NOW, terminalReasonCode: 'CUSTOMER_CANCEL' };
    held.set(orderId, cancelled);
    receipts.set(call.key, { fingerprint: fingerprintOf(orderId, body), status: 200, body: cancelled, owner: token, orderId });
    if (plan.cancelThenNetworkError) return HttpResponse.error();
    if (plan.unreadable) return new HttpResponse('<html>not json</html>', { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (plan.otherOrder) return jsonResponse({ ...cancelled, accountId: cancelled.accountId + 1 });
    if (plan.notCanceled) return jsonResponse({ ...cancelled, status: 'WORKING' });
    if (plan.fewerFills) return jsonResponse({ ...cancelled, filledQuantity: Math.max(0, cancelled.filledQuantity - 100) });
    return jsonResponse(cancelled);
  });

  /** GET /requests/{key}?operation=...: OpenAPI "Outcome of an earlier request". 404 REQUEST_NOT_FOUND = no finished result yet (also for another user's key). */
  const receiptHandler = http.get(apiPath('/requests/:key'), async ({ request, params }) => {
    const token = tokenOf(request);
    const failed = authFailure(token);
    if (failed) return failed;
    const key = String(params.key).toLowerCase();
    const operation = new URL(request.url).searchParams.get('operation');
    if (!UUID.test(key) || !['PLACE_ORDER', 'CANCEL_ORDER', 'TOP_UP', 'WITHDRAW', 'RESET_RUN', 'OPEN_ACCOUNT'].includes(operation)) {
      return errorResponse({ status: 400, code: 'VALIDATION_FAILED', message: 'Please check the highlighted fields.' });
    }
    reads.push({ kind: 'receipt', key, operation, index: reads.length, headers: Object.fromEntries(request.headers.entries()) });
    const plan = readDirective?.({ key, index: reads.length - 1, kind: 'receipt' }) ?? {};
    if (plan.delayMs) await delay(plan.delayMs);
    if (plan.networkError) return HttpResponse.error();
    if (plan.status) return errorResponse({ status: plan.status, code: 'SERVICE_UNAVAILABLE', message: 'busy', retryAfterSeconds: plan.retryAfterSeconds ?? null });
    const receipt = receipts.get(key);
    const notFound = () => errorResponse({ status: 404, code: 'REQUEST_NOT_FOUND', message: 'No finished request with this key yet.' });
    if (!receipt || receipt.owner !== token || operation !== 'CANCEL_ORDER' || plan.hide) return notFound();
    const base = {
      operation: 'CANCEL_ORDER', idempotencyKey: key, outcome: receipt.status === 200 ? 'COMPLETED' : 'REJECTED', httpStatus: receipt.status, response: receipt.body,
      resourceType: receipt.status === 200 ? 'trade_order' : null, resourceKey: receipt.status === 200 ? String(receipt.body.orderId) : null, completedAt: NOW,
    };
    const variants = {
      wrongOperation: { ...base, operation: 'PLACE_ORDER' },
      wrongKey: { ...base, idempotencyKey: '99999999-9999-4999-8999-999999999999' },
      badBody: { ...base, response: 'not an order' },
      badResource: { ...base, resourceKey: '424242' },
      otherOrder: { ...base, response: { ...receipt.body, accountId: receipt.body.accountId + 1 } },
      notCanceled: { ...base, response: { ...receipt.body, status: 'WORKING' } },
      storedRefusalUnknown: { ...base, outcome: 'REJECTED', httpStatus: 409, response: { error: { code: 'SOMETHING_NEW', message: 'x' } }, resourceKey: null },
      status200Rejected: { ...base, outcome: 'REJECTED', httpStatus: 200, response: { error: { code: 'X', message: 'x' } } },
      unknownOutcome: { ...base, outcome: 'PENDING' },
    };
    return jsonResponse(variants[plan.receipt] ?? base);
  });

  /** GET /orders/{orderId} for the orders THIS mock holds (the isolated tests do not use the dataset of the app mock). */
  const orderHandler = http.get(apiPath('/orders/:orderId'), async ({ request, params }) => {
    const token = tokenOf(request);
    const failed = authFailure(token);
    if (failed) return failed;
    const orderId = parseRouteId(params.orderId);
    reads.push({ kind: 'order', orderId, index: reads.length });
    const plan = readDirective?.({ key: null, orderId, index: reads.length - 1, kind: 'order' }) ?? {};
    if (plan.delayMs) await delay(plan.delayMs);
    if (plan.networkError) return HttpResponse.error();
    const order = visible(orderId, token);
    if (!order || plan.order === 'missing') return errorResponse({ status: 404, code: 'ORDER_NOT_FOUND', message: 'Order not found.' });
    if (plan.order === 'unreadable') return new HttpResponse('<html>not json</html>', { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (plan.order === 'other') return jsonResponse({ ...order, orderId: orderId + 1 });
    if (plan.order === 'stale') return jsonResponse(snapshots.get(orderId) ?? order); // an OLD reading arriving late
    return jsonResponse(order);
  });

  return { handlers: [postHandler, receiptHandler, orderHandler], receipts, calls, reads, held, setOrder };
}
