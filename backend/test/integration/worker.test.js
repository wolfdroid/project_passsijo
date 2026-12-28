/**
 * Slice B2 against real Oracle: the whole trading loop with the background worker.
 *
 *   buy -> fill -> (sellable at once) -> T+2 settlement -> sell -> fill -> T+2 settlement -> withdraw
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
const BMDK = 2;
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
  const rows = async (text, binds = {}) => (await db.withConnection((c) => c.execute(text, binds))).rows;
  const cents = (text) => Math.round(Number(text) * 100);

  /** Inserts a copy of one row (all columns but the id and created_at): the unique keys must refuse it. */
  const copyRow = (table, idColumn, id) =>
    db.withTransaction(async (c) => {
      const columns = (
        await c.execute(
          `SELECT column_name FROM user_tab_columns WHERE table_name = :t AND column_name NOT IN (:idColumn, 'CREATED_AT') ORDER BY column_id`,
          { t: table.toUpperCase(), idColumn: idColumn.toUpperCase() },
        )
      ).rows.map((r) => r.COLUMN_NAME).join(', ');
      await c.execute(`INSERT INTO ${table} (${columns}) SELECT ${columns} FROM ${table} WHERE ${idColumn} = :id`, { id });
    });

  /**
   * T+n worked out here, independently of findDueSession: walk forward day by day and count only
   * Monday to Friday dates that the calendar marks as settlement days (TRADE-13).
   */
  let settlementDays;
  async function expectedDue(tradeDate, n) {
    settlementDays ??= new Set(
      (await rows(`SELECT TO_CHAR(session_date, 'YYYY-MM-DD') AS d FROM bns_trading_session WHERE venue_id = 1 AND is_settlement_day = 1`)).map((r) => r.D),
    );
    const date = new Date(`${tradeDate}T00:00:00Z`);
    let counted = 0;
    for (let guard = 0; guard < 40; guard += 1) {
      const text = date.toISOString().slice(0, 10);
      const weekday = date.getUTCDay();
      if (guard > 0 && weekday !== 0 && weekday !== 6 && settlementDays.has(text)) counted += 1;
      if (counted === n || (n === 0 && guard === 0)) return text;
      date.setUTCDate(date.getUTCDate() + 1);
    }
    return null;
  }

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
    // A random trading day in 2027 (calendar ends 2027-12-31, so T+2 always exists). Days that an
    // earlier run already wrote quotes on (that day or the next) are skipped while others are left:
    // their quotes sit at the same test-clock seconds, so the feed would find it "too soon".
    const picked = await db.withConnection(async (connection) => {
      const days = await connection.execute(
        `SELECT TO_CHAR(s.session_date, 'YYYY-MM-DD') AS d,
                CASE WHEN EXISTS (SELECT 1 FROM bns_market_quote q
                                   WHERE q.dataset_id = :ds AND q.observed_at >= CAST(s.session_date AS TIMESTAMP)
                                     AND q.observed_at < CAST(s.session_date + 1 AS TIMESTAMP)) THEN 1 ELSE 0 END AS used
           FROM bns_trading_session s
          WHERE s.venue_id = 1 AND s.opens_at IS NOT NULL AND s.session_date BETWEEN DATE '2027-01-04' AND DATE '2027-11-26'
          ORDER BY s.session_date`,
        { ds: Number(DATASET) },
      );
      const all = days.rows.slice(0, -1); // the last one has no following day in this range
      const fresh = all.filter((r, i) => r.USED === '0' && days.rows[i + 1].USED === '0');
      const pool = fresh.length > 0 ? fresh : all;
      const chosen = pool[Math.floor(Math.random() * pool.length)].D;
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
    const t2 = { sessionDate: await expectedDue(day.sessionDate, 2) };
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

  test('bought shares can be sold before settlement, but never twice (TRADE-03, decision 0014)', async () => {
    const bought = await position('BNSA');
    expect(bought).toMatchObject({ totalQuantity: 100, settledQuantity: 0, sellableQuantity: 100 });
    const bar = await limitsFor(BNSA, day.sessionId);
    const sell = { instrumentId: BNSA, side: 'SELL', quantity: 100, limitPrice: money(bar.upperMinor) };
    const { orderId } = (await place(sell).expect(201)).body;
    expect(await position('BNSA')).toMatchObject({ reservedForSell: 100, sellableQuantity: 0 });
    expect((await place(sell).expect(409)).body.error.code).toBe('INSUFFICIENT_SHARES');
    // The database's own check accepts a hold on shares that have not settled.
    expect(await rows(`SELECT aturan FROM bns_cek_validasi WHERE tabel = 'BNS_POSITION' AND kunci = :id`, { id: String(bought.positionId) })).toEqual([]);
    await api.post(`/api/v1/orders/${orderId}/cancel`, {}).expect(200);
  });

  test('running the worker again does not fill twice (TRADE-05)', async () => {
    const results = await tick();
    expect(results.matching.fills).toBe(0);
    const { fills } = await order(buyId);
    expect(fills).toHaveLength(1);
    // One trade journal for the fill's source key, and the database itself refuses a second fill
    // with the same execution key or a second journal with the same event key.
    const journals = await rows('SELECT journal_id FROM bns_ledger_journal WHERE paper_run_id = :runId AND event_key = :key', { runId, key: `fill:${fills[0].fillId}:trade` });
    expect(journals).toHaveLength(1);
    await expect(copyRow('bns_execution_fill', 'fill_id', fills[0].fillId)).rejects.toThrow(/ORA-00001/);
    await expect(copyRow('bns_ledger_journal', 'journal_id', Number(journals[0].JOURNAL_ID))).rejects.toThrow(/ORA-00001/);
    expect((await order(buyId)).fills).toHaveLength(1);
  });

  let partialId;
  test('a big order fills in parts; cancel stops the rest and keeps the filled part (TRADE-06)', async () => {
    const bar = await limitsFor(SURY, day.sessionId);
    const before = await cash();
    const res = await place({ instrumentId: SURY, side: 'BUY', quantity: 30000, limitPrice: money(bar.upperMinor) }).expect(201);
    partialId = res.body.orderId;
    await at(addSeconds(clock.now(), 6).toISOString()); // the next quote interval
    await tick();
    const partial = await order(partialId);
    expect(partial.status).toBe('PARTIALLY_FILLED');
    expect(partial.filledQuantity).toBeGreaterThan(0);
    expect(partial.filledQuantity).toBeLessThan(30000);
    const paid = cents((await cash()).unsettledBuyPayables) - cents(before.unsettledBuyPayables);
    expect(paid).toBeGreaterThan(0);

    const canceled = (await api.post(`/api/v1/orders/${partialId}/cancel`, {}).expect(200)).body;
    expect(canceled).toMatchObject({ status: 'CANCELED', filledQuantity: partial.filledQuantity });
    const kept = await order(partialId);
    expect(kept.reservation.status).toBe('RELEASED');
    expect(kept.fills).toEqual(partial.fills); // price, fees and settlement of what was bought
    const after = await cash();
    expect(after.reservedForBuyOrders).toBe(before.reservedForBuyOrders);
    expect(cents(after.unsettledBuyPayables) - cents(before.unsettledBuyPayables)).toBe(paid);
    expect(cents(after.buyingPower)).toBe(cents(before.buyingPower) - paid);
    expect(await position('SURY')).toMatchObject({ totalQuantity: partial.filledQuantity, settledQuantity: 0 });
  });

  /** Places an order that the next quote fills completely, and lets it fill. */
  const fillNow = async (d, instrumentId, side, quantity) => {
    const bar = await limitsFor(instrumentId, d.sessionId);
    const { orderId } = (await place({ instrumentId, side, quantity, limitPrice: money(side === 'BUY' ? bar.upperMinor : bar.lowerMinor) }).expect(201)).body;
    clock.advance(6000); // the next quote interval
    await tick();
    expect((await order(orderId)).status).toBe('FILLED');
  };

  test('shares are bought and sold on the same day; the sale money still waits for T+2 (decision 0014)', async () => {
    const before = await cash();
    await fillNow(day, BMDK, 'BUY', 300);
    await fillNow(day, BMDK, 'SELL', 100);
    expect(await position('BMDK')).toMatchObject({ totalQuantity: 200, settledQuantity: 0, sellableQuantity: 200 });
    await fillNow(day, BMDK, 'SELL', 200);
    expect(await position('BMDK')).toMatchObject({ totalQuantity: 0, settledQuantity: 0, sellableQuantity: 0, costBasis: '0.00' });
    const after = await cash();
    expect(Number(after.unsettledSellReceivables)).toBeGreaterThan(0);
    // Only the purchase counts in the buying power until the sale settles.
    expect(cents(before.buyingPower) - cents(after.buyingPower)).toBe(cents(after.unsettledBuyPayables) - cents(before.unsettledBuyPayables));
  });

  let expiringId;
  test('at the close an unfilled DAY order expires, and a partly filled one keeps its fills (TRADE-06, TRADE-09)', async () => {
    const bar = await limitsFor(BNSA, day.sessionId);
    const before = await cash();
    const res = await place({ instrumentId: BNSA, side: 'BUY', quantity: 100, limitPrice: money(bar.lowerMinor) }).expect(201);
    expiringId = res.body.orderId;
    await tick(); // the market accepts it (WORKING); its limit is too low to fill
    expect((await order(expiringId)).status).toBe('WORKING');

    // TRADE-06: a big order fills in part and is still open at the close.
    const suryBar = await limitsFor(SURY, day.sessionId);
    const bigId = (await place({ instrumentId: SURY, side: 'BUY', quantity: 30000, limitPrice: money(suryBar.upperMinor) }).expect(201)).body.orderId;
    await at(addSeconds(clock.now(), 6).toISOString()); // the next quote interval
    await tick();
    const partial = await order(bigId);
    expect(partial.status).toBe('PARTIALLY_FILLED');
    const paid = cents((await cash()).unsettledBuyPayables) - cents(before.unsettledBuyPayables);
    expect(paid).toBeGreaterThan(0);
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

    // The partly filled order: EXPIRED, its fills and their T+2 settlements stay, only the rest of
    // the hold is released, and what was bought is still owed.
    const big = await order(bigId);
    expect(big).toMatchObject({ status: 'EXPIRED', terminalReasonCode: 'SESSION_END', filledQuantity: partial.filledQuantity });
    expect(big.fills).toEqual(partial.fills);
    expect(big.fills.every((f) => f.settlement?.status === 'PENDING')).toBe(true);
    expect(big.reservation.status).toBe('RELEASED');
    const after = await cash();
    expect(after.reservedForBuyOrders).toBe('0.00');
    expect(cents(after.unsettledBuyPayables) - cents(before.unsettledBuyPayables)).toBe(paid);
    expect(cents(after.buyingPower)).toBe(cents(before.buyingPower) - paid);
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
    await fillNow(nextDay, BMDK, 'BUY', 200); // bought again after yesterday's shares were sold: settles a day later
  });

  test('T+2 settlement on the due trading day makes cash and shares settled (no double posting)', async () => {
    const dueOn = (settlementDays) => db.withConnection((c) => marketRepository.findDueSession(c, { venueId: 1, tradeDate: day.sessionDate, settlementDays }));
    const due = await dueOn(2);
    // T+0 is the trade date itself (a settlement day here); T+1 the next settlement day, T+2 the one after.
    expect((await dueOn(0)).sessionDate).toBe(day.sessionDate);
    expect((await dueOn(1)).sessionDate).toBe(await expectedDue(day.sessionDate, 1));
    expect(due.sessionDate).toBe(await expectedDue(day.sessionDate, 2));
    const dueAt = settlementDueAt({ sessionDate: due.sessionDate, settlementLocalMinute: 480 });
    expect(dueAt.toISOString().slice(11, 16)).toBe('01:00'); // 08:00 WIB

    await at(addSeconds(dueAt, -60).toISOString());
    expect((await tick()).settlement.settled).toBe(0); // not before due_at

    await at(addSeconds(dueAt, 1).toISOString());
    const first = await tick();
    expect(first.settlement.settled).toBeGreaterThanOrEqual(2); // BNSA buy + SURY partial
    expect((await tick()).settlement.settled).toBe(0); // second run: nothing left (TRADE-05)
    // One settlement journal per settlement, and the database refuses a copy of it (TRADE-05).
    const [buyFill] = (await order(buyId)).fills;
    expect(buyFill.settlement).toMatchObject({ status: 'SETTLED', dueDate: due.sessionDate });
    const [settlement] = await rows('SELECT trade_settlement_id, settlement_journal_id FROM bns_trade_settlement WHERE fill_id = :fillId', { fillId: buyFill.fillId });
    expect(await rows('SELECT journal_id FROM bns_ledger_journal WHERE paper_run_id = :runId AND event_key LIKE :key', { runId, key: `settlement:${settlement.TRADE_SETTLEMENT_ID}:%` })).toHaveLength(1);
    await expect(copyRow('bns_ledger_journal', 'journal_id', Number(settlement.SETTLEMENT_JOURNAL_ID))).rejects.toThrow(/ORA-00001/);

    expect(await position('BNSA')).toMatchObject({ totalQuantity: 100, settledQuantity: 100, sellableQuantity: 100 });
    // The first purchase of BMDK settled, but its shares were sold. Those owned now are the later purchase, which still waits.
    const bmdk = await position('BMDK');
    expect(bmdk).toMatchObject({ totalQuantity: 200, settledQuantity: 0, sellableQuantity: 200 });
    expect((await cash()).unsettledBuyPayables).toBe(bmdk.costBasis);
  });

  test('T+2 skips weekends and holidays, by an independent count (TRADE-13)', async () => {
    const days = (await rows("SELECT TO_CHAR(session_date, 'YYYY-MM-DD') AS d FROM bns_trading_session WHERE venue_id = 1 AND is_settlement_day = 1 AND session_date BETWEEN DATE '2027-01-01' AND DATE '2027-12-20' ORDER BY session_date")).map((r) => r.D);
    const weekday = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
    expect(days.some((d) => weekday(d) === 0 || weekday(d) === 6)).toBe(false); // no weekend is a settlement day
    const dueOf = async (tradeDate) => (await db.withConnection((c) => marketRepository.findDueSession(c, { venueId: 1, tradeDate, settlementDays: 2 }))).sessionDate;

    // A Friday: T+2 is the next Tuesday or later, never on the weekend.
    const friday = days.find((d) => weekday(d) === 5);
    const fridayDue = await dueOf(friday);
    expect(fridayDue).toBe(await expectedDue(friday, 2));
    expect((new Date(fridayDue) - new Date(friday)) / 86_400_000).toBeGreaterThanOrEqual(4);

    // A holiday: a weekday that is not a settlement day. Two days before it, T+2 must skip it.
    const set = new Set(days);
    const plusDays = (d, n) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
    const holiday = days.map((d) => plusDays(d, 1)).find((d) => weekday(d) >= 1 && weekday(d) <= 5 && !set.has(d));
    expect(holiday).toBeDefined();
    const beforeHoliday = days.filter((d) => d < holiday).at(-1);
    const holidayDue = await dueOf(beforeHoliday);
    expect(holidayDue).toBe(await expectedDue(beforeHoliday, 2));
    expect(holidayDue > holiday).toBe(true);
    expect(holidayDue).not.toBe(holiday);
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
    expect(c).toMatchObject({ unsettledSellReceivables: '0.00', unsettledBuyPayables: '0.00' });
    expect(await position('BMDK')).toMatchObject({ totalQuantity: 200, settledQuantity: 200 });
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
