/**
 * Builds the Express application. It does NOT start listening; server.js does that.
 * Keeping the two apart lets tests create the app without opening a port or a database pool.
 *
 * Middleware order (from the developer guide):
 *  1. request id               every request gets an id
 *  2. request logger           one log line when the request ends; the web gets error statuses in a header
 *  3. security headers, CORS   helmet + exact origin allow-list; no caching of API answers
 *  4. body parsing             JSON only, size-limited (upload routes read a raw file instead)
 *  5. public routes            health checks, API docs, register/login/refresh
 *  6. protected routes         each route adds `authenticate` (with the limit per user) and staff checks itself
 *  7. 404 for unknown routes
 *  8. the error handler, last
 */
import { readFileSync } from 'node:fs';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yaml';

import { authenticate as createAuthenticate } from './middleware/authenticate.js';
import { errorHandler } from './middleware/errorHandler.js';
import { errorStatusHeader } from './middleware/errorStatusHeader.js';
import { routeNotFound } from './middleware/notFound.js';
import { userRateLimit } from './middleware/rateLimit.js';
import { requestId } from './middleware/requestId.js';
import { requestLogger } from './middleware/requestLogger.js';
import { requireJson } from './middleware/requireJson.js';
import { createAccountsController } from './modules/accounts/accounts.controller.js';
import { createAccountsRouter } from './modules/accounts/accounts.routes.js';
import { createOnboardingRouter } from './modules/onboarding/onboarding.routes.js';
import { createEducationRouter } from './modules/education/education.routes.js';
import { createHealthRouter } from './modules/health/health.routes.js';
import { createAuthController } from './modules/identity/auth.controller.js';
import { createAuthRouter } from './modules/identity/auth.routes.js';
import { createDevicesRouter } from './modules/identity/devices.routes.js';
import { createDeepLinksRouter } from './modules/deeplinks/deepLinks.routes.js';
import { createPreferencesRouter } from './modules/identity/preferences.routes.js';
import { createConsentRouter } from './modules/consent/consent.routes.js';
import { createLegalTextRouter } from './modules/consent/legalText.routes.js';
import { createNotificationRouter } from './modules/notification/notification.routes.js';
import { createDocumentsRouter } from './modules/documents/documents.routes.js';
import { createSupportRouter } from './modules/support/support.routes.js';
import { createCommunityRouter } from './modules/community/community.routes.js';
import { createModerationRouter } from './modules/moderation/moderation.routes.js';
import { createFilesRouter, UPLOAD_PATHS } from './modules/files/files.routes.js';
import { createResearchRouter } from './modules/research/research.routes.js';
import { createMarketController } from './modules/market/market.controller.js';
import { createMarketRouter } from './modules/market/market.routes.js';
import { createWatchlistsRouter } from './modules/market/watchlists.routes.js';
import { createOpsStatusRouter } from './modules/ops/opsStatus.routes.js';
import { createOutboxOpsRouter } from './modules/ops/outboxOps.routes.js';
import { createIncidentsRouter } from './modules/ops/incidents.routes.js';
import { createAuditLogRouter } from './modules/ops/auditLog.routes.js';
import { createStaffUsersRouter } from './modules/identity/staffUsers.routes.js';
import { createUsernameRevealsRouter } from './modules/identity/usernameReveals.routes.js';
import { createServiceControlsRouter } from './modules/ops/serviceControls.routes.js';
import { createPositionsRouter } from './modules/portfolio/positions.routes.js';
import { createRequestsRouter } from './modules/requests/requests.routes.js';
import { createTradingRouter } from './modules/trading/trading.routes.js';
import { createTransfersRouter } from './modules/transfers/transfers.routes.js';

const OPENAPI_PATH = new URL('../docs/openapi.yaml', import.meta.url);

/**
 * @param {object} deps
 * @param {object} deps.config     result of loadConfig()
 * @param {object} deps.logger
 * @param {object} deps.db         database helpers (used by /health/ready)
 * @param {object} deps.readiness  from createReadiness()
 * @param {object} deps.services   result of createServices()
 */
export function createApp({ config, logger, db, readiness, services }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.http.trustProxy);

  // 1-2. Request id and request log
  app.use(requestId());
  app.use(requestLogger(logger));
  app.use(errorStatusHeader());

  // 3. Security headers and CORS (preflight OPTIONS requests are answered here without a token)
  app.use(helmet());
  app.use(cors({ origin: config.http.corsOrigins, credentials: true, exposedHeaders: ['X-Request-Id', 'Retry-After', 'Location', 'Idempotency-Replayed', 'Content-Disposition', 'X-Document-SHA256', 'X-Error-Status'], allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key', 'X-Error-Status'] }));

  // Balances and orders must not stay in the cache of a shared browser (the file routes say their own).
  // Before the body is read, so an error about the body carries it too.
  app.use('/api/v1', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  // 4. Body parsing
  app.use(requireJson({ rawBodyPaths: UPLOAD_PATHS }));
  app.use(express.json({ limit: config.http.jsonBodyLimit, type: 'application/json' }));

  // 5. Public routes
  app.use(createHealthRouter({ readiness, db }));
  if (config.http.docsEnabled) {
    const openapi = YAML.parse(readFileSync(OPENAPI_PATH, 'utf8'));
    app.get('/docs/openapi.json', (_req, res) => res.json(openapi));
    app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapi));
  }

  // 6. Business API under /api/v1
  const authenticate = [createAuthenticate({ tokens: services.tokens, authService: services.auth }), userRateLimit(config.http.userRateLimit)];
  const api = express.Router();
  api.use(createAuthRouter({ controller: createAuthController({ authService: services.auth, config }), authenticate, config }));
  api.use(createDevicesRouter({ devicesService: services.devices, authenticate }));
  api.use(createDeepLinksRouter({ deepLinksService: services.deepLinks, authenticate }));
  api.use(createPreferencesRouter({ preferencesService: services.preferences, authenticate }));
  api.use(createConsentRouter({ consentService: services.consent, authenticate }));
  api.use(createLegalTextRouter({ legalTextService: services.legalText, authService: services.auth, authenticate, config }));
  api.use(createNotificationRouter({ notificationService: services.notifications, authenticate }));
  api.use(createOnboardingRouter({ onboardingService: services.onboarding, authenticate }));
  api.use(createAccountsRouter({ controller: createAccountsController({ accountsService: services.accounts }), authenticate }));
  api.use(createMarketRouter({ controller: createMarketController({ marketService: services.market }), authenticate }));
  api.use(createWatchlistsRouter({ watchlistsService: services.watchlists, authenticate }));
  api.use(createTransfersRouter({ transfersService: services.transfers, authenticate }));
  api.use(createPositionsRouter({ positionsService: services.positions, performanceService: services.performance, authenticate }));
  api.use(createDocumentsRouter({ documentsService: services.documents, authenticate }));
  api.use(createTradingRouter({ tradingService: services.trading, authenticate }));
  api.use(createRequestsRouter({ idempotencyService: services.idempotency, authenticate }));
  api.use(
    createServiceControlsRouter({
      serviceControlsService: services.serviceControls,
      authService: services.auth,
      authenticate,
      config,
    }),
  );
  api.use(createStaffUsersRouter({ staffUsersService: services.staffUsers, authService: services.auth, authenticate, config }));
  api.use(createUsernameRevealsRouter({ usernameRevealsService: services.usernameReveals, authService: services.auth, authenticate, config }));
  api.use(createIncidentsRouter({ incidentsService: services.incidents, authService: services.auth, authenticate, config }));
  api.use(createAuditLogRouter({ auditLogService: services.auditLog, authService: services.auth, authenticate, config }));
  api.use(createSupportRouter({ supportService: services.support, authService: services.auth, authenticate, config }));
  api.use(createCommunityRouter({ communityService: services.community, moderationService: services.moderation, authenticate }));
  api.use(createModerationRouter({ moderationService: services.moderation, authService: services.auth, authenticate, config }));
  api.use(createFilesRouter({ filesService: services.files, authenticate }));
  api.use(
    createResearchRouter({ researchService: services.research, filesService: services.files, authService: services.auth, authenticate, config }),
  );
  api.use(createOpsStatusRouter({ opsStatusService: services.opsStatus, authService: services.auth, authenticate, config }));
  api.use(createOutboxOpsRouter({ outboxOpsService: services.outboxOps, authService: services.auth, authenticate, config }));
  api.use(createEducationRouter({ educationService: services.education, authService: services.auth, authenticate, config }));
  app.use('/api/v1', api);

  // 7-8. Unknown routes, then errors
  app.use(routeNotFound());
  app.use(errorHandler(logger));
  return app;
}
