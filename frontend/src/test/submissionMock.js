import { delay, http, HttpResponse } from 'msw';
import { apiPath, errorResponse, jsonResponse } from '../mocks/http.js';
import { parseRouteId } from '../utils/identifiers.js';
import { PLACE_ORDER_FIELDS } from '../utils/placeOrderContract.js';

/**
 * A MOCK of POST /orders for the isolated tests of Batch 14b (tests only; nothing in the application imports this file). The mock API of the demo has its own, simpler placement (src/mocks/orderPlacement.js); this one can also lose, delay and spoil answers.
 *
 * What it follows is the contract, backend/docs/openapi.yaml (read only): the Idempotency-Key header (a UUID), a Bearer token, the exact PlaceOrderRequest body, `201` with an Order plus reservedCash,
 * reservedQuantity, estimatedFees and createdAt, the same key with the same request giving the stored first answer with `Idempotency-Replayed: true`, the same key with another request giving 409 IDEMPOTENCY_KEY_REUSED,
 * and a stored 409 refusal. Two codes (IDEMPOTENCY_KEY_REQUIRED / _INVALID, 400) are named only in the backend source, not in the OpenAPI.
 *
 * What is a TEST MECHANISM and NOT an API guarantee: the `directive` function (it makes a call answer 503, a lost connection, a slow answer, an unreadable answer, an answer about another order), the illustrative amounts
 * (`reservedCash`, `estimatedFees` are fixed example figures, not the server's rule), the order ids, and the dates. Nothing here proves how the real server behaves beyond what the OpenAPI says.
 */

const stable = (value) => JSON.stringify(PLACE_ORDER_FIELDS.map((field) => [field, value?.[field]]));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * @param {object} [options]
 * @param {(call: { key: string, body: object, index: number }) => object | undefined} [options.directive] TEST MECHANISM: what this call should do instead of the normal answer. One of
 *   `{ refuse: { status, code, stored }, loseResponse? }`, `{ networkError: true }`, `{ createThenNetworkError: true }` (the order IS made, the answer is lost), `{ delayMs }` (answers late; with `then`: the same directives afterwards),
 *   `{ unreadable: true }` (a 201 whose body is not JSON), `{ otherOrder: true }` (a 201 for another order).
 * @param {Set<string>} [options.expiredTokens] Bearer tokens the mock calls expired (401 TOKEN_EXPIRED)
 * @param {(call: { key: string, index: number, kind: 'receipt' | 'order', orderId?: number }) => object | undefined} [options.readDirective] TEST MECHANISM for the two READS of Batch 14c: `{ networkError }`, `{ delayMs }`, `{ hide: true }` (a
 *   receipt that is not visible yet: 404), `{ receipt: 'wrongOperation' | 'wrongKey' | 'badBody' | 'badResource' | 'otherOrder' | 'storedRefusalUnknown' | 'status200Rejected' }`, `{ order: 'missing' | 'other' | 'unreadable' | 'progressed' }`, `{ status: 503 }`.
 *   Also: a receipt belongs to the token that made it (another token sees 404, as the OpenAPI says "this user's"), and the `operation` query is required (400 otherwise).
 */
export function createSubmissionMock({ directive, readDirective, expiredTokens = new Set() } = {}) {
  const receipts = new Map(); // key -> { fingerprint, status, body, owner }
  const reads = []; // every GET the mock answered: { kind, key | orderId, index }
  const calls = []; // every request that reached the mock
  const created = []; // orders the mock made
  let nextOrderId = 1000;

  const orderBody = (request) => ({
    orderId: nextOrderId,
    accountId: request.accountId,
    paperRunId: request.paperRunId,
    instrumentId: request.instrumentId,
    symbol: 'BNSA',
    side: request.side,
    orderType: 'LIMIT',
    quantity: request.quantity,
    limitPrice: request.limitPrice,
    timeInForce: 'DAY',
    status: 'PENDING_ACK',
    version: 1,
    sessionDate: '2026-12-17',
    expiresAt: '2026-12-17T09:00:00Z',
    submittedAt: '2026-12-17T04:00:00Z',
    queuedAt: null,
    cancelRequestedAt: null,
    terminalReasonCode: null,
    filledQuantity: 0,
    reservedCash: request.side === 'BUY' ? '551000.00' : '0.00', // ILLUSTRATIVE figures of the fixture
    reservedQuantity: request.side === 'SELL' ? request.quantity : 0,
    estimatedFees: request.side === 'BUY' ? '1000.00' : null,
    createdAt: '2026-12-17T04:00:00Z',
  });

  const handler = http.post(apiPath('/orders'), async ({ request }) => {
    const token = (request.headers.get('authorization') ?? '').replace(/^Bearer /, '');
    if (!token) return errorResponse({ status: 401, code: 'AUTH_REQUIRED', message: 'Please sign in.' });
    if (expiredTokens.has(token)) return errorResponse({ status: 401, code: 'TOKEN_EXPIRED', message: 'Your sign-in has expired.' });

    const key = request.headers.get('idempotency-key');
    if (!key) return errorResponse({ status: 400, code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'Send an Idempotency-Key header (a UUID) with this request.' });
    if (!UUID.test(key)) return errorResponse({ status: 400, code: 'IDEMPOTENCY_KEY_INVALID', message: 'The Idempotency-Key header must be a UUID.' });

    let body;
    try {
      body = await request.json();
    } catch {
      return errorResponse({ status: 400, code: 'MALFORMED_JSON', message: 'The request body is not valid JSON.' });
    }
    calls.push({ key: key.toLowerCase(), body, headers: Object.fromEntries(request.headers.entries()), index: calls.length });
    const call = { key: key.toLowerCase(), body, index: calls.length - 1 };

    const bodyKeys = Object.keys(body ?? {});
    const exact = bodyKeys.length === PLACE_ORDER_FIELDS.length && PLACE_ORDER_FIELDS.every((field) => bodyKeys.includes(field));
    if (!exact) return errorResponse({ status: 400, code: 'VALIDATION_FAILED', message: 'Please check the highlighted fields.' });

    const receipt = receipts.get(call.key);
    if (receipt) {
      if (receipt.fingerprint !== stable(body)) return errorResponse({ status: 409, code: 'IDEMPOTENCY_KEY_REUSED', message: 'This Idempotency-Key was already used for a different request.' });
      const replay = { 'Idempotency-Replayed': 'true' };
      return receipt.status === 201 ? jsonResponse(receipt.body, { status: 201, headers: replay }) : HttpResponse.json(receipt.body, { status: receipt.status, headers: replay });
    }

    const plan = directive?.(call) ?? {};
    if (plan.delayMs) await delay(plan.delayMs);
    if (plan.networkError) return HttpResponse.error();
    if (plan.refuse) {
      const { status, code, stored = status === 409 } = plan.refuse;
      const response = errorResponse({ status, code, message: 'refused' });
      if (stored) receipts.set(call.key, { fingerprint: stable(body), status, body: { error: { code, message: 'refused', details: [] } }, owner: token });
      return plan.loseResponse ? HttpResponse.error() : response; // `loseResponse`: the refusal is stored but the answer never arrives
    }
    const order = orderBody(body);
    nextOrderId += 1;
    created.push(order);
    receipts.set(call.key, { fingerprint: stable(body), status: 201, body: order, owner: token });
    if (plan.createThenNetworkError) return HttpResponse.error();
    if (plan.unreadable) return new HttpResponse('<html>not json</html>', { status: 201, headers: { 'Content-Type': 'application/json' } });
    if (plan.otherOrder) return jsonResponse({ ...order, accountId: order.accountId + 1 }, { status: 201 });
    return jsonResponse(order, { status: 201 });
  });

  const tokenOf = (request) => (request.headers.get('authorization') ?? '').replace(/^Bearer /, '');

  /** GET /requests/{key}?operation=...: OpenAPI "Outcome of an earlier request". 404 REQUEST_NOT_FOUND = no finished result yet (also for another user's key). */
  const receiptHandler = http.get(apiPath('/requests/:key'), async ({ request, params }) => {
    const token = tokenOf(request);
    if (!token) return errorResponse({ status: 401, code: 'AUTH_REQUIRED', message: 'Please sign in.' });
    if (expiredTokens.has(token)) return errorResponse({ status: 401, code: 'TOKEN_EXPIRED', message: 'Your sign-in has expired.' });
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
    if (!receipt || receipt.owner !== token || operation !== 'PLACE_ORDER' || plan.hide) return notFound();
    const base = { operation: 'PLACE_ORDER', idempotencyKey: key, outcome: receipt.status === 201 ? 'COMPLETED' : 'REJECTED', httpStatus: receipt.status, response: receipt.body, resourceType: receipt.status === 201 ? 'trade_order' : null, resourceKey: receipt.status === 201 ? String(receipt.body.orderId) : null, completedAt: '2026-12-17T04:00:01Z' };
    const variants = {
      wrongOperation: { ...base, operation: 'CANCEL_ORDER' },
      wrongKey: { ...base, idempotencyKey: '99999999-9999-4999-8999-999999999999' },
      badBody: { ...base, response: 'not an order' },
      badResource: { ...base, resourceKey: '424242' },
      otherOrder: { ...base, response: { ...receipt.body, accountId: receipt.body.accountId + 1 } },
      storedRefusalUnknown: { ...base, outcome: 'REJECTED', httpStatus: 409, response: { error: { code: 'SOMETHING_NEW', message: 'x' } }, resourceKey: null },
      status200Rejected: { ...base, outcome: 'REJECTED', httpStatus: 200, response: { error: { code: 'X', message: 'x' } } },
    };
    return jsonResponse(variants[plan.receipt] ?? base);
  });

  /** GET /orders/{orderId} for the orders THIS mock made (the isolated tests do not use the dataset of the app mock). */
  const orderHandler = http.get(apiPath('/orders/:orderId'), async ({ request, params }) => {
    if (params.orderId === 'estimate') return undefined; // GET /orders/estimate is answered by the normal mock API
    const token = tokenOf(request);
    if (!token) return errorResponse({ status: 401, code: 'AUTH_REQUIRED', message: 'Please sign in.' });
    if (expiredTokens.has(token)) return errorResponse({ status: 401, code: 'TOKEN_EXPIRED', message: 'Your sign-in has expired.' });
    const orderId = parseRouteId(params.orderId);
    reads.push({ kind: 'order', orderId, index: reads.length });
    const plan = readDirective?.({ key: null, orderId, index: reads.length - 1, kind: 'order' }) ?? {};
    if (plan.delayMs) await delay(plan.delayMs);
    if (plan.networkError) return HttpResponse.error();
    const order = created.find((candidate) => candidate.orderId === orderId);
    if (!order || plan.order === 'missing') return errorResponse({ status: 404, code: 'ORDER_NOT_FOUND', message: 'Order not found.' });
    if (plan.order === 'unreadable') return new HttpResponse('<html>not json</html>', { status: 200, headers: { 'Content-Type': 'application/json' } });
    const plain = Object.fromEntries(Object.entries(order).filter(([field]) => !['reservedCash', 'reservedQuantity', 'estimatedFees', 'createdAt'].includes(field))); // the Order schema of GET has no reservation fields
    if (plan.order === 'other') return jsonResponse({ ...plain, orderId: orderId + 1 });
    return jsonResponse(plan.order === 'progressed' ? { ...plain, status: 'WORKING', version: 2 } : plain);
  });

  return { handler, handlers: [handler, receiptHandler, orderHandler], receipts, calls, created, reads };
}
