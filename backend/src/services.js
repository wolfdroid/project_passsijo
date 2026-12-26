/**
 * Builds every service and connects it to its dependencies ("wiring").
 *
 * This is the only place that decides which repository each service uses. Tests call the same
 * function with in-memory fake repositories instead of the Oracle ones, so they exercise the real
 * business rules without a database.
 */
import { authRepository } from './modules/identity/auth.repository.js';
import { createAuthService } from './modules/identity/auth.service.js';
import { deviceRepository } from './modules/identity/device.repository.js';
import { createDevicesService } from './modules/identity/devices.service.js';
import { createDeepLinksService } from './modules/deeplinks/deepLinks.service.js';
import { createPasswordService } from './modules/identity/passwords.js';
import { createTokenService } from './modules/identity/tokens.js';
import { preferencesRepository } from './modules/identity/preferences.repository.js';
import { createPreferencesService } from './modules/identity/preferences.service.js';
import { consentRepository } from './modules/consent/consent.repository.js';
import { createConsentService } from './modules/consent/consent.service.js';
import { notificationRepository } from './modules/notification/notification.repository.js';
import { createNotificationService } from './modules/notification/notification.service.js';
import { documentsRepository } from './modules/documents/documents.repository.js';
import { createDocumentsService } from './modules/documents/documents.service.js';
import { communityRepository } from './modules/community/community.repository.js';
import { createCommunityService } from './modules/community/community.service.js';
import { moderationRepository } from './modules/moderation/moderation.repository.js';
import { createModerationService } from './modules/moderation/moderation.service.js';
import { supportRepository } from './modules/support/support.repository.js';
import { createSupportService } from './modules/support/support.service.js';
import { accountsRepository } from './modules/accounts/accounts.repository.js';
import { createAccountsService } from './modules/accounts/accounts.service.js';
import { onboardingRepository } from './modules/onboarding/onboarding.repository.js';
import { createOnboardingService } from './modules/onboarding/onboarding.service.js';
import { ledgerRepository } from './modules/ledger/ledger.repository.js';
import { marketRepository } from './modules/market/market.repository.js';
import { createMarketService } from './modules/market/market.service.js';
import { watchlistsRepository } from './modules/market/watchlists.repository.js';
import { createWatchlistsService } from './modules/market/watchlists.service.js';
import { auditRepository } from './modules/ops/audit.repository.js';
import { outboxRepository } from './modules/ops/outbox.repository.js';
import { staffUsersRepository } from './modules/identity/staffUsers.repository.js';
import { createStaffUsersService } from './modules/identity/staffUsers.service.js';
import { createUsernameRevealsService } from './modules/identity/usernameReveals.service.js';
import { incidentsRepository } from './modules/ops/incidents.repository.js';
import { createIncidentsService } from './modules/ops/incidents.service.js';
import { createAuditLogService } from './modules/ops/auditLog.service.js';
import { serviceControlsRepository } from './modules/ops/serviceControls.repository.js';
import { createServiceControlsService } from './modules/ops/serviceControls.service.js';
import { positionsRepository } from './modules/portfolio/positions.repository.js';
import { createPerformanceService } from './modules/portfolio/performance.service.js';
import { createPositionsService } from './modules/portfolio/positions.service.js';
import { idempotencyRepository } from './modules/requests/idempotency.repository.js';
import { createIdempotencyService } from './modules/requests/idempotency.service.js';
import { opsStatusRepository } from './modules/ops/opsStatus.repository.js';
import { createOpsStatusService } from './modules/ops/opsStatus.service.js';
import { createOutboxOpsService } from './modules/ops/outboxOps.service.js';
import { tradingRepository } from './modules/trading/trading.repository.js';
import { createTradingService } from './modules/trading/trading.service.js';
import { transfersRepository } from './modules/transfers/transfers.repository.js';
import { createTransfersService } from './modules/transfers/transfers.service.js';
import { filesRepository } from './modules/files/files.repository.js';
import { createFilesService } from './modules/files/files.service.js';
import { researchRepository } from './modules/research/research.repository.js';
import { createResearchService } from './modules/research/research.service.js';
import { createEducationEvaluation } from './modules/education/education.evaluation.js';
import { loadLessons } from './modules/education/education.lessons.js';
import { educationRepository } from './modules/education/education.repository.js';
import { createEducationService } from './modules/education/education.service.js';
import { createFileStorage } from './shared/fileStorage.js';
import { createClamdScanner } from './shared/virusScanner.js';
import { createMailer } from './shared/mailer.js';

/** The Oracle repositories used in real runs. */
export const oracleRepositories = Object.freeze({
  auth: authRepository,
  device: deviceRepository,
  preferences: preferencesRepository,
  consent: consentRepository,
  notification: notificationRepository,
  documents: documentsRepository,
  support: supportRepository,
  community: communityRepository,
  moderation: moderationRepository,
  accounts: accountsRepository,
  onboarding: onboardingRepository,
  ledger: ledgerRepository,
  market: marketRepository,
  watchlists: watchlistsRepository,
  audit: auditRepository,
  outbox: outboxRepository,
  serviceControls: serviceControlsRepository,
  incidents: incidentsRepository,
  staffUsers: staffUsersRepository,
  opsStatus: opsStatusRepository,
  positions: positionsRepository,
  idempotency: idempotencyRepository,
  trading: tradingRepository,
  transfers: transfersRepository,
  files: filesRepository,
  research: researchRepository,
  education: educationRepository,
});

/**
 * @param {object} deps
 * @param {object} deps.config
 * @param {object} deps.db            database helpers (or a fake in tests)
 * @param {object} deps.clock
 * @param {object} deps.logger
 * @param {object} [deps.repositories] defaults to the Oracle repositories
 * @param {object} [deps.storage]      where generated documents and uploads are kept (default: FILE_STORAGE_DIR)
 * @param {object} [deps.scanner]      virus scanner (default: ClamAV when CLAMAV_HOST is set, else none)
 * @param {object} [deps.mailer]       e-mail sender for sign-in codes (default: SMTP from the config; tests pass a fake)
 * @param {Function} [deps.fetchImpl]  HTTP client for the Gemini API (default: fetch; tests pass a fake)
 */
export function createServices({
  config,
  db,
  clock,
  logger,
  repositories = oracleRepositories,
  storage = createFileStorage({ root: config.storage.root }),
  scanner = config.scanner ? createClamdScanner(config.scanner) : null,
  mailer = config.email.enabled ? createMailer(config.email) : null,
  fetchImpl = fetch,
}) {
  const repos = { ...oracleRepositories, ...repositories };
  const passwords = createPasswordService({ cost: config.auth.bcryptCost, minLength: config.auth.passwordMinLength });
  const tokens = createTokenService({
    secret: config.auth.jwtSecret,
    previousSecret: config.auth.jwtPreviousSecret,
    issuer: config.auth.jwtIssuer,
    audience: config.auth.jwtAudience,
    accessTtlSeconds: config.auth.accessTokenTtlSeconds,
    clock,
  });
  const incidents = createIncidentsService({ db, repository: repos.incidents, auditRepository: repos.audit, clock, environment: config.bionsEnv });
  const serviceControls = createServiceControlsService({
    db,
    repository: repos.serviceControls,
    auditRepository: repos.audit,
    clock,
    environment: config.bionsEnv,
    logger,
    incidents,
  });
  const idempotency = createIdempotencyService({ db, repository: repos.idempotency, clock, logger });
  const consent = createConsentService({ db, repository: repos.consent, clock });
  // Uploads: research, community and moderation use files inside their own transactions.
  const files = createFilesService({ db, repository: repos.files, communityRepository: repos.community, storage, scanner, serviceControls, config, clock, logger });
  // The community service uses moderation inside its own transactions (screening, restrictions).
  const moderation = createModerationService({
    db,
    repository: repos.moderation,
    communityRepository: repos.community,
    outboxRepository: repos.outbox,
    auditRepository: repos.audit,
    filesService: files,
    clock,
  });

  // Shared by the money services (accounts, transfers, trading).
  const moneyDeps = {
    db,
    accountsRepository: repos.accounts,
    ledgerRepository: repos.ledger,
    outboxRepository: repos.outbox,
    auditRepository: repos.audit,
    idempotency,
    clock,
  };

  const documents = createDocumentsService({ db, repository: repos.documents, outboxRepository: repos.outbox, storage, clock, logger });
  const research = createResearchService({ db, repository: repos.research, filesService: files, auditRepository: repos.audit, clock, logger });
  const community = createCommunityService({ db, repository: repos.community, moderation, serviceControls, outboxRepository: repos.outbox, filesService: files, clock });
  const support = createSupportService({ db, repository: repos.support, outboxRepository: repos.outbox, auditRepository: repos.audit, clock });
  const accounts = createAccountsService({ ...moneyDeps, repository: repos.accounts, marketConfig: config.market });
  const trading = createTradingService({
    ...moneyDeps,
    repository: repos.trading,
    marketRepository: repos.market,
    serviceControls,
    marketConfig: config.market,
  });

  const education = createEducationService({
    db,
    repository: repos.education,
    serviceControls,
    researchRepository: repos.research,
    auditRepository: repos.audit,
    config,
    clock,
    lessons: loadLessons({ logger }),
    logger,
    fetchImpl,
  });

  return {
    passwords,
    tokens,
    serviceControls,
    incidents,
    staffUsers: createStaffUsersService({ db, repository: repos.staffUsers, auditRepository: repos.audit, clock, logger }),
    usernameReveals: createUsernameRevealsService({ db, staffUsersRepository: repos.staffUsers, auditRepository: repos.audit, support, moderation, research, clock }),
    auditLog: createAuditLogService({ db, repository: repos.audit }),
    idempotency,
    consent,
    preferences: createPreferencesService({ db, repository: repos.preferences, clock }),
    notifications: createNotificationService({ db, repository: repos.notification, consent, clock, emailEnabled: config.email.enabled, pushEnabled: config.push.enabled }),
    documents,
    moderation,
    files,
    research,
    community,
    support,
    education,
    educationEvaluation: createEducationEvaluation({ db, repository: repos.education, educationService: education, clock }),
    auth: createAuthService({
      db,
      repository: repos.auth,
      deviceRepository: repos.device,
      auditRepository: repos.audit,
      outboxRepository: repos.outbox,
      passwords,
      tokens,
      mailer,
      clock,
      authConfig: config.auth,
      logger,
    }),
    devices: createDevicesService({ db, repository: repos.device, auditRepository: repos.audit, clock }),
    // Deep links re-use the owning services, so a link is "allowed" exactly when its page would open.
    deepLinks: createDeepLinksService({ trading, accounts, documents, support, community, research }),
    accounts,
    // Onboarding opens the account through the accounts service, inside its own transaction.
    onboarding: createOnboardingService({
      db,
      repository: repos.onboarding,
      accountsRepository: repos.accounts,
      accounts,
      consent,
      idempotency,
      clock,
    }),
    market: createMarketService({ db, repository: repos.market, clock, marketConfig: config.market }),
    watchlists: createWatchlistsService({ db, repository: repos.watchlists, marketRepository: repos.market, clock, marketConfig: config.market }),
    transfers: createTransfersService({ ...moneyDeps, repository: repos.transfers, serviceControls }),
    trading,
    positions: createPositionsService({ db, repository: repos.positions, accountsRepository: repos.accounts }),
    opsStatus: createOpsStatusService({ db, repository: repos.opsStatus, clock, marketConfig: config.market, poolMax: config.db.poolMax }),
    outboxOps: createOutboxOpsService({ db, repository: repos.outbox, auditRepository: repos.audit, clock, logger }),
    performance: createPerformanceService({
      db,
      positionsRepository: repos.positions,
      ledgerRepository: repos.ledger,
      marketRepository: repos.market,
      accountsRepository: repos.accounts,
      clock,
      marketConfig: config.market,
    }),
  };
}
