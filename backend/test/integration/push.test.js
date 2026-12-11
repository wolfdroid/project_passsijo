/**
 * Push delivery on Oracle (guide 15.3), with a fake push provider. The account.opened event becomes
 * ACCOUNT_APPROVED, a type that allows PUSH, for a customer whose phone registered a push token.
 */
import { afterAll, beforeAll, expect, test } from '@jest/globals';
import { consentRepository } from '../../src/modules/consent/consent.repository.js';
import { createConsentService } from '../../src/modules/consent/consent.service.js';
import { notificationRepository } from '../../src/modules/notification/notification.repository.js';
import { createPushDeliveryService, pushMessageId } from '../../src/modules/notification/push.service.js';
import { createFixedClock } from '../../src/shared/clock.js';
import { createNotificationHandlers } from '../../src/workerJobs.js';
import { apiClient, createOracleTestApp, describeOracle, newCustomer, openPaperAccount } from '../helpers/oracleTestApp.js';

/** A push provider stand-in: records what it accepted; `failNext(code)` fails the next send. */
function fakePushProvider() {
  const failures = [];
  const sent = [];
  return {
    sent,
    failNext: (code) => failures.push(code),
    async send(message) {
      const code = failures.shift();
      if (code) throw Object.assign(new Error(`push failed: ${code}`), { code });
      sent.push(message);
      return { messageId: `fake-${sent.length}` };
    },
  };
}

describeOracle('Push delivery on Oracle', () => {
  const clock = createFixedClock('2026-12-02T00:00:00.000Z');
  let app;
  let db;
  let close;
  let logger;
  let handlers;
  let consent;

  const token = () => `fcm-test-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${'x'.repeat(24)}`;

  /** A customer with a registered push token and an open account (its account.opened event waits in the outbox). */
  async function customerWithPhone() {
    const user = await newCustomer(app);
    const api = apiClient(app, user.accessToken);
    const pushToken = token();
    await api.put('/api/v1/me/push-registration', { provider: 'FCM', platform: 'ANDROID', token: pushToken }).expect(201);
    const opened = await openPaperAccount(api);
    return { ...user, api, pushToken, accountId: opened.accountId };
  }

  async function deliverAccountOpened(accountId) {
    const events = await db.withConnection((c) =>
      c.execute(
        `SELECT event_type, dedupe_key, payload FROM bns_outbox_event
          WHERE event_type = 'account.opened' AND JSON_VALUE(payload, '$.accountId') = :accountId`,
        { accountId: String(accountId) },
      ),
    );
    const row = events.rows[0];
    return handlers['account.opened']({ eventType: row.EVENT_TYPE, dedupeKey: row.DEDUPE_KEY, payload: JSON.parse(row.PAYLOAD) });
  }

  const pushDeliveries = async (userId) =>
    (
      await db.withConnection((c) =>
        c.execute(
          `SELECT d.attempt_no, d.status FROM bns_notification_delivery d JOIN bns_notification n ON n.notification_id = d.notification_id
            WHERE n.user_id = :userId AND d.channel = 'PUSH' ORDER BY d.attempt_no`,
          { userId },
        ),
      )
    ).rows.map((r) => `${r.ATTEMPT_NO}:${r.STATUS}`);

  const sender = (userId, provider) => createPushDeliveryService({ db, repository: notificationRepository, consent, sender: provider, clock, logger, onlyUserId: userId });

  beforeAll(async () => {
    ({ app, db, close, logger } = await createOracleTestApp({ envOverrides: { PUSH_ENABLED: 'true' }, clock }));
    handlers = createNotificationHandlers({ db, clock, pushEnabled: true });
    consent = createConsentService({ db, repository: consentRepository, clock });
  });
  afterAll(async () => {
    await close?.();
  });

  test('a notification is pushed to the phone with its own safe text and a stable message id', async () => {
    const budi = await customerWithPhone();
    const result = await deliverAccountOpened(budi.accountId);
    expect(result).toMatchObject({ notified: true, pushQueued: true });
    const provider = fakePushProvider();
    expect(await sender(budi.userId, provider).sendNext()).toMatchObject({ sent: true, devices: 1 });
    expect(provider.sent).toHaveLength(1);
    expect(provider.sent[0]).toMatchObject({ token: budi.pushToken, platform: 'ANDROID', messageId: pushMessageId(result.notificationId) });
    expect(provider.sent[0].title).toMatch(/simulasi|simulated/i);
    expect(await pushDeliveries(budi.userId)).toEqual(['1:SENT']);
    expect(await sender(budi.userId, provider).sendNext()).toBeNull();
  });

  test('a temporary failure is tried again; a token the provider rejects is switched off for good', async () => {
    const rina = await customerWithPhone();
    await deliverAccountOpened(rina.accountId);
    const provider = fakePushProvider();
    provider.failNext('UNAVAILABLE');
    expect(await sender(rina.userId, provider).sendNext()).toMatchObject({ sent: false, reason: 'TRANSIENT', retry: true });
    expect(await pushDeliveries(rina.userId)).toEqual(['1:FAILED', '2:QUEUED']);

    clock.advance(61_000); // attempt 2 waits one minute
    provider.failNext('TOKEN_INVALID');
    expect(await sender(rina.userId, provider).sendNext()).toMatchObject({ sent: false, reason: 'TOKEN_INVALID', retry: false });
    expect(await pushDeliveries(rina.userId)).toEqual(['1:FAILED', '2:FAILED']);
    const registration = await rina.api.get('/api/v1/me/push-registration');
    expect(registration.status).toBe(404); // INVALID is no longer the device's active token
    const row = await db.withConnection((c) =>
      c.execute('SELECT status, revoke_reason FROM bns_push_registration WHERE user_id = :userId', { userId: rina.userId }),
    );
    expect(row.rows[0]).toMatchObject({ STATUS: 'INVALID', REVOKE_REASON: 'INVALID_TOKEN' });
  });

  test('no push is queued without a registered phone, or when the user turned PUSH off', async () => {
    const sari = await newCustomer(app);
    const api = apiClient(app, sari.accessToken);
    const opened = await openPaperAccount(api);
    expect(await deliverAccountOpened(opened.accountId)).toMatchObject({ notified: true, pushQueued: false });

    const tono = await customerWithPhone();
    await tono.api.put('/api/v1/me/notification-preferences', { preferences: [{ category: 'ACCOUNT', channel: 'PUSH', enabled: false }] }).expect(200);
    expect(await deliverAccountOpened(tono.accountId)).toMatchObject({ notified: true, pushQueued: false });
    expect(await pushDeliveries(tono.userId)).toEqual([]);
  });
});
