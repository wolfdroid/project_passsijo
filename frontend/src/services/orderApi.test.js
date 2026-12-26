import { describe, expect, it, vi } from 'vitest';
import { AppError, ERROR_CODES } from './appError.js';
import { createOrderApi } from './orderApi.js';

const order = (over = {}) => ({ orderId: 7, accountId: 1, paperRunId: 2, instrumentId: 2, symbol: 'BMDK', side: 'BUY', orderType: 'LIMIT', quantity: 500, limitPrice: '1250.00', timeInForce: 'DAY', status: 'WORKING', version: 3, sessionDate: '2026-12-10', expiresAt: '2026-12-10T09:00:00Z', submittedAt: '2026-12-10T03:00:00Z', queuedAt: null, cancelRequestedAt: null, terminalReasonCode: null, filledQuantity: 0, ...over });
const pageBody = (orders, over = {}) => ({ data: orders, page: 1, pageSize: 10, total: orders.length, paperRunId: 2, ...over });
const make = (data) => {
  const get = vi.fn(async () => ({ data }));
  return { get, api: createOrderApi({ get }) };
};
const ask = { accountId: 1, paperRunId: 2, page: 1, pageSize: 10 };

describe('the data service of the order list and detail', () => {
  it('needs a read transport', () => {
    expect(() => createOrderApi()).toThrow(TypeError);
    expect(() => createOrderApi({})).toThrow(TypeError);
  });

  it('listOrders reads GET /orders with the account, the run, the page and the page size (the contract\'s parameters), and passes the signal on', async () => {
    const { get, api } = make(pageBody([order()]));
    const signal = new AbortController().signal;
    const answer = await api.listOrders({ ...ask, signal });
    expect(get).toHaveBeenCalledExactlyOnceWith('/orders', { signal, query: { accountId: 1, paperRunId: 2, page: 1, pageSize: 10 } });
    expect(answer.orders).toHaveLength(1);
    expect(answer.total).toBe(1);
  });

  it('a status is sent as `status` (one value of the enum) and no other filter is ever sent', async () => {
    const { get, api } = make(pageBody([order({ status: 'FILLED' })]));
    await api.listOrders({ ...ask, status: 'FILLED' });
    expect(get.mock.calls[0][1].query).toEqual({ accountId: 1, paperRunId: 2, status: 'FILLED', page: 1, pageSize: 10 });
    expect(Object.keys(get.mock.calls[0][1].query).sort()).toEqual(['accountId', 'page', 'pageSize', 'paperRunId', 'status']);
  });

  it('no status means no `status` key at all (not an empty one)', async () => {
    const { get, api } = make(pageBody([]));
    await api.listOrders({ ...ask, status: null });
    expect(get.mock.calls[0][1].query).not.toHaveProperty('status');
  });

  it('REFUSES a page for another page than the one asked, or for another run (it would be shown in a context it is not about)', async () => {
    await expect(make(pageBody([], { page: 2, total: 30 })).api.listOrders(ask)).rejects.toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
    await expect(make(pageBody([order()], { paperRunId: 1 })).api.listOrders(ask)).rejects.toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
  });

  it('REFUSES a list that holds an order of another account or another run, even when the page says it is the right run', async () => {
    await expect(make(pageBody([order({ accountId: 2 })])).api.listOrders(ask)).rejects.toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
    await expect(make(pageBody([order({ paperRunId: 1 })])).api.listOrders(ask)).rejects.toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
  });

  it('REFUSES a filtered list that holds an order of another status', async () => {
    await expect(make(pageBody([order({ status: 'WORKING' })])).api.listOrders({ ...ask, status: 'FILLED' })).rejects.toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
  });

  it('getOrder reads GET /orders/{id} with NO account or run in the request, and no query', async () => {
    const { get, api } = make(order());
    const signal = new AbortController().signal;
    const answer = await api.getOrder({ orderId: 7, signal });
    expect(get).toHaveBeenCalledExactlyOnceWith('/orders/7', { signal, query: undefined });
    expect(answer.orderId).toBe(7);
    expect(answer.accountId).toBe(1);
    expect(answer.paperRunId).toBe(2);
  });

  it('REFUSES an answer about another order than the one asked (an order X must never be shown as Y)', async () => {
    await expect(make(order({ orderId: 8 })).api.getOrder({ orderId: 7 })).rejects.toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
  });

  it('an unreadable body is INVALID_RESPONSE and carries no server text', async () => {
    const error = await make({ data: 'secret server text' }).api.listOrders(ask).catch((caught) => caught);
    expect(error).toBeInstanceOf(AppError);
    expect(error.code).toBe(ERROR_CODES.INVALID_RESPONSE);
    expect(String(error.message)).not.toMatch(/secret/);
    const detail = await make({ orderId: 7, secret: 'server text' }).api.getOrder({ orderId: 7 }).catch((caught) => caught);
    expect(detail.code).toBe(ERROR_CODES.INVALID_RESPONSE);
  });

  it('a failure of the transport is passed on as it is (an AppError with the server\'s status): a 404 stays a 404', async () => {
    const failure = new AppError('x', { code: 'NOT_FOUND', status: 404 });
    const api = createOrderApi({ get: vi.fn().mockRejectedValue(failure) });
    await expect(api.getOrder({ orderId: 7 })).rejects.toBe(failure);
    await expect(api.listOrders(ask)).rejects.toBe(failure);
  });

  const asked = { accountId: 1, paperRunId: 2, instrumentId: 2, side: 'BUY', orderType: 'LIMIT', quantity: 500, limitPrice: '1250.00', timeInForce: 'DAY' };
  const estimate = (over = {}) => ({ ...asked, symbol: 'BMDK', grossValue: '625000.00', estimatedFees: '937.50', estimatedTotal: '625937.50', lotSize: 100, priceStep: '5.00', referencePrice: '1245.00', lowerLimit: '1185.00', upperLimit: '1305.00', firstStatus: 'PENDING_ACK', sessionDate: '2026-12-10', expiresAt: '2026-12-10T09:00:00Z', asOf: '2026-12-10T07:06:00Z', ...over });

  it('estimateOrder reads GET /orders/estimate with the six fields of the order, and nothing else', async () => {
    const { get, api } = make(estimate());
    const signal = new AbortController().signal;
    const answer = await api.estimateOrder({ request: asked, signal });
    expect(get).toHaveBeenCalledExactlyOnceWith('/orders/estimate', { signal, query: { accountId: 1, paperRunId: 2, instrumentId: 2, side: 'BUY', quantity: 500, limitPrice: '1250.00' } });
    expect(answer).toMatchObject({ grossValue: '625000.00', estimatedFees: '937.50', estimatedTotal: '625937.50', firstStatus: 'PENDING_ACK' });
  });

  it.each([['another price', { limitPrice: '1255.00' }], ['another side', { side: 'SELL', estimatedTotal: '624062.50' }], ['another account', { accountId: 2 }], ['another quantity', { quantity: 600 }], ['a total that contradicts the fees', { estimatedTotal: '625000.00' }]])('REFUSES an estimate with %s', async (_name, over) => {
    await expect(make(estimate(over)).api.estimateOrder({ request: asked })).rejects.toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
  });

  it('offers reads only: no placing, no cancelling, no changing', () => {
    const api = createOrderApi({ get: vi.fn() });
    expect(Object.keys(api).sort()).toEqual(['estimateOrder', 'getOrder', 'listOrders']);
  });
});
