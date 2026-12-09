/**
 * Retries and worker recovery against real Oracle (the fixes after the second guide check):
 *
 *   - Idempotency (guide 9.7, D04): the same key sent twice AT ONCE gives one action; a key used
 *     for a top-up cannot be reused for a withdrawal; a temporary "not now" answer is not stored;
 *     an account or run that does not exist (or is someone else's) answers 404, never 500.
 *   - Outbox (guide 16.3, D07): an event whose worker died on its last allowed attempt becomes
 *     DEAD instead of being claimed forever, and staff can replay it with its original identity.
 *   - Scans (guide 15.1): a file whose scans were all interrupted ends FAILED instead of stalling
 *     the scan job.
 *
 * The outbox and scan cases run their worker code with a clock in 2001, so they only see the rows
 * this file puts there (every real row is due in 2026).
 * Run with: npm run test:integration (see oracleTestApp.js for the safety switch).
 */
import { randomUUID } from 'node:crypto';
import { apiClient, createOracleTestApp, demoPassword, describeOracle, newCustomer, openPaperAccount } from '../helpers/oracleTestApp.js';
import { signIn } from '../helpers/signIn.js';
import { createOutboxDispatcherJob } from '../../src/modules/ops/outboxDispatcher.job.js';
import { outboxRepository } from '../../src/modules/ops/outbox.repository.js';
import { filesRepository } from '../../src/modules/files/files.repository.js';
import { SCAN_MAX_ATTEMPTS } from '../../src/modules/files/files.rules.js';
import { createFixedClock } from '../../src/shared/clock.js';
import { createSilentLogger } from '../../src/shared/logger.js';

const BNSA = 1;
const IN_2001 = '2001-01-01T00:00:00.000Z';
const BEFORE_2001 = '2000-12-31T00:00:00.000Z';

describeOracle('Retries and worker recovery on Oracle', () => {
  let app;
  let db;
  let close;
  let config;
  let customer;
  let api;
  let account;

  const sqlCommit = (text, binds = {}) => db.withTransaction((c) => c.execute(text, binds));
  const sqlRow = async (text, binds = {}) => (await db.withConnection((c) => c.execute(text, binds))).rows[0];
  const staff = async (username) => apiClient(app, (await signIn(app, { username, password: demoPassword() })).body.accessToken);

  beforeAll(async () => {
    ({ app, db, close, config } = await createOracleTestApp());
    customer = await newCustomer(app);
    api = apiClient(app, customer.accessToken);
    account = await openPaperAccount(api);
  });

  afterAll(async () => {
    await close?.();
  });

  const order = (extra = {}) => ({
    accountId: account.accountId,
    paperRunId: account.activeRun.paperRunId,
    instrumentId: BNSA,
    side: 'BUY',
    orderType: 'LIMIT',
    quantity: 100,
    limitPrice: '5400.00',
    timeInForce: 'DAY',
    ...extra,
  });
  const transfer = (direction, amount = '1000.00') =>
    ({ path: `/api/v1/accounts/${account.accountId}/transfers`, body: { paperRunId: account.activeRun.paperRunId, direction, amount } });

  describe('idempotency (D04)', () => {
    test('the same key sent twice at the same moment places ONE order; the second copy replays the first', async () => {
      const key = randomUUID();
      const results = await Promise.all([api.post('/api/v1/orders', order(), key), api.post('/api/v1/orders', order(), key)]);
      expect(results.map((r) => r.status)).toEqual([201, 201]);
      expect(results.map((r) => r.headers['idempotency-replayed'] === 'true').sort()).toEqual([false, true]);
      expect(results[0].body.orderId).toBe(results[1].body.orderId);
      const count = await sqlRow('SELECT COUNT(*) AS n FROM bns_trade_order WHERE client_order_key = :key', { key });
      expect(count.N).toBe('1');
      await api.post(`/api/v1/orders/${results[0].body.orderId}/cancel`, {}).expect(200);
    });

    test('a key used for a top-up cannot be reused for a withdrawal, one after the other or at once', async () => {
      const key = randomUUID();
      const topUp = transfer('TOP_UP');
      const withdraw = transfer('WITHDRAW');
      await api.post(topUp.path, topUp.body, key).expect(201);
      const reused = await api.post(withdraw.path, withdraw.body, key).expect(409);
      expect(reused.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
      await api.get(`/api/v1/requests/${key}?operation=WITHDRAW`).expect(404);

      // At the same moment both pass the receipt check; the database's unique keys decide.
      const both = randomUUID();
      const results = await Promise.all([api.post(topUp.path, topUp.body, both), api.post(withdraw.path, withdraw.body, both)]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(results.find((r) => r.status === 409).body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

      const transfers = await sqlRow('SELECT COUNT(*) AS n FROM bns_paper_transfer WHERE idempotency_key IN (:key, :both)', { key, both });
      expect(transfers.N).toBe('2');
    });

    test('a temporary "not now" answer is not stored: the same cancel works once the order is known again', async () => {
      const placed = await api.post('/api/v1/orders', order()).expect(201);
      const orderId = placed.body.orderId;
      await sqlCommit(
        `UPDATE bns_trade_order SET last_confirmed_status = status, status = 'UNKNOWN', version = version + 1,
                uncertain_since = SYS_EXTRACT_UTC(SYSTIMESTAMP), uncertainty_reason_code = 'ACK_TIMEOUT'
          WHERE order_id = :orderId`,
        { orderId },
      );
      const key = randomUUID();
      const uncertain = await api.post(`/api/v1/orders/${orderId}/cancel`, {}, key).expect(409);
      expect(uncertain.body.error.code).toBe('ORDER_STATUS_UNCERTAIN');
      await api.get(`/api/v1/requests/${key}?operation=CANCEL_ORDER`).expect(404);

      await sqlCommit(
        `UPDATE bns_trade_order SET status = last_confirmed_status, version = version + 1, uncertain_since = NULL,
                last_confirmed_status = NULL, uncertainty_reason_code = NULL
          WHERE order_id = :orderId`,
        { orderId },
      );
      const canceled = await api.post(`/api/v1/orders/${orderId}/cancel`, {}, key).expect(200);
      expect(canceled.headers['idempotency-replayed']).toBeUndefined();
      expect(canceled.body.status).toBe('CANCELED');
    });

    test('an account or run that does not exist, or is someone else\'s, answers 404 (not 500) and stores nothing', async () => {
      // The receipt is written before the action checks the ids, so it must not carry them yet:
      // an id that does not exist would break its foreign keys (AUTH-03: no difference either).
      const stranger = await openPaperAccount(apiClient(app, (await newCustomer(app)).accessToken));
      const MISSING = 999999999;
      const run = account.activeRun.paperRunId;
      const topUp = (paperRunId) => ({ paperRunId, direction: 'TOP_UP', amount: '1000.00' });
      const cases = [
        ['PLACE_ORDER', '/api/v1/orders', order({ accountId: MISSING }), 'ACCOUNT_NOT_FOUND'],
        ['PLACE_ORDER', '/api/v1/orders', order({ accountId: stranger.accountId, paperRunId: stranger.activeRun.paperRunId }), 'ACCOUNT_NOT_FOUND'],
        ['PLACE_ORDER', '/api/v1/orders', order({ paperRunId: MISSING }), 'PAPER_RUN_NOT_FOUND'],
        ['PLACE_ORDER', '/api/v1/orders', order({ paperRunId: stranger.activeRun.paperRunId }), 'PAPER_RUN_NOT_FOUND'],
        ['TOP_UP', `/api/v1/accounts/${MISSING}/transfers`, topUp(run), 'ACCOUNT_NOT_FOUND'],
        ['TOP_UP', `/api/v1/accounts/${stranger.accountId}/transfers`, topUp(stranger.activeRun.paperRunId), 'ACCOUNT_NOT_FOUND'],
        ['TOP_UP', `/api/v1/accounts/${account.accountId}/transfers`, topUp(MISSING), 'PAPER_RUN_NOT_FOUND'],
        ['RESET_RUN', `/api/v1/accounts/${MISSING}/runs`, { currentPaperRunId: run }, 'ACCOUNT_NOT_FOUND'],
        ['RESET_RUN', `/api/v1/accounts/${account.accountId}/runs`, { currentPaperRunId: MISSING }, 'PAPER_RUN_NOT_FOUND'],
      ];
      for (const [operation, path, body, code] of cases) {
        const key = randomUUID();
        const answer = await api.post(path, body, key);
        expect({ path, status: answer.status, code: answer.body.error?.code }).toEqual({ path, status: 404, code });
        await api.get(`/api/v1/requests/${key}?operation=${operation}`).expect(404);
        const receipt = await sqlRow('SELECT COUNT(*) AS n FROM bns_api_idempotency WHERE user_id = :userId AND idempotency_key = :key', { userId: customer.userId, key });
        expect(receipt.N).toBe('0');
      }
    });
  });

  describe('outbox DEAD events (D07)', () => {
    test('an event whose worker died on its last attempt becomes DEAD; staff replay it with the same identity', async () => {
      const dedupeKey = `test.poison:${randomUUID()}`;
      await db.withTransaction((c) =>
        outboxRepository.addEvent(c, { aggregateType: 'test', aggregateKey: customer.userId, eventType: 'test.poison', dedupeKey, payload: {}, availableAt: BEFORE_2001 }),
      );
      const { OUTBOX_EVENT_ID: idText } = await sqlRow('SELECT outbox_event_id FROM bns_outbox_event WHERE dedupe_key = :dedupeKey', { dedupeKey });
      const eventId = Number(idText);
      const maxAttempts = config.worker.outboxMaxAttempts;
      // The last allowed claim: PROCESSING, the lease is over, no result was ever recorded.
      await sqlCommit(
        `UPDATE bns_outbox_event SET status = 'PROCESSING', claimed_by = 'worker-gone', claim_version = claim_version + 1,
                attempt_count = :maxAttempts, lease_expires_at = TO_TIMESTAMP('2000-12-31 00:00:30', 'YYYY-MM-DD HH24:MI:SS')
          WHERE outbox_event_id = :eventId`,
        { eventId, maxAttempts },
      );

      const handled = [];
      const dispatcher = () =>
        createOutboxDispatcherJob({
          db,
          repository: outboxRepository,
          clock: createFixedClock(IN_2001),
          logger: createSilentLogger(),
          handlers: { 'test.poison': async (event) => handled.push(event) },
          workerConfig: { ...config.worker, batchSize: 500 },
        });
      expect(await dispatcher().run()).toEqual({ claimed: 0, published: 0, dead: 1 });
      const dead = await sqlRow('SELECT status, claimed_by, last_error_code, claim_version FROM bns_outbox_event WHERE outbox_event_id = :eventId', { eventId });
      expect(dead).toMatchObject({ STATUS: 'DEAD', CLAIMED_BY: null, LAST_ERROR_CODE: 'LEASE_EXPIRED' });
      expect(handled).toEqual([]);

      const admin = await staff('sim.admin');
      const list = await admin.get('/api/v1/staff/ops/outbox/dead?pageSize=100').expect(200);
      expect(list.body.data.find((e) => e.outboxEventId === eventId)).toMatchObject({ eventType: 'test.poison', dedupeKey, attemptCount: maxAttempts, lastErrorCode: 'LEASE_EXPIRED' });

      const support = await staff('sim.support');
      await support.post(`/api/v1/staff/ops/outbox/${eventId}/replay`, { reason: 'Test: support may not replay' }).expect(403);
      await admin.post(`/api/v1/staff/ops/outbox/${eventId}/replay`, { reason: 'short' }).expect(400);

      const replayed = await admin.post(`/api/v1/staff/ops/outbox/${eventId}/replay`, { reason: 'Test: handler fixed, run it again' }).expect(200);
      expect(replayed.body).toMatchObject({ outboxEventId: eventId, dedupeKey, status: 'RETRY', attemptCount: 0 });
      const again = await admin.post(`/api/v1/staff/ops/outbox/${eventId}/replay`, { reason: 'Test: a second replay is refused' }).expect(409);
      expect(again.body.error.code).toBe('OUTBOX_EVENT_NOT_DEAD');
      await admin.post('/api/v1/staff/ops/outbox/999999999/replay', { reason: 'Test: no such event exists' }).expect(404);

      const audit = await sqlRow(
        `SELECT action, metadata_redacted FROM bns_audit_event WHERE resource_type = 'outbox_event' AND resource_key = :eventKey`,
        { eventKey: String(eventId) },
      );
      expect(audit.ACTION).toBe('OUTBOX_EVENT_REPLAYED');
      expect(JSON.parse(audit.METADATA_REDACTED)).toMatchObject({ reason: 'Test: handler fixed, run it again', previousAttempts: maxAttempts, lastErrorCode: 'LEASE_EXPIRED', dedupeKey });

      // The replayed event is handled again, with the same id and dedupe key (move it into 2000 for the 2001 worker).
      await sqlCommit(`UPDATE bns_outbox_event SET available_at = TO_TIMESTAMP('2000-12-31', 'YYYY-MM-DD') WHERE outbox_event_id = :eventId`, { eventId });
      expect(await dispatcher().run()).toEqual({ claimed: 1, published: 1, dead: 0 });
      expect(handled.map((e) => [e.outboxEventId, e.dedupeKey])).toEqual([[eventId, dedupeKey]]);
      const done = await sqlRow('SELECT status, claim_version FROM bns_outbox_event WHERE outbox_event_id = :eventId', { eventId });
      expect(done.STATUS).toBe('PUBLISHED');
      expect(Number(done.CLAIM_VERSION)).toBe(Number(dead.CLAIM_VERSION) + 2); // the replay and the new claim
    });
  });

  describe('upload scans (guide 15.1)', () => {
    test('a file whose scans were all interrupted ends FAILED, without another attempt or a scanner call', async () => {
      let scans = 0;
      const scanner = { version: async () => 'FAKE-SCANNER', scan: async () => ((scans += 1), { clean: true }) };
      const past = await createOracleTestApp({ clock: createFixedClock(IN_2001), envOverrides: { CLAMAV_HOST: '127.0.0.1' }, scanner });
      try {
        const fileId = await past.db.withTransaction(async (c) => {
          const id = await filesRepository.insertFile(c, {
            purpose: 'POST_ATTACHMENT',
            userId: customer.userId,
            storageKey: `test/interrupted-${randomUUID()}.png`,
            declaredType: 'image/png',
            detectedType: 'image/png',
            sizeBytes: 10,
            sha256: 'a'.repeat(64),
            createdAt: BEFORE_2001,
          });
          // Every allowed attempt was claimed and none reported back (the worker kept stopping mid-scan).
          await c.execute('UPDATE bns_stored_file SET scan_attempts = :attempts WHERE stored_file_id = :id', { attempts: SCAN_MAX_ATTEMPTS, id });
          return id;
        });

        expect(await past.services.files.scanNext()).toEqual({ fileId, status: 'FAILED', attemptNo: SCAN_MAX_ATTEMPTS, recorded: true });
        expect(scans).toBe(0);
        const file = await past.db.withConnection((c) => filesRepository.findFile(c, fileId));
        expect(file).toMatchObject({ status: 'FAILED', scanAttempts: SCAN_MAX_ATTEMPTS, scanResult: 'SCAN_INTERRUPTED', nextScanAt: null });
        expect(await past.services.files.scanNext()).toBeNull(); // nothing left that blocks the queue
      } finally {
        await past.close();
      }
    });
  });
});
