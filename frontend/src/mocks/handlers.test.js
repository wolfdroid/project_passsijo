// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createHttpClient } from '../services/httpClient.js';
import { setupMockServer } from '../test/mockServer.js';
import { signInForBearer } from '../test/mockSignIn.js';

setupMockServer();
const client = createHttpClient({ baseUrl: '/api/v1' });
const get = (path, query) => client.get(path, query ? { query } : undefined);
const fail = async (promise) =>
  promise.then(
    () => {
      throw new Error('expected a rejection');
    },
    (error) => error,
  );

describe('every endpoint answers with the shape of the contract', () => {
  it('GET /me (needs a Bearer token since Batch 8b-4)', async () => {
    const { headers } = await signInForBearer(client);
    const { data, status, requestId } = await client.get('/me', { headers });
    expect(status).toBe(200);
    expect(requestId).toMatch(/^mock-req-\d{6}$/);
    expect(data).toEqual({ userId: 1, username: 'raka_demo', role: 'CUSTOMER', status: 'ACTIVE', email: 'raka.demo@example.test', emailVerified: true, staffRoles: [] });
  });

  it('GET /accounts has only { data }, and /accounts/1 adds runs', async () => {
    const list = (await get('/accounts')).data;
    expect(Object.keys(list)).toEqual(['data']);
    expect(list.data).toHaveLength(1);
    const detail = (await get('/accounts/1')).data;
    expect(detail.accountId).toBe(1);
    expect(detail.runs.map((run) => run.paperRunId)).toEqual([1, 2]);
  });

  it('GET /instruments is paginated and /instruments/:id adds the price rules', async () => {
    const list = (await get('/instruments')).data;
    expect(list).toMatchObject({ page: 1, pageSize: 20, total: 4 });
    expect(list.data).toHaveLength(4);
    const page = (await get('/instruments', { page: 2, pageSize: 3 })).data;
    expect(page).toMatchObject({ page: 2, pageSize: 3, total: 4 });
    expect(page.data.map((item) => item.symbol)).toEqual(['PNGN']);
    const detail = (await get('/instruments/1')).data;
    expect(detail.priceStepRules.bands.at(-1)).toEqual({ tick: 25 });
    expect(detail.priceLimit).toEqual({ method: 'PERCENT_OF_REFERENCE', parameters: { pct: 5 } });
  });

  it('GET /instruments/:id/quote', async () => {
    const { data } = await get('/instruments/1/quote');
    expect(data).toMatchObject({ instrumentId: 1, symbol: 'BNSA', lastPrice: '5500.00', isStale: false });
  });

  it('GET /instruments/:id/bars: default range, explicit range, envelope', async () => {
    const full = (await get('/instruments/1/bars')).data;
    expect(full).toMatchObject({ instrumentId: 1, symbol: 'BNSA', synthetic: true, to: '2026-12-10', from: '2026-11-11' });
    expect(full.data.at(-1).sessionDate).toBe('2026-12-10');
    const range = (await get('/instruments/1/bars', { from: '2026-12-01', to: '2026-12-03' })).data;
    expect(range.data.map((bar) => bar.sessionDate)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
  });

  it('GET /orders: newest first, default active run, envelope with paperRunId', async () => {
    const { data } = await get('/orders', { accountId: 1 });
    expect(data).toMatchObject({ page: 1, pageSize: 20, total: 9, paperRunId: 2 });
    expect(data.data.map((order) => order.orderId)).toEqual([11, 10, 9, 8, 7, 6, 5, 4, 3]);
    expect(new Set(data.data.map((order) => order.status)).size).toBe(9);
  });

  it('GET /orders filters by status and run, and pages', async () => {
    expect((await get('/orders', { accountId: 1, status: 'WORKING' })).data.data.map((o) => o.orderId)).toEqual([8]);
    const archived = (await get('/orders', { accountId: 1, paperRunId: 1 })).data;
    expect(archived).toMatchObject({ paperRunId: 1, total: 2 });
    expect(archived.data.map((o) => o.orderId)).toEqual([2, 1]);
    const page = (await get('/orders', { accountId: 1, page: 2, pageSize: 4 })).data;
    expect(page.data.map((o) => o.orderId)).toEqual([7, 6, 5, 4]);
  });

  it('GET /orders/:id returns the order, of any status', async () => {
    expect((await get('/orders/8')).data).toMatchObject({ orderId: 8, status: 'WORKING', symbol: 'BNSA' });
    expect((await get('/orders/11')).data.status).toBe('UNKNOWN');
  });

  it('GET positions, cash and performance of the active run and of the archived run', async () => {
    const positions = (await get('/accounts/1/positions')).data;
    expect(positions).toMatchObject({ accountId: 1, paperRunId: 2 });
    expect(positions.data.map((p) => p.symbol)).toEqual(['BNSA', 'BMDK']);
    expect((await get('/accounts/1/positions', { paperRunId: 1 })).data.data).toEqual([]);
    expect((await get('/accounts/1/cash')).data).toMatchObject({ paperRunId: 2, buyingPower: '3427155.50' });
    expect((await get('/accounts/1/cash', { paperRunId: 1 })).data.runStatus).toBe('ARCHIVED');
    const performance = (await get('/accounts/1/performance')).data;
    expect(performance).toMatchObject({ totalEquity: '10494128.00', returnPercent: null });
    expect((await get('/accounts/1/performance', { paperRunId: 1 })).data.netProfitLoss).toBe('5091.00');
  });
});

describe('errors use the contract envelope', () => {
  const cases = [
    ['/accounts/99', 404, 'ACCOUNT_NOT_FOUND'],
    ['/accounts/99/cash', 404, 'ACCOUNT_NOT_FOUND'],
    ['/accounts/1/cash?paperRunId=99', 404, 'PAPER_RUN_NOT_FOUND'],
    ['/accounts/1/positions?paperRunId=99', 404, 'PAPER_RUN_NOT_FOUND'],
    ['/accounts/1/performance?paperRunId=99', 404, 'PAPER_RUN_NOT_FOUND'],
    ['/instruments/99', 404, 'INSTRUMENT_NOT_FOUND'],
    ['/instruments/99/quote', 404, 'INSTRUMENT_NOT_FOUND'],
    ['/instruments/99/bars', 404, 'INSTRUMENT_NOT_FOUND'],
    ['/orders/99', 404, 'ORDER_NOT_FOUND'],
    ['/orders?accountId=99', 404, 'ACCOUNT_NOT_FOUND'],
    ['/orders?accountId=1&paperRunId=99', 404, 'PAPER_RUN_NOT_FOUND'],
    ['/instruments/1/bars?from=2026-12-05&to=2026-12-01', 400, 'AFTER_TO'],
    ['/instruments/1/bars?from=2025-01-01&to=2026-12-01', 400, 'RANGE_TOO_LONG'],
  ];
  it.each(cases)('%s -> %i %s', async (path, status, code) => {
    const [pathname, search = ''] = path.split('?');
    const error = await fail(get(pathname, Object.fromEntries(new URLSearchParams(search))));
    expect(error).toMatchObject({ name: 'AppError', status, code });
    expect(error.requestId).toMatch(/^mock-req-/);
  });

  const invalid = [
    ['/orders', {}, 'accountId', 'REQUIRED'],
    ['/orders', { accountId: 'abc' }, 'accountId', 'INVALID_ID'],
    ['/orders', { accountId: 0 }, 'accountId', 'INVALID_ID'],
    ['/orders', { accountId: 1, paperRunId: '-1' }, 'paperRunId', 'INVALID_ID'],
    ['/orders', { accountId: 1, status: 'DONE' }, 'status', 'INVALID_VALUE'],
    ['/orders', { accountId: 1, page: 0 }, 'page', 'INVALID_VALUE'],
    ['/orders', { accountId: 1, pageSize: 101 }, 'pageSize', 'INVALID_VALUE'],
    ['/instruments', { pageSize: 'x' }, 'pageSize', 'INVALID_VALUE'],
    ['/accounts/abc', {}, 'accountId', 'INVALID_ID'],
    ['/accounts/1.5/cash', {}, 'accountId', 'INVALID_ID'],
    ['/orders/abc', {}, 'orderId', 'INVALID_ID'],
    ['/instruments/abc', {}, 'instrumentId', 'INVALID_ID'],
    ['/instruments/1/bars', { from: '2026-13-40' }, 'from', 'INVALID_DATE'],
    ['/instruments/1/bars', { to: 'yesterday' }, 'to', 'INVALID_DATE'],
  ];
  it.each(invalid)('%s %j -> 400 VALIDATION_FAILED on %s', async (path, query, field, issue) => {
    const error = await fail(get(path, query));
    expect(error).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
    expect(error.details.fieldErrors).toEqual([expect.objectContaining({ field, issue })]);
  });
});

describe('responses and the dataset', () => {
  it('every response has a different X-Request-Id, counted from 1 in each test', async () => {
    const a = await get('/accounts');
    const b = await get('/accounts');
    expect([a.requestId, b.requestId]).toEqual(['mock-req-000001', 'mock-req-000002']);
  });

  it('changing a response does not change the next response', async () => {
    const first = (await get('/orders/8')).data;
    first.status = 'CANCELED';
    const list = (await get('/orders', { accountId: 1 })).data;
    list.data.length = 0;
    expect((await get('/orders/8')).data.status).toBe('WORKING');
    expect((await get('/orders', { accountId: 1 })).data.data).toHaveLength(9);
  });

  it('a mutating method other than placing, cancelling an order or starting a new run is not mocked, so it fails loudly instead of changing anything', async () => {
    const error = await fail(client.post('/orders/8/replace', {}));
    expect(error.code).toBe('NETWORK_ERROR');
  });
});
