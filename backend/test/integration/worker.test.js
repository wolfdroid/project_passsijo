/**
 * Slice B2 against real Oracle: the whole trading loop with the background worker.
 *
 *   buy -> fill -> (not sellable yet) -> T+2 settlement -> sell -> fill -> T+2 settlement -> withdraw
 *
 * plus partial fill + cancel, queued order activation, DAY expiry, no double fills or settlements,
 * the outbox lease/fencing rules, and balanced books at the end.
 *
 * How the test controls time: the API and the worker jobs share one test clock. We pick a random
 * future trading day (2027) and move the clock through its phases, so nothing waits for real hours.
 * To stay out of real data, the test uses market dataset 2 (not used by the app) and limits the
 * order and settlement jobs to the test's own account (`onlyAccountId`). The outbox test uses
 * the real time.
 * Acceptance cases: TRADE-03, 04, 05, 06, 08 (activation), 09 (expiry), 13 (weekend-safe due
 * date), JOB-01/03 (lease and fencing), JOB-02 (lost "done" update), LEDGER-01, DATA-01.
 * Slice C1 adds: the loop's outbox events become in-app notifications, once each.
 */
import { createFixedClock } from '../../src/shared/clock.js';
import { outboxRepository } from '../../src/modules/ops/outbox.repository.js';
import { createOutboxDispatcherJob } from '../../src/modules/ops/outboxDispatcher.job.js';
import { marketDataRepository } from '../../src/modules/market/marketData.repository.js';
import { marketRepository } from '../../src/modules/market/market.repository.js';
import { settlementDueAt } from '../../src/modules/simulator/simulator.rules.js';
import { addSeconds, toDbTimestamp } from '../../src/shared/time.js';
import { createNotificationHandlers, createWorkerJobs, runJobsOnce } from '../../src/workerJobs.js';
import { apiClient, createOracleTestApp, describeOracle, newCustomer, openPaperAccount } from '../helpers/oracleTestApp.js';
import { signIn } from '../helpers/signIn.js';

const BNSA = 1;
const SURY = 5;
const DATASET = '2';

describeOracle('Slice B2 worker on Oracle', () => {
  const clock = createFixedClock('2026-12-02T00:00:00.000Z');
  let app;
  let db;
  let close;
  let config;
  let logger;
  let api;
  let accountId;
  let runId;
  let day; // the chosen trading day with its phases
  let nextDay;
  let jobs;
  let customer; // { username } of the test customer

  /** Moves the test clock, then signs in again: access tokens only live 15 minutes. */
  const at = async (iso) => {
    clock.advance(new Date(iso).getTime() - clock.now().getTime());
    if (customer) {
      const login = await signIn(app, { username: customer.username, password: customer.password });
      api = apiClient(app, login.body.accessToken);
    }
  };
  const phaseStart = (d, code) => d.phases.find((p) => p.phaseCode === code).startsAt;
  const tick = () => runJobsOnce(jobs, logger);
  const cash = async () => (await api.get(`/api/v1/accounts/${accountId}/cash`).expect(200)).body;
  const position = async (symbol) => (await api.get(`/api/v1/accounts/${accountId}/positions`).expect(200)).body.data.find((p) => p.symbol === symbol);
  const order = async (id) => (await api.get(`/api/v1/orders/${id}`).expect(200)).body;
  const limitsFor = (instrumentId, sessionId) =>
    db.withConnection((c) => marketDataRepository.findDailyBar(c, { instrumentId, datasetId: Number(DATASET), sessionId }));
  const money = (minor) => `${minor / 100n}.${String(minor % 100n).padStart(2, '0')}`;
  const place = (body) => api.post('/api/v1/orders', { accountId, paperRunId: runId, orderType: 'LIMIT', timeInForce: 'DAY', ...body });

  /** Loads a trading day with its phases (times as Date strings). */
  async function loadDay(connection, sessionDate) {
    const s = await connection.execute(
      `SELECT session_id, TO_CHAR(session_date, 'YYYY-MM-DD') AS d FROM bns_trading_session WHERE venue_id = 1 AND session_date = TO_DATE(:sessionDate, 'YYYY-MM-DD')`,
      { sessionDate },
    );
    const sessionId = Number(s.rows[0].SESSION_ID);
    const p = await connection.execute(
      `SELECT phase_code, TO_CHAR(starts_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS starts_at FROM bns_session_phase WHERE session_id = :sessionId ORDER BY sequence_no`,
      { sessionId },
    );
    return { sessionId, sessionDate, phases: p.rows.map((r) => ({ phaseCode: r.PHASE_CODE, startsAt: r.STARTS_AT })) };
  }

  beforeAll(async () => {
    ({ app, db, close, config, logger } = await createOracleTestApp({ envOverrides: { MARKET_DATASET_ID: DATASET }, clock }));
    // A random trading day in 2027 (calendar ends 2027-12-31, so T+2 always exists).
    const picked = await db.withConnection(async (connection) => {
      const days = await connection.execute(
        `SELECT TO_CHAR(session_date, 'YYYY-MM-DD') AS d FROM bns_trading_session
          WHERE venue_id = 1 AND opens_at IS NOT NULL AND session_date BETWEEN DATE '2027-01-04' AND DATE '2027-11-26'
          ORDER BY session_date`,
      );
      const chosen = days.rows[Math.floor(Math.random() * (days.rows.length - 1))].D;
      const following = days.rows[days.rows.findIndex((r) => r.D === chosen) + 1].D;
      return { day: await loadDay(connection, chosen), nextDay: await loadDay(connection, following) };
    });
    ({ day, nextDay } = picked);

    await at(phaseStart(day, 'PRE_OPENING'));
    customer = await newCustomer(app);
    api = apiClient(app, customer.accessToken);
    const opened = await openPaperAccount(api);
    accountId = opened.accountId;
    runId = opened.activeRun.paperRunId;
    jobs = createWorkerJobs({ config, db, clock, logger, onlyAccountId: accountId }).filter((job) => !['outbox_dispatcher', 'document_generation', 'data_check'].includes(job.name));
  });

  afterAll(async () => {
    await close?.();
  });

  let buyId;
  let buyCost;

  test('pre-opening: the feed opens the day (reference price and limits); a buy waits for the session', async () => {
    await tick();
    const bar = await limitsFor(BNSA, day.sessionId);
    expect(bar.upperMinor).toBeGreaterThan(bar.referenceMinor);
    const res = await place({ instrumentId: BNSA, side: 'BUY', quantity: 100, limitPrice: money(bar.upperMinor) }).expect(201);
    expect(res.body.status).toBe('PENDING_ACK');
    buyId = res.body.orderId;
  });

  test('session 1: a quote is written, the order is acknowledged and filled in one tick', async () => {
    await at(addSeconds(new Date(phaseStart(day, 'SESSION_1')), 1).toISOString());
    const results = await tick();
    expect(results.market_feed.quotes).toBeGreaterThan(0);
    expect(results.matching.fills).toBe(1);

    const filled = await order(buyId);
    expect(filled).toMatchObject({ status: 'FILLED', filledQuantity: 100 });
    expect(filled.fills).toHaveLength(1);
    expect(filled.reservation.status).toBe('RELEASED');
    expect(filled.events.map((e) => e.eventType)).toEqual(['SUBMITTED', 'ACK', 'FILL']);
    // What the order was checked against when placed, and when its fill settles (guide 9.4, 9.5).
    const bar = await limitsFor(BNSA, day.sessionId);
    const t2 = await db.withConnection((c) => marketRepository.findDueSession(c, { venueId: 1, tradeDate: day.sessionDate, settlementDays: 2 }));
    expect(filled.marketCheck).toMatchObject({
      sessionDate: day.sessionDate,
      referenceSource: 'DAILY_BAR',
      referencePrice: money(bar.referenceMinor),
      lowerLimit: money(bar.lowerMinor),
      upperLimit: money(bar.upperMinor),
      settlementDate: t2.sessionDate,
    });
    expect(filled.marketCheck.dailyBarId).toEqual(expect.any(Number));
    expect(filled.fills[0].settlement).toMatchObject({ status: 'PENDING', dueDate: t2.sessionDate, settledAt: null });

    const c = await cash();
    buyCost = c.unsettledBuyPayables;
    expect(Number(buyCost)).toBeGreaterThan(Number(filled.fills[0].price) * 100); // value + fees
    expect(c).toMatchObject({ settledCash: '100000000.00', reservedForBuyOrders: '0.00' });
    expect(Number(c.buyingPower)).toBeCloseTo(100000000 - Number(buyCost), 2);
  });

  test('bought shares are owned but not sellable before settlement (TRADE-03, TRADE-04)', async () => {
    expect(await position('BNSA')).toMatchObject({ totalQuantity: 100, settledQuantity: 0, sellableQuantity: 0 });
    const bar = await limitsFor(BNSA, day.sessionId);
    const sell = await place({ instrumentId: BNSA, side: 'SELL', quantity: 100, limitPrice: money(bar.lowerMinor) }).expect(409);
    expect(sell.body.error.code).toBe('INSUFFICIENT_SHARES');
  });

  test('running the worker again does not fill twice (TRADE-05)', async () => {
    const results = await tick();
    expect(results.matching.fills).toBe(0);
    expect((await order(buyId)).fills).toHaveLength(1);
  });

  let partialId;
  test('a big order fills in parts; cancel stops the rest and keeps the filled part (TRADE-06)', async () => {
    const bar = await limitsFor(SURY, day.sessionId);
    const res = await place({ instrumentId: SURY, side: 'BUY', quantity: 30000, limitPrice: money(bar.upperMinor) }).expect(201);
    partialId = res.body.orderId;
    await at(addSeconds(clock.now(), 6).toISOString()); // the next quote interval
    await tick();
    const partial = await order(partialId);
    expect(partial.status).toBe('PARTIALLY_FILLED');
    expect(partial.filledQuantity).toBeGreaterThan(0);
    expect(partial.filledQuantity).toBeLessThan(30000);

    const canceled = (await api.post(`/api/v1/orders/${partialId}/cancel`, {}).expect(200)).body;
    expect(canceled).toMatchObject({ status: 'CANCELED', filledQuantity: partial.filledQuantity });
    expect((await order(partialId)).reservation.status).toBe('RELEASED');
    expect(await position('SURY')).toMatchObject({ totalQuantity: partial.filledQuantity, settledQuantity: 0 });
  });

  let expiringId;
  test('an unfilled DAY order expires after the close and its hold is released (TRADE-09)', async () => {
    const bar = await limitsFor(BNSA, day.sessionId);
    const before = await cash();
    const res = await place({ instrumentId: BNSA, side: 'BUY', quantity: 100, limitPrice: money(bar.lowerMinor) }).expect(201);
    expiringId = res.body.orderId;
    await tick(); // the market accepts it (WORKING); its limit is too low to fill
    expect((await order(expiringId)).status).toBe('WORKING');
    // An order the market never accepted before the close (the worker was down): guide 9.5 allows
    // PENDING_ACK -> REJECTED only, never EXPIRED.
    const unacknowledgedId = (await place({ instrumentId: BNSA, side: 'BUY', quantity: 100, limitPrice: money(bar.lowerMinor) }).expect(201)).body.orderId;
    expect((await order(unacknowledgedId)).status).toBe('PENDING_ACK');

    await at(phaseStart(day, 'POST_TRADING'));
    await at(addSeconds(clock.now(), 1).toISOString());
    const results = await tick();
    expect(results.expire_orders.expired).toBeGreaterThanOrEqual(2);
    const expired = await order(expiringId);
    expect(expired).toMatchObject({ status: 'EXPIRED', terminalReasonCode: 'SESSION_END' });
    expect(expired.reservation.status).toBe('RELEASED');
    const rejected = await order(unacknowledgedId);
    expect(rejected).toMatchObject({ status: 'REJECTED', terminalReasonCode: 'NOT_ACKNOWLEDGED' });
    expect(rejected.events.map((e) => e.eventType)).toEqual(['SUBMITTED', 'REJECTED']);
    expect(rejected.reservation.status).toBe('RELEASED');
    expect((await cash()).buyingPower).toBe(before.buyingPower);
  });

  test('an order placed before the open is QUEUED, then activated and acknowledged at the open (TRADE-08)', async () => {
    await at(addSeconds(new Date(phaseStart(nextDay, 'PRE_OPENING')), -3600).toISOString()); // 07:45 WIB next day
    const reference = await db.withConnection((c) => marketDataRepository.findLatestQuote(c, { instrumentId: BNSA, datasetId: Number(DATASET), now: toDbTimestamp(clock.now()) }));
    // Rp500 below the last price (rounded to a valid step): inside today's limits, but far below
    // where the price can move in the first seconds, so the order is activated without filling.
    const below = reference.lastMinor - 50000n;
    const res = await place({ instrumentId: BNSA, side: 'BUY', quantity: 100, limitPrice: money(below - (below % 5000n)) }).expect(201);
    expect(res.body.status).toBe('QUEUED');

    await at(addSeconds(new Date(phaseStart(nextDay, 'SESSION_1')), 1).toISOString());
    await tick();
    const after = await order(res.body.orderId);
    expect(after.status).toBe('WORKING');
    expect(after.events.map((e) => e.eventType)).toEqual(['SUBMITTED', 'QUEUED', 'DISPATCHED', 'ACK']);
    await api.post(`/api/v1/orders/${after.orderId}/cancel`, {}).expect(200);
  });

  test('T+2 settlement on the due trading day makes cash and shares settled (no double posting)', async () => {
    const dueOn = (settlementDays) => db.withConnection((c) => marketRepository.findDueSession(c, { venueId: 1, tradeDate: day.sessionDate, settlementDays }));
    const due = await dueOn(2);
    // T+0 is the trade date itself (a settlement day here); T+1 the next settlement day, T+2 the one after.
    expect((await dueOn(0)).sessionDate).toBe(day.sessionDate);
    expect((await dueOn(1)).sessionDate > day.sessionDate && (await dueOn(1)).sessionDate < due.sessionDate).toBe(true);
    const dueAt = settlementDueAt({ sessionDate: due.sessionDate, settlementLocalMinute: 480 });
    expect(dueAt.toISOString().slice(11, 16)).toBe('01:00'); // 08:00 WIB

    await at(addSeconds(dueAt, -60).toISOString());
    expect((await tick()).settlement.settled).toBe(0); // not before due_at

    await at(addSeconds(dueAt, 1).toISOString());
    const first = await tick();
    expect(first.settlement.settled).toBeGreaterThanOrEqual(2); // BNSA buy + SURY partial
    expect((await tick()).settlement.settled).toBe(0); // second run: nothing left (TRADE-05)

    const c = await cash();
    expect(c.unsettledBuyPayables).toBe('0.00');
    expect(await position('BNSA')).toMatchObject({ totalQuantity: 100, settledQuantity: 100, sellableQuantity: 100 });
  });

  let sellId;
  test('selling settled shares: proceeds wait as a receivable and cannot be spent yet (TRADE-04)', async () => {
    const due = await db.withConnection((c) => marketRepository.findDueSession(c, { venueId: 1, tradeDate: day.sessionDate, settlementDays: 2 }));
    const dueDay = await db.withConnection((c) => loadDay(c, due.sessionDate));
    await at(addSeconds(new Date(phaseStart(dueDay, 'PRE_OPENING')), 1).toISOString());
    await tick(); // opens the day's bar
    expect((await order(buyId)).fills[0].settlement).toMatchObject({ status: 'SETTLED', dueDate: due.sessionDate, settledAt: expect.any(String) });
    const bar = await limitsFor(BNSA, dueDay.sessionId);
    const before = await cash();
    sellId = (await place({ instrumentId: BNSA, side: 'SELL', quantity: 100, limitPrice: money(bar.lowerMinor) }).expect(201)).body.orderId;

    await at(addSeconds(new Date(phaseStart(dueDay, 'SESSION_1')), 2).toISOString());
    await tick();
    expect((await order(sellId)).status).toBe('FILLED');
    const c = await cash();
    expect(Number(c.unsettledSellReceivables)).toBeGreaterThan(0);
    expect(c.buyingPower).toBe(before.buyingPower); // receivables are not spendable
    expect(await position('BNSA')).toMatchObject({ totalQuantity: 0, settledQuantity: 0 });
  });

  test('after the sale settles, the money can be withdrawn', async () => {
    const sale = await order(sellId);
    const due = await db.withConnection((c) => marketRepository.findDueSession(c, { venueId: 1, tradeDate: sale.sessionDate, settlementDays: 2 }));
    await at(addSeconds(settlementDueAt({ sessionDate: due.sessionDate, settlementLocalMinute: 480 }), 1).toISOString());
    await tick();
    const c = await cash();
    expect(c.unsettledSellReceivables).toBe('0.00');
    const all = await api
      .post(`/api/v1/accounts/${accountId}/transfers`, { paperRunId: runId, direction: 'WITHDRAW', amount: c.withdrawableCash })
      .expect(201);
    expect(all.body.status).toBe('COMPLETED');
    expect((await cash()).withdrawableCash).toBe('0.00');
  });

  test('the customer is told in the app about the account, fills, expiry and settlements (slice C1)', async () => {
    // This test runs the jobs without the dispatcher, so the customer's events are still waiting.
    // Hand each one to the same handlers the dispatcher uses, twice (delivery is "at least once").
    const events = await db.withConnection((c) =>
      c.execute(`SELECT event_type, dedupe_key, payload FROM bns_outbox_event WHERE JSON_VALUE(payload, '$.accountId') = :accountId ORDER BY outbox_event_id`, {
        accountId: String(accountId),
      }),
    );
    const handlers = createNotificationHandlers({ db, clock });
    const deliverAll = async () => {
      for (const row of events.rows) {
        await handlers[row.EVENT_TYPE]?.({ eventType: row.EVENT_TYPE, dedupeKey: row.DEDUPE_KEY, payload: JSON.parse(row.PAYLOAD) });
      }
    };

    await deliverAll();
    const first = (await api.get('/api/v1/notifications?pageSize=100').expect(200)).body;
    expect(new Set(first.data.map((n) => n.type))).toEqual(new Set(['ACCOUNT_APPROVED', 'ORDER_FILLED', 'ORDER_EXPIRED', 'SETTLEMENT_COMPLETED']));
    expect(first.unreadCount).toBe(first.total);
    expect(first.data.every((n) => /simulasi/i.test(`${n.title} ${n.body}`))).toBe(true);
    expect(first.data.find((n) => n.type === 'ORDER_FILLED').deepLink).toMatch(/^\/orders\/\d+$/);

    await deliverAll();
    expect((await api.get('/api/v1/notifications?pageSize=100').expect(200)).body.total).toBe(first.total);
  });

  test('outbox: a claim whose lease ran out is taken over, and the old worker is fenced out (JOB-01, JOB-03)', async () => {
    const realNow = new Date();
    const key = `test.fencing:${accountId}:${Date.now()}`;
    await db.withTransaction((c) =>
      outboxRepository.addEvent(c, { aggregateType: 'test', aggregateKey: accountId, eventType: 'test.fencing', dedupeKey: key, payload: {}, availableAt: toDbTimestamp(addSeconds(realNow, -1)) }),
    );
    const claim = (workerId, now) =>
      db.withTransaction((c) => outboxRepository.claimDue(c, { workerId, now: toDbTimestamp(now), leaseUntil: toDbTimestamp(addSeconds(now, 30)), limit: 500, maxAttempts: config.worker.outboxMaxAttempts }));
    const publishAll = (events) =>
      Promise.all(events.map((e) => db.withTransaction((c) => outboxRepository.markPublished(c, { outboxEventId: e.outboxEventId, claimVersion: e.claimVersion, now: toDbTimestamp(new Date()) }))));

    const byA = await claim('worker-A', realNow);
    const mineA = byA.find((e) => e.eventType === 'test.fencing' && e.aggregateKey === String(accountId));
    expect(mineA).toBeDefined();
    await publishAll(byA.filter((e) => e !== mineA)); // leave real events tidy

    const byB = await claim('worker-B', addSeconds(realNow, 31)); // A's lease has run out
    const mineB = byB.find((e) => e.outboxEventId === mineA.outboxEventId);
    expect(mineB.claimVersion).toBe(mineA.claimVersion + 1);

    const staleWrite = await db.withTransaction((c) => outboxRepository.markPublished(c, { outboxEventId: mineA.outboxEventId, claimVersion: mineA.claimVersion, now: toDbTimestamp(new Date()) }));
    expect(staleWrite).toBe(false);
    expect(await publishAll(byB)).toContain(true);
  });

  test('outbox: delivery worked but the "done" update was lost; the local effect happens once (JOB-02)', async () => {
    const realNow = new Date();
    const dedupeKey = `test.delivery:${accountId}:${Date.now()}`;
    const eventId = await db.withTransaction(async (c) => {
      await outboxRepository.addEvent(c, { aggregateType: 'test', aggregateKey: accountId, eventType: 'test.delivery', dedupeKey, payload: { n: 1 }, availableAt: toDbTimestamp(addSeconds(realNow, -1)) });
      const row = await c.execute('SELECT outbox_event_id FROM bns_outbox_event WHERE dedupe_key = :dedupeKey', { dedupeKey });
      return Number(row.rows[0].OUTBOX_EVENT_ID);
    });
    // The handler does two things: a local effect keyed on the event's dedupe key (like inserting a
    // notification row with a unique key), and a call to an outside service that ignores keys.
    const localEffects = new Map();
    const outsideCalls = [];
    const handlers = {
      'test.delivery': async (event) => {
        if (!localEffects.has(event.dedupeKey)) localEffects.set(event.dedupeKey, event.payload);
        outsideCalls.push(event.dedupeKey);
      },
    };
    // Worker 1 handles the event, then "crashes" before its PUBLISHED update reaches the database.
    const lostUpdate = { ...outboxRepository, markPublished: async (c, args) => (args.outboxEventId === eventId ? true : outboxRepository.markPublished(c, args)) };
    const dispatcher = (repository, now) =>
      createOutboxDispatcherJob({ db, repository, clock: createFixedClock(now.toISOString()), logger, handlers, workerConfig: { ...config.worker, batchSize: 500 } });

    await dispatcher(lostUpdate, realNow).run();
    const stuck = await db.withConnection((c) => c.execute('SELECT status, attempt_count FROM bns_outbox_event WHERE outbox_event_id = :eventId', { eventId }));
    expect(stuck.rows[0]).toEqual({ STATUS: 'PROCESSING', ATTEMPT_COUNT: '1' });

    // Worker 2 takes the event over once the lease has run out, and delivers it again.
    await dispatcher(outboxRepository, addSeconds(realNow, config.worker.outboxLeaseSeconds + 1)).run();
    const done = await db.withConnection((c) => c.execute('SELECT status, attempt_count FROM bns_outbox_event WHERE outbox_event_id = :eventId', { eventId }));
    expect(done.rows[0]).toEqual({ STATUS: 'PUBLISHED', ATTEMPT_COUNT: '2' });
    expect([...localEffects.keys()]).toEqual([dedupeKey]); // the local effect happened once
    expect(outsideCalls).toEqual([dedupeKey, dedupeKey]); // the caveat: an outside service without keys sees it twice
  });

  test('every journal balances and the validation view is clean (LEDGER-01, DATA-01)', async () => {
    const result = await db.withConnection(async (connection) => {
      const unbalanced = await connection.execute(
        `SELECT COUNT(*) AS n FROM (
           SELECT j.journal_id FROM bns_ledger_journal j
             JOIN bns_ledger_entry e ON e.journal_id = j.journal_id
             JOIN bns_paper_run r ON r.paper_run_id = j.paper_run_id
            WHERE r.account_id = :accountId
            GROUP BY j.journal_id
           HAVING SUM(CASE WHEN e.side = 'DEBIT' THEN e.amount ELSE -e.amount END) <> 0 OR COUNT(*) < 2)`,
        { accountId },
      );
      const violations = await connection.execute('SELECT aturan, kunci FROM bns_cek_validasi');
      return { unbalanced: unbalanced.rows[0].N, violations: violations.rows };
    });
    expect(result).toEqual({ unbalanced: '0', violations: [] });
  });
});
