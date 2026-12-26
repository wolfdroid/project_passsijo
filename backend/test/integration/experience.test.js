/**
 * Slice C1 against real Oracle: the account experience around trading.
 *
 *   - display preferences and consent / terms decisions (/me/preferences, /me/consents)
 *   - the terms gate: no paper account before the current terms are accepted
 *   - watchlists: ownership (AUTH-03), unique names and items, limits under concurrent requests
 *   - in-app notifications: once per event (JOB-02 local effect), language, read state, switches
 *   - support cases: customer ownership, INTERNAL notes hidden, the queue, assign/reply/resolve with audit
 *
 * Every test registers NEW customers, so earlier runs never change the expected results.
 * Run with: npm run test:integration (see oracleTestApp.js for the safety switch).
 */
import { randomUUID } from 'node:crypto';
import { createStaffProvisioning } from '../../src/modules/identity/staffProvisioning.js';
import { auditRepository } from '../../src/modules/ops/audit.repository.js';
import { createNotificationHandlers } from '../../src/workerJobs.js';
import { maskUsername } from '../../src/shared/text.js';
import { toDbTimestamp } from '../../src/shared/time.js';
import {
  acceptCurrentTerms,
  apiClient,
  completeRiskProfile,
  createOracleTestApp,
  describeOracle,
  newCustomer,
  openPaperAccount,
} from '../helpers/oracleTestApp.js';
import { signIn } from '../helpers/signIn.js';

const provisionStaffUser = createStaffProvisioning({ auditRepository });

describeOracle('Slice C1 account experience on Oracle', () => {
  let app;
  let db;
  let close;
  let services;

  beforeAll(async () => {
    // Many new customers sign up here; lift the per-IP sign-in limit (as hardening.test.js does).
    ({ app, db, close, services } = await createOracleTestApp({ envOverrides: { LOGIN_RATE_LIMIT_PER_15_MIN: '1000' } }));
  });

  afterAll(async () => {
    await close?.();
  });

  const customer = async () => {
    const user = await newCustomer(app, { acceptTerms: false });
    return { ...user, api: apiClient(app, user.accessToken) };
  };

  describe('preferences', () => {
    test('defaults first; a change keeps the fields it does not send', async () => {
      const { api } = await customer();
      const first = await api.get('/api/v1/me/preferences').expect(200);
      expect(first.body).toEqual({ languageCode: 'id', hideBalances: false, textScale: 1, theme: 'SYSTEM', compactLayout: false, updatedAt: null });

      await api.put('/api/v1/me/preferences', { languageCode: 'en', textScale: 1.25 }).expect(200);
      const saved = await api.put('/api/v1/me/preferences', { hideBalances: true }).expect(200);
      expect(saved.body).toEqual(expect.objectContaining({ languageCode: 'en', hideBalances: true, textScale: 1.25, theme: 'SYSTEM' }));
      expect((await api.get('/api/v1/me/preferences').expect(200)).body).toEqual(saved.body);
    });

    test('bad values and empty changes are refused', async () => {
      const { api } = await customer();
      for (const body of [{}, { textScale: 2 }, { textScale: 1.255 }, { theme: 'PINK' }, { languageCode: 'fr' }, { role: 'STAFF' }]) {
        const res = await api.put('/api/v1/me/preferences', body).expect(400);
        expect(res.body.error.code).toBe('VALIDATION_FAILED');
      }
    });
  });

  describe('consents and terms', () => {
    const consentOf = async (api, purposeCode) =>
      (await api.get('/api/v1/me/consents').expect(200)).body.data.find((c) => c.purposeCode === purposeCode);

    test('every current policy is listed; a new user has decided nothing', async () => {
      const { api } = await customer();
      const res = await api.get('/api/v1/me/consents').expect(200);
      expect(res.body.data.map((c) => c.purposeCode)).toEqual(expect.arrayContaining(['TERMS_ACCEPTANCE', 'PORTFOLIO_AI', 'MARKETING_COMMUNICATIONS']));
      expect(res.body.data.every((c) => c.status === 'NO_DECISION' && c.permitted === false)).toBe(true);
      expect(res.body.data.find((c) => c.purposeCode === 'TERMS_ACCEPTANCE')).toEqual(
        expect.objectContaining({ policyKind: 'TERMS', allowedActions: ['ACCEPT', 'DECLINE'] }),
      );
    });

    test('decisions are appended; the newest counts; repeating one adds nothing', async () => {
      const { api, userId } = await customer();
      const terms = await consentOf(api, 'TERMS_ACCEPTANCE');
      const accept = { purposeCode: 'TERMS_ACCEPTANCE', version: terms.version, action: 'ACCEPT' };

      const first = await api.post('/api/v1/me/consents', accept).expect(201);
      expect(first.body).toEqual(expect.objectContaining({ status: 'ACCEPTED', permitted: true }));
      const again = await api.post('/api/v1/me/consents', accept).expect(200);
      expect(again.body.lastDecision.consentEventId).toBe(first.body.lastDecision.consentEventId);

      await api.post('/api/v1/me/consents', { ...accept, action: 'DECLINE' }).expect(201);
      expect(await consentOf(api, 'TERMS_ACCEPTANCE')).toEqual(expect.objectContaining({ status: 'DECLINED', permitted: false }));

      const rows = await db.withConnection((c) =>
        c.execute('SELECT action, sequence_no FROM bns_consent_event WHERE user_id = :userId ORDER BY sequence_no', { userId }),
      );
      expect(rows.rows.map((r) => [r.ACTION, r.SEQUENCE_NO])).toEqual([['ACCEPT', '1'], ['DECLINE', '2']]);
    });

    test('wrong action for the kind, outdated version and unknown purpose are refused', async () => {
      const { api } = await customer();
      const marketing = await consentOf(api, 'MARKETING_COMMUNICATIONS');

      const wrongAction = await api.post('/api/v1/me/consents', { purposeCode: 'MARKETING_COMMUNICATIONS', version: marketing.version, action: 'ACCEPT' }).expect(400);
      expect(wrongAction.body.error.code).toBe('CONSENT_ACTION_NOT_ALLOWED');
      expect(wrongAction.body.error.details).toEqual([expect.objectContaining({ location: 'body', field: 'action', issue: 'NOT_ALLOWED' })]);

      const outdated = await api.post('/api/v1/me/consents', { purposeCode: 'MARKETING_COMMUNICATIONS', version: marketing.version + 1, action: 'GRANT' }).expect(409);
      expect(outdated.body.error).toEqual(expect.objectContaining({ code: 'POLICY_VERSION_OUTDATED', details: { currentVersion: marketing.version } }));

      await api.post('/api/v1/me/consents', { purposeCode: 'NEWSLETTER', version: 1, action: 'GRANT' }).expect(400);
    });

    test('decisions sent at the same moment still get distinct sequence numbers (the user row is locked)', async () => {
      const { api, userId } = await customer();
      const marketing = await consentOf(api, 'MARKETING_COMMUNICATIONS');
      const actions = ['GRANT', 'REVOKE', 'GRANT', 'REVOKE', 'GRANT', 'REVOKE'];
      await Promise.all(actions.map((action) => api.post('/api/v1/me/consents', { purposeCode: 'MARKETING_COMMUNICATIONS', version: marketing.version, action })));

      const rows = await db.withConnection((c) =>
        c.execute('SELECT sequence_no FROM bns_consent_event WHERE user_id = :userId ORDER BY sequence_no', { userId }),
      );
      const numbers = rows.rows.map((r) => Number(r.SEQUENCE_NO));
      expect(numbers).toEqual(numbers.map((_n, i) => i + 1)); // 1, 2, 3, ... with no gaps or repeats
      expect(numbers.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('terms gate on account opening', () => {
    test('no account before the current terms are accepted; the same key works after accepting', async () => {
      const { api, accessToken } = await customer();
      await completeRiskProfile(app, accessToken);
      const key = randomUUID();
      const refused = await api.post('/api/v1/applications', {}, key).expect(403);
      expect(refused.body.error.code).toBe('TERMS_NOT_ACCEPTED');

      // Declining is a decision too, but it does not open the gate.
      const terms = (await api.get('/api/v1/me/consents').expect(200)).body.data.find((c) => c.purposeCode === 'TERMS_ACCEPTANCE');
      await api.post('/api/v1/me/consents', { purposeCode: 'TERMS_ACCEPTANCE', version: terms.version, action: 'DECLINE' }).expect(201);
      expect((await api.post('/api/v1/applications', {}, key).expect(403)).body.error.code).toBe('TERMS_NOT_ACCEPTED');

      await acceptCurrentTerms(app, accessToken);
      const opened = await api.post('/api/v1/applications', {}, key).expect(201);
      expect(opened.body).toEqual(expect.objectContaining({ status: 'APPROVED', account: expect.objectContaining({ mode: 'PAPER', status: 'ACTIVE' }) }));
    });
  });

  describe('watchlists', () => {
    const BNSA = 1;
    const BMDK = 2;

    test('create, add (twice), list with quotes, remove, delete', async () => {
      const { api } = await customer();
      const list = await api.post('/api/v1/watchlists', { name: '  Bank favorit ' }).expect(201);
      expect(list.body).toEqual(expect.objectContaining({ name: 'Bank favorit', items: [] }));
      expect((await api.post('/api/v1/watchlists', { name: 'Bank favorit' }).expect(409)).body.error.code).toBe('WATCHLIST_NAME_TAKEN');

      const base = `/api/v1/watchlists/${list.body.watchlistId}/items`;
      const added = await api.post(base, { instrumentId: BNSA }).expect(201);
      expect(added.body).toEqual(expect.objectContaining({ instrumentId: BNSA, symbol: 'BNSA', sortOrder: 1 }));
      await api.post(base, { instrumentId: BNSA }).expect(200);
      await api.post(base, { instrumentId: BMDK }).expect(201);
      expect((await api.post(base, { instrumentId: 999999 }).expect(404)).body.error.code).toBe('INSTRUMENT_NOT_FOUND');

      const all = (await api.get('/api/v1/watchlists').expect(200)).body.data;
      expect(all).toHaveLength(1);
      expect(all[0].items.map((i) => [i.instrumentId, i.sortOrder])).toEqual([[BNSA, 1], [BMDK, 2]]);
      for (const item of all[0].items) {
        if (item.quote) expect(item.quote).toEqual(expect.objectContaining({ lastPrice: expect.stringMatching(/^\d+\.\d{2}$/), isStale: expect.any(Boolean) }));
      }

      await api.delete(`${base}/${BNSA}`).expect(204);
      await api.delete(`${base}/${BNSA}`).expect(204); // already gone: still fine
      expect((await api.get('/api/v1/watchlists').expect(200)).body.data[0].items.map((i) => i.instrumentId)).toEqual([BMDK]);

      await api.delete(`/api/v1/watchlists/${list.body.watchlistId}`).expect(204);
      expect((await api.get('/api/v1/watchlists').expect(200)).body.data).toEqual([]);
    });

    test("someone else's watchlist looks exactly like a missing one (AUTH-03)", async () => {
      const owner = await customer();
      const other = await customer();
      const list = await owner.api.post('/api/v1/watchlists', { name: 'Private' }).expect(201);
      const id = list.body.watchlistId;

      expect((await other.api.get('/api/v1/watchlists').expect(200)).body.data).toEqual([]);
      for (const res of [
        await other.api.post(`/api/v1/watchlists/${id}/items`, { instrumentId: BNSA }),
        await other.api.delete(`/api/v1/watchlists/${id}/items/${BNSA}`),
        await other.api.delete(`/api/v1/watchlists/${id}`),
        await other.api.delete('/api/v1/watchlists/999999999'),
      ]) {
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('WATCHLIST_NOT_FOUND');
      }
      // still the owner's, unchanged
      expect((await owner.api.get('/api/v1/watchlists').expect(200)).body.data).toHaveLength(1);
    });

    test('the list limit holds when many requests arrive at once', async () => {
      const { api } = await customer();
      const results = await Promise.all(Array.from({ length: 13 }, (_v, i) => api.post('/api/v1/watchlists', { name: `List ${i}` })));
      expect(results.filter((r) => r.status === 201)).toHaveLength(10);
      const refused = results.filter((r) => r.status === 409);
      expect(refused).toHaveLength(3);
      expect(refused.every((r) => r.body.error.code === 'WATCHLIST_LIMIT_REACHED')).toBe(true);
    });
  });

  describe('notifications', () => {
    /** Opens an account and returns its account.opened outbox event, shaped like a claimed event. */
    async function openAccountEvent(user) {
      await acceptCurrentTerms(app, user.accessToken);
      await completeRiskProfile(app, user.accessToken);
      const opened = await openPaperAccount(user.api, { label: 'Latihan' });
      const dedupeKey = `account.opened:${opened.accountId}`;
      const row = await db.withConnection((c) => c.execute('SELECT event_type, payload FROM bns_outbox_event WHERE dedupe_key = :dedupeKey', { dedupeKey }));
      return { accountId: opened.accountId, event: { eventType: row.rows[0].EVENT_TYPE, dedupeKey, payload: JSON.parse(row.rows[0].PAYLOAD) } };
    }

    test('an event becomes one notification in my language, even when delivered twice (JOB-02)', async () => {
      const user = await customer();
      await user.api.put('/api/v1/me/preferences', { languageCode: 'en' }).expect(200);
      const { accountId, event } = await openAccountEvent(user);

      expect(await services.notifications.notifyFromEvent(event)).toEqual({ notified: true, notificationId: expect.any(Number), emailQueued: false, inApp: true });
      expect(await services.notifications.notifyFromEvent(event)).toEqual({ notified: false, reason: 'DUPLICATE' });

      const list = (await user.api.get('/api/v1/notifications').expect(200)).body;
      expect(list).toEqual(expect.objectContaining({ total: 1, unreadCount: 1, page: 1 }));
      expect(list.data[0]).toEqual(
        expect.objectContaining({ type: 'ACCOUNT_APPROVED', category: 'ACCOUNT', title: 'Paper account ready', deepLink: `/accounts/${accountId}`, readAt: null }),
      );
      expect(list.data[0].body).toMatch(/simulated/);
    });

    test('read once keeps its time; read-all; unreadOnly; other users get 404', async () => {
      const user = await customer();
      const { event } = await openAccountEvent(user);
      await services.notifications.notifyFromEvent(event);
      const [item] = (await user.api.get('/api/v1/notifications').expect(200)).body.data;
      expect(item.title).toBe('Akun simulasi siap'); // default language is Bahasa Indonesia

      const read = await user.api.post(`/api/v1/notifications/${item.notificationId}/read`, {}).expect(200);
      expect(read.body.readAt).toEqual(expect.any(String));
      expect((await user.api.post(`/api/v1/notifications/${item.notificationId}/read`, {}).expect(200)).body.readAt).toBe(read.body.readAt);

      const unread = (await user.api.get('/api/v1/notifications?unreadOnly=true').expect(200)).body;
      expect(unread).toEqual(expect.objectContaining({ data: [], total: 0, unreadCount: 0 }));
      expect((await user.api.post('/api/v1/notifications/read-all', {}).expect(200)).body).toEqual({ updated: 0 });

      const other = await customer();
      const res = await other.api.post(`/api/v1/notifications/${item.notificationId}/read`, {}).expect(404);
      expect(res.body.error.code).toBe('NOTIFICATION_NOT_FOUND');
      expect((await other.api.get('/api/v1/notifications').expect(200)).body.total).toBe(0);
    });

    test('switches: required notices stay on, marketing needs consent, optional ones can be turned off', async () => {
      const { api } = await customer();
      const rows = (await api.get('/api/v1/me/notification-preferences').expect(200)).body.data;
      const row = (category, channel) => rows.find((r) => r.category === category && r.channel === channel);
      expect(row('ORDER', 'IN_APP')).toEqual(expect.objectContaining({ enabled: true, locked: true, deliveryAvailable: true }));
      expect(row('ORDER', 'PUSH')).toEqual(expect.objectContaining({ enabled: true, locked: false, deliveryAvailable: false }));
      expect(row('MARKETING', 'EMAIL')).toEqual(expect.objectContaining({ enabled: false, requiresConsent: 'MARKETING_COMMUNICATIONS', consentGiven: false }));
      expect(row('ORDER', 'EMAIL')).toBeUndefined();

      const locked = await api.put('/api/v1/me/notification-preferences', { preferences: [{ category: 'ORDER', channel: 'IN_APP', enabled: false }] }).expect(409);
      expect(locked.body.error.code).toBe('NOTIFICATION_REQUIRED');
      const notOffered = await api.put('/api/v1/me/notification-preferences', { preferences: [{ category: 'ORDER', channel: 'EMAIL', enabled: true }] }).expect(400);
      expect(notOffered.body.error.code).toBe('NOTIFICATION_CHANNEL_NOT_OFFERED');
      expect(notOffered.body.error.details).toEqual([expect.objectContaining({ location: 'body', field: 'preferences', issue: 'ORDER:EMAIL' })]);

      const saved = await api
        .put('/api/v1/me/notification-preferences', {
          preferences: [
            { category: 'RESEARCH', channel: 'IN_APP', enabled: false },
            { category: 'MARKETING', channel: 'IN_APP', enabled: true },
          ],
        })
        .expect(200);
      const after = (category, channel) => saved.body.data.find((r) => r.category === category && r.channel === channel);
      expect(after('RESEARCH', 'IN_APP').enabled).toBe(false);
      expect(after('MARKETING', 'IN_APP')).toEqual(expect.objectContaining({ enabled: true, consentGiven: false }));
    });
  });

  describe('support cases', () => {
    /** A new staff user with the SUPPORT role, signed in. */
    async function newAgent() {
      const username = `it.sup.${Date.now().toString(36)}.${Math.floor(Math.random() * 1e6)}`;
      const password = `agent-${randomUUID()}`;
      const passwordHash = await services.passwords.hash(password);
      await db.withTransaction((c) =>
        provisionStaffUser(c, { username, email: `${username}@it.bions.test`, passwordHash, roleCodes: ['SUPPORT'], reason: 'Integration test support agent', now: toDbTimestamp(new Date()), correlationId: `it-${username}`, operator: 'jest' }),
      );
      const login = await signIn(app, { username, password });
      return { username, userId: login.body.user.userId, api: apiClient(app, login.body.accessToken) };
    }
    const openCase = (api, extra = {}) =>
      api.post('/api/v1/support/cases', { subject: 'Order saya belum terisi', category: 'TRADING', message: 'Kenapa order BNSA saya belum terisi?', ...extra });

    test('a customer opens, reads and replies to their own case; others see nothing', async () => {
      const owner = await customer();
      const opened = await openCase(owner.api).expect(201);
      expect(opened.body).toEqual(
        expect.objectContaining({
          caseNumber: expect.stringMatching(/^SUP-\d{8}-[A-Z2-9]{6}$/),
          status: 'OPEN',
          priority: 'NORMAL',
          firstResponseDueAt: expect.any(String),
          messages: [expect.objectContaining({ authorType: 'CUSTOMER', body: 'Kenapa order BNSA saya belum terisi?' })],
        }),
      );
      expect(opened.body).not.toHaveProperty('customer');
      const id = opened.body.caseId;

      await owner.api.post(`/api/v1/support/cases/${id}/messages`, { body: 'Tambahan: order dibuat jam 09:15.' }).expect(201);
      const list = (await owner.api.get('/api/v1/support/cases').expect(200)).body;
      expect(list).toEqual(expect.objectContaining({ total: 1, data: [expect.objectContaining({ caseId: id })] }));
      expect((await owner.api.get(`/api/v1/support/cases/${id}`).expect(200)).body.messages).toHaveLength(2);

      const other = await customer();
      expect((await other.api.get(`/api/v1/support/cases/${id}`).expect(404)).body.error.code).toBe('CASE_NOT_FOUND');
      expect((await other.api.post(`/api/v1/support/cases/${id}/messages`, { body: 'hello' }).expect(404)).body.error.code).toBe('CASE_NOT_FOUND');
      expect((await other.api.get('/api/v1/support/cases').expect(200)).body.total).toBe(0);
      // a case about someone else's order is refused
      expect((await openCase(other.api, { orderId: 999999999 }).expect(404)).body.error.code).toBe('ORDER_NOT_FOUND');
    });

    test('at most five open cases per customer, even when sent at once', async () => {
      const { api } = await customer();
      const results = await Promise.all(Array.from({ length: 7 }, () => openCase(api)));
      expect(results.filter((r) => r.status === 201)).toHaveLength(5);
      expect(results.filter((r) => r.status === 409).every((r) => r.body.error.code === 'TOO_MANY_OPEN_CASES')).toBe(true);
    });

    test('staff: queue, assign once, internal notes stay internal, reply notifies, resolve is audited', async () => {
      const owner = await customer();
      const id = (await openCase(owner.api).expect(201)).body.caseId;
      const [alice, bob] = [await newAgent(), await newAgent()];

      // Customers cannot use staff routes; staff routes need the SUPPORT (or ADMIN) role.
      expect((await owner.api.get('/api/v1/staff/support/cases').expect(403)).body.error.code).toBe('STAFF_ONLY');

      const queue = (await alice.api.get('/api/v1/staff/support/cases?scope=queue&pageSize=100').expect(200)).body;
      expect(queue.scope).toBe('queue');
      const { customer: masked, messages } = (await alice.api.get(`/api/v1/staff/support/cases/${id}`).expect(200)).body;
      expect([masked.username, messages[0].authorUsername]).toEqual([maskUsername(owner.username), maskUsername(owner.username)]);
      const reveal = { source: 'SUPPORT_CASE', sourceId: id, userId: masked.userId };
      expect((await alice.api.post('/api/v1/staff/username-reveals', reveal).expect(200)).body).toEqual({ userId: masked.userId, username: owner.username });
      const revealed = await db.withConnection((c) =>
        c.execute("SELECT actor_user_id FROM bns_audit_event WHERE action = 'PERSONAL_DATA_REVEALED' AND resource_type = 'app_user' AND resource_key = :id", { id: String(masked.userId) }),
      );
      expect(revealed.rows.map((r) => Number(r.ACTOR_USER_ID))).toEqual([alice.userId]);

      // Alice and Bob both try to take the case at the same moment: exactly one wins.
      const tries = await Promise.all([alice, bob].map((agent) => agent.api.post(`/api/v1/staff/support/cases/${id}/assign`, {})));
      expect(tries.map((r) => r.status).sort()).toEqual([200, 409]);
      const winner = tries[0].status === 200 ? alice : bob;
      const loser = winner === alice ? bob : alice;
      expect(tries.find((r) => r.status === 409).body.error.code).toBe('CASE_NOT_ASSIGNABLE');

      // The other agent no longer sees it and cannot reply.
      expect((await loser.api.get(`/api/v1/staff/support/cases/${id}`).expect(404)).body.error.code).toBe('CASE_NOT_FOUND');
      expect((await winner.api.get('/api/v1/staff/support/cases?scope=mine').expect(200)).body.data.map((c) => c.caseId)).toContain(id);

      await winner.api.post(`/api/v1/staff/support/cases/${id}/messages`, { body: 'Cek log order: harga di luar rentang.', visibility: 'INTERNAL' }).expect(201);
      const replied = await winner.api.post(`/api/v1/staff/support/cases/${id}/messages`, { body: 'Harga limit Anda di bawah harga pasar.', visibility: 'CUSTOMER' }).expect(201);
      expect(replied.body.firstRespondedAt).toEqual(expect.any(String));
      expect(replied.body.messages.map((m) => m.visibility)).toEqual(['CUSTOMER', 'INTERNAL', 'CUSTOMER']);

      const seenByCustomer = (await owner.api.get(`/api/v1/support/cases/${id}`).expect(200)).body;
      expect(seenByCustomer.status).toBe('ASSIGNED');
      expect(seenByCustomer.messages.map((m) => m.authorType)).toEqual(['CUSTOMER', 'STAFF']);
      expect(JSON.stringify(seenByCustomer)).not.toMatch(/Cek log order|it\.sup\./);

      const resolved = await winner.api.post(`/api/v1/staff/support/cases/${id}/resolve`, { note: 'Silakan ubah harga limit Anda. Kasus ditutup.' }).expect(200);
      expect(resolved.body).toEqual(expect.objectContaining({ status: 'RESOLVED', resolvedAt: expect.any(String) }));
      expect((await owner.api.post(`/api/v1/support/cases/${id}/messages`, { body: 'Terima kasih' }).expect(409)).body.error.code).toBe('CASE_CLOSED');
      expect((await winner.api.post(`/api/v1/staff/support/cases/${id}/resolve`, { note: 'Sekali lagi ditutup.' }).expect(409)).body.error.code).toBe('CASE_NOT_ASSIGNED_TO_YOU');

      // Audit: who assigned and resolved, without the message text.
      const audit = await db.withConnection((c) =>
        c.execute("SELECT action, actor_user_id, metadata_redacted FROM bns_audit_event WHERE resource_type = 'support_case' AND resource_key = :id ORDER BY audit_event_id", { id: String(id) }),
      );
      expect(audit.rows.map((r) => [r.ACTION, Number(r.ACTOR_USER_ID)])).toEqual([['SUPPORT_CASE_ASSIGNED', winner.userId], ['SUPPORT_CASE_RESOLVED', winner.userId]]);
      expect(audit.rows.map((r) => r.METADATA_REDACTED).join(' ')).not.toMatch(/harga limit/i);

      // The reply and the resolution reach the customer as notifications that do not repeat the text.
      const events = await db.withConnection((c) =>
        c.execute("SELECT event_type, dedupe_key, payload FROM bns_outbox_event WHERE aggregate_type = 'support_case' AND aggregate_key = :id ORDER BY outbox_event_id", { id: String(id) }),
      );
      expect(events.rows.map((r) => r.EVENT_TYPE)).toEqual(['support.replied', 'support.resolved']);
      const handlers = createNotificationHandlers({ db, clock: { now: () => new Date() } });
      for (const row of events.rows) await handlers[row.EVENT_TYPE]({ eventType: row.EVENT_TYPE, dedupeKey: row.DEDUPE_KEY, payload: JSON.parse(row.PAYLOAD) });
      const notes = (await owner.api.get('/api/v1/notifications').expect(200)).body.data;
      expect(notes.map((n) => n.type)).toEqual(['SUPPORT_REPLY', 'SUPPORT_REPLY']);
      expect(notes.every((n) => n.deepLink === `/support/cases/${id}` && !/harga limit/i.test(n.body))).toBe(true);
    });
  });
});
