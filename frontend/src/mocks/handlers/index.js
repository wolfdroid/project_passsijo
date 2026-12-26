import { accountHandlers } from './accounts.js';
import { authHandlers } from './auth.js';
import { cashHandlers } from './cash.js';
import { communityHandlers } from './community.js';
import { consentHandlers } from './consents.js';
import { documentHandlers } from './documents.js';
import { educationHandlers } from './education.js';
import { instrumentHandlers } from './instruments.js';
import { marketHandlers } from './market.js';
import { notificationHandlers } from './notifications.js';
import { onboardingHandlers } from './onboarding.js';
import { orderHandlers } from './orders.js';
import { ownershipHandlers } from './ownership.js';
import { staffHandlers } from './staff.js';
import { staffOpsHandlers } from './staffOps.js';
import { staffModerationHandlers } from './staffModeration.js';
import { staffResearchHandlers } from './staffResearch.js';
import { staffRevealHandlers } from './staffReveal.js';
import { staffSupportHandlers } from './staffSupport.js';
import { performanceHandlers } from './performance.js';
import { positionHandlers } from './positions.js';
import { researchHandlers } from './research.js';
import { settingsHandlers } from './settings.js';
import { supportHandlers } from './support.js';
import { transferHandlers } from './transfers.js';
import { userHandlers } from './user.js';
import { watchlistHandlers } from './watchlists.js';

/**
 * Every mock endpoint, under /api/v1. All are GET except the sign-in steps, placing an order (POST), the customer's own community changes (PUT, DELETE, one POST), the watchlist writes (POST, DELETE) and the two notification reads-as-read (POST):
 *   POST /auth/login, POST /auth/login/verify   (handlers/auth.js; refresh, logout and /me from the mock state come later)
 *   /me
 *   /accounts, /accounts/{id}
 *   /instruments, /instruments/{id}, /instruments/{id}/quote, /instruments/{id}/bars
 *   /orders, /orders/{id}, /orders/estimate, POST /orders, /requests/{key}
 *   /accounts/{id}/positions, /accounts/{id}/cash, /accounts/{id}/performance
 *   /market/indices, /research, /feed   (Batch 9b: what the customer Beranda reads)
 *   /me/profile, /profiles/{handle}, /profiles/{handle}/posts, /followers, /following, and what a customer changes there   (handlers/community.js)
 *   GET /watchlists   (Batch 10d: the Pantauan strip)
 *   POST /watchlists, POST /watchlists/{id}/items, DELETE /watchlists/{id}/items/{instrumentId}   (Batch 17b: non-trading writes, in memory; handlers/watchlists.js)
 *   GET /accounts/{id}/documents, GET /documents/{id}/download   (Batch 17b: reading only; handlers/documents.js)
 *   GET /notifications, POST /notifications/{id}/read, POST /notifications/read-all   (Batch 17c: non-trading, in memory; handlers/notifications.js)
 *   GET /me/devices, POST /me/devices/{id}/revoke, GET /me/notification-preferences   (Batch 17d: Settings; non-trading, devices in memory; handlers/settings.js)
 *   GET and POST /me/consents   (Batch 18c: per user, in memory; handlers/consents.js)
 *   GET /risk-questionnaire, GET and POST /risk-assessments, GET and POST /applications, GET /applications/{id}   (Batch 18d: per user, in memory; handlers/onboarding.js)
 *   GET and POST /accounts/{id}/transfers   (virtual top-ups and withdrawals, in memory; handlers/transfers.js)
 *   GET /support/cases, GET /support/cases/{id}   (Batch 19b: the customer's own cases, per user, fail-closed, read only; handlers/support.js)
 *   POST /ai/education/questions   (the learning assistant: a few fixed answers, no AI; handlers/education.js, which also answers GET /staff/ai/knowledge)
 *   ownership gate (handlers/ownership.js, Batch 18c): a customer who registered owns none of the demo data; they trade on their own account (handlers/tradingScope.js)
 */
export const handlers = [
  ...authHandlers,
  ...userHandlers,
  // Batch 18c (REG-07): FIRST among the business handlers. For a customer who registered it answers "owns nothing"; for everybody else it does nothing and the handler below answers.
  ...ownershipHandlers,
  ...accountHandlers,
  ...instrumentHandlers,
  ...marketHandlers,
  ...orderHandlers,
  ...positionHandlers,
  ...cashHandlers,
  ...transferHandlers,
  ...performanceHandlers,
  ...researchHandlers,
  ...communityHandlers,
  ...watchlistHandlers,
  ...documentHandlers,
  ...notificationHandlers,
  ...settingsHandlers,
  ...consentHandlers,
  ...onboardingHandlers,
  ...supportHandlers,
  ...educationHandlers,
  ...staffHandlers,
  ...staffOpsHandlers,
  ...staffSupportHandlers,
  ...staffModerationHandlers,
  ...staffResearchHandlers,
  ...staffRevealHandlers,
];
