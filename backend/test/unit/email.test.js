/**
 * E-mail delivery (slice C2): the pure rules, and the send step with a fake repository and mailer.
 * The real SQL (due times, SKIP LOCKED, the JOB-02 duplicate caveat) is covered by
 * test/integration/email.test.js.
 */
import { createEmailDeliveryJob } from '../../src/modules/notification/email.job.js';
import { classifyMailError, EMAIL_SEND_LEASE_SECONDS, emailMessageId, emailRetryDelaySeconds, isAddressRejected, MAX_EMAIL_ATTEMPTS, renderEmail } from '../../src/modules/notification/email.rules.js';
import { createEmailDeliveryService } from '../../src/modules/notification/email.service.js';
import { preferenceMatrix } from '../../src/modules/notification/notification.rules.js';
import { createFixedClock } from '../../src/shared/clock.js';
import { smtpFor } from '../../src/shared/mailer.js';

describe('rules', () => {
  test('SMTP 5xx and bad envelopes are permanent; 4xx and connection trouble are worth a retry', () => {
    expect(classifyMailError({ responseCode: 550 })).toBe('PERMANENT');
    expect(classifyMailError({ responseCode: 553, code: 'EENVELOPE' })).toBe('PERMANENT');
    expect(classifyMailError({ code: 'EENVELOPE' })).toBe('PERMANENT');
    expect(classifyMailError({ responseCode: 421 })).toBe('TRANSIENT');
    expect(classifyMailError({ code: 'ECONNECTION' })).toBe('TRANSIENT');
    expect(classifyMailError({ code: 'ETIMEDOUT' })).toBe('TRANSIENT');
    expect(classifyMailError(new Error('surprise'))).toBe('TRANSIENT');
  });

  test('made-up addresses go to the test mailbox, all others to the real mail server', () => {
    const smtp = { host: 'smtp.real', port: 465, secure: true };
    const hosts = (testMailboxHost, addresses) => addresses.map((to) => smtpFor(to, { smtp, testMailboxHost }).host);
    const madeUp = ['a@example.com', 'a@mail.example.org', 'a@bions.example', 'a@bions.test'];
    expect(new Set(hosts('mailpit', madeUp))).toEqual(new Set(['mailpit']));
    expect(new Set(hosts('mailpit', ['a@gmail.com', 'a@myexample.com', 'a@example.com.id', 'a@test.id']))).toEqual(new Set(['smtp.real']));
    expect(new Set(hosts('', madeUp))).toEqual(new Set(['smtp.real']));
  });

  test('retries wait 1, 2, 4 … minutes, at most one hour; one Message-ID per notification', () => {
    expect([1, 2, 3, 4, 7, 8].map(emailRetryDelaySeconds)).toEqual([60, 120, 240, 480, 3600, 3600]);
    expect(emailMessageId(42)).toBe('<bions-notification-42@bions.example>');
  });

  test('the e-mail says SIMULATED, keeps the safe in-app text, and has a one-line subject', () => {
    const id = renderEmail({ title: 'Dokumen siap\r\nBcc: x@example.com', body: 'Laporan bulanan 2026-11 siap diunduh (simulasi).', deepLink: '/documents/7', language: 'id' });
    expect(id.subject).toBe('[SIMULASI] Dokumen siap Bcc: x@example.com');
    expect(id.text).toContain('Laporan bulanan 2026-11 siap diunduh (simulasi).');
    expect(id.text).toContain('Buka di aplikasi BIONS: /documents/7');
    expect(id.text).toContain('e-mail SIMULASI');
    const en = renderEmail({ title: 'Ready', body: 'Body', deepLink: null, language: 'en' });
    expect(en.text).toContain('SIMULATED e-mail');
    expect(en.text).not.toContain('Open in the BIONS app');
    expect(en.subject).toBe('[SIMULATED] Ready');
    // SIMULATED is said once, at the front.
    expect(renderEmail({ title: 'Laporan bulanan siap (SIMULASI)', body: 'x', deepLink: null, language: 'id' }).subject).toBe('[SIMULASI] Laporan bulanan siap');
    expect(renderEmail({ title: 'Trade settled (SIMULATED)', body: 'x', deepLink: null, language: 'en' }).subject).toBe('[SIMULATED] Trade settled');
  });

  test('the switch list says which channels are really delivered', () => {
    const types = [{ category: 'ACCOUNT', deliveryRequirement: 'REQUIRED_SERVICE', requiredConsentPurpose: null, allowedChannels: ['IN_APP', 'PUSH', 'EMAIL'] }];
    const rows = preferenceMatrix(types, new Map(), new Map(), ['IN_APP', 'EMAIL']);
    expect(rows.map((r) => [r.channel, r.deliveryAvailable, r.locked])).toEqual([
      ['IN_APP', true, true],
      ['PUSH', false, false],
      ['EMAIL', true, false],
    ]);
    expect(preferenceMatrix(types, new Map(), new Map()).find((r) => r.channel === 'EMAIL').deliveryAvailable).toBe(false);
  });
});

describe('sending', () => {
  const ACCOUNT_TYPE = { code: 'ACCOUNT_APPROVED', category: 'ACCOUNT', deliveryRequirement: 'REQUIRED_SERVICE', requiredConsentPurpose: null, allowedChannels: ['IN_APP', 'PUSH', 'EMAIL'] };

  /** A tiny in-memory stand-in for the delivery table and the user. */
  function setup({ contact = { status: 'ACTIVE', email: 'budi.sim@example.com', verified: true }, saved = new Map(), mailer } = {}) {
    const rows = [{ deliveryId: 1, notificationId: 9, attemptNo: 1, status: 'QUEUED', createdAt: '2026-12-03T00:00:00.000Z', sentAt: null }];
    const repository = {
      async claimNextEmail(_c, { now, staleBefore }) {
        const row = rows.find((r) => r.status === 'QUEUED' && r.createdAt <= now && (r.sentAt === null || r.sentAt < staleBefore));
        if (!row) return null;
        const interrupted = row.sentAt !== null;
        if (!interrupted) row.sentAt = now;
        return { ...row, interrupted, claimedAt: row.sentAt, userId: 1, title: 'Akun disetujui', body: 'Akun simulasi Anda siap.', deepLink: '/accounts/1', type: ACCOUNT_TYPE };
      },
      emailContact: async () => contact,
      markEmailBounced: async () => true,
      listPreferences: async () => saved,
      findLanguage: async () => 'id',
      async finishDelivery(_c, { deliveryId, status, providerMessageId = null, claimedAt = null }) {
        const row = rows.find((r) => r.deliveryId === deliveryId);
        if (row.status !== 'QUEUED' || (claimedAt !== null && row.sentAt !== claimedAt)) return false;
        Object.assign(row, { status, providerMessageId });
        return true;
      },
      async queueDelivery(_c, { notificationId, attemptNo, createdAt }) {
        rows.push({ deliveryId: rows.length + 1, notificationId, attemptNo, status: 'QUEUED', createdAt, sentAt: null });
      },
    };
    // Counts open transactions, so a test can prove the e-mail is sent with none open.
    const db = {
      open: 0,
      async withTransaction(work) {
        db.open += 1;
        try {
          return await work({});
        } finally {
          db.open -= 1;
        }
      },
    };
    const consent = { isPermitted: async () => true };
    const clock = createFixedClock('2026-12-03T00:00:00.000Z');
    const service = createEmailDeliveryService({ db, repository, consent, mailer, clock });
    return { rows, service, clock, db };
  }

  test('a verified address gets the e-mail with the fixed Message-ID; the row becomes SENT', async () => {
    const sent = [];
    const { rows, service } = setup({ mailer: { send: async (m) => (sent.push(m), { messageId: m.messageId }) } });
    const job = createEmailDeliveryJob({ service });
    expect(await job.run()).toEqual({ emailsSent: 1, emailsFailed: 0 });
    expect(sent).toEqual([expect.objectContaining({ to: 'budi.sim@example.com', subject: '[SIMULASI] Akun disetujui', messageId: '<bions-notification-9@bions.example>' })]);
    expect(rows[0]).toMatchObject({ status: 'SENT', providerMessageId: '<bions-notification-9@bions.example>' });
  });

  test('the rules are checked again right before sending: switched off or unverified means no e-mail', async () => {
    let sends = 0;
    const mailer = { send: async () => { sends += 1; return { messageId: 'x' }; } };
    const off = setup({ mailer, saved: new Map([['ACCOUNT:EMAIL', false]]) });
    expect(await off.service.sendNext()).toEqual({ deliveryId: 1, sent: false, reason: 'SWITCHED_OFF' });
    expect(off.rows[0].status).toBe('FAILED');
    const unverified = setup({ mailer, contact: { status: 'ACTIVE', email: 'x@example.com', verified: false } });
    expect((await unverified.service.sendNext()).reason).toBe('EMAIL_NOT_VERIFIED');
    const closed = setup({ mailer, contact: { status: 'CLOSED', email: 'x@example.com', verified: true } });
    expect((await closed.service.sendNext()).reason).toBe('USER_NOT_ACTIVE');
    expect(sends).toBe(0);
  });

  test('a temporary failure queues the next attempt, up to the limit; a permanent one does not', async () => {
    const busy = setup({ mailer: { send: async () => Promise.reject(Object.assign(new Error('try later'), { responseCode: 421 })) } });
    for (let i = 0; i < MAX_EMAIL_ATTEMPTS + 2; i += 1) await busy.service.sendNext();
    expect(busy.rows.map((r) => [r.attemptNo, r.status])).toEqual([
      [1, 'FAILED'],
      [2, 'FAILED'],
      [3, 'FAILED'],
      [4, 'FAILED'],
      [5, 'FAILED'],
    ]);

    const refused = setup({ mailer: { send: async () => Promise.reject(Object.assign(new Error('no such user'), { responseCode: 550 })) } });
    expect(await refused.service.sendNext()).toEqual({ deliveryId: 1, sent: false, reason: 'PERMANENT', retry: false, addressBounced: true });
    expect(refused.rows).toHaveLength(1);
  });

  test('the e-mail is sent with no database transaction open (guide 16.2)', async () => {
    const openDuringSend = [];
    const mailer = { send: async (m) => (openDuringSend.push(ctx.db.open), { messageId: m.messageId }) };
    const ctx = setup({ mailer });
    expect(await ctx.service.sendNext()).toEqual({ deliveryId: 1, sent: true });
    expect(openDuringSend).toEqual([0]);
  });

  test('a worker that stopped mid-send: after the lease the attempt ends INTERRUPTED and the next one is queued', async () => {
    const sent = [];
    const ctx = setup({ mailer: { send: async (m) => (sent.push(m), { messageId: m.messageId }) } });
    ctx.rows[0].sentAt = '2026-12-02T23:56:00.000Z'; // claimed 4 minutes ago, never finished
    expect(await ctx.service.sendNext()).toBeNull(); // still inside the 5-minute lease
    ctx.clock.advance(EMAIL_SEND_LEASE_SECONDS * 1000);
    expect(await ctx.service.sendNext()).toEqual({ deliveryId: 1, sent: false, reason: 'INTERRUPTED', retry: true });
    expect(ctx.rows.map((r) => [r.attemptNo, r.status])).toEqual([[1, 'FAILED'], [2, 'QUEUED']]);
    expect(sent).toEqual([]);
  });

  test('a send whose claim was taken over does not overwrite the newer result', async () => {
    const ctx = setup({
      mailer: {
        send: async (m) => {
          ctx.rows[0].sentAt = '2026-12-03T00:10:00.000Z'; // another worker re-claimed it meanwhile
          return { messageId: m.messageId };
        },
      },
    });
    expect(await ctx.service.sendNext()).toEqual({ deliveryId: 1, sent: true });
    expect(ctx.rows[0].status).toBe('QUEUED');
  });
});

describe('hard bounces', () => {
  test('550/551/553 and 5.1.x mean the address itself is refused; other 5xx do not', () => {
    expect(isAddressRejected({ responseCode: 550 })).toBe(true);
    expect(isAddressRejected({ responseCode: 554, response: '554 5.1.2 bad destination domain' })).toBe(true);
    expect(isAddressRejected({ responseCode: 552, response: '552 5.3.4 message too big' })).toBe(false);
    expect(isAddressRejected({ responseCode: 421 })).toBe(false);
  });
});
