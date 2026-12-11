/**
 * Slice C2 against real Oracle: e-mail copies of notifications, with a fake mail server.
 *
 * Covers: an e-mail is queued once with its notification (however often the event is delivered),
 * only to a verified address; the switch is checked again right before sending; a temporary SMTP
 * error waits for its retry time; and the JOB-02 caveat: when the database update after a
 * successful send is lost, the e-mail is sent again, with the same Message-ID.
 *
 * The test clock is shared by the handlers and the sender. Each sender only looks at its own
 * user's e-mails (`onlyUserId`), so rows left by other runs do not matter. No real SMTP server is
 * needed: the mailer is a fake with the same `send` shape as shared/mailer.js.
 */
import request from 'supertest';
import { consentRepository } from '../../src/modules/consent/consent.repository.js';
import { createConsentService } from '../../src/modules/consent/consent.service.js';
import { EMAIL_SEND_LEASE_SECONDS } from '../../src/modules/notification/email.rules.js';
import { createEmailDeliveryService } from '../../src/modules/notification/email.service.js';
import { notificationRepository } from '../../src/modules/notification/notification.repository.js';
import { createFixedClock } from '../../src/shared/clock.js';
import { toDbTimestamp } from '../../src/shared/time.js';
import { auditRepository } from '../../src/modules/ops/audit.repository.js';
import { createNotificationHandlers } from '../../src/workerJobs.js';
import {
  acceptCurrentTerms,
  apiClient,
  completeRiskProfile,
  createOracleTestApp,
  describeOracle,
  openPaperAccount,
  TEST_CUSTOMER_PASSWORD,
} from '../helpers/oracleTestApp.js';
import { signIn } from '../helpers/signIn.js';

/** A mail server stand-in: records what it accepted; `failNext(error)` makes the next send fail. */
function fakeMailer() {
  const failures = [];
  const sent = [];
  return {
    sent,
    failNext: (error) => failures.push(error),
    async send(message) {
      const failure = failures.shift();
      if (failure) throw failure;
      sent.push(message);
      return { messageId: message.messageId };
    },
  };
}

describeOracle('Slice C2 e-mail on Oracle', () => {
  const clock = createFixedClock('2026-12-02T00:00:00.000Z');
  let app;
  let db;
  let close;
  let logger;
  let handlers;
  let consent;

  /** A new customer with an e-mail address, optionally verified, who has opened an account. */
  async function customer({ verified }) {
    const username = `it.mail.${Date.now().toString(36)}.${Math.floor(Math.random() * 1e6)}`;
    const email = `${username}@example.com`;
    const password = TEST_CUSTOMER_PASSWORD;
    await request(app).post('/api/v1/auth/register').send({ username, password, email }).expect(201);
    const login = await signIn(app, { username, password });
    const { userId } = login.body.user;
    await acceptCurrentTerms(app, login.body.accessToken);
    await completeRiskProfile(app, login.body.accessToken);
    // The first sign-in code proves the address works, so it is verified now (slice E1). For a
    // customer whose address must count as unverified, the test clears that again.
    if (!verified) {
      await db.withTransaction((c) => c.execute('UPDATE bns_app_users SET email_verified_at = NULL WHERE user_id = :userId', { userId }));
    }
    const api = apiClient(app, login.body.accessToken);
    const opened = await openPaperAccount(api);
    return { userId, email, api, accountId: opened.accountId };
  }

  /** Delivers the user's account.opened event to the notification handlers (like the dispatcher). */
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

  const deliveries = async (userId) =>
    (
      await db.withConnection((c) =>
        c.execute(
          `SELECT d.attempt_no, d.status, d.provider_message_id, CASE WHEN d.sent_at IS NULL THEN 0 ELSE 1 END AS has_sent_at
             FROM bns_notification_delivery d JOIN bns_notification n ON n.notification_id = d.notification_id
            WHERE n.user_id = :userId AND d.channel = 'EMAIL' ORDER BY d.attempt_no`,
          { userId },
        ),
      )
    ).rows.map((r) => ({ attemptNo: Number(r.ATTEMPT_NO), status: r.STATUS, providerMessageId: r.PROVIDER_MESSAGE_ID, hasSentAt: r.HAS_SENT_AT === '1' }));

  const sender = (userId, mailer, repository = notificationRepository) =>
    createEmailDeliveryService({ db, repository, consent, mailer, clock, logger, auditRepository, onlyUserId: userId });

  beforeAll(async () => {
    ({ app, db, close, logger } = await createOracleTestApp({ envOverrides: { EMAIL_ENABLED: 'true' }, clock }));
    handlers = createNotificationHandlers({ db, clock, emailEnabled: true });
    consent = createConsentService({ db, repository: consentRepository, clock });
  });

  afterAll(async () => {
    await close?.();
  });

  test('queued once with its notification; a temporary SMTP error waits for its retry time', async () => {
    const budi = await customer({ verified: true });
    const first = await deliverAccountOpened(budi.accountId);
    expect(first).toMatchObject({ notified: true, emailQueued: true });
    expect(await deliverAccountOpened(budi.accountId)).toEqual({ notified: false, reason: 'DUPLICATE' });
    expect(await deliveries(budi.userId)).toEqual([{ attemptNo: 1, status: 'QUEUED', providerMessageId: null, hasSentAt: false }]);

    const mailer = fakeMailer();
    mailer.failNext(Object.assign(new Error('4.3.2 try again later'), { responseCode: 421 }));
    const service = sender(budi.userId, mailer);
    expect(await service.sendNext()).toMatchObject({ sent: false, reason: 'TRANSIENT', retry: true });
    expect(await service.sendNext()).toBeNull(); // attempt 2 waits one minute

    clock.advance(61_000);
    expect(await service.sendNext()).toMatchObject({ sent: true });
    const messageId = `<bions-notification-${first.notificationId}@bions.example>`;
    expect(mailer.sent).toEqual([expect.objectContaining({ to: budi.email, messageId, subject: expect.stringMatching(/^\[SIMULASI\] /) })]);
    expect(await deliveries(budi.userId)).toEqual([
      { attemptNo: 1, status: 'FAILED', providerMessageId: null, hasSentAt: false },
      { attemptNo: 2, status: 'SENT', providerMessageId: messageId, hasSentAt: true },
    ]);
    expect(await service.sendNext()).toBeNull();
  });

  test('an unverified address gets no e-mail, only the in-app notification', async () => {
    const rina = await customer({ verified: false });
    expect(await deliverAccountOpened(rina.accountId)).toMatchObject({ notified: true, emailQueued: false });
    expect(await deliveries(rina.userId)).toEqual([]);
  });

  test('switching e-mail off after it was queued stops it: checked right before sending', async () => {
    const sari = await customer({ verified: true });
    expect(await deliverAccountOpened(sari.accountId)).toMatchObject({ emailQueued: true });

    const prefs = await sari.api.get('/api/v1/me/notification-preferences').expect(200);
    expect(prefs.body.data.find((p) => p.category === 'ACCOUNT' && p.channel === 'EMAIL')).toMatchObject({ enabled: true, locked: false, deliveryAvailable: true });
    await sari.api.put('/api/v1/me/notification-preferences', { preferences: [{ category: 'ACCOUNT', channel: 'EMAIL', enabled: false }] }).expect(200);

    const mailer = fakeMailer();
    expect(await sender(sari.userId, mailer).sendNext()).toMatchObject({ sent: false, reason: 'SWITCHED_OFF' });
    expect(mailer.sent).toEqual([]);
    expect((await deliveries(sari.userId)).map((d) => d.status)).toEqual(['FAILED']);
  });

  test('a hard bounce (550 5.1.1) stops further e-mail: the address no longer counts as verified', async () => {
    const dodi = await customer({ verified: true });
    expect(await deliverAccountOpened(dodi.accountId)).toMatchObject({ emailQueued: true });
    const mailer = fakeMailer();
    mailer.failNext(Object.assign(new Error('550 5.1.1 <x@example.com>: user unknown'), { responseCode: 550, response: '550 5.1.1 user unknown' }));
    expect(await sender(dodi.userId, mailer).sendNext()).toMatchObject({ sent: false, reason: 'PERMANENT', retry: false, addressBounced: true });
    const user = await db.withConnection((c) => c.execute('SELECT email_verified_at FROM bns_app_users WHERE user_id = :userId', { userId: dodi.userId }));
    expect(user.rows[0].EMAIL_VERIFIED_AT).toBeNull();
    const audit = await db.withConnection((c) => c.execute("SELECT COUNT(*) AS n FROM bns_audit_event WHERE action = 'EMAIL_ADDRESS_BOUNCED' AND resource_key = :userId", { userId: String(dodi.userId) }));
    expect(Number(audit.rows[0].N)).toBe(1);
  });

  test('JOB-02 caveat: if the update after a successful send is lost, the next attempt sends it again with the same Message-ID', async () => {
    const tono = await customer({ verified: true });
    const { notificationId } = await deliverAccountOpened(tono.accountId);
    const mailer = fakeMailer();
    // The mail server accepts the e-mail, then the database update fails (as if the process died).
    const lostUpdate = {
      ...notificationRepository,
      finishDelivery: async () => {
        throw Object.assign(new Error('connection lost'), { code: 'TEST_LOST_UPDATE' });
      },
    };
    await expect(sender(tono.userId, mailer, lostUpdate).sendNext()).rejects.toMatchObject({ code: 'TEST_LOST_UPDATE' });
    // Still QUEUED with its "send started" mark, so no other worker takes it during the lease.
    expect(await deliveries(tono.userId)).toEqual([{ attemptNo: 1, status: 'QUEUED', providerMessageId: null, hasSentAt: true }]);
    expect(await sender(tono.userId, mailer).sendNext()).toBeNull();

    // Once the mark is older than the lease, the attempt counts as interrupted, and the next attempt sends it again.
    clock.advance((EMAIL_SEND_LEASE_SECONDS + 1) * 1000);
    expect(await sender(tono.userId, mailer).sendNext()).toMatchObject({ sent: false, reason: 'INTERRUPTED', retry: true });
    clock.advance(60_000);
    expect(await sender(tono.userId, mailer).sendNext()).toMatchObject({ sent: true });
    expect(mailer.sent).toHaveLength(2);
    expect(new Set(mailer.sent.map((m) => m.messageId))).toEqual(new Set([`<bions-notification-${notificationId}@bions.example>`]));
    expect((await deliveries(tono.userId)).map((d) => d.status)).toEqual(['FAILED', 'SENT']);
    // The in-app notification was never duplicated.
    const inbox = await tono.api.get('/api/v1/notifications').expect(200);
    expect(inbox.body.data.filter((n) => n.type === 'ACCOUNT_APPROVED')).toHaveLength(1);
  });

  test('the queue time is the worker clock, so a retry is due exactly one minute later', async () => {
    const wati = await customer({ verified: true });
    const { notificationId } = await deliverAccountOpened(wati.accountId);
    const mailer = fakeMailer();
    mailer.failNext(Object.assign(new Error('connection refused'), { code: 'ECONNECTION' }));
    const service = sender(wati.userId, mailer);
    await service.sendNext();
    const queuedAt = clock.now();
    clock.advance(59_000);
    expect(await service.sendNext()).toBeNull();
    clock.advance(1_000);
    expect(await service.sendNext()).toMatchObject({ sent: true });
    const row = await db.withConnection((c) =>
      c.execute(
        `SELECT TO_CHAR(created_at, 'YYYY-MM-DD"T"HH24:MI:SS.FF3"Z"') AS created_at FROM bns_notification_delivery
          WHERE notification_id = :notificationId AND attempt_no = 2`,
        { notificationId },
      ),
    );
    expect(row.rows[0].CREATED_AT).toBe(toDbTimestamp(queuedAt));
  });
});
