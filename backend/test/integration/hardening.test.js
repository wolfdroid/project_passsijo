/**
 * Slice B3 against real Oracle: the hard cases of the acceptance matrix (developer guide 18.2).
 *
 *   TRADE-01  a buy and a withdrawal race for the same cash
 *   TRADE-07  a cancel and a fill race (two transactions at the same time)
 *   TRADE-08  a queued order that is no longer valid at the open is rejected
 *   TRADE-12  fee minimum and cap under partial fills
 *   TRADE-13  a missing calendar day blocks visibly (no guessed settlement date)
 *   TRADE-14  an error in the middle of a fill rolls the whole fill back
 *   TRADE-15  an UNKNOWN order is resolved from evidence; its hold is kept until then
 *   LEDGER-02 posted journals cannot be edited; a reversal is the correction
 *   OPS-01    service pause, stale quotes and a full connection pool
 *   VALUE-01  performance: holds not subtracted, money paid in is not profit (slice B4)
 *   API-02    paging orders with fills: stable order, no duplicates, two queries per page (slice B4)
 *   plus the audit records of reset, account lock and service-switch changes.
 *
 * Time: like worker.test.js, the API and the worker share a test clock on a December 2027
 * trading day (worker.test.js uses January-November, so the two never meet), market dataset 2,
 * and order jobs limited to one test account at a time. The schema must be a *_test schema.
 * The day is picked at random, so earlier runs may have left quotes and switch events on the same
 * test-clock timeline; tests that depend on "nothing happened in the last N seconds" check for that.
 * Leftover ORDER_SUBMISSION and MARKET_DATA events from earlier runs are removed at the start: a run
 * whose tests took a few seconds more or less would otherwise land inside an old "switched off"
 * window and get no quotes. Only this file switches those two services on the December 2027 timeline.
 */
import request from 'supertest';
import { returningId } from '../../src/db/oracle.js';
import { ledgerRepository } from '../../src/modules/ledger/ledger.repository.js';
import { outboxRepository } from '../../src/modules/ops/outbox.repository.js';
import { marketRepository } from '../../src/modules/market/market.repository.js';
import { marketDataRepository } from '../../src/modules/market/marketData.repository.js';
import { simpleReturnPercent } from '../../src/modules/portfolio/valuation.rules.js';
import { createFixedClock } from '../../src/shared/clock.js';
import { addSeconds, jakartaDayRange, sqlTimestampParam, toDbTimestamp } from '../../src/shared/time.js';
import { createWorkerJobs, runJobsOnce } from '../../src/workerJobs.js';
import { apiClient, createOracleTestApp, demoPassword, describeOracle, newCustomer, openPaperAccount } from '../helpers/oracleTestApp.js';
import { signIn, startSignIn } from '../helpers/signIn.js';

const BNSA = 1;
const TLNK = 3;
const SURY = 5;
const DATASET = '2';
const MIN_FEE_SCHEDULE = 'SIM-FEE-TEST-MINCAP';

describeOracle('Hard cases on Oracle (slices B3 and B4)', () => {
  const clock = createFixedClock('2026-12-02T00:00:00.000Z');
  let app;
  let db;
  let close;
  let config;
  let logger;
  let day; // a December 2027 trading day with its phases
  let nextDay;
  let lastDayWithoutSettlement; // the last trading day of the calendar whose T+2 is missing

  // ───────── helpers ─────────
  const at = (iso) => clock.advance(new Date(iso).getTime() - clock.now().getTime());
  const later = (seconds) => at(addSeconds(clock.now(), seconds).toISOString());
  const phaseStart = (d, code) => d.phases.find((p) => p.phaseCode === code).startsAt;
  const money = (minor) => `${minor / 100n}.${String(minor % 100n).padStart(2, '0')}`;
  const sql = (text, binds = {}) => db.withConnection(async (c) => (await c.execute(text, binds)).rows);
  const sqlCommit = (text, binds = {}) => db.withTransaction((c) => c.execute(text, binds));
  const limitsFor = (instrumentId, sessionId) =>
    db.withConnection((c) => marketDataRepository.findDailyBar(c, { instrumentId, datasetId: Number(DATASET), sessionId }));

  /** Signs a user in at the current test clock time (access tokens live 15 minutes). */
  async function as(user) {
    const login = await signIn(app, { username: user.username, password: user.password });
    return apiClient(app, login.body.accessToken);
  }

  /** A new customer with an open paper account. */
  async function newTrader() {
    const user = await newCustomer(app);
    const api = apiClient(app, user.accessToken);
    const opened = await openPaperAccount(api);
    return { ...user, accountId: opened.accountId, runId: opened.activeRun.paperRunId };
  }

  const jobsFor = (accountId, repositories = {}) =>
    createWorkerJobs({ config, db, clock, logger, onlyAccountId: accountId, repositories }).filter((job) => !['outbox_dispatcher', 'document_generation', 'data_check'].includes(job.name));
  const tick = (jobs) => runJobsOnce(jobs, logger);

  const orderBody = (trader, body) => ({ accountId: trader.accountId, paperRunId: trader.runId, orderType: 'LIMIT', timeInForce: 'DAY', ...body });
  const getOrder = async (trader, id) => (await (await as(trader)).get(`/api/v1/orders/${id}`).expect(200)).body;
  const cashOf = async (trader) => (await (await as(trader)).get(`/api/v1/accounts/${trader.accountId}/cash`).expect(200)).body;
  const eventTypes = (order) => order.events.map((e) => e.eventType);
  const cents = (text) => Math.round(Number(text) * 100);
  /** Buying power is exactly settled cash minus holds, buy payables and pending withdrawals. */
  const expectCashAddsUp = (c) =>
    expect(cents(c.buyingPower)).toBe(cents(c.settledCash) - cents(c.reservedForBuyOrders) - cents(c.unsettledBuyPayables) - cents(c.pendingWithdrawals));

  async function loadDay(connection, sessionDate) {
    const s = await connection.execute(
      `SELECT session_id FROM bns_trading_session WHERE venue_id = 1 AND session_date = TO_DATE(:sessionDate, 'YYYY-MM-DD')`,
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
    ({ app, db, close, config, logger } = await createOracleTestApp({
      envOverrides: { MARKET_DATASET_ID: DATASET, LOGIN_RATE_LIMIT_PER_15_MIN: '1000' },
      clock,
    }));
    ({ day, nextDay, lastDayWithoutSettlement } = await db.withConnection(async (connection) => {
      const days = await connection.execute(
        `SELECT TO_CHAR(session_date, 'YYYY-MM-DD') AS d FROM bns_trading_session
          WHERE venue_id = 1 AND opens_at IS NOT NULL AND session_date BETWEEN DATE '2027-12-01' AND DATE '2027-12-17'
          ORDER BY session_date`,
      );
      const chosen = days.rows[Math.floor(Math.random() * (days.rows.length - 1))].D;
      const following = days.rows[days.rows.findIndex((r) => r.D === chosen) + 1].D;
      // The last trading day: the calendar ends there, so its T+2 settlement day does not exist.
      const last = await connection.execute(
        `SELECT TO_CHAR(MAX(session_date), 'YYYY-MM-DD') AS d FROM bns_trading_session WHERE venue_id = 1 AND opens_at IS NOT NULL`,
      );
      return { day: await loadDay(connection, chosen), nextDay: await loadDay(connection, following), lastDayWithoutSettlement: await loadDay(connection, last.rows[0].D) };
    }));
    await sqlCommit(
      `DELETE FROM bns_service_control_event
        WHERE service_code IN ('ORDER_SUBMISSION', 'MARKET_DATA') AND effective_at >= TIMESTAMP '2027-12-01 00:00:00'`,
    );
    // A fee schedule with a minimum and a cap, used only by the TRADE-12 test order.
    await sqlCommit(
      `INSERT INTO bns_fee_schedule (name, version, currency, rules, effective_from)
       SELECT :name, 1, 'IDR', :rules, TIMESTAMP '2025-01-01 00:00:00' FROM dual
        WHERE NOT EXISTS (SELECT 1 FROM bns_fee_schedule WHERE name = :name AND version = 1)`,
      {
        name: MIN_FEE_SCHEDULE,
        rules: JSON.stringify({
          buy: { BROKER: { rate: 0.0012, min: 100000 }, EXCHANGE: { rate: 0.0003, max: 1 } },
          sell: { BROKER: { rate: 0.0012, min: 100000 }, EXCHANGE: { rate: 0.0003, max: 1 }, TAX: 0.001 },
          rounding: 'HALF_UP_2',
        }),
      },
    );
    await at(phaseStart(day, 'PRE_OPENING'));
    await tick(jobsFor(-1)); // the feed opens the day: reference prices and daily limits
  });

  afterAll(async () => {
    await close?.();
  });

  // ───────── before the open ─────────

  test('a buy and a withdrawal at the same moment cannot spend the same cash (TRADE-01)', async () => {
    const trader = await newTrader();
    const api = await as(trader);
    const bar = await limitsFor(BNSA, day.sessionId);
    // Each request needs about 60% of the 100,000,000.00 starting cash, so only one can fit.
    const quantity = Number((6_000_000_000n / bar.lowerMinor / 100n) * 100n);
    const [buy, withdraw] = await Promise.all([
      api.post('/api/v1/orders', orderBody(trader, { instrumentId: BNSA, side: 'BUY', quantity, limitPrice: money(bar.lowerMinor) })),
      api.post(`/api/v1/accounts/${trader.accountId}/transfers`, { paperRunId: trader.runId, direction: 'WITHDRAW', amount: '60000000.00' }),
    ]);
    expect([buy.status, withdraw.status].sort()).toEqual([201, 409]);
    const loser = buy.status === 409 ? buy : withdraw;
    expect(['INSUFFICIENT_BUYING_POWER', 'INSUFFICIENT_FUNDS']).toContain(loser.body.error.code);
    const cash = await cashOf(trader);
    expect(Number(cash.buyingPower)).toBeGreaterThanOrEqual(0);
    if (buy.status === 201) await api.post(`/api/v1/orders/${buy.body.orderId}/cancel`, {}).expect(200);
  });

  test('a posted journal cannot be changed; a linked reversal undoes it (LEDGER-02)', async () => {
    const trader = await newTrader();
    const [seed] = await sql(`SELECT journal_id FROM bns_ledger_journal WHERE paper_run_id = :runId AND event_type = 'SEED'`, { runId: trader.runId });
    const journalId = Number(seed.JOURNAL_ID);
    const errorNumber = (promise) => promise.then(() => null, (error) => error.errorNum);

    expect(await errorNumber(sqlCommit(`UPDATE bns_ledger_journal SET effective_at = effective_at + INTERVAL '1' DAY WHERE journal_id = :journalId`, { journalId }))).toBe(20101);
    expect(await errorNumber(sqlCommit('DELETE FROM bns_ledger_journal WHERE journal_id = :journalId', { journalId }))).toBe(20101);
    expect(await errorNumber(sqlCommit('UPDATE bns_ledger_entry SET amount = amount + 1 WHERE journal_id = :journalId', { journalId }))).toBe(20103);
    expect(await errorNumber(sqlCommit('DELETE FROM bns_ledger_entry WHERE journal_id = :journalId', { journalId }))).toBe(20103);

    // An unbalanced journal can be written as DRAFT but never posted (ORA-20102).
    const unbalanced = db.withTransaction(async (c) => {
      const j = await c.execute(
        `INSERT INTO bns_ledger_journal (paper_run_id, event_key, event_type, status, effective_at)
         VALUES (:runId, 'test:unbalanced', 'TRANSFER', 'DRAFT', SYS_EXTRACT_UTC(SYSTIMESTAMP)) RETURNING journal_id INTO :id`,
        { runId: trader.runId, id: returningId() },
      );
      const id = j.outBinds.id[0];
      await c.execute(
        `INSERT INTO bns_ledger_entry (journal_id, ledger_account_id, line_no, side, amount)
         SELECT :id, ledger_account_id, 1, 'DEBIT', 10 FROM bns_ledger_account WHERE paper_run_id = :runId AND code = 'SETTLED_CASH'`,
        { id, runId: trader.runId },
      );
      await c.execute(`UPDATE bns_ledger_journal SET status = 'POSTED', posted_at = SYS_EXTRACT_UTC(SYSTIMESTAMP) WHERE journal_id = :id`, { id });
    });
    expect(await errorNumber(unbalanced)).toBe(20102);

    // The correction: a REVERSAL journal with swapped sides, linked to the original.
    const before = await sql('SELECT side, amount FROM bns_ledger_entry WHERE journal_id = :journalId ORDER BY line_no', { journalId });
    const reversalId = await db.withTransaction((c) => ledgerRepository.reverseJournal(c, { journalId, effectiveAt: toDbTimestamp(clock.now()) }));
    const [reversal] = await sql('SELECT event_type, status, reversal_of_id FROM bns_ledger_journal WHERE journal_id = :reversalId', { reversalId });
    expect(reversal).toEqual({ EVENT_TYPE: 'REVERSAL', STATUS: 'POSTED', REVERSAL_OF_ID: String(journalId) });
    expect(await sql('SELECT side, amount FROM bns_ledger_entry WHERE journal_id = :journalId ORDER BY line_no', { journalId })).toEqual(before);
    expect((await cashOf(trader)).settledCash).toBe('0.00');
    // A journal can be reversed only once (unique event key "reversal:<id>").
    expect(await errorNumber(db.withTransaction((c) => ledgerRepository.reverseJournal(c, { journalId, effectiveAt: toDbTimestamp(clock.now()) })))).toBe(1);
    // A reversal is never reversed: post a new, correct journal instead.
    await expect(db.withTransaction((c) => ledgerRepository.reverseJournal(c, { journalId: reversalId, effectiveAt: toDbTimestamp(clock.now()) }))).rejects.toThrow(`JOURNAL_IS_REVERSAL:${reversalId}`);
  });

  test('reset and account lock write audit records with the request id', async () => {
    const trader = await newTrader();
    const api = await as(trader);
    const reset = await api.post(`/api/v1/accounts/${trader.accountId}/runs`, { currentPaperRunId: trader.runId }).expect(201);
    const [audit] = await sql(
      `SELECT actor_user_id, correlation_id, metadata_redacted FROM bns_audit_event WHERE action = 'PAPER_RUN_RESET' AND resource_key = :key`,
      { key: String(trader.runId) },
    );
    expect(audit).toMatchObject({ ACTOR_USER_ID: String(trader.userId), CORRELATION_ID: reset.headers['x-request-id'] });
    expect(JSON.parse(audit.METADATA_REDACTED)).toMatchObject({ previousPaperRunId: trader.runId, paperRunId: reset.body.paperRunId });

    for (let attempt = 1; attempt <= config.auth.maxFailedLogins; attempt += 1) {
      await startSignIn(app, { username: trader.username, password: 'a-wrong-passphrase-123' }).expect(401);
    }
    const locks = await sql(`SELECT metadata_redacted FROM bns_audit_event WHERE action = 'ACCOUNT_LOCKED' AND resource_key = :key`, { key: String(trader.userId) });
    expect(locks).toHaveLength(1);
    expect(JSON.parse(locks[0].METADATA_REDACTED)).toMatchObject({ reason: 'TOO_MANY_FAILED_LOGINS' });
    expect(locks[0].METADATA_REDACTED).not.toContain('a-wrong-passphrase');
  });

  // ───────── during session 1 ─────────

  test('cancel and fill at the same moment: one wins, the books stay right (TRADE-07)', async () => {
    await at(addSeconds(new Date(phaseStart(day, 'SESSION_1')), 1).toISOString());
    const trader = await newTrader();
    const jobs = jobsFor(trader.accountId);
    const bar = await limitsFor(BNSA, day.sessionId);
    const startCash = await cashOf(trader);

    // Cancel after the fill, one after the other: 409, the fill stays, exactly one CANCEL_REJECTED
    // event, and the rejected cancel moves no money.
    await later(6);
    const filledId = (await (await as(trader)).post('/api/v1/orders', orderBody(trader, { instrumentId: BNSA, side: 'BUY', quantity: 100, limitPrice: money(bar.upperMinor) })).expect(201)).body.orderId;
    await tick(jobs);
    expect((await getOrder(trader, filledId)).status).toBe('FILLED');
    const cashAfterFill = await cashOf(trader);
    const late = await (await as(trader)).post(`/api/v1/orders/${filledId}/cancel`, {});
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('ORDER_NOT_CANCELABLE');
    const kept = await getOrder(trader, filledId);
    expect(kept).toMatchObject({ status: 'FILLED', filledQuantity: 100 });
    expect(kept.fills).toHaveLength(1);
    expect(eventTypes(kept).filter((t) => t === 'CANCEL_REJECTED')).toHaveLength(1);
    expect(await cashOf(trader)).toEqual(cashAfterFill);

    const outcomes = [];
    for (let round = 0; round < 3; round += 1) {
      await later(6); // a new quote interval
      const api = await as(trader);
      const placed = await api.post('/api/v1/orders', orderBody(trader, { instrumentId: BNSA, side: 'BUY', quantity: 100, limitPrice: money(bar.upperMinor) })).expect(201);
      // The tick acknowledges and fills; the cancel runs in another transaction at the same time.
      const [, cancel] = await Promise.all([tick(jobs), api.post(`/api/v1/orders/${placed.body.orderId}/cancel`, {})]);
      const order = await getOrder(trader, placed.body.orderId);
      outcomes.push(order.status);
      expect(order.reservation.status).toBe('RELEASED');
      if (order.status === 'FILLED') {
        expect(cancel.status).toBe(409);
        expect(order.fills).toHaveLength(1);
        expect(eventTypes(order).filter((t) => t === 'CANCEL_REJECTED')).toHaveLength(1);
      } else {
        expect(order.status).toBe('CANCELED');
        expect(cancel.status).toBe(200);
        expect(order.fills).toHaveLength(0);
        expect(eventTypes(order)).not.toContain('FILL');
      }
      // Whoever won, no hold is left behind and the cash view adds up.
      const c = await cashOf(trader);
      expect(c.reservedForBuyOrders).toBe('0.00');
      expect(c.settledCash).toBe(startCash.settledCash);
      expectCashAddsUp(c);
    }
    expect(outcomes.every((s) => ['FILLED', 'CANCELED'].includes(s))).toBe(true);
    expect(Number((await cashOf(trader)).buyingPower)).toBeGreaterThanOrEqual(0);
  });

  test('an error after the fill row is written rolls the whole fill back (TRADE-14)', async () => {
    const trader = await newTrader();
    const bar = await limitsFor(BNSA, day.sessionId);
    await later(6);
    const placed = await (await as(trader)).post('/api/v1/orders', orderBody(trader, { instrumentId: BNSA, side: 'BUY', quantity: 100, limitPrice: money(bar.upperMinor) })).expect(201);
    const orderId = placed.body.orderId;
    // The outbox write is the last step of a fill. Make it fail on purpose.
    const brokenOutbox = {
      ...outboxRepository,
      addEvent: async (connection, event) => {
        if (event.eventType.startsWith('order.') && event.eventType.includes('fill')) throw new Error('TEST_OUTBOX_DOWN');
        return outboxRepository.addEvent(connection, event);
      },
    };
    // The journal step comes right after the fill row and its fee lines are written. Break it too.
    const brokenLedger = {
      ...ledgerRepository,
      postJournal: async (connection, journal) => {
        if (String(journal.eventKey).startsWith('fill:')) throw new Error('TEST_LEDGER_DOWN');
        return ledgerRepository.postJournal(connection, journal);
      },
    };
    const snapshot = async () => ({
      state: await sql(
        `SELECT (SELECT COUNT(*) FROM bns_execution_fill WHERE order_id = :orderId) AS fills,
                (SELECT COUNT(*) FROM bns_fill_charge c JOIN bns_execution_fill f ON f.fill_id = c.fill_id WHERE f.order_id = :orderId) AS fee_lines,
                (SELECT COUNT(*) FROM bns_trade_settlement s JOIN bns_execution_fill f ON f.fill_id = s.fill_id WHERE f.order_id = :orderId) AS settlements,
                (SELECT COUNT(*) FROM bns_ledger_journal WHERE paper_run_id = :runId AND event_type = 'TRADE') AS journals,
                (SELECT COUNT(*) FROM bns_position WHERE paper_run_id = :runId) AS positions,
                (SELECT reserved_cash FROM bns_order_reservation WHERE order_id = :orderId) AS hold,
                (SELECT version FROM bns_trade_order WHERE order_id = :orderId) AS version,
                (SELECT COUNT(*) FROM bns_order_event WHERE order_id = :orderId) AS events,
                (SELECT COUNT(*) FROM bns_outbox_event WHERE aggregate_type = 'trade_order' AND aggregate_key = TO_CHAR(:orderId)) AS outbox
           FROM dual`,
        { orderId, runId: trader.runId },
      ),
      cash: { ...(await cashOf(trader)), asOf: undefined }, // the time it was read changes; the money must not
    });
    // The first tick acknowledges the order (its own transaction) and then fails the fill.
    expect((await tick(jobsFor(trader.accountId, { outbox: brokenOutbox }))).matching).toMatchObject({ fills: 0, failed: 1 });
    const before = await snapshot();
    expect(before.state[0]).toMatchObject({ FILLS: '0', FEE_LINES: '0', SETTLEMENTS: '0', JOURNALS: '0', POSITIONS: '0' });
    expect((await getOrder(trader, orderId)).status).toBe('WORKING');
    // Each later attempt, on a fresh quote, fails at the outbox or at the journal and leaves no trace.
    for (const repositories of [{ outbox: brokenOutbox }, { ledger: brokenLedger }]) {
      await later(6);
      const results = await tick(jobsFor(trader.accountId, repositories));
      expect(results.matching).toMatchObject({ fills: 0, failed: 1 });
      // Nothing of the fill is left: the state is exactly what it was before the tick.
      expect(await snapshot()).toEqual(before);
      expect((await getOrder(trader, orderId)).status).toBe('WORKING');
    }
    await later(6);

    // With everything working again, the same order fills normally on the next quote.
    expect((await tick(jobsFor(trader.accountId))).matching.fills).toBe(1);
    expect((await getOrder(trader, orderId)).status).toBe('FILLED');
  });

  let unknownTrader;
  let unknownLaterId;
  test('an UNKNOWN order keeps its hold and is resolved from the fill records (TRADE-15)', async () => {
    unknownTrader = await newTrader();
    const jobs = jobsFor(unknownTrader.accountId);
    const bar = await limitsFor(BNSA, day.sessionId);
    const api = await as(unknownTrader);
    const place = async () =>
      (await api.post('/api/v1/orders', orderBody(unknownTrader, { instrumentId: BNSA, side: 'BUY', quantity: 100, limitPrice: money(bar.lowerMinor) })).expect(201)).body.orderId;
    const firstId = await place();
    unknownLaterId = await place();
    await tick(jobs); // both acknowledged; the low price does not fill
    const markUnknown = (orderId) =>
      sqlCommit(
        `UPDATE bns_trade_order SET status = 'UNKNOWN', version = version + 1, uncertain_since = SYS_EXTRACT_UTC(SYSTIMESTAMP),
                last_confirmed_status = 'WORKING', uncertainty_reason_code = 'ACK_TIMEOUT'
          WHERE order_id = :orderId AND status = 'WORKING'`,
        { orderId },
      );
    await markUnknown(firstId);
    await markUnknown(unknownLaterId);

    const uncertain = await getOrder(unknownTrader, firstId);
    expect(uncertain).toMatchObject({ status: 'UNKNOWN', reservation: { status: 'ACTIVE' } });
    const cancel = await (await as(unknownTrader)).post(`/api/v1/orders/${firstId}/cancel`, {}).expect(409);
    expect(cancel.body.error.code).toBe('ORDER_STATUS_UNCERTAIN');
    expect((await cashOf(unknownTrader)).reservedForBuyOrders).not.toBe('0.00');

    // The session is still open and there are no fills: the evidence says WORKING.
    await later(6);
    await tick(jobs);
    const resolved = await getOrder(unknownTrader, firstId);
    expect(resolved).toMatchObject({ status: 'WORKING', reservation: { status: 'ACTIVE' } });
    expect(eventTypes(resolved)).toContain('STATUS_RECONCILED');
    // The second order stays UNKNOWN until the session is over (checked after the close below).
    await markUnknown(unknownLaterId);
  });

  test('fee minimum and cap apply per fill; cost plus the rest of the hold always fits (TRADE-12)', async () => {
    const trader = await newTrader();
    const jobs = jobsFor(trader.accountId);
    const bar = await limitsFor(SURY, day.sessionId);
    const quantity = Math.min(30000, Number((5_000_000_000n / bar.upperMinor / 100n) * 100n));
    const api = await as(trader);
    const placed = await api.post('/api/v1/orders', orderBody(trader, { instrumentId: SURY, side: 'BUY', quantity, limitPrice: money(bar.upperMinor) })).expect(201);
    const orderId = placed.body.orderId;
    // Leave no free cash, then switch the order to the schedule with a large minimum fee.
    const free = (await cashOf(trader)).buyingPower;
    await api.post(`/api/v1/accounts/${trader.accountId}/transfers`, { paperRunId: trader.runId, direction: 'WITHDRAW', amount: free }).expect(201);
    await sqlCommit(
      `UPDATE bns_trade_order SET fee_schedule_id = (SELECT fee_schedule_id FROM bns_fee_schedule WHERE name = :name AND version = 1) WHERE order_id = :orderId`,
      { name: MIN_FEE_SCHEDULE, orderId },
    );

    let blocked = 0;
    for (let i = 0; i < 5; i += 1) {
      await later(6);
      const results = await tick(jobs);
      blocked += results.matching.insufficientCash;
      expect(Number((await cashOf(trader)).buyingPower)).toBeGreaterThanOrEqual(0);
    }
    const order = await getOrder(trader, orderId);
    expect(order.status === 'FILLED' || blocked > 0 || order.fills.length > 0).toBe(true);
    const charges = await sql(
      `SELECT c.charge_code, c.amount, c.calculation_detail FROM bns_fill_charge c JOIN bns_execution_fill f ON f.fill_id = c.fill_id
        WHERE f.order_id = :orderId ORDER BY c.fill_id, c.charge_code`,
      { orderId },
    );
    for (const charge of charges) {
      const detail = JSON.parse(charge.CALCULATION_DETAIL);
      if (charge.CHARGE_CODE === 'BROKER') expect({ amount: charge.AMOUNT, applied: detail.applied }).toEqual({ amount: '100000', applied: 'MIN' });
      if (charge.CHARGE_CODE === 'EXCHANGE') expect({ amount: charge.AMOUNT, applied: detail.applied }).toEqual({ amount: '1', applied: 'MAX' });
    }
    if (order.status !== 'FILLED') await (await as(trader)).post(`/api/v1/orders/${orderId}/cancel`, {}).expect(200);
  });

  test('orders the market has not reached do not take the batch from one it has (guide 9.6)', async () => {
    // Before the fix the job took the oldest open orders, up to the batch size, whether they could
    // fill or not, so enough resting orders hid every newer order from matching for the whole day.
    const trader = await newTrader();
    const smallBatch = { ...config, worker: { ...config.worker, batchSize: 2 } };
    const jobs = createWorkerJobs({ config: smallBatch, db, clock, logger, onlyAccountId: trader.accountId })
      .filter((job) => !['outbox_dispatcher', 'document_generation', 'data_check'].includes(job.name));
    const bar = await limitsFor(BNSA, day.sessionId);
    const api = await as(trader);
    // Three older BUY orders at the lower limit: open, but the market does not reach them.
    const resting = [];
    for (let i = 0; i < 3; i += 1) {
      const placed = await api.post('/api/v1/orders', orderBody(trader, { instrumentId: BNSA, side: 'BUY', quantity: 100, limitPrice: money(bar.lowerMinor) })).expect(201);
      resting.push(placed.body.orderId);
    }
    // The small batch also limits activation and acknowledgement, so let them all become WORKING first.
    for (let i = 0; i < 3; i += 1) {
      await later(2);
      await tick(jobs);
    }
    for (const orderId of resting) expect((await getOrder(trader, orderId)).status).toBe('WORKING');

    await later(6);
    const crossing = await api.post('/api/v1/orders', orderBody(trader, { instrumentId: BNSA, side: 'BUY', quantity: 100, limitPrice: money(bar.upperMinor) })).expect(201);
    expect((await tick(jobs)).matching.fills).toBe(1);
    expect((await getOrder(trader, crossing.body.orderId)).status).toBe('FILLED');
    for (const orderId of resting) {
      expect((await getOrder(trader, orderId)).status).toBe('WORKING');
      await api.post(`/api/v1/orders/${orderId}/cancel`, {}).expect(200);
    }
  });

  test('performance counts holds and money paid in correctly (VALUE-01)', async () => {
    const trader = await newTrader();
    const other = await newTrader();
    const jobs = jobsFor(trader.accountId);
    const bar = await limitsFor(BNSA, day.sessionId);
    const api = await as(trader);
    const transfer = (direction, amount) =>
      api.post(`/api/v1/accounts/${trader.accountId}/transfers`, { paperRunId: trader.runId, direction, amount }).expect(201);
    await transfer('TOP_UP', '5000000.00');
    await transfer('WITHDRAW', '2000000.00');

    // One buy that fills (not settled yet) and one that stays open with a cash hold.
    await later(6);
    const filled = await api.post('/api/v1/orders', orderBody(trader, { instrumentId: BNSA, side: 'BUY', quantity: 100, limitPrice: money(bar.upperMinor) })).expect(201);
    expect((await tick(jobs)).matching.fills).toBe(1);
    expect((await getOrder(trader, filled.body.orderId)).status).toBe('FILLED');
    const resting = await api.post('/api/v1/orders', orderBody(trader, { instrumentId: BNSA, side: 'BUY', quantity: 100, limitPrice: money(bar.lowerMinor) })).expect(201);

    const cash = await cashOf(trader);
    const quote = (await api.get(`/api/v1/instruments/${BNSA}/quote`).expect(200)).body;
    const perf = (await api.get(`/api/v1/accounts/${trader.accountId}/performance`).expect(200)).body;
    const sen = (value) => BigInt(value.replace('.', ''));

    expect(perf).toMatchObject({ paperRunId: trader.runId, valuationComplete: true, method: 'VAL-1.0', returnMethod: 'RET-SIMPLE-1' });
    // Paid in: 100,000,000 start + 5,000,000 top-up - 2,000,000 withdrawal. Not profit.
    expect(perf.netContributions).toBe('103000000.00');
    expect(perf.holdings).toEqual([
      expect.objectContaining({ instrumentId: BNSA, totalQuantity: 100, settledQuantity: 0, price: quote.lastPrice, priceAsOf: quote.observedAt }),
    ]);
    expect(sen(perf.marketValue)).toBe(100n * sen(quote.lastPrice));
    // The open buy's hold is NOT subtracted; the unpaid buy is subtracted exactly once.
    expect(sen(cash.reservedForBuyOrders)).toBeGreaterThan(0n);
    expect(sen(perf.totalEquity)).toBe(sen(cash.settledCash) + sen(cash.unsettledSellReceivables) - sen(cash.unsettledBuyPayables) + sen(perf.marketValue));
    // Carrying cost of the shares = what the fill owes (value + fees); the pieces reconcile.
    expect(perf.carryingCost).toBe(cash.unsettledBuyPayables);
    expect(sen(perf.unrealizedProfitLoss)).toBe(sen(perf.marketValue) - sen(perf.carryingCost));
    expect(sen(perf.netProfitLoss)).toBe(sen(perf.realizedProfitLoss) + sen(perf.unrealizedProfitLoss));
    expect(sen(perf.netProfitLoss)).toBe(sen(perf.totalEquity) - sen(perf.netContributions));
    // RET-SIMPLE-1: net P/L over the money paid in, in percent with 2 decimals.
    expect(perf.returnPercent).toBe(simpleReturnPercent(sen(perf.netProfitLoss), sen(perf.netContributions)));
    expect(perf.returnPercent).toMatch(/^-?\d+\.\d{2}$/);

    // Order detail: fee lines per fill, totals, and what was held when the order was placed.
    const detail = await getOrder(trader, filled.body.orderId);
    const [fill] = detail.fills;
    expect(sen(fill.value)).toBe(BigInt(fill.quantity) * sen(fill.price));
    expect(fill.charges.map((c) => c.code).sort()).toEqual(['BROKER', 'EXCHANGE']);
    expect(fill.charges.reduce((total, c) => total + sen(c.amount), 0n)).toBe(sen(fill.fees));
    expect(detail.fillSummary).toEqual({ filledQuantity: 100, averagePrice: fill.price, filledValue: fill.value, fees: fill.fees, netAmount: money(sen(fill.value) + sen(fill.fees)) });
    expect(sen(detail.reservation.initialReservedCash)).toBeGreaterThanOrEqual(sen(fill.value) + sen(fill.fees));
    expect(detail.reservation).toMatchObject({ status: 'RELEASED', reservedCash: '0.00', initialReservedQuantity: 0 });

    // Order tabs: one finished, one open; the counts do not depend on the tab asked for.
    const ordersOf = (query) => api.get(`/api/v1/orders?accountId=${trader.accountId}&paperRunId=${trader.runId}&${query}`).expect(200);
    const open = (await ordersOf('group=OPEN')).body;
    expect(open.data.map((o) => o.orderId)).toEqual([resting.body.orderId]);
    expect(open.counts).toEqual({ all: 2, open: 1, finished: 1 });
    expect((await ordersOf('group=FINISHED')).body.data.map((o) => o.orderId)).toEqual([filled.body.orderId]);
    expect((await ordersOf('status=FILLED')).body.total).toBe(1);
    expect((await ordersOf(`status=FILLED,${open.data[0].status}`)).body.total).toBe(2);

    // Cash history: start, top-up and withdrawal (the buy settles at T+2), newest first, running balance.
    const activity = (await api.get(`/api/v1/accounts/${trader.accountId}/cash/activity?paperRunId=${trader.runId}`).expect(200)).body;
    expect(activity.data.map((line) => [line.type, line.direction, line.amount])).toEqual([
      ['TRANSFER', 'OUT', '2000000.00'],
      ['TRANSFER', 'IN', '5000000.00'],
      ['SEED', 'IN', '100000000.00'],
    ]);
    expect(activity.data[0].balanceAfter).toBe(cash.settledCash);
    expect(activity.data[0].transfer).toMatchObject({ direction: 'WITHDRAW' });

    // Another customer's account looks exactly like a missing one (AUTH-03).
    const foreign = await api.get(`/api/v1/accounts/${other.accountId}/performance`).expect(404);
    expect(foreign.body.error.code).toBe('ACCOUNT_NOT_FOUND');
  });

  test('paging through orders with fills is stable, complete and costs the same per page (API-02)', async () => {
    const trader = await newTrader();
    const jobs = jobsFor(trader.accountId);
    const bar = await limitsFor(BNSA, day.sessionId);
    const api = await as(trader);
    // 7 orders placed at the same test-clock instant (equal submitted_at): 3 fill, 4 keep working.
    for (let i = 0; i < 7; i += 1) {
      const limitPrice = money(i < 3 ? bar.upperMinor : bar.lowerMinor);
      await api.post('/api/v1/orders', orderBody(trader, { instrumentId: BNSA, side: 'BUY', quantity: 100, limitPrice })).expect(201);
    }
    await later(6);
    await tick(jobs);

    // Count the SQL statements each list request runs.
    let statements = 0;
    const original = db.withReadOnlySnapshot;
    db.withReadOnlySnapshot = (work) =>
      original.call(db, (connection) => {
        const counted = Object.create(connection);
        counted.execute = (...args) => {
          statements += 1;
          return connection.execute(...args);
        };
        return work(counted);
      });
    try {
      const pageOf = async (page, pageSize) => {
        statements = 0;
        const res = await api.get(`/api/v1/orders?accountId=${trader.accountId}&page=${page}&pageSize=${pageSize}`).expect(200);
        return { ...res.body, statements };
      };
      const pages = [await pageOf(1, 3), await pageOf(2, 3), await pageOf(3, 3)];
      const all = await pageOf(1, 100);

      const ids = pages.flatMap((p) => p.data.map((o) => o.orderId));
      expect(pages.map((p) => p.total)).toEqual([7, 7, 7]);
      expect(pages.map((p) => p.data.length)).toEqual([3, 3, 1]);
      expect(new Set(ids).size).toBe(7); // no duplicates, nothing missing
      expect(ids).toEqual(all.data.map((o) => o.orderId)); // same order as one big page
      expect(ids).toEqual([...ids].sort((a, b) => b - a)); // equal times: newest id first
      expect(all.data.filter((o) => o.filledQuantity === 100)).toHaveLength(3); // fills summed, not joined row by row
      // The same number of statements for 3 rows and for 7 rows: no query per order.
      expect(new Set([...pages, all].map((p) => p.statements)).size).toBe(1);
    } finally {
      db.withReadOnlySnapshot = original;
    }
    for (const order of (await api.get(`/api/v1/orders?accountId=${trader.accountId}&status=WORKING`).expect(200)).body.data) {
      await api.post(`/api/v1/orders/${order.orderId}/cancel`, {}).expect(200);
    }
  });

  test('pause, stale quotes and a full pool give controlled answers (OPS-01)', async () => {
    const admin = await as({ username: 'sim.admin', password: demoPassword() });
    const trader = await newTrader();
    const jobs = jobsFor(trader.accountId);
    const bar = await limitsFor(BNSA, day.sessionId);
    const body = orderBody(trader, { instrumentId: BNSA, side: 'BUY', quantity: 100, limitPrice: money(bar.upperMinor) });

    // 1. Pause new orders: placing is refused, cancelling still works.
    await later(6);
    const working = await (await as(trader)).post('/api/v1/orders', body).expect(201);
    const paused = await admin.put('/api/v1/staff/ops/service-controls/ORDER_SUBMISSION', { action: 'DISABLE', reason: 'Test: incident drill' });
    try {
      expect(paused.status).toBe(200);
      expect(paused.body).toMatchObject({ serviceCode: 'ORDER_SUBMISSION', enabled: false });
      const refused = await (await as(trader)).post('/api/v1/orders', body).expect(503);
      expect(refused.body.error.code).toBe('SERVICE_PAUSED');
      await (await as(trader)).post(`/api/v1/orders/${working.body.orderId}/cancel`, {}).expect(200);
    } finally {
      await admin.put('/api/v1/staff/ops/service-controls/ORDER_SUBMISSION', { action: 'ENABLE', reason: 'Test: drill finished' }).expect(200);
    }
    const audits = await sql(
      `SELECT correlation_id FROM bns_audit_event WHERE action = 'SERVICE_CONTROL_CHANGED' AND correlation_id = :id`,
      { id: paused.headers['x-request-id'] },
    );
    expect(audits).toHaveLength(1);

    // 2. Stop the quote feed: after 15 seconds no quote is fresh, so nothing fills.
    // Switch events and quotes sit on the test clock, and earlier runs of this suite may have used
    // the same random day, so their events and quotes can fall inside our outage. So the switch is
    // set again at each moment we test, and we move on until no quote of any run is fresh.
    const feed = (action) =>
      admin.put('/api/v1/staff/ops/service-controls/MARKET_DATA', { action, reason: `Test: feed ${action === 'DISABLE' ? 'outage' : 'restored'}` }).expect(200);
    const order = (await (await as(trader)).post('/api/v1/orders', body).expect(201)).body.orderId;
    await feed('DISABLE');
    try {
      for (let i = 0; i < 20; i += 1) {
        await later(20);
        await feed('DISABLE');
        const fresh = await sql(
          `SELECT COUNT(*) AS n FROM bns_market_quote
            WHERE instrument_id = :instrumentId AND dataset_id = :datasetId
              AND observed_at > ${sqlTimestampParam('since')} AND observed_at <= ${sqlTimestampParam('now')}`,
          { instrumentId: BNSA, datasetId: Number(DATASET), since: toDbTimestamp(addSeconds(clock.now(), -20)), now: toDbTimestamp(clock.now()) },
        );
        if (Number(fresh[0].N) === 0) break;
      }
      // An order may still be placed on the old price (the hold is on its own limit price), but it waits.
      const late = (await (await as(trader)).post('/api/v1/orders', body).expect(201)).body.orderId;
      const results = await tick(jobs);
      expect(results.matching).toMatchObject({ fills: 0 });
      expect(results.matching.noFreshQuote).toBeGreaterThanOrEqual(1);
      expect((await getOrder(trader, order)).filledQuantity).toBe(0);
      expect(await getOrder(trader, late)).toMatchObject({ status: 'WORKING', filledQuantity: 0 });
      await (await as(trader)).post(`/api/v1/orders/${late}/cancel`, {}).expect(200);
    } finally {
      await feed('ENABLE');
    }
    await later(6);
    await feed('ENABLE');
    expect((await tick(jobs)).matching.fills).toBe(1);

    // 3. Every pooled connection busy: 503 DATABASE_BUSY with Retry-After, nothing else breaks.
    const small = await createOracleTestApp({ envOverrides: { DB_POOL_MIN: '0', DB_POOL_MAX: '1', DB_QUEUE_TIMEOUT_MS: '300', LOGIN_RATE_LIMIT_PER_15_MIN: '1000' }, clock });
    try {
      const login = await signIn(small.app, { username: trader.username, password: trader.password });
      let release;
      const busy = small.db.withConnection(() => new Promise((resolve) => { release = resolve; }));
      const res = await request(small.app).get('/api/v1/accounts').set('Authorization', `Bearer ${login.body.accessToken}`);
      release();
      await busy;
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('DATABASE_BUSY');
      expect(res.headers['retry-after']).toBe('2');
      await request(small.app).get('/api/v1/accounts').set('Authorization', `Bearer ${login.body.accessToken}`).expect(200);
    } finally {
      await small.close();
    }
  });

  // ───────── after the close ─────────

  test("index levels: the worker chains today's level from the previous close and the members' bars", async () => {
    // Dataset 2 has no index history: give SIMBANK (BNSA and BMDK) a close of 1000 on the trading day before.
    const previous = await sql(
      `SELECT session_id FROM bns_trading_session WHERE venue_id = 1 AND opens_at IS NOT NULL AND session_date < TO_DATE(:d, 'YYYY-MM-DD')
        ORDER BY session_date DESC FETCH FIRST 1 ROWS ONLY`,
      { d: day.sessionDate },
    );
    await sqlCommit('DELETE FROM bns_index_daily_bar WHERE index_id = 2 AND dataset_id = :ds', { ds: Number(DATASET) });
    await sqlCommit(
      `INSERT INTO bns_index_daily_bar (index_id, dataset_id, session_id, revision_no, open_level, high_level, low_level, close_level, previous_close, available_at)
       VALUES (2, :ds, :sessionId, 1, 1000, 1000, 1000, 1000, 1000, SYSTIMESTAMP)`,
      { ds: Number(DATASET), sessionId: previous[0].SESSION_ID },
    );
    const results = await tick(jobsFor(-1).filter((job) => job.name === 'index_levels'));
    expect(results.index_levels.indexBars).toBeGreaterThanOrEqual(1);

    const members = await sql(
      `SELECT c.index_shares, b.open_price, b.close_price, b.previous_close FROM bns_index_constituent c
         JOIN bns_market_daily_bar b ON b.instrument_id = c.instrument_id AND b.dataset_id = :ds AND b.session_id = :sessionId
        WHERE c.index_id = 2 AND c.valid_to IS NULL`,
      { ds: Number(DATASET), sessionId: day.sessionId },
    );
    const weighted = (field) => members.reduce((total, m) => total + Number(m[field] ?? m.PREVIOUS_CLOSE) * Number(m.INDEX_SHARES), 0);
    const expected = Math.round(((1000 * weighted('CLOSE_PRICE')) / weighted('PREVIOUS_CLOSE')) * 10000) / 10000;

    const trader = await newTrader();
    const bars = (await (await as(trader)).get(`/api/v1/market/indices/2/bars?from=${day.sessionDate}&to=${day.sessionDate}`).expect(200)).body;
    expect(bars.data).toEqual([expect.objectContaining({ sessionDate: day.sessionDate, previousClose: '1000.0000', revisionNo: 1 })]);
    expect(Number(bars.data[0].close)).toBeCloseTo(expected, 4);
    expect(Number(bars.data[0].low)).toBeLessThanOrEqual(Number(bars.data[0].close));
    expect(Number(bars.data[0].close)).toBeLessThanOrEqual(Number(bars.data[0].high));
  });

  test('after the close, the evidence says EXPIRED and the hold is released (TRADE-15)', async () => {
    await at(addSeconds(new Date(phaseStart(day, 'POST_TRADING')), 1).toISOString());
    await tick(jobsFor(unknownTrader.accountId));
    const order = await getOrder(unknownTrader, unknownLaterId);
    expect(order).toMatchObject({ status: 'EXPIRED', reservation: { status: 'RELEASED' } });
    expect(eventTypes(order)).toContain('STATUS_RECONCILED');
  });

  test("after the close, the day's bars are final and readable through the API (slice B4)", async () => {
    // The tick above (after the close) already finalized them; a second tick has nothing left to do.
    expect((await tick(jobsFor(-1))).market_feed.finalizedBars).toBe(0);
    const trader = await newTrader();
    const bars = (await (await as(trader)).get(`/api/v1/instruments/${BNSA}/bars?from=${day.sessionDate}&to=${day.sessionDate}`).expect(200)).body;
    expect(bars.data).toEqual([expect.objectContaining({ sessionDate: day.sessionDate, isFinal: true, revisionNo: 1 })]);
    const bar = bars.data[0];
    expect(Number(bar.low)).toBeLessThanOrEqual(Number(bar.close));
    expect(Number(bar.close)).toBeLessThanOrEqual(Number(bar.high));
    expect(bar.volume).toBeGreaterThan(0); // the fills of this test file traded BNSA today
    // The minute bars of that day are the stored quotes, folded per minute. (Read for this day itself: earlier runs left quotes on later days.)
    const { start, end } = jakartaDayRange(clock.now());
    const range = { from: toDbTimestamp(start), to: toDbTimestamp(end) };
    const quotes = await sql(
      `SELECT TO_CHAR(observed_at, 'YYYY-MM-DD"T"HH24:MI') AS minute, TO_CHAR(last_price, 'FM999999990.00') AS price FROM bns_market_quote
        WHERE instrument_id = :instrumentId AND dataset_id = :datasetId AND observed_at >= ${sqlTimestampParam('fromAt')} AND observed_at < ${sqlTimestampParam('toAt')}
        ORDER BY observed_at, source_sequence NULLS FIRST, quote_id`,
      { instrumentId: BNSA, datasetId: Number(DATASET), fromAt: range.from, toAt: range.to },
    );
    const folded = [...Map.groupBy(quotes, (q) => q.MINUTE)].map(([minute, inside]) => {
      const prices = inside.map((q) => q.PRICE);
      const ascending = prices.toSorted((a, b) => Number(a) - Number(b));
      return { startsAt: `${minute}:00.000Z`, open: prices[0], high: ascending.at(-1), low: ascending[0], close: prices.at(-1) };
    });
    expect(folded.length).toBeGreaterThan(0);
    expect(await db.withConnection((c) => marketRepository.listMinuteBars(c, { instrumentId: BNSA, datasetId: Number(DATASET), ...range }))).toEqual(folded);
    const minutes = (await (await as(trader)).get(`/api/v1/instruments/${BNSA}/minute-bars`).expect(200)).body;
    expect(minutes.sessionDate >= day.sessionDate).toBe(true);
    expect(minutes.data.length).toBeGreaterThan(0);
    const notFinal = await sql(
      `SELECT COUNT(*) AS n FROM bns_market_daily_bar WHERE dataset_id = :ds AND session_id = :sessionId AND is_final = 0`,
      { ds: Number(DATASET), sessionId: day.sessionId },
    );
    expect(notFinal).toEqual([{ N: '0' }]);
  });

  // ───────── the next trading day ─────────

  test('a queued order whose instrument is suspended before the open is rejected and its hold released (TRADE-08)', async () => {
    await at(addSeconds(new Date(phaseStart(nextDay, 'PRE_OPENING')), -3600).toISOString());
    const trader = await newTrader();
    // A price a little below the newest quote, on a whole Rp100 (a valid step at every price level).
    const quote = await db.withConnection((c) => marketDataRepository.findLatestQuote(c, { instrumentId: TLNK, datasetId: Number(DATASET), now: toDbTimestamp(clock.now()) }));
    const price = quote.lastMinor - (quote.lastMinor % 10000n) - 10000n;
    const placed = await (await as(trader)).post('/api/v1/orders', orderBody(trader, { instrumentId: TLNK, side: 'BUY', quantity: 100, limitPrice: money(price) })).expect(201);
    expect(placed.body.status).toBe('QUEUED');
    const suspension = await db.withTransaction(async (c) => {
      const r = await c.execute(
        `INSERT INTO bns_instrument_suspension (instrument_id, starts_at, ends_at, scope, reason_code, source_reference, recorded_at)
         VALUES (:instrumentId, TO_TIMESTAMP(:startsAt, 'YYYY-MM-DD"T"HH24:MI:SS.FF3"Z"'), TO_TIMESTAMP(:endsAt, 'YYYY-MM-DD"T"HH24:MI:SS.FF3"Z"'),
                 'FULL', 'ANNOUNCEMENT', 'B3 test TRADE-08', SYS_EXTRACT_UTC(SYSTIMESTAMP))
         RETURNING instrument_suspension_id INTO :id`,
        { instrumentId: TLNK, startsAt: clock.now().toISOString(), endsAt: addSeconds(clock.now(), 86400).toISOString(), id: returningId() },
      );
      return r.outBinds.id[0];
    });
    try {
      await at(addSeconds(new Date(phaseStart(nextDay, 'SESSION_1')), 1).toISOString());
      await tick(jobsFor(trader.accountId));
      const order = await getOrder(trader, placed.body.orderId);
      expect(order).toMatchObject({ status: 'REJECTED', terminalReasonCode: 'INSTRUMENT_NOT_TRADABLE', reservation: { status: 'RELEASED' } });
      expect((await cashOf(trader)).buyingPower).toBe('100000000.00');
    } finally {
      await sqlCommit('DELETE FROM bns_instrument_suspension WHERE instrument_suspension_id = :id', { id: suspension });
    }
  });

  test('a fill whose settlement day is missing from the calendar waits visibly (TRADE-13)', async () => {
    await later(6);
    const trader = await newTrader();
    const jobs = jobsFor(trader.accountId);
    const bar = await limitsFor(BNSA, nextDay.sessionId);
    const placed = await (await as(trader)).post('/api/v1/orders', orderBody(trader, { instrumentId: BNSA, side: 'BUY', quantity: 100, limitPrice: money(bar.upperMinor) })).expect(201);
    // Remove every settlement day after this trading day for a moment (only in the test schema).
    const removed = await sql(`SELECT session_id FROM bns_trading_session WHERE venue_id = 1 AND is_settlement_day = 1 AND session_date > TO_DATE(:d, 'YYYY-MM-DD')`, { d: nextDay.sessionDate });
    const ids = removed.map((r) => Number(r.SESSION_ID));
    const setFlag = (flag) => sqlCommit(`UPDATE bns_trading_session SET is_settlement_day = :flag WHERE session_id IN (${ids.join(',')})`, { flag });
    await setFlag(0);
    try {
      await later(6);
      const results = await tick(jobs);
      expect(results.matching).toMatchObject({ fills: 0, calendarMissing: 1 });
      expect((await getOrder(trader, placed.body.orderId)).filledQuantity).toBe(0);
      const refused = await (await as(trader)).post('/api/v1/orders', orderBody(trader, { instrumentId: BNSA, side: 'BUY', quantity: 100, limitPrice: money(bar.upperMinor) })).expect(503);
      expect(refused.body.error.code).toBe('SETTLEMENT_CALENDAR_MISSING');
    } finally {
      await setFlag(1);
    }
    // Calendar repaired: the same order fills and gets a real T+2 date.
    await later(6);
    expect((await tick(jobs)).matching.fills).toBe(1);
  });

  test('the worker is off for a whole trading day: open and queued orders expire, nothing trades the day after (TRADE-09)', async () => {
    const [afterDay, secondDay] = await db.withConnection(async (connection) => {
      const next = await connection.execute(
        `SELECT TO_CHAR(session_date, 'YYYY-MM-DD') AS d FROM bns_trading_session
          WHERE venue_id = 1 AND opens_at IS NOT NULL AND session_date > TO_DATE(:d, 'YYYY-MM-DD')
          ORDER BY session_date FETCH FIRST 2 ROWS ONLY`,
        { d: nextDay.sessionDate },
      );
      return Promise.all(next.rows.map((r) => loadDay(connection, r.D)));
    });
    const trader = await newTrader();
    const jobs = jobsFor(trader.accountId);
    const start = await cashOf(trader);
    const bar = await limitsFor(BNSA, nextDay.sessionId);

    // An open order today, too low to fill.
    await later(6);
    const openId = (await (await as(trader)).post('/api/v1/orders', orderBody(trader, { instrumentId: BNSA, side: 'BUY', quantity: 100, limitPrice: money(bar.lowerMinor) })).expect(201)).body.orderId;
    await tick(jobs);
    expect((await getOrder(trader, openId)).status).toBe('WORKING');

    // After the close, a buy at the highest allowed price is QUEUED for the next day.
    await at(addSeconds(new Date(phaseStart(nextDay, 'POST_TRADING')), 60).toISOString());
    const probe = await (await as(trader)).post('/api/v1/orders', orderBody(trader, { instrumentId: BNSA, side: 'BUY', quantity: 100, limitPrice: '99975.00' })).expect(400);
    const upper = probe.body.error.details[0].upperLimit;
    const queued = await (await as(trader)).post('/api/v1/orders', orderBody(trader, { instrumentId: BNSA, side: 'BUY', quantity: 100, limitPrice: upper }));
    expect(queued.status).toBe(201);
    expect(queued.body.status).toBe('QUEUED');
    expect(queued.body.sessionDate).toBe(afterDay.sessionDate);

    // The worker is down from now until the day after that one is trading.
    await at(addSeconds(new Date(phaseStart(secondDay, 'SESSION_1')), 1).toISOString());
    const results = await tick(jobs);
    expect(results.expire_orders.expired).toBe(2);
    const open = await getOrder(trader, openId);
    expect(open).toMatchObject({ status: 'EXPIRED', terminalReasonCode: 'SESSION_END', filledQuantity: 0 });
    const late = await getOrder(trader, queued.body.orderId);
    expect(late).toMatchObject({ status: 'EXPIRED', filledQuantity: 0 });
    expect(late.fills).toEqual([]);
    expect(eventTypes(late)).not.toContain('DISPATCHED'); // never sent to a day it was not meant for
    expect(late.reservation.status).toBe('RELEASED');

    // Later ticks on the new day trade nothing for these orders, and all money is free again.
    await later(6);
    await tick(jobs);
    expect((await getOrder(trader, queued.body.orderId)).fills).toEqual([]);
    const end = await cashOf(trader);
    expect(end).toMatchObject({ reservedForBuyOrders: '0.00', buyingPower: start.buyingPower });
  });

  test('at the end of the calendar, new orders are refused instead of guessing T+2 (TRADE-13)', async () => {
    await at(phaseStart(lastDayWithoutSettlement, 'PRE_OPENING'));
    const trader = await newTrader();
    const res = await (await as(trader)).post('/api/v1/orders', orderBody(trader, { instrumentId: BNSA, side: 'BUY', quantity: 100, limitPrice: '5400.00' })).expect(503);
    expect(res.body.error.code).toBe('SETTLEMENT_CALENDAR_MISSING');
  });

  test('the validation view is clean after all of this (DATA-01)', async () => {
    expect(await sql('SELECT aturan, kunci, detail FROM bns_cek_validasi')).toEqual([]);
  });
});
