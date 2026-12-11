/**
 * E-mail delivery of notifications (worker side, slice C2).
 *
 * `bns_notification_delivery` keeps one row per send attempt: (notification, EMAIL, attempt_no).
 *   1. When the worker creates an in-app notification whose type allows EMAIL, it also queues
 *      attempt 1 (QUEUED) if the user can get e-mail right now (see queueEmail in the
 *      notification service).
 *   2. `sendNext()` claims one due QUEUED row in a short transaction (SKIP LOCKED, then sent_at =
 *      now as the "send started" mark) and checks everything again right before sending: the user
 *      is ACTIVE, the address is verified, the type still allows EMAIL, and the user's EMAIL switch
 *      and consent still allow it. If not, the attempt ends FAILED and nothing is sent (the log
 *      says why).
 *   3. It sends with NO transaction open (guide 16.2: outside work stays outside the claim), so a
 *      slow mail server holds no database connection or row lock.
 *   4. A second short transaction records the result, but only if the claim still holds: SENT with
 *      the server's message id; a temporary error ends the attempt FAILED and queues the next one
 *      (it waits 1, 2, 4 … minutes); a permanent error, or the last allowed attempt, ends it FAILED
 *      for good.
 *   A claim older than EMAIL_SEND_LEASE_SECONDS belongs to a worker that stopped mid-send: the next
 *   worker ends that attempt FAILED (INTERRUPTED) and queues the next one, so the attempt limit
 *   still holds.
 *
 * Caveat (acceptance case JOB-02): an SMTP server cannot take part in our database transaction. If
 * the process dies after the server accepted the e-mail but before step 4, the attempt counts as
 * interrupted and the e-mail is sent again by the next attempt. Both copies carry the same
 * Message-ID, so mail programs can recognise the duplicate. In-app notifications never have this
 * problem (unique key).
 */
import { addSeconds, toDbTimestamp } from '../../shared/time.js';
import { classifyMailError, EMAIL_SEND_LEASE_SECONDS, emailMessageId, isAddressRejected, MAX_EMAIL_ATTEMPTS, renderEmail } from './email.rules.js';
import { shouldDeliver } from './notification.rules.js';

/**
 * Can this user get this type of notification by e-mail now? Returns null when yes, otherwise the
 * reason (for logs and tests). Used when queueing and again right before sending.
 */
export async function emailBlocker(connection, { repository, consent, userId, type }) {
  if (!type.allowedChannels.includes('EMAIL')) return 'CHANNEL_NOT_ALLOWED';
  const contact = await repository.emailContact(connection, userId);
  if (!contact || contact.status !== 'ACTIVE') return 'USER_NOT_ACTIVE';
  if (!contact.email || !contact.verified) return 'EMAIL_NOT_VERIFIED';
  const saved = (await repository.listPreferences(connection, userId)).get(`${type.category}:EMAIL`) ?? null;
  const consentGiven = type.requiredConsentPurpose ? await consent.isPermitted(connection, { userId, purposeCode: type.requiredConsentPurpose }) : true;
  if (!shouldDeliver(type, saved, consentGiven, 'EMAIL')) return 'SWITCHED_OFF';
  return null;
}

/**
 * @param {object} deps
 * @param {object} deps.db
 * @param {object} deps.repository   notification.repository.js
 * @param {object} deps.consent      consent service (isPermitted)
 * @param {object} deps.mailer       shared/mailer.js, or a fake in tests
 * @param {object} deps.clock
 * @param {object} [deps.logger]
 * @param {number} [deps.onlyUserId] tests only: send this user's e-mails only
 */
export function createEmailDeliveryService({ db, repository, consent, mailer, clock, logger, auditRepository = null, onlyUserId = null }) {
  /** Ends an attempt FAILED and queues the next one when allowed. Returns true when the row changed. */
  async function failAttempt(connection, { attempt, retry, claimedAt = null }) {
    const recorded = await repository.finishDelivery(connection, { deliveryId: attempt.deliveryId, status: 'FAILED', claimedAt });
    if (recorded && retry) {
      await repository.queueDelivery(connection, {
        notificationId: attempt.notificationId,
        channel: 'EMAIL',
        attemptNo: attempt.attemptNo + 1,
        createdAt: toDbTimestamp(clock.now()),
      });
    }
    return recorded;
  }

  /**
   * Step 2: claims the next due attempt. Returns null, or { done } when the attempt ended without a
   * send, or { attempt, log, message } for an e-mail to send.
   */
  async function claim() {
    return db.withTransaction(async (connection) => {
      const now = clock.now();
      const attempt = await repository.claimNextEmail(connection, {
        now: toDbTimestamp(now),
        staleBefore: toDbTimestamp(addSeconds(now, -EMAIL_SEND_LEASE_SECONDS)),
        onlyUserId,
      });
      if (!attempt) return null;
      const { deliveryId, notificationId, attemptNo, userId, type } = attempt;
      const log = { deliveryId, notificationId, attemptNo, type: type.code };

      if (attempt.interrupted) {
        // The worker that was sending it stopped before recording the result; it may or may not have gone out.
        const retry = attemptNo < MAX_EMAIL_ATTEMPTS;
        await failAttempt(connection, { attempt, retry });
        logger?.warn({ event: 'email_interrupted', ...log, retry });
        return { done: { deliveryId, sent: false, reason: 'INTERRUPTED', retry } };
      }

      const blocker = await emailBlocker(connection, { repository, consent, userId, type });
      if (blocker) {
        await failAttempt(connection, { attempt, retry: false });
        logger?.info({ event: 'email_not_sent', ...log, reason: blocker });
        return { done: { deliveryId, sent: false, reason: blocker } };
      }

      const contact = await repository.emailContact(connection, userId);
      const language = await repository.findLanguage(connection, userId);
      const { subject, text } = renderEmail({ ...attempt, language });
      return { attempt, log, message: { to: contact.email, subject, text, messageId: emailMessageId(notificationId) } };
    });
  }

  return {
    /**
     * Sends the next due e-mail. Returns null when nothing is due, otherwise
     * { deliveryId, sent: boolean, reason?, retry? }.
     */
    async sendNext() {
      const claimed = await claim();
      if (!claimed) return null;
      if (claimed.done) return claimed.done;
      const { attempt, log, message } = claimed;

      // Step 3: no transaction is open while the mail server answers.
      let accepted = null;
      let failure = null;
      try {
        accepted = await mailer.send(message);
      } catch (error) {
        failure = error;
      }

      // Step 4: record the result while our claim still holds.
      return db.withTransaction(async (connection) => {
        const { deliveryId, claimedAt } = attempt;
        if (failure) {
          const kind = classifyMailError(failure);
          const retry = kind === 'TRANSIENT' && attempt.attemptNo < MAX_EMAIL_ATTEMPTS;
          const recorded = await failAttempt(connection, { attempt, retry, claimedAt });
          // The address is personal data: it is never logged.
          logger?.warn({ event: 'email_failed', ...log, kind, retry, code: failure.code, responseCode: failure.responseCode, claimLost: !recorded });
          if (recorded && kind === 'PERMANENT' && isAddressRejected(failure)) {
            const marked = await repository.markEmailBounced(connection, { userId: attempt.userId, email: message.to });
            if (marked) {
              logger?.warn({ event: 'email_address_bounced', userId: attempt.userId, responseCode: failure.responseCode });
              await auditRepository?.addEvent(connection, {
                actorUserId: null,
                action: 'EMAIL_ADDRESS_BOUNCED',
                resourceType: 'app_user',
                resourceKey: attempt.userId,
                correlationId: `email-delivery:${deliveryId}`,
                occurredAt: toDbTimestamp(clock.now()),
                metadata: { notificationId: attempt.notificationId, responseCode: failure.responseCode ?? null },
              });
            }
            return { deliveryId, sent: false, reason: kind, retry, addressBounced: marked };
          }
          return { deliveryId, sent: false, reason: kind, retry };
        }
        const recorded = await repository.finishDelivery(connection, {
          deliveryId,
          claimedAt,
          status: 'SENT',
          providerMessageId: String(accepted?.messageId ?? '').slice(0, 120) || null,
          sentAt: toDbTimestamp(clock.now()),
        });
        if (recorded) logger?.info({ event: 'email_sent', ...log });
        else logger?.warn({ event: 'email_claim_lost', ...log });
        return { deliveryId, sent: true };
      });
    },
  };
}
