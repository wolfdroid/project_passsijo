// @vitest-environment jsdom
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiPath } from '../mocks/http.js';
import { server } from '../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../stores/useAuthStore.js';
import { CUSTOMER, sessionOf } from '../test/authFixtures.js';
import { setupMockServer } from '../test/mockServer.js';
import { createSubmissionMock } from '../test/submissionMock.js';
import { buildPlaceOrderRequest } from '../utils/placeOrderContract.js';
import { AppError, ERROR_CODES } from './appError.js';
import { createAuthTransport } from './authTransport.js';
import { readAuthSnapshot } from './authTransportSetup.js';
import { createHttpClient } from './httpClient.js';
import { createOrderSubmissionApi } from './orderSubmissionApi.js';

/**
 * The submission service on the REAL HTTP client and the REAL auth transport, against the isolated MSW mock of POST /orders (src/test/submissionMock.js). The mock follows the OpenAPI; its directives (503, lost
 * connection, slow answer, unreadable answer) are TEST MECHANISMS, not API guarantees. Nothing here touches a backend.
 */
setupMockServer();

const K1 = '11111111-1111-4111-8111-111111111111';
const K2 = '22222222-2222-4222-8222-222222222222';
const request = (over = {}, more = {}) => buildPlaceOrderRequest({ accountId: 1, paperRunId: 2, instrumentId: 3, side: 'BUY', price: '5500.00', shares: '500', ...over, ...more }).request;
const A0 = {};
const settle = (promise) => promise.then((value) => ({ ok: true, value }), (error) => ({ ok: false, error }));

beforeEach(() => {
  resetAuthStoreForTests();
  useAuthStore.getState().setSession(sessionOf(CUSTOMER, { accessToken: 'token-one' }));
});
afterEach(() => resetAuthStoreForTests());

function world({ timeoutMs, refreshSession, ...mockOptions } = {}) {
  const mock = createSubmissionMock(mockOptions);
  server.use(mock.handler);
  const client = createHttpClient({ baseUrl: 'http://localhost/api/v1', timeoutMs });
  const transport = createAuthTransport({ client, getAuth: readAuthSnapshot, refreshSession });
  return { mock, api: createOrderSubmissionApi(transport) };
}
const place = (api, over = {}) => api.placeOrder({ request: request(), idempotencyKey: K1, ...over });

describe('the request that is sent', () => {
  it('is a POST to /orders with the Bearer token, the Idempotency-Key header, a JSON body of exactly the eight fields, and nothing else', async () => {
    const { api, mock } = world();
    await place(api);
    expect(mock.calls).toHaveLength(1);
    const [call] = mock.calls;
    expect(call.headers.authorization).toBe('Bearer token-one');
    expect(call.headers['idempotency-key']).toBe(K1);
    expect(call.headers['content-type']).toMatch(/application\/json/);
    expect(call.body).toEqual({ accountId: 1, paperRunId: 2, instrumentId: 3, side: 'BUY', orderType: 'LIMIT', quantity: 500, limitPrice: '5500.00', timeInForce: 'DAY' });
    expect(typeof call.body.quantity).toBe('number');
    expect(call.body.limitPrice).toBe('5500.00');
  });
  it('refuses to send anything that is not a PlaceOrderRequest or has no valid key: INVALID_REQUEST, no request leaves, no key is made', async () => {
    const { api, mock } = world();
    for (const input of [
      { request: { ...request(), status: 'FILLED' }, idempotencyKey: K1 }, { request: { ...request(), quantity: '500' }, idempotencyKey: K1 }, { request: request(), idempotencyKey: undefined },
      { request: request(), idempotencyKey: 'abc' }, { request: null, idempotencyKey: K1 }, undefined,
    ]) {
      const result = await settle(api.placeOrder(input));
      expect(result.ok).toBe(false);
      expect(result.error).toMatchObject({ code: ERROR_CODES.INVALID_REQUEST });
      expect(result.error.outcomeUncertain).toBeFalsy();
    }
    expect(mock.calls).toHaveLength(0);
  });
  it('needs a transport with post', () => {
    expect(() => createOrderSubmissionApi({ get: () => {} })).toThrow(TypeError);
    expect(() => createOrderSubmissionApi(null)).toThrow(TypeError);
  });
});

describe('a 201 is ACCEPTED, as an order that was asked for', () => {
  it('returns the order with the reservation fields as the server gave them, and replayed:false', async () => {
    const { api } = world();
    const { order, replayed } = await place(api);
    expect(replayed).toBe(false);
    expect(order).toMatchObject({ orderId: 1000, status: 'PENDING_ACK', accountId: 1, paperRunId: 2, instrumentId: 3, side: 'BUY', quantity: 500, limitPrice: '5500.00', filledQuantity: 0 });
    expect(order.reservedCash).toBe('551000.00'); // the fixture's illustrative figure, as given
  });
  it('the same key and the same request again gives the stored first answer (Idempotency-Replayed) and makes NO second order', async () => {
    const { api, mock } = world();
    const first = await place(api);
    const second = await place(api);
    expect(second.replayed).toBe(true);
    expect(second.order.orderId).toBe(first.order.orderId);
    expect(mock.created).toHaveLength(1);
    expect(mock.calls).toHaveLength(2);
  });
  it('the same key with ANOTHER request is 409 IDEMPOTENCY_KEY_REUSED (and still no second order)', async () => {
    const { api, mock } = world();
    await place(api);
    const result = await settle(place(api, { request: request({ shares: '600' }) }));
    expect(result.error).toMatchObject({ status: 409, code: 'IDEMPOTENCY_KEY_REUSED' });
    expect(mock.created).toHaveLength(1);
  });
  it('a NEW key for the same request is a NEW order (the key, not the payload, is what protects: a regenerated key is a second order)', async () => {
    const { api, mock } = world();
    await place(api);
    await place(api, { idempotencyKey: K2 });
    expect(mock.created).toHaveLength(2);
  });
});

describe('definite refusals are AppErrors with the contract\'s status and code', () => {
  it('a business refusal (409 INSUFFICIENT_BUYING_POWER) is stored: the same key gives the same refusal again, and no order is made', async () => {
    const { api, mock } = world({ directive: () => ({ refuse: { status: 409, code: 'INSUFFICIENT_BUYING_POWER' } }) });
    const first = await settle(place(api));
    const again = await settle(place(api));
    for (const result of [first, again]) expect(result.error).toMatchObject({ status: 409, code: 'INSUFFICIENT_BUYING_POWER' });
    expect(first.error.outcomeUncertain).toBe(false);
    expect(mock.created).toHaveLength(0);
  });
  it('a 400 VALIDATION_FAILED, a 503 SERVICE_PAUSED (with Retry-After) and a 404 are AppErrors, none of them uncertain', async () => {
    for (const refuse of [{ status: 400, code: 'VALIDATION_FAILED' }, { status: 503, code: 'SERVICE_PAUSED' }, { status: 404, code: 'ACCOUNT_NOT_FOUND' }]) {
      const { api } = world({ directive: () => ({ refuse }) });
      const result = await settle(place(api));
      expect(result.error).toBeInstanceOf(AppError);
      expect(result.error).toMatchObject({ status: refuse.status, code: refuse.code, outcomeUncertain: false });
    }
  });
});

describe('authentication: a POST is never refreshed and never replayed', () => {
  it('no session token: 401 AUTH_REQUIRED, one request', async () => {
    resetAuthStoreForTests();
    const { api, mock } = world();
    const result = await settle(place(api));
    expect(result.error).toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
    expect(mock.calls).toHaveLength(0); // the mock records after the Bearer check
  });
  it('an expired token: 401 TOKEN_EXPIRED comes back as it is, the refresh is NOT asked, the POST is NOT sent again, and the key is not changed', async () => {
    const refreshSession = vi.fn(async () => { useAuthStore.setState({ accessToken: 'token-two' }); });
    const { api, mock } = world({ expiredTokens: new Set(['token-one']), refreshSession });
    const result = await settle(place(api));
    expect(result.error).toMatchObject({ status: 401, code: 'TOKEN_EXPIRED' });
    expect(refreshSession).not.toHaveBeenCalled();
    expect(mock.calls).toHaveLength(0);
    expect(mock.created).toHaveLength(0);
  });
  it('a request for a generation that is no longer current is not sent at all (the transport stops it before it leaves)', async () => {
    const { api, mock } = world();
    const stale = useAuthStore.getState().generation;
    useAuthStore.getState().clearSession();
    useAuthStore.getState().setSession(sessionOf(CUSTOMER, { accessToken: 'token-two' }));
    const result = await settle(place(api, { generation: stale }));
    expect(result.error).toMatchObject({ code: ERROR_CODES.REQUEST_ABORTED, outcomeUncertain: false });
    expect(mock.calls).toHaveLength(0);
  });
});

describe('an outcome that cannot be established is UNCERTAIN and is never sent again by itself', () => {
  it('a network failure: AppError NETWORK_ERROR with outcomeUncertain, and exactly one request', async () => {
    const { api, mock } = world({ directive: () => ({ networkError: true }) });
    const result = await settle(place(api));
    expect(result.error).toMatchObject({ code: ERROR_CODES.NETWORK_ERROR, outcomeUncertain: true });
    expect(mock.calls).toHaveLength(1);
  });
  it('a LOST RESPONSE: the order WAS made on the server but the answer never arrived: uncertain, one request, and the order exists (so uncertain is not failed)', async () => {
    const { api, mock } = world({ directive: () => ({ createThenNetworkError: true }) });
    const result = await settle(place(api));
    expect(result.error).toMatchObject({ outcomeUncertain: true });
    expect(mock.calls).toHaveLength(1);
    expect(mock.created).toHaveLength(1);
  });
  it('a TIMEOUT: REQUEST_TIMEOUT with outcomeUncertain; the late server still makes the order; one request; a later send with the SAME key (only because a test asks for it) replays that order', async () => {
    const { api, mock } = world({ timeoutMs: 40, directive: (call) => (call.index === 0 ? { delayMs: 250 } : undefined) });
    const result = await settle(place(api));
    expect(result.error).toMatchObject({ code: ERROR_CODES.REQUEST_TIMEOUT, outcomeUncertain: true });
    expect(mock.calls).toHaveLength(1);
    await new Promise((resolve) => setTimeout(resolve, 400)); // the late server finishes after the client gave up
    expect(mock.created).toHaveLength(1);
    const resent = await place(api, { idempotencyKey: K1 });
    expect(resent.replayed).toBe(true);
    expect(mock.created).toHaveLength(1); // the same key never makes a second order
  });
  it('an unreadable 201: INVALID_RESPONSE with outcomeUncertain (the order may exist)', async () => {
    const { api, mock } = world({ directive: () => ({ unreadable: true }) });
    const result = await settle(place(api));
    expect(result.error).toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE, outcomeUncertain: true });
    expect(mock.created).toHaveLength(1);
  });
  it('a 201 about a DIFFERENT order than the one sent is refused as uncertain, never shown', async () => {
    const { api } = world({ directive: () => ({ otherOrder: true }) });
    const result = await settle(place(api));
    expect(result.error).toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE, outcomeUncertain: true, status: 201 });
  });
  it('the service has no retry: after any failure the number of requests is exactly the number of calls', async () => {
    const { api, mock } = world({ directive: () => ({ networkError: true }) });
    await settle(place(api));
    await settle(place(api));
    expect(mock.calls).toHaveLength(2);
  });
});

describe('Batch 14d: a success that is not exactly what the contract promises is never ACCEPTED', () => {
  const valid = () => ({
    orderId: 1000, accountId: 1, paperRunId: 2, instrumentId: 3, symbol: 'BNSA', side: 'BUY', orderType: 'LIMIT', quantity: 500, limitPrice: '5500.00', timeInForce: 'DAY', status: 'PENDING_ACK', version: 1,
    sessionDate: '2026-12-17', expiresAt: '2026-12-17T09:00:00Z', submittedAt: '2026-12-17T04:00:00Z', queuedAt: null, cancelRequestedAt: null, terminalReasonCode: null, filledQuantity: 0,
    reservedCash: '551000.00', reservedQuantity: 0, estimatedFees: '1000.00', createdAt: '2026-12-17T04:00:00Z',
  });
  const answerWith = (status, body) => {
    const w = world();
    server.use(http.post(apiPath('/orders'), () => (body === undefined ? new HttpResponse(null, { status }) : HttpResponse.json(body, { status })))); // added AFTER world(): the last handler wins
    return w;
  };
  it.each([
    ['a 200 with a valid order', 200, () => valid()],
    ['a 202 with a valid order', 202, () => valid()],
    ['a 204 with no body', 204, () => undefined],
    ['a 201 with an empty body', 201, () => undefined],
    ['a 201 with an array', 201, () => [valid()]],
    ['a 201 with a string', 201, () => 'created'],
    ['a 201 with an order whose quantity is above what the request asked', 201, () => ({ ...valid(), quantity: 501 })],
    ['a 201 with another price', 201, () => ({ ...valid(), limitPrice: '5500.01' })],
    ['a 201 with another side', 201, () => ({ ...valid(), side: 'SELL' })],
    ['a 201 whose price is a number', 201, () => ({ ...valid(), limitPrice: 5500 })],
    ['a 201 whose reserved cash is negative', 201, () => ({ ...valid(), reservedCash: '-1.00' })],
    ['a 201 whose id is not a positive whole number', 201, () => ({ ...valid(), orderId: 0 })],
  ])('%s is INVALID_RESPONSE with outcomeUncertain (the order may exist), never a result', async (_name, status, body) => {
    const { api } = answerWith(status, body());
    const result = await settle(place(api));
    expect(result.ok).toBe(false);
    expect(result.error).toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE, outcomeUncertain: true });
  });
  it('a valid 201 with extra fields is accepted and the extra fields are dropped (nothing the contract does not list is kept)', async () => {
    const { api } = answerWith(201, { ...valid(), clientOrderKey: 'secret', fee: '9.99', status2: 'x' });
    const { order } = await place(api);
    expect(order.orderId).toBe(1000);
    expect(order).not.toHaveProperty('clientOrderKey');
    expect(order).not.toHaveProperty('fee');
  });
  it('the request body never carries BigInt, a fee, a status or a key; its quantity is a JSON number and its price a canonical string', async () => {
    const { api, mock } = world();
    await place(api, { request: request(A0, { shares: '9007199254740991' }) });
    expect(mock.calls[0].body.quantity).toBe(9007199254740991);
    expect(Object.keys(mock.calls[0].body)).toEqual(['accountId', 'paperRunId', 'instrumentId', 'side', 'orderType', 'quantity', 'limitPrice', 'timeInForce']);
  });
});
