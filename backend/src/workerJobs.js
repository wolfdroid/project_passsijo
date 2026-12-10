/**
 * Builds the background worker's jobs and connects them to their repositories ("wiring"),
 * like services.js does for the API.
 *
 * The order of the list is the order of one tick:
 *   1. reconcile UNKNOWN orders   5. activate QUEUED orders (their session is open)
 *   2. expire ended DAY orders    6. acknowledge PENDING_ACK orders
 *   3. settle due trades          7. match WORKING orders against the quotes
 *   4. write new quotes           8. dispatch outbox events (notifications, confirmation requests)
 *                                 9. make due documents (PDF confirmations and statements)
 *                                10. send due e-mails (only when EMAIL_ENABLED=true)
 *                                11. scan uploads with ClamAV (only when CLAMAV_HOST is set)
 *                                12. delete abandoned uploads (every 10 minutes)
 *                                13. delete orphaned files (only every ORPHAN_SWEEP_EVERY_MINUTES)
 *                                14. publish scheduled research versions
 *                                15. data check (only every DATA_CHECK_EVERY_MINUTES)
 * Settling before matching means shares and cash that settle this morning can already be used
 * by orders in the same tick.
 */
import { accountsRepository } from './modules/accounts/accounts.repository.js';
import { consentRepository } from './modules/consent/consent.repository.js';
import { createDocumentJob } from './modules/documents/documents.job.js';
import { documentsRepository } from './modules/documents/documents.repository.js';
import { createDocumentsService } from './modules/documents/documents.service.js';
import { createConsentService } from './modules/consent/consent.service.js';
import { createEmailDeliveryJob } from './modules/notification/email.job.js';
import { createPushDeliveryJob, createPushDeliveryService } from './modules/notification/push.service.js';
import { createLogPushSender } from './shared/pushSender.js';
import { createEmailDeliveryService } from './modules/notification/email.service.js';
import { notificationRepository } from './modules/notification/notification.repository.js';
import { createNotificationService, NOTIFYING_EVENT_TYPES } from './modules/notification/notification.service.js';
import { communityRepository } from './modules/community/community.repository.js';
import { ledgerRepository } from './modules/ledger/ledger.repository.js';
import { marketDataRepository } from './modules/market/marketData.repository.js';
import { positionsRepository } from './modules/portfolio/positions.repository.js';
import { executionRepository } from './modules/trading/execution.repository.js';
import { marketRepository } from './modules/market/market.repository.js';
import { outboxRepository } from './modules/ops/outbox.repository.js';
import { createOutboxDispatcherJob } from './modules/ops/outboxDispatcher.job.js';
import { createDataCheckJob } from './modules/ops/dataCheck.job.js';
import { serviceControlsRepository } from './modules/ops/serviceControls.repository.js';
import { createServiceControlsService } from './modules/ops/serviceControls.service.js';
import { createMarketFeedJob } from './modules/simulator/marketFeed.job.js';
import { createMatchingJob } from './modules/simulator/matching.job.js';
import { createOrderLifecycleJobs } from './modules/simulator/orderLifecycle.job.js';
import { createSettlementJob } from './modules/simulator/settlement.job.js';
import { tradingRepository } from './modules/trading/trading.repository.js';
import { createFileScanJob, createOrphanFileJob, createUploadCleanupJob } from './modules/files/files.job.js';
import { filesRepository } from './modules/files/files.repository.js';
import { createFilesService } from './modules/files/files.service.js';
import { createOrphanFileService } from './modules/files/orphanFiles.service.js';
import { auditRepository } from './modules/ops/audit.repository.js';
import { createResearchPublishJob } from './modules/research/research.job.js';
import { researchRepository } from './modules/research/research.repository.js';
import { createResearchService } from './modules/research/research.service.js';
import { createFileStorage } from './shared/fileStorage.js';
import { createClamdScanner } from './shared/virusScanner.js';
import { createMailer } from './shared/mailer.js';

/** Order events after which an order may need a trade confirmation (it ended with fills). */
const CONFIRMATION_EVENT_TYPES = Object.freeze(['order.filled', 'order.canceled', 'order.expired', 'order.reconciled']);

/**
 * @param {object} deps
 * @param {object} deps.config
 * @param {object} deps.db
 * @param {object} deps.clock
 * @param {object} deps.logger
 * @param {number} [deps.onlyAccountId] tests only: limit order and settlement jobs to one account
 * @param {object} [deps.repositories] tests only: replace a repository, for example an outbox that
 *        fails on purpose to prove a fill rolls back completely (TRADE-14)
 * @param {object} [deps.storage] tests only: the file storage for documents (default: FILE_STORAGE_DIR)
 * @param {object} [deps.mailer]  tests only: the e-mail sender (default: SMTP from the config)
 * @param {object} [deps.scanner] tests only: the virus scanner (default: ClamAV when CLAMAV_HOST is set)
 * @param {object} [deps.pushSender] tests only: the push sender (default: the log sender when PUSH_ENABLED)
 * @returns {{ name: string, run: () => Promise<object> }[]} the jobs, in tick order
 */
export function createWorkerJobs({
  config,
  db,
  clock,
  logger,
  onlyAccountId = null,
  repositories = {},
  storage = createFileStorage({ root: config.storage.root }),
  mailer = config.email.enabled ? createMailer(config.email) : null,
  scanner = config.scanner ? createClamdScanner(config.scanner) : null,
  pushSender = config.push.enabled ? createLogPushSender(logger) : null,
}) {
  const shared = {
    db,
    clock,
    logger,
    executionRepository: repositories.execution ?? executionRepository,
    marketDataRepository: repositories.marketData ?? marketDataRepository,
    positionsRepository: repositories.positions ?? positionsRepository,
    accountsRepository: repositories.accounts ?? accountsRepository,
    ledgerRepository: repositories.ledger ?? ledgerRepository,
    tradingRepository: repositories.trading ?? tradingRepository,
    marketRepository: repositories.market ?? marketRepository,
    outboxRepository: repositories.outbox ?? outboxRepository,
    marketConfig: config.market,
    batchSize: config.worker.batchSize,
    onlyAccountId,
  };
  const serviceControls = createServiceControlsService({ db, repository: serviceControlsRepository, clock, environment: config.bionsEnv });
  const lifecycle = createOrderLifecycleJobs(shared);
  const documents = createDocumentsService({
    db,
    repository: repositories.documents ?? documentsRepository,
    outboxRepository: repositories.outbox ?? outboxRepository,
    storage,
    clock,
    logger,
  });
  const emailEnabled = config.email.enabled;
  const pushEnabled = config.push.enabled;
  const handlers = createOutboxHandlers({ db, clock, repositories, documents, emailEnabled, pushEnabled });
  const consent = createConsentService({ db, repository: repositories.consent ?? consentRepository, clock });
  const email = emailEnabled
    ? createEmailDeliveryService({ db, repository: repositories.notification ?? notificationRepository, consent, mailer, clock, logger, auditRepository: repositories.audit ?? auditRepository })
    : null;
  const push = pushEnabled
    ? createPushDeliveryService({ db, repository: repositories.notification ?? notificationRepository, consent, sender: pushSender, clock, logger })
    : null;

  const files = createFilesService({
    db,
    repository: repositories.files ?? filesRepository,
    communityRepository: repositories.community ?? communityRepository,
    storage,
    scanner,
    serviceControls,
    config,
    clock,
    logger,
  });
  const orphanFiles = createOrphanFileService({
    db,
    storage,
    repository: repositories.files ?? filesRepository,
    auditRepository: repositories.audit ?? auditRepository,
    clock,
    logger,
    graceHours: config.storage.orphanGraceHours,
  });
  const research = createResearchService({
    db,
    repository: repositories.research ?? researchRepository,
    filesService: files,
    auditRepository: repositories.audit ?? auditRepository,
    clock,
    logger,
  });

  return [
    { name: 'reconcile_unknown', run: lifecycle.reconcileUnknown },
    { name: 'expire_orders', run: lifecycle.expire },
    createSettlementJob(shared),
    createMarketFeedJob({ ...shared, serviceControls }),
    { name: 'activate_queued', run: lifecycle.activateQueued },
    { name: 'acknowledge', run: lifecycle.acknowledge },
    createMatchingJob(shared),
    createOutboxDispatcherJob({ db, repository: outboxRepository, clock, logger, workerConfig: config.worker, handlers }),
    createDocumentJob({ service: documents }),
    ...(email ? [createEmailDeliveryJob({ service: email })] : []),
    ...(push ? [createPushDeliveryJob({ service: push })] : []),
    ...(scanner ? [createFileScanJob({ service: files })] : []),
    createUploadCleanupJob({ service: files, clock }),
    createOrphanFileJob({ service: orphanFiles, clock, everyMinutes: config.storage.orphanSweepEveryMinutes }),
    createResearchPublishJob({ service: research }),
    createDataCheckJob({ db, clock, logger, everyMinutes: config.worker.dataCheckEveryMinutes }),
  ];
}

/**
 * The outbox handlers: every event type that tells a customer something becomes an in-app
 * notification (see notification.service.js). Exported so tests can deliver events the same way.
 * @returns {Record<string, (event) => Promise<object>>} event type -> handler
 */
export function createNotificationHandlers({ db, clock, repositories = {}, emailEnabled = false, pushEnabled = false }) {
  const consent = createConsentService({ db, repository: repositories.consent ?? consentRepository, clock });
  const notifications = createNotificationService({ db, repository: repositories.notification ?? notificationRepository, consent, clock, emailEnabled, pushEnabled });
  return Object.fromEntries(NOTIFYING_EVENT_TYPES.map((eventType) => [eventType, (event) => notifications.notifyFromEvent(event)]));
}

/**
 * All outbox handlers: the notification handlers, plus a trade-confirmation request for order
 * events. Both sides are safe to repeat (unique keys), so a repeated delivery changes nothing.
 * @param {{ documents: ReturnType<typeof createDocumentsService> }} deps
 */
export function createOutboxHandlers({ db, clock, repositories = {}, documents, emailEnabled = false, pushEnabled = false }) {
  const handlers = { ...createNotificationHandlers({ db, clock, repositories, emailEnabled, pushEnabled }) };
  for (const eventType of CONFIRMATION_EVENT_TYPES) {
    const notify = handlers[eventType];
    handlers[eventType] = async (event) => {
      const notification = notify ? await notify(event) : null;
      const confirmation = await documents.requestConfirmation(event.payload.orderId);
      return { notification, confirmation };
    };
  }
  return handlers;
}

/** Runs every job once, in order. Used by the worker loop and by tests. Returns each job's result. */
export async function runJobsOnce(jobs, logger) {
  const results = {};
  for (const job of jobs) {
    try {
      results[job.name] = await job.run();
    } catch (error) {
      // One failing job must not stop the others; it is tried again on the next tick.
      results[job.name] = { error: error.code ?? error.message };
      logger.error({ event: 'job_failed', job: job.name, code: error.code ?? error.errorNum, message: error.message });
    }
  }
  return results;
}
