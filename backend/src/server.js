/**
 * Starts the API process.
 *
 * Startup order:
 *  1. Read and check the settings. Stop with a clear message if they are wrong. Switch the
 *     process to UTC (TZ=UTC, developer guide 5.1).
 *  2. Create the Oracle pool and run a test query (a pool alone does not prove the password works).
 *  3. Check the schema version (see db/schemaCheck.js). Stop if the database is too old.
 *  4. Build the services and the Express app.
 *  5. Start listening, then report "ready".
 *
 * Shutdown (SIGTERM from the platform, or Ctrl+C):
 *  report "not ready", stop taking new connections, let running requests finish (up to 10 s),
 *  close the database pool, exit. A second signal does not start a second shutdown.
 */
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createDatabase } from './db/oracle.js';
import { checkSchema } from './db/schemaCheck.js';
import { createReadiness } from './modules/health/health.routes.js';
import { createServices } from './services.js';
import { systemClock } from './shared/clock.js';
import { createLogger } from './shared/logger.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

async function main() {
  let config;
  try {
    config = loadConfig(process.env);
  } catch (error) {
    // The logger is not ready yet, and this message is safe (it never contains values).
    console.error(error.message);
    process.exit(1);
  }
  // The code never depends on the machine's time zone (every timestamp is written and read as UTC
  // text), but running in UTC keeps logs and any future date code the same on every machine.
  process.env.TZ = config.timeZone;

  const logger = createLogger({ level: config.logLevel, bindings: { service: 'bions-api', env: config.bionsEnv } });
  // Sign-in codes (new devices, every staff sign-in) are e-mailed, so the API cannot run without
  // e-mail. There is no switch to skip the codes, also not in DEV or TEST (slice E1).
  if (!config.email.enabled) {
    logger.error({ event: 'email_required', fix: 'Set EMAIL_ENABLED=true and start Mailpit (backend README section 6g).' });
    process.exit(1);
  }

  let db;
  try {
    db = await createDatabase(config.db, logger);
    const schema = await db.withConnection(checkSchema);
    if (!schema.ok) {
      logger.error({ event: 'schema_mismatch', expectedVersion: schema.version, missing: schema.missing.slice(0, 50), different: schema.different.slice(0, 50), fix: 'Rebuild with database_template/db/00-run-all.sql' });
      await db.close(0);
      process.exit(1);
    }
  } catch (error) {
    logger.error({ event: 'database_unavailable', code: error.code ?? error.errorNum, message: error.message });
    process.exit(1);
  }

  const readiness = createReadiness();
  const services = createServices({ config, db, clock: systemClock, logger });
  const app = createApp({ config, logger, db, readiness, services });

  const server = app.listen(config.http.port, config.http.host, () => {
    readiness.setReady(true);
    logger.info({ event: 'server_started', host: config.http.host, port: config.http.port });
  });
  // The port is taken, or the address does not exist: say so and stop, instead of running on
  // without a server.
  server.on('error', (error) => {
    logger.error({ event: 'server_listen_failed', host: config.http.host, port: config.http.port, code: error.code, message: error.message });
    shutdown('listenError', 1);
  });

  let shuttingDown = false;
  async function shutdown(signal, exitCode = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    readiness.setReady(false);
    logger.info({ event: 'shutdown_started', signal });

    // Hard deadline: never hang forever on a stuck request or database call.
    const forceExit = setTimeout(() => {
      logger.error({ event: 'shutdown_timeout' });
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS + 2000);
    forceExit.unref();

    server.close(async () => {
      try {
        await db.close(SHUTDOWN_TIMEOUT_MS / 1000);
      } catch (error) {
        logger.error({ event: 'db_close_failed', code: error.code });
      }
      logger.info({ event: 'shutdown_finished' });
      process.exit(exitCode);
    });
    // Close idle keep-alive connections so server.close() can finish.
    server.closeIdleConnections();
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  // A bug that escapes every handler leaves the process in an unknown state: log it and stop.
  // The platform restarts the process cleanly.
  process.on('unhandledRejection', (reason) => {
    logger.error({ event: 'unhandled_rejection', message: reason?.message, stack: reason?.stack });
    shutdown('unhandledRejection', 1);
  });
  process.on('uncaughtException', (error) => {
    logger.error({ event: 'uncaught_exception', message: error.message, stack: error.stack });
    shutdown('uncaughtException', 1);
  });
}

main();
