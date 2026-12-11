/**
 * Push delivery (developer guide 15.3), behind PUSH_ENABLED.
 *
 * Works like e-mail (email.service.js): notifyFromEvent queues a PUSH attempt in the same
 * transaction as the notification; this service sends it later, outside any transaction, and
 * records the result while its claim still holds.
 *
 * - A push goes to every ACTIVE push registration of the user's non-revoked devices (at most
 *   MAX_PUSH_TARGETS, newest first), only for types that allow PUSH and while the user's PUSH switch
 *   (and any consent the type needs) allows it. All of this is checked again right before sending.
 * - The text is the notification's own title and body, which never hold balances, tokens or
 *   support message text, because they may show on a lock screen.
 * - The sender answers per token. A token the provider calls invalid is switched off at once
 *   (status INVALID, reason INVALID_TOKEN) and never tried again. Other failures are retried after
 *   1, 2, 4 ... minutes, at most MAX_PUSH_ATTEMPTS times.
 * - The attempt is SENT when at least one device accepted it.
 *
 * Sender interface (shared/pushSender.js; tests pass a fake):
 *   send({ token, platform, title, body, deepLink, messageId }) -> Promise<{ messageId }>
 *   throws an error with code 'TOKEN_INVALID' for a token that will never work again.
 */
import { addSeconds, toDbTimestamp } from '../../shared/time.js';
import { shouldDeliver } from './notification.rules.js';

export const MAX_PUSH_ATTEMPTS = 5;
export const MAX_PUSH_TARGETS = 5;
export const PUSH_SEND_LEASE_SECONDS = 300;

/** The same id on every attempt of one notification, so a device can drop a repeated copy. */
export const pushMessageId = (notificationId) => `bions-notification-${notificationId}`;

/** Why a push of `type` must not go to this user right now, or null when it may. */
export async function pushBlocker(connection, { repository, consent, userId, type }) {
  if (!type.allowedChannels.includes('PUSH')) return 'CHANNEL_NOT_ALLOWED';
  const contact = await repository.emailContact(connection, userId);
  if (!contact || contact.status !== 'ACTIVE') return 'USER_NOT_ACTIVE';
  const saved = (await repository.listPreferences(connection, userId)).get(`${type.category}:PUSH`) ?? null;
  const consentGiven = type.requiredConsentPurpose ? await consent.isPermitted(connection, { userId, purposeCode: type.requiredConsentPurpose }) : true;
  if (!shouldDeliver(type, saved, consentGiven, 'PUSH')) return 'SWITCHED_OFF';
  if ((await repository.pushTargets(connection, { userId, limit: 1 })).length === 0) return 'NO_PUSH_DEVICE';
  return null;
}

export function createPushDeliveryService({ db, repository, consent, sender, clock, logger, onlyUserId = null }) {
  async function failAttempt(connection, { attempt, retry, claimedAt = null }) {
    const recorded = await repository.finishDelivery(connection, { deliveryId: attempt.deliveryId, status: 'FAILED', claimedAt });
    if (recorded && retry) {
      await repository.queueDelivery(connection, {
        notificationId: attempt.notificationId,
        channel: 'PUSH',
        attemptNo: attempt.attemptNo + 1,
        createdAt: toDbTimestamp(clock.now()),
      });
    }
    return recorded;
  }

  async function claim() {
    return db.withTransaction(async (connection) => {
      const now = clock.now();
      const attempt = await repository.claimNext(connection, {
        channel: 'PUSH',
        now: toDbTimestamp(now),
        staleBefore: toDbTimestamp(addSeconds(now, -PUSH_SEND_LEASE_SECONDS)),
        onlyUserId,
      });
      if (!attempt) return null;
      const { deliveryId, notificationId, attemptNo, userId, type } = attempt;
      const log = { deliveryId, notificationId, attemptNo, type: type.code };

      if (attempt.interrupted) {
        const retry = attemptNo < MAX_PUSH_ATTEMPTS;
        await failAttempt(connection, { attempt, retry });
        logger?.warn({ event: 'push_interrupted', ...log, retry });
        return { done: { deliveryId, sent: false, reason: 'INTERRUPTED', retry } };
      }
      const blocker = await pushBlocker(connection, { repository, consent, userId, type });
      if (blocker) {
        await failAttempt(connection, { attempt, retry: false });
        logger?.info({ event: 'push_not_sent', ...log, reason: blocker });
        return { done: { deliveryId, sent: false, reason: blocker } };
      }
      const targets = await repository.pushTargets(connection, { userId, limit: MAX_PUSH_TARGETS });
      const message = { title: attempt.title, body: attempt.body, deepLink: attempt.deepLink, messageId: pushMessageId(notificationId) };
      return { attempt, log, targets, message };
    });
  }

  return {
    /** Sends the next due push. Returns null when nothing is due, else { deliveryId, sent, reason?, retry?, devices? }. */
    async sendNext() {
      const claimed = await claim();
      if (!claimed) return null;
      if (claimed.done) return claimed.done;
      const { attempt, log, targets, message } = claimed;

      // No transaction is open while the provider answers.
      const results = [];
      for (const target of targets) {
        try {
          const accepted = await sender.send({ ...message, token: target.token, platform: target.platform });
          results.push({ target, ok: true, messageId: accepted?.messageId ?? null });
        } catch (error) {
          results.push({ target, ok: false, invalid: error?.code === 'TOKEN_INVALID', code: error?.code });
        }
      }

      return db.withTransaction(async (connection) => {
        const { deliveryId, claimedAt } = attempt;
        const now = toDbTimestamp(clock.now());
        const invalid = results.filter((r) => r.invalid);
        for (const r of invalid) await repository.markPushInvalid(connection, { pushRegistrationId: r.target.pushRegistrationId, now });
        // Token values are secrets of the device: only registration ids are logged.
        if (invalid.length > 0) logger?.warn({ event: 'push_token_invalid', ...log, pushRegistrationIds: invalid.map((r) => r.target.pushRegistrationId) });

        const delivered = results.filter((r) => r.ok);
        if (delivered.length > 0) {
          const recorded = await repository.finishDelivery(connection, {
            deliveryId,
            claimedAt,
            status: 'SENT',
            providerMessageId: String(delivered[0].messageId ?? '').slice(0, 120) || null,
            sentAt: now,
          });
          logger?.info({ event: recorded ? 'push_sent' : 'push_claim_lost', ...log, devices: delivered.length });
          return { deliveryId, sent: true, devices: delivered.length };
        }
        const retry = results.some((r) => !r.invalid) && attempt.attemptNo < MAX_PUSH_ATTEMPTS;
        const recorded = await failAttempt(connection, { attempt, retry, claimedAt });
        logger?.warn({ event: 'push_failed', ...log, retry, codes: results.map((r) => r.code ?? null), claimLost: !recorded });
        return { deliveryId, sent: false, reason: invalid.length === results.length ? 'TOKEN_INVALID' : 'TRANSIENT', retry };
      });
    },
  };
}

export function createPushDeliveryJob({ service, perTick = 5 }) {
  return {
    name: 'push_delivery',
    async run() {
      let pushesSent = 0;
      let pushesFailed = 0;
      for (let i = 0; i < perTick; i += 1) {
        const result = await service.sendNext();
        if (!result) break;
        if (result.sent) pushesSent += 1;
        else pushesFailed += 1;
      }
      return { pushesSent, pushesFailed };
    },
  };
}
