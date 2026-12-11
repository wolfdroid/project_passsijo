/**
 * Slice B1 against real Oracle: account opening, cash, transfers, orders, cancel, positions,
 * request outcomes and run reset. Covers acceptance cases TRADE-01, 02, 07 (cancel after final),
 * 10, 11, RUN-01, RUN-02, MONEY-01 and LEDGER-01 (balanced journals) from the developer guide.
 *
 * A NEW customer is registered for every run, so earlier runs never change the expected numbers.
 * The selling cases use the seeded demo user sim.budi, who owns settled BNSA shares; every order
 * the test places is canceled again at the end, so the demo data keeps no open orders.
 * Run with: npm run test:integration (see oracleTestApp.js for the safety switch).
 */
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { apiClient, createOracleTestApp, demoPassword, describeOracle, newCustomer } from '../helpers/oracleTestApp.js';
import { signIn } from '../helpers/signIn.js';

const BNSA = 1; // instrument id; seed reference price 5,400, price step 25, lot 100
const DGTL = 6; // suspended in the seed data

describeOracle('Slice B1 trading loop on Oracle', () => {
  let app;
  let db;
  let close;
  let api;
  let accountId;
  let runId;
  const placed = []; // orders to clean up

  const buy = (quantity, limitPrice = '5400.00', extra = {}) => ({
    accountId,
    paperRunId: runId,
    instrumentId: BNSA,
    side: 'BUY',
    orderType: 'LIMIT',
    quantity,
    limitPrice,
    timeInForce: 'DAY',
    ...extra,
  });
  const cash = async () => (await api.get(`/api/v1/accounts/${accountId}/cash`).expect(200)).body;

  beforeAll(async () => {
    ({ app, db, close } = await createOracleTestApp());
    api = apiClient(app, (await newCustomer(app)).accessToken);
  });

  afterAll(async () => {
    await close?.();
  });

  test('open account: starting cash, replay with the same key, only one account', async () => {
    const key = randomUUID();
    const first = await api.post('/api/v1/applications', { accountLabel: 'Latihan' }, key).expect(201);
    expect(first.body.account).toMatchObject({ label: 'Latihan', mode: 'PAPER', startingCash: '100000000.00', activeRun: { rulesVersion: 'SIM-RULES-1.2' } });
    accountId = first.body.account.accountId;
    runId = first.body.account.activeRun.paperRunId;

    const again = await api.post('/api/v1/applications', { accountLabel: 'Latihan' }, key).expect(201);
    expect(again.headers['idempotency-replayed']).toBe('true');
    expect(again.body).toEqual(first.body);

    const second = await api.post('/api/v1/applications', { accountLabel: 'Second' }).expect(409);
    expect(second.body.error.code).toBe('ACCOUNT_ALREADY_EXISTS');
  });

  test('money actions need an Idempotency-Key', async () => {
    const missing = await request(app)
      .post(`/api/v1/accounts/${accountId}/transfers`)
      .set(api.auth)
      .send({ paperRunId: runId, direction: 'TOP_UP', amount: '1.00' })
      .expect(400);
    expect(missing.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });

  test('cash view starts at the starting cash', async () => {
    expect(await cash()).toMatchObject({
      paperRunId: runId,
      settledCash: '100000000.00',
      reservedForBuyOrders: '0.00',
      unsettledBuyPayables: '0.00',
      unsettledSellReceivables: '0.00',
      pendingWithdrawals: '0.00',
      buyingPower: '100000000.00',
      withdrawableCash: '100000000.00',
    });
  });

  test('top-up and withdraw move cash exactly; limits are enforced and recorded (MONEY-01)', async () => {
    const path = `/api/v1/accounts/${accountId}/transfers`;
    const topUp = await api.post(path, { paperRunId: runId, direction: 'TOP_UP', amount: '5000000.00' }).expect(201);
    expect(topUp.body).toMatchObject({ status: 'COMPLETED', amount: '5000000.00', simulatedBankLabel: 'Dompet demo wondr (SIM)' });
    await api.post(path, { paperRunId: runId, direction: 'WITHDRAW', amount: '1000000.00' }).expect(201);
    expect((await cash()).settledCash).toBe('104000000.00');

    const overLimit = await api.post(path, { paperRunId: runId, direction: 'TOP_UP', amount: '95000000.01' }).expect(409);
    expect(overLimit.body.error).toMatchObject({ code: 'TOP_UP_LIMIT_REACHED', details: { usedToday: '5000000.00', dailyLimit: '100000000.00' } });
    const tooMuch = await api.post(path, { paperRunId: runId, direction: 'WITHDRAW', amount: '200000000.00' }).expect(409);
    expect(tooMuch.body.error).toMatchObject({ code: 'INSUFFICIENT_FUNDS', details: { available: '104000000.00' } });
    await api.post(path, { paperRunId: runId, direction: 'TOP_UP', amount: '100.5' }).expect(400);
    await api.post(path, { paperRunId: runId, direction: 'TOP_UP', amount: 100 }).expect(400);

    const list = await api.get(`${path}?pageSize=10`).expect(200);
    expect(list.body.total).toBe(4);
    expect(list.body.data.filter((t) => t.status === 'FAILED').map((t) => t.failureCode).sort()).toEqual(['INSUFFICIENT_FUNDS', 'TOP_UP_LIMIT_REACHED']);
    expect((await cash()).settledCash).toBe('104000000.00');
  });

  test('orders are checked against lot size, price step, price limits and suspension', async () => {
    const lot = await api.post('/api/v1/orders', buy(150)).expect(400);
    expect(lot.body.error.details[0]).toMatchObject({ field: 'quantity', issue: 'INVALID_LOT_MULTIPLE', lotSize: 100 });
    const step = await api.post('/api/v1/orders', buy(100, '5410.00')).expect(400);
    expect(step.body.error.details[0]).toMatchObject({ issue: 'INVALID_PRICE_STEP', priceStep: '25.00' });
    const limit = await api.post('/api/v1/orders', buy(100, '9000.00')).expect(400);
    expect(limit.body.error.details[0]).toMatchObject({ issue: 'PRICE_OUTSIDE_LIMIT', upperLimit: '6475.00', lowerLimit: '4320.00' });
    const suspended = await api.post('/api/v1/orders', buy(100, '156.00', { instrumentId: DGTL })).expect(409);
    expect(suspended.body.error.code).toBe('INSTRUMENT_SUSPENDED');
    const extraField = await api.post('/api/v1/orders', { ...buy(100), status: 'FILLED' }).expect(400);
    expect(extraField.body.error.details[0].issue).toBe('UNKNOWN_FIELD:status');
  });

  test('a buy order holds value + fees; retry with the same key replays it (TRADE-10, TRADE-11)', async () => {
    const key = randomUUID();
    const res = await api.post('/api/v1/orders', buy(100), key).expect(201);
    placed.push(res.body.orderId);
    expect(res.headers.location).toBe(`/api/v1/orders/${res.body.orderId}`);
    expect(res.body).toMatchObject({ symbol: 'BNSA', quantity: 100, limitPrice: '5400.00', reservedCash: '540810.00', estimatedFees: '810.00', version: 1 });
    expect(['PENDING_ACK', 'QUEUED']).toContain(res.body.status);

    expect(await cash()).toMatchObject({ reservedForBuyOrders: '540810.00', buyingPower: '103459190.00' });

    const replay = await api.post('/api/v1/orders', buy(100), key).expect(201);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect(replay.body).toEqual(res.body);
    const changed = await api.post('/api/v1/orders', buy(200), key).expect(409);
    expect(changed.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    const outcome = await api.get(`/api/v1/requests/${key}?operation=PLACE_ORDER`).expect(200);
    expect(outcome.body).toMatchObject({ outcome: 'COMPLETED', httpStatus: 201, resourceType: 'trade_order', resourceKey: String(res.body.orderId) });

    const detail = await api.get(`/api/v1/orders/${res.body.orderId}`).expect(200);
    expect(detail.body.reservation).toEqual({ status: 'ACTIVE', reservedCash: '540810.00', reservedQuantity: 0 });
    expect(detail.body.events[0].eventType).toBe('SUBMITTED');
  });

  test('not enough buying power -> 409 with the amounts', async () => {
    const res = await api.post('/api/v1/orders', buy(19200)).expect(409);
    expect(res.body.error).toMatchObject({ code: 'INSUFFICIENT_BUYING_POWER', details: { available: '103459190.00' } });
  });

  test('two buys at the same moment cannot spend the same cash (TRADE-01)', async () => {
    // Each order needs about 62% of the buying power, so only one can fit.
    const results = await Promise.all([api.post('/api/v1/orders', buy(11800)), api.post('/api/v1/orders', buy(11800))]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409]);
    const winner = results.find((r) => r.status === 201);
    placed.push(winner.body.orderId);
    expect(Number((await cash()).buyingPower)).toBeGreaterThanOrEqual(0);
  });

  test('selling shares you do not have is refused', async () => {
    const res = await api.post('/api/v1/orders', { ...buy(100), side: 'SELL' }).expect(409);
    expect(res.body.error.code).toBe('INSUFFICIENT_SHARES');
  });

  test('cancel releases the hold; cancelling a finished order is refused and recorded (TRADE-07)', async () => {
    const before = await cash();
    const orderId = placed[0];
    const canceled = await api.post(`/api/v1/orders/${orderId}/cancel`, {}).expect(200);
    expect(canceled.body).toMatchObject({ status: 'CANCELED', terminalReasonCode: 'CUSTOMER_CANCEL' });
    // Guide 9.5: during trading hours the order was PENDING_ACK; it is acknowledged first, never
    // moved straight to CANCELED (outside them it was QUEUED, which may be canceled directly).
    const history = (await api.get(`/api/v1/orders/${orderId}`).expect(200)).body.events.map((e) => e.eventType);
    const wasPending = history.includes('ACK');
    expect(canceled.body.version).toBe(wasPending ? 3 : 2);
    if (wasPending) expect(history.indexOf('ACK')).toBeLessThan(history.indexOf('CANCEL_CONFIRMED'));
    const after = await cash();
    expect(Number(after.buyingPower) - Number(before.buyingPower)).toBeCloseTo(540810, 2);

    const again = await api.post(`/api/v1/orders/${orderId}/cancel`, {}).expect(409);
    expect(again.body.error.code).toBe('ORDER_NOT_CANCELABLE');
    // An old version does not change the answer: the order is finished, and that is what counts.
    const stale = await api.post(`/api/v1/orders/${orderId}/cancel`, { expectedVersion: 1 }).expect(409);
    expect(stale.body.error.code).toBe('ORDER_NOT_CANCELABLE');
    const detail = await api.get(`/api/v1/orders/${orderId}`).expect(200);
    expect(detail.body.reservation.status).toBe('RELEASED');
    expect(detail.body.events.map((e) => e.eventType)).toEqual(expect.arrayContaining(['CANCEL_REQUESTED', 'CANCEL_CONFIRMED', 'CANCEL_REJECTED']));

    await api.post(`/api/v1/orders/${placed[1]}/cancel`, { expectedVersion: 1 }).expect(200);
  });

  test("another customer cannot see or cancel my orders (AUTH-03)", async () => {
    const other = apiClient(app, (await newCustomer(app)).accessToken);
    await other.get(`/api/v1/orders/${placed[0]}`).expect(404);
    await other.post(`/api/v1/orders/${placed[0]}/cancel`, {}).expect(404);
    await other.get(`/api/v1/accounts/${accountId}/cash`).expect(404);
  });

  test('orders list is paged and filtered by status', async () => {
    const res = await api.get(`/api/v1/orders?accountId=${accountId}&status=CANCELED`).expect(200);
    expect(res.body.total).toBe(2);
    expect(res.body.data.every((o) => o.status === 'CANCELED')).toBe(true);
  });

  test('reset is blocked by open orders, then starts a fresh run; the old run is closed (RUN-01, RUN-02)', async () => {
    const open = await api.post('/api/v1/orders', buy(100)).expect(201);
    const blocked = await api.post(`/api/v1/accounts/${accountId}/runs`, { currentPaperRunId: runId }).expect(409);
    expect(blocked.body.error.code).toBe('RUN_RESET_BLOCKED');
    expect(blocked.body.error.details).toEqual(expect.arrayContaining([{ blocker: 'OPEN_ORDERS', count: 1 }]));

    await api.post(`/api/v1/orders/${open.body.orderId}/cancel`, {}).expect(200);
    const reset = await api.post(`/api/v1/accounts/${accountId}/runs`, { currentPaperRunId: runId }).expect(201);
    expect(reset.body).toMatchObject({ previousPaperRunId: runId, startingCash: '100000000.00' });

    const stale = await api.post('/api/v1/orders', buy(100)).expect(409); // still uses the old runId
    expect(stale.body.error.code).toBe('PAPER_RUN_CLOSED');

    const oldRunId = runId;
    runId = reset.body.paperRunId;
    expect(await cash()).toMatchObject({ paperRunId: runId, settledCash: '100000000.00' });
    const oldCash = await api.get(`/api/v1/accounts/${accountId}/cash?paperRunId=${oldRunId}`).expect(200);
    expect(oldCash.body).toMatchObject({ runStatus: 'ARCHIVED', settledCash: '104000000.00' });
  });

  test('two sells at the same moment cannot sell the same shares (TRADE-02)', async () => {
    const login = await signIn(app, { username: 'sim.budi', password: demoPassword() });
    const budi = apiClient(app, login.body.accessToken);
    const account = (await budi.get('/api/v1/accounts').expect(200)).body.data[0];
    const positions = (await budi.get(`/api/v1/accounts/${account.accountId}/positions`).expect(200)).body.data;
    const bnsa = positions.find((p) => p.symbol === 'BNSA');
    expect(bnsa.sellableQuantity).toBeGreaterThanOrEqual(200);

    // Each sell asks for a bit more than half of the sellable shares.
    const quantity = (Math.floor(bnsa.sellableQuantity / 200) + 1) * 100;
    const sell = { accountId: account.accountId, paperRunId: account.activeRun.paperRunId, instrumentId: BNSA, side: 'SELL', orderType: 'LIMIT', quantity, limitPrice: '5400.00', timeInForce: 'DAY' };
    const results = await Promise.all([budi.post('/api/v1/orders', sell), budi.post('/api/v1/orders', sell)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const winner = results.find((r) => r.status === 201);
    expect(winner.body).toMatchObject({ reservedQuantity: quantity, reservedCash: '0.00' });

    const during = (await budi.get(`/api/v1/accounts/${account.accountId}/positions`).expect(200)).body.data.find((p) => p.symbol === 'BNSA');
    expect(during.sellableQuantity).toBe(bnsa.sellableQuantity - quantity);

    await budi.post(`/api/v1/orders/${winner.body.orderId}/cancel`, {}).expect(200);
    const after = (await budi.get(`/api/v1/accounts/${account.accountId}/positions`).expect(200)).body.data.find((p) => p.symbol === 'BNSA');
    expect(after.sellableQuantity).toBe(bnsa.sellableQuantity);
  });

  test('every journal balances and the validation view stays clean (LEDGER-01)', async () => {
    const result = await db.withConnection(async (connection) => {
      const unbalanced = await connection.execute(
        `SELECT COUNT(*) AS n FROM (
           SELECT j.journal_id
             FROM bns_ledger_journal j
             JOIN bns_ledger_entry e ON e.journal_id = j.journal_id
             JOIN bns_paper_run r ON r.paper_run_id = j.paper_run_id
            WHERE r.account_id = :accountId
            GROUP BY j.journal_id
           HAVING SUM(CASE WHEN e.side = 'DEBIT' THEN e.amount ELSE -e.amount END) <> 0 OR COUNT(*) < 2)`,
        { accountId },
      );
      const violations = await connection.execute('SELECT COUNT(*) AS n FROM bns_cek_validasi');
      return { unbalanced: unbalanced.rows[0].N, violations: violations.rows[0].N };
    });
    expect(result).toEqual({ unbalanced: '0', violations: '0' });
  });
});
