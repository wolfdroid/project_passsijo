/**
 * A real worker process for JOB-01 (test/integration/workerKill.test.js). It runs the outbox
 * dispatcher against the test schema with the real notification handlers, but stops dead at one
 * point so the test can kill it there with SIGKILL:
 *
 *   node test/helpers/outboxWorkerChild.js after-claim    the event is claimed, its handler has not run
 *   node test/helpers/outboxWorkerChild.js after-commit   the handler committed its effect, "done" is not written
 *
 * It prints READY when connected and CLAIMED <id> / COMMITTED <id> when it reaches the stop point,
 * then waits forever. Settings come from the environment the test passes (from .env.test).
 */
import { loadConfig } from '../../src/config.js';
import { createDatabase } from '../../src/db/oracle.js';
import { outboxRepository } from '../../src/modules/ops/outbox.repository.js';
import { createOutboxDispatcherJob } from '../../src/modules/ops/outboxDispatcher.job.js';
import { systemClock } from '../../src/shared/clock.js';
import { createSilentLogger } from '../../src/shared/logger.js';
import { createNotificationHandlers } from '../../src/workerJobs.js';

const mode = process.argv[2];
const config = loadConfig(process.env);
const logger = createSilentLogger();
const db = await createDatabase(config.db, logger);
const real = createNotificationHandlers({ db, clock: systemClock });
const forever = () => new Promise(() => {});

const handlers = {
  'account.opened': async (event) => {
    if (mode === 'after-claim') {
      process.stdout.write(`CLAIMED ${event.outboxEventId}\n`);
      await forever();
    }
    await real['account.opened'](event);
    process.stdout.write(`COMMITTED ${event.outboxEventId}\n`);
    await forever();
  },
};

const dispatcher = createOutboxDispatcherJob({ db, repository: outboxRepository, clock: systemClock, logger, handlers, workerConfig: { ...config.worker, batchSize: 1 } });
process.stdout.write('READY\n');
await dispatcher.run();
