/**
 * JOB-01 with a real process: a worker is killed (SIGKILL, no clean-up) right after it claimed an
 * outbox event, and right after the handler committed its effect but before "done" was written.
 * Another worker takes the event over once the lease ends, and the effect happens exactly once.
 *
 * The event is a real account.opened event; its effect is the ACCOUNT_APPROVED notification, which
 * is keyed on the event's dedupe key. The event is made the oldest due one, and every dispatcher
 * here claims one event at a time, so no other test's events are touched.
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, test } from '@jest/globals';
import { outboxRepository } from '../../src/modules/ops/outbox.repository.js';
import { createOutboxDispatcherJob } from '../../src/modules/ops/outboxDispatcher.job.js';
import { createFixedClock } from '../../src/shared/clock.js';
import { addSeconds } from '../../src/shared/time.js';
import { createNotificationHandlers } from '../../src/workerJobs.js';
import { apiClient, createOracleTestApp, describeOracle, newCustomer, openPaperAccount } from '../helpers/oracleTestApp.js';

const CHILD = fileURLToPath(new URL('../helpers/outboxWorkerChild.js', import.meta.url));
const LEASE_SECONDS = 5;

describeOracle('JOB-01: a real worker process is killed half way', () => {
  let app;
  let db;
  let close;
  let config;
  let logger;
  const sql = async (text, binds = {}) => (await db.withConnection((c) => c.execute(text, binds))).rows;

  beforeAll(async () => {
    ({ app, db, close, config, logger } = await createOracleTestApp());
  });
  afterAll(async () => {
    await close?.();
  });

  /** A new account whose account.opened event is the oldest due event in the outbox. */
  async function oldestEvent() {
    const user = await newCustomer(app);
    const opened = await openPaperAccount(apiClient(app, user.accessToken));
    const [row] = await sql(
      `SELECT outbox_event_id, dedupe_key FROM bns_outbox_event WHERE event_type = 'account.opened' AND JSON_VALUE(payload, '$.accountId') = :id`,
      { id: String(opened.accountId) },
    );
    const eventId = Number(row.OUTBOX_EVENT_ID);
    await db.withTransaction((c) =>
      c.execute(`UPDATE bns_outbox_event SET available_at = TIMESTAMP '2000-01-01 00:00:00' WHERE outbox_event_id = :eventId`, { eventId }),
    );
    return { eventId, dedupeKey: row.DEDUPE_KEY, userId: user.userId };
  }

  /** Starts the worker process and kills it (SIGKILL) as soon as it prints `stopWord`. */
  function runAndKill(mode, stopWord) {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [CHILD, mode], {
        env: { ...process.env, OUTBOX_LEASE_SECONDS: String(LEASE_SECONDS), WORKER_ID: `killed-${mode}` },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let out = '';
      let err = '';
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error(`worker never reached ${stopWord}: ${out} ${err.slice(0, 500)}`));
      }, 60_000);
      child.stdout.on('data', (chunk) => {
        out += chunk;
        const match = out.match(new RegExp(`${stopWord} (\\d+)`));
        if (match) {
          child.kill('SIGKILL');
          clearTimeout(timer);
          child.once('exit', (code, signal) => resolve({ eventId: Number(match[1]), signal }));
        }
      });
      child.stderr.on('data', (chunk) => {
        err += chunk;
      });
    });
  }

  const eventRow = async (eventId) =>
    (await sql('SELECT status, claim_version, claimed_by FROM bns_outbox_event WHERE outbox_event_id = :eventId', { eventId }))[0];
  const notifications = async ({ userId, dedupeKey }) =>
    Number((await sql('SELECT COUNT(*) AS n FROM bns_notification WHERE user_id = :userId AND dedupe_key = :dedupeKey', { userId, dedupeKey }))[0].N);

  /** A second worker, in this process, once the killed worker's lease has run out. */
  const takeOver = () =>
    createOutboxDispatcherJob({
      db,
      repository: outboxRepository,
      clock: createFixedClock(addSeconds(new Date(), LEASE_SECONDS + 30).toISOString()),
      logger,
      handlers: createNotificationHandlers({ db, clock: createFixedClock(new Date().toISOString()) }),
      workerConfig: { ...config.worker, batchSize: 1, workerId: 'take-over' },
    }).run();

  test('killed after the claim: the event waits for its lease, then runs once elsewhere', async () => {
    const event = await oldestEvent();
    const killed = await runAndKill('after-claim', 'CLAIMED');
    expect(killed).toMatchObject({ eventId: event.eventId, signal: 'SIGKILL' });
    expect(await eventRow(event.eventId)).toMatchObject({ STATUS: 'PROCESSING', CLAIMED_BY: 'killed-after-claim' });
    expect(await notifications(event)).toBe(0);

    expect(await takeOver()).toMatchObject({ claimed: 1, published: 1 });
    const done = await eventRow(event.eventId);
    expect(done.STATUS).toBe('PUBLISHED');
    expect(Number(done.CLAIM_VERSION)).toBe(2);
    expect(await notifications(event)).toBe(1);
  });

  test('killed after the effect committed but before "done": the take-over does not repeat the effect', async () => {
    const event = await oldestEvent();
    const killed = await runAndKill('after-commit', 'COMMITTED');
    expect(killed).toMatchObject({ eventId: event.eventId, signal: 'SIGKILL' });
    expect(await eventRow(event.eventId)).toMatchObject({ STATUS: 'PROCESSING', CLAIMED_BY: 'killed-after-commit' });
    expect(await notifications(event)).toBe(1);

    expect(await takeOver()).toMatchObject({ claimed: 1, published: 1 });
    expect((await eventRow(event.eventId)).STATUS).toBe('PUBLISHED');
    expect(await notifications(event)).toBe(1);
  });
});
