/**
 * In-app notifications.
 *
 * Worker side: `notifyFromEvent(event)` turns one outbox event into at most one notification.
 *   order.filled / order.partially_filled   -> ORDER_FILLED
 *   order.expired                           -> ORDER_EXPIRED
 *   order.reconciled (to FILLED / EXPIRED)  -> ORDER_FILLED / ORDER_EXPIRED
 *   settlement.completed                    -> SETTLEMENT_COMPLETED
 *   account.opened                          -> ACCOUNT_APPROVED
 *   support.replied / support.resolved      -> SUPPORT_REPLY
 *   document.ready                          -> DOCUMENT_READY (slice C2)
 *   community.replied                       -> COMMUNITY_REPLY (slice D1; only while the reply is published)
 *   community.moderated                     -> CONTENT_MODERATED (slice D1)
 *   security.new_device                     -> NEW_DEVICE_SIGN_IN (slice E1; a required notice)
 * The notification is keyed on the event's dedupe key, so a repeated delivery (the outbox is
 * "at least once", acceptance case JOB-02) never adds a second row. Preferences and consent are
 * checked right before writing, as guide 15.3 asks. With EMAIL_ENABLED, an e-mail copy is queued
 * as well (see email.service.js for how it is sent).
 *
 * API side: list, mark as read, and the user's switches (GET/PUT /me/notification-preferences).
 */
import { badRequest, conflict, notFound } from '../../shared/errors.js';
import { toOffset } from '../../shared/pagination.js';
import { toDbTimestamp } from '../../shared/time.js';
import { parseDeepLink } from '../../shared/deepLinks.js';
import { pushBlocker } from './push.service.js';
import { emailBlocker } from './email.service.js';
import { preferenceChangeProblem, preferenceMatrix, renderNotification, shouldDeliver } from './notification.rules.js';

/** Event types this service turns into notifications. The dispatcher marks all others done. */
export const NOTIFYING_EVENT_TYPES = Object.freeze([
  'order.filled',
  'order.partially_filled',
  'order.expired',
  'order.reconciled',
  'settlement.completed',
  'account.opened',
  'support.replied',
  'support.resolved',
  'document.ready',
  'community.replied',
  'community.moderated',
  'security.new_device',
]);

/**
 * @param {object} deps
 * @param {boolean} [deps.emailEnabled] EMAIL_ENABLED: also queue an e-mail for types that allow it
 * @param {boolean} [deps.pushEnabled]  PUSH_ENABLED: also queue a push for types that allow it (push.service.js)
 */
export function createNotificationService({ db, repository, consent, clock, emailEnabled = false, pushEnabled = false }) {
  const deliveredChannels = ['IN_APP', ...(pushEnabled ? ['PUSH'] : []), ...(emailEnabled ? ['EMAIL'] : [])];

  /**
   * Works out who gets what for one event: { userId, typeCode, facts, deepLink }, or null when the
   * event needs no notification (for example an order reconciled back to WORKING).
   */
  async function planFor(connection, event) {
    const p = event.payload;
    switch (event.eventType) {
      case 'order.filled':
      case 'order.partially_filled': {
        const order = await repository.orderFacts(connection, p.orderId);
        if (!order) return null;
        const complete = event.eventType === 'order.filled';
        return {
          userId: order.userId,
          typeCode: 'ORDER_FILLED',
          facts: { ...order, complete, quantity: complete ? order.quantity : p.quantity, price: p.price },
          deepLink: `/orders/${p.orderId}`,
        };
      }
      case 'order.expired':
      case 'order.reconciled': {
        const order = await repository.orderFacts(connection, p.orderId);
        if (!order) return null;
        const status = p.status ?? order.status;
        if (status === 'EXPIRED') return { userId: order.userId, typeCode: 'ORDER_EXPIRED', facts: order, deepLink: `/orders/${p.orderId}` };
        if (status === 'FILLED' && event.eventType === 'order.reconciled') {
          return { userId: order.userId, typeCode: 'ORDER_FILLED', facts: { ...order, complete: true, price: order.lastFillPrice }, deepLink: `/orders/${p.orderId}` };
        }
        return null;
      }
      case 'settlement.completed': {
        const settlement = await repository.settlementFacts(connection, p.settlementId);
        return settlement && { userId: settlement.userId, typeCode: 'SETTLEMENT_COMPLETED', facts: settlement, deepLink: `/orders/${settlement.orderId}` };
      }
      case 'account.opened': {
        const account = await repository.accountFacts(connection, p.accountId);
        return account && { userId: account.userId, typeCode: 'ACCOUNT_APPROVED', facts: account, deepLink: `/accounts/${p.accountId}` };
      }
      case 'support.replied':
      case 'support.resolved': {
        const supportCase = await repository.supportCaseFacts(connection, p.caseId);
        return (
          supportCase && {
            userId: supportCase.userId,
            typeCode: 'SUPPORT_REPLY',
            facts: { ...supportCase, resolved: event.eventType === 'support.resolved' },
            deepLink: `/support/cases/${p.caseId}`,
          }
        );
      }
      case 'document.ready': {
        const document = await repository.documentFacts(connection, p.documentId);
        return document && { userId: document.userId, typeCode: 'DOCUMENT_READY', facts: document, deepLink: `/documents/${p.documentId}` };
      }
      case 'community.replied': {
        const reply = await repository.replyFacts(connection, p.postId);
        if (!reply || reply.status !== 'PUBLISHED' || reply.userId === reply.replierUserId) return null;
        return { userId: reply.userId, typeCode: 'COMMUNITY_REPLY', facts: reply, deepLink: `/posts/${p.parentPostId}` };
      }
      case 'community.moderated': {
        const decision = await repository.moderationFacts(connection, p.moderationActionId);
        return decision && {
          userId: decision.userId,
          typeCode: 'CONTENT_MODERATED',
          facts: { ...decision, outcome: p.outcome, restrictionEndsAt: p.restrictionEndsAt ?? null },
          deepLink: `/posts/${decision.postId}`,
        };
      }
      case 'security.new_device': {
        const device = await repository.deviceFacts(connection, p.deviceId);
        return device && { userId: device.userId, typeCode: 'NEW_DEVICE_SIGN_IN', facts: device, deepLink: '/settings/devices' };
      }
      default:
        return null;
    }
  }

  async function loadMatrix(connection, userId) {
    const types = await repository.listTypes(connection);
    const saved = await repository.listPreferences(connection, userId);
    const purposes = [...new Set(types.map((t) => t.requiredConsentPurpose).filter(Boolean))];
    const consents = new Map();
    for (const purposeCode of purposes) consents.set(purposeCode, await consent.isPermitted(connection, { userId, purposeCode }));
    return preferenceMatrix(types, saved, consents, deliveredChannels);
  }

  return {
    /**
     * Outbox handler. Returns what happened (for logs and tests):
     * { notified: true, notificationId, emailQueued, inApp }
     * | { notified: false, reason: 'NOT_APPLICABLE' | 'DUPLICATE' | 'SWITCHED_OFF' }
     */
    async notifyFromEvent(event) {
      return db.withTransaction(async (connection) => {
        const plan = await planFor(connection, event);
        if (!plan) return { notified: false, reason: 'NOT_APPLICABLE' };
        // Apps open only links on the allow-list (shared/deepLinks.js); never store any other.
        if (!parseDeepLink(plan.deepLink)) throw new Error(`Deep link ${plan.deepLink} is not on the allow-list`);
        const type = await repository.findType(connection, plan.typeCode);
        if (!type) throw Object.assign(new Error(`Notification type ${plan.typeCode} is missing`), { code: 'NOTIFICATION_TYPE_MISSING' });

        const saved = (await repository.listPreferences(connection, plan.userId)).get(`${type.category}:IN_APP`) ?? null;
        const consentGiven = type.requiredConsentPurpose
          ? await consent.isPermitted(connection, { userId: plan.userId, purposeCode: type.requiredConsentPurpose })
          : true;
        // Each channel follows its own switch. The e-mail copy hangs off the notification row, so
        // when only e-mail is wanted the row is still written, but already read (no in-app alert).
        const inApp = shouldDeliver(type, saved, consentGiven, 'IN_APP');
        const email = emailEnabled && !(await emailBlocker(connection, { repository, consent, userId: plan.userId, type }));
        const push = pushEnabled && !(await pushBlocker(connection, { repository, consent, userId: plan.userId, type }));
        if (!inApp && !email && !push) return { notified: false, reason: 'SWITCHED_OFF' };

        const language = await repository.findLanguage(connection, plan.userId);
        const { title, body } = renderNotification(plan.typeCode, plan.facts, language);
        const notificationId = await repository.insertOnce(connection, {
          userId: plan.userId,
          dedupeKey: event.dedupeKey,
          typeId: type.typeId,
          title,
          body,
          deepLink: plan.deepLink,
          readAt: inApp ? null : toDbTimestamp(clock.now()),
        });
        if (!notificationId) return { notified: false, reason: 'DUPLICATE' };

        // The e-mail copy is queued in the same transaction, so it exists exactly when the
        // notification does. email.service.js checks the rules again right before sending.
        if (email) await repository.queueDelivery(connection, { notificationId, channel: 'EMAIL', attemptNo: 1, createdAt: toDbTimestamp(clock.now()) });
        if (push) await repository.queueDelivery(connection, { notificationId, channel: 'PUSH', attemptNo: 1, createdAt: toDbTimestamp(clock.now()) });
        return { notified: true, notificationId, emailQueued: email, inApp, ...(pushEnabled ? { pushQueued: push } : {}) };
      });
    },

    /** GET /notifications: newest first, paged, with the unread count. */
    async listMyNotifications({ userId, unreadOnly, page }) {
      return db.withReadOnlySnapshot(async (connection) => {
        const counts = await repository.countNotifications(connection, { userId, unreadOnly });
        const data = await repository.listNotifications(connection, { userId, unreadOnly, ...toOffset(page) });
        return { data, total: counts.total, unreadCount: counts.unread };
      });
    },

    /** POST /notifications/{id}/read. Reading twice keeps the first read time. */
    async markRead({ userId, notificationId }) {
      return db.withTransaction(async (connection) => {
        const changed = await repository.markRead(connection, { userId, notificationId, now: toDbTimestamp(clock.now()) });
        if (!changed) throw notFound('NOTIFICATION_NOT_FOUND', 'Notification not found.');
        return repository.findNotification(connection, { userId, notificationId });
      });
    },

    /** POST /notifications/read-all */
    async markAllRead(userId) {
      const updated = await db.withTransaction((connection) => repository.markAllRead(connection, { userId, now: toDbTimestamp(clock.now()) }));
      return { updated };
    },

    /** GET /me/notification-preferences */
    async getPreferences(userId) {
      return db.withReadOnlySnapshot((connection) => loadMatrix(connection, userId));
    },

    /**
     * PUT /me/notification-preferences: changes the listed switches, all or nothing.
     * A locked switch (required notice IN_APP, or any SECURITY channel) cannot be turned off: 409 NOTIFICATION_REQUIRED.
     */
    async updatePreferences(userId, changes) {
      return db.withTransaction(async (connection) => {
        await repository.lockUser(connection, userId);
        const matrix = await loadMatrix(connection, userId);
        for (const change of changes) {
          const problem = preferenceChangeProblem(matrix, change);
          if (problem === 'NOTIFICATION_REQUIRED') {
            throw conflict(problem, 'Required account and order notices cannot be switched off in the app.', { category: change.category, channel: change.channel });
          }
          if (problem) {
            throw badRequest(problem, 'This category is not offered on this channel.', [
              { location: 'body', field: 'preferences', issue: `${change.category}:${change.channel}`, message: 'This category is not offered on this channel.' },
            ]);
          }
        }
        for (const change of changes) await repository.savePreference(connection, { userId, ...change });
        return loadMatrix(connection, userId);
      });
    },
  };
}
