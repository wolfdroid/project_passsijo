/**
 * Starts the background worker process (`npm run worker:dev`).
 *
 * The worker runs next to the API, from the same code and the same database. Every WORKER_TICK_MS
 * it runs all jobs once (see workerJobs.js). Timers only wake it up; what must happen is always
 * read from the database, so nothing is lost when the process stops: after a restart it simply
 * catches up (expired orders, overdue settlements, events whose lease ran out).
 *
 * Rules:
 * - Ticks never overlap: the next tick is scheduled only after the current one finished.
 * - Startup checks match the API: settings, database ping, schema version.
 * - Shutdown (SIGTERM / Ctrl+C): stop starting new ticks, let the current tick finish, close the pool.
 * - A heartbeat log line every minute shows the worker is alive and what it did.
 * - Health endpoints on WORKER_HEALTH_PORT (see modules/ops/workerHealth.js) let a container
 *   platform or an operator check that ticks are still happening, and show the last scheduled
 *   data check (modules/ops/dataCheck.job.js).
 * - Running two workers is safe (locks, unique keys and claim versions prevent double work),
 *   but one is enough.
 */
import { loadConfig } from './config.js';
import { createDatabase } from './db/oracle.js';
import { checkSchema } from './db/schemaCheck.js';
import { systemClock } from './shared/clock.js';
import { createLogger } from './shared/logger.js';
import { createWorkerHealth, startWorkerHealthServer } from './modules/ops/workerHealth.js';
import { createWorkerJobs, runJobsOnce } from './workerJobs.js';

const HEARTBEAT_EVERY_MS = 60_000;

/** Adds the numbers of one tick's results into running totals, e.g. { fills: 3, settled: 1 }. */
function addTotals(totals, results) {
  for (const result of Object.values(results)) {
    for (const [key, value] of Object.entries(result ?? {})) {
      if (typeof value === 'number') totals[key] = (totals[key] ?? 0) + value;
    }
  }
}

async function main() {
  let config;
  try {
    config = loadConfig(process.env);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
  process.env.TZ = config.timeZone; // run in UTC, like the API (developer guide 5.1)
  const logger = createLogger({ level: config.logLevel, bindings: { service: 'bions-worker', env: config.bionsEnv, workerId: config.worker.workerId } });

  let db;
  try {
    db = await createDatabase(config.db, logger);
    const schema = await db.withConnection(checkSchema);
    if (!schema.ok) {
      logger.error({ event: 'schema_mismatch', expectedVersion: schema.version, missing: schema.missing.slice(0, 50), different: schema.different.slice(0, 50) });
      await db.close(0);
      process.exit(1);
    }
  } catch (error) {
    logger.error({ event: 'database_unavailable', code: error.code ?? error.errorNum, message: error.message });
    process.exit(1);
  }

  const jobs = createWorkerJobs({ config, db, clock: systemClock, logger });
  const dataCheckJob = jobs.find((job) => job.name === 'data_check');
  const health = createWorkerHealth({ tickMs: config.worker.tickMs, details: () => ({ dataCheck: dataCheckJob?.status() ?? null }) });
  let healthServer = null;
  if (config.worker.healthPort > 0) {
    try {
      healthServer = await startWorkerHealthServer({ health, db, port: config.worker.healthPort, host: config.http.host, logger });
    } catch (error) {
      // The worker still does its work; only the health endpoints are missing.
      logger.error({ event: 'worker_health_failed', port: config.worker.healthPort, code: error.code, message: error.message });
    }
  }
  let stopping = false;
  let timer = null;
  let currentTick = Promise.resolve();
  let totals = {};
  let lastHeartbeat = Date.now();

  async function tick() {
    health.tickStarted();
    const results = await runJobsOnce(jobs, logger);
    health.tickFinished(results);
    addTotals(totals, results);
    if (Date.now() - lastHeartbeat >= HEARTBEAT_EVERY_MS) {
      logger.info({ event: 'worker_heartbeat', lastMinute: totals });
      totals = {};
      lastHeartbeat = Date.now();
    }
  }

  function scheduleNext() {
    if (stopping) return;
    timer = setTimeout(() => {
      currentTick = tick().finally(scheduleNext);
    }, config.worker.tickMs);
  }

  async function shutdown(signal, exitCode = 0) {
    if (stopping) return;
    stopping = true;
    clearTimeout(timer);
    logger.info({ event: 'worker_stopping', signal });
    const forceExit = setTimeout(() => process.exit(1), 30_000);
    forceExit.unref();
    try {
      await currentTick; // let the running tick finish its transactions
      healthServer?.close();
      await db.close(10);
    } finally {
      logger.info({ event: 'worker_stopped' });
      process.exit(exitCode);
    }
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    logger.error({ event: 'unhandled_rejection', message: reason?.message, stack: reason?.stack });
    shutdown('unhandledRejection', 1);
  });
  process.on('uncaughtException', (error) => {
    logger.error({ event: 'uncaught_exception', message: error.message, stack: error.stack });
    shutdown('uncaughtException', 1);
  });

  logger.info({ event: 'worker_started', tickMs: config.worker.tickMs, jobs: jobs.map((job) => job.name) });
  currentTick = tick().finally(scheduleNext); // first tick at once: catch up after downtime
}

main();
