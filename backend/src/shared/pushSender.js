/**
 * Push senders (see modules/notification/push.service.js for the interface).
 *
 * Only a log sender exists today: no Firebase project or service account is set up for this
 * project, so nothing can really reach a phone. It writes one log line per push (registration and
 * notification ids only, never the token or the text) and answers as if the provider accepted it.
 * config.js refuses PUSH_ENABLED in PAPER_PROD for that reason. A real FCM sender only has to keep
 * the same interface, and throw { code: 'TOKEN_INVALID' } for UNREGISTERED / INVALID_ARGUMENT tokens.
 */
import { randomUUID } from 'node:crypto';

export function createLogPushSender(logger) {
  return {
    async send({ platform, messageId }) {
      const providerMessageId = `log-${randomUUID()}`;
      logger?.info({ event: 'push_logged_not_sent', platform, messageId, providerMessageId });
      return { messageId: providerMessageId };
    },
  };
}
