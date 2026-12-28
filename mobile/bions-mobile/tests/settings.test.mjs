import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.EXPO_PUBLIC_API_BASE_URL = 'http://api.test';
const { useAuthStore } = await import('../src/store/useAuthStore.js');
const { usePreferencesStore } = await import('../src/store/usePreferencesStore.js');
const me = await import('../src/services/meService.js');
const support = await import('../src/services/supportService.js');
const onboarding = await import('../src/services/onboardingService.js');
const s = await import('../src/utils/support.js');
const c = await import('../src/utils/consents.js');
const o = await import('../src/utils/onboarding.js');

const realFetch = globalThis.fetch;
let calls;
const json = (status, body) => new Response(JSON.stringify(body), { status });
function fakeFetch(handler) {
  globalThis.fetch = async (url, init) => {
    const path = String(url).replace('http://api.test/api/v1', '');
    calls.push({
      path,
      method: init.method,
      headers: init.headers,
      body: init.body ? JSON.parse(init.body) : undefined,
    });
    return handler(path, init);
  };
}

beforeEach(() => {
  calls = [];
  useAuthStore.setState({ status: 'signedIn', accessToken: 'tok', user: { userId: 1 } });
  usePreferencesStore.getState().reset();
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

test('support status: answered, waiting, closed (frame A8)', () => {
  const base = { openedAt: '2026-12-08T02:00:00Z', firstRespondedAt: null, resolvedAt: null };
  assert.deepEqual(
    [s.supportStatus({ ...base, status: 'OPEN' }).label, s.supportStatus({ ...base, status: 'OPEN' }).line],
    ['Menunggu', 'Dibuka 8 Des 2026'],
  );
  const answered = s.supportStatus({ ...base, status: 'ASSIGNED', firstRespondedAt: '2026-12-09T02:00:00Z' });
  assert.deepEqual([answered.label, answered.line, answered.open], ['Dibalas', 'Dibalas tim, 9 Des 2026', true]);
  const closed = s.supportStatus({ ...base, status: 'CLOSED', resolvedAt: '2026-12-02T02:00:00Z' });
  assert.deepEqual([closed.label, closed.line, closed.open], ['Selesai', 'Ditutup 2 Des 2026', false]);
});

test('new case check: subject ≥ 5, topic, message', () => {
  assert.deepEqual(s.checkNewCase({ subject: 'Order belum terisi', category: 'TRADING', message: 'Kenapa?' }), {});
  const issues = s.checkNewCase({ subject: 'Hai', category: null, message: ' ' });
  assert.ok(issues.subject && issues.category && issues.message);
  const emoji = s.checkNewCase({ subject: '😀'.repeat(101), category: 'AI', message: '😀'.repeat(1001) });
  assert.deepEqual(Object.keys(emoji), ['subject', 'message'], 'the server counts bytes too');
});

test('support calls: list paging, create body, message body', async () => {
  fakeFetch(() => json(201, { caseId: 4, messages: [] }));
  await support.listCases({ page: 2, pageSize: 20 });
  assert.equal(calls[0].path, '/support/cases?page=2&pageSize=20');
  await support.createCase({ subject: 'Order belum terisi', category: 'TRADING', message: 'Halo', orderId: 5 });
  assert.deepEqual(calls[1].body, { subject: 'Order belum terisi', category: 'TRADING', message: 'Halo', orderId: 5 });
  await support.addMessage(4, 'Terima kasih');
  assert.deepEqual([calls[2].path, calls[2].body], ['/support/cases/4/messages', { body: 'Terima kasih' }]);
});

test('hide balances: value comes from the server answer, not from the switch', async () => {
  fakeFetch((path, init) =>
    init.method === 'PUT' ? json(200, { hideBalances: false }) : json(200, { hideBalances: true, languageCode: 'id' }),
  );
  await usePreferencesStore.getState().load();
  assert.equal(usePreferencesStore.getState().hideBalances, true);
  await usePreferencesStore.getState().saveHideBalances(true);
  assert.deepEqual(calls[1].body, { hideBalances: true });
  assert.equal(usePreferencesStore.getState().hideBalances, false, 'server said false');
  useAuthStore.setState({ status: 'signedOut' });
  assert.equal(usePreferencesStore.getState().status, 'idle');
});

test('notification switches and device revoke match the OpenAPI', async () => {
  fakeFetch((path) =>
    path.endsWith('/revoke')
      ? json(200, { deviceId: 3, status: 'REVOKED', currentSessionEnded: false })
      : json(200, { data: [] }),
  );
  await me.updateNotificationPreferences([{ category: 'RESEARCH', channel: 'IN_APP', enabled: false }]);
  assert.deepEqual(calls[0].body, { preferences: [{ category: 'RESEARCH', channel: 'IN_APP', enabled: false }] });
  assert.equal(calls[0].method, 'PUT');
  const result = await me.revokeDevice(3);
  assert.deepEqual(
    [calls[1].path, calls[1].method, result.currentSessionEnded],
    ['/me/devices/3/revoke', 'POST', false],
  );
});

test('consent actions follow the policy kind and allowed actions', () => {
  const terms = { purposeCode: 'TERMS_ACCEPTANCE', policyKind: 'TERMS', allowedActions: ['ACCEPT', 'DECLINE'] };
  const marketing = {
    purposeCode: 'MARKETING_COMMUNICATIONS',
    policyKind: 'CONSENT',
    allowedActions: ['GRANT', 'REVOKE'],
  };
  const notice = { purposeCode: 'X', policyKind: 'NOTICE', allowedActions: ['ACCEPT'] };
  assert.equal(c.consentAction(terms, true), 'ACCEPT');
  assert.equal(c.consentAction(marketing, true), 'GRANT');
  assert.equal(c.consentAction(marketing, false), 'REVOKE');
  assert.equal(c.consentAction(notice, false), null, 'a notice cannot be declined');
  assert.equal(c.isRequired(terms), true);
  assert.equal(c.isRequired(marketing), false);
  const all = [marketing, { purposeCode: 'WONDR_IDENTITY_SHARE', policyKind: 'CONSENT' }, terms];
  assert.deepEqual(
    c.shownConsents(all).map((item) => item.purposeCode),
    ['TERMS_ACCEPTANCE', 'MARKETING_COMMUNICATIONS'],
  );
  assert.deepEqual(
    o.onboardingConsents([marketing, notice, terms]).map((item) => item.purposeCode),
    ['X', 'TERMS_ACCEPTANCE', 'MARKETING_COMMUNICATIONS'],
  );
});

test('register check mirrors /auth/register rules', () => {
  assert.deepEqual(
    o.checkRegister({ username: 'tester01', email: 't@example.com', password: 'Kalimat panjang ke-1' }),
    {},
  );
  assert.equal(o.tidyUsername(' Budi.S '), 'budi.s', 'the same as the server makes of it');
  const refused = { code: 'VALIDATION_FAILED', details: [{ field: 'email', issue: 'INVALID_FORMAT' }] };
  assert.deepEqual(Object.keys(o.refusedFields(refused)), ['email']);
  assert.deepEqual(o.refusedFields({ code: 'VALIDATION_FAILED', details: [{ field: null }] }), {});
  const issues = o.checkRegister({ username: 'T!', email: 'bukan-email', password: 'pendek' });
  assert.ok(issues.username && issues.email && issues.password);
  const unmet = (password) => o.passwordRules(password).filter((rule) => !rule.isMet).map((rule) => rule.id);
  assert.deepEqual(unmet(''), ['length', 'case', 'number', 'symbol']);
  assert.deepEqual(unmet('Kalimat panjang ke 1'), ['symbol']);
  assert.deepEqual(unmet('KALIMAT PANJANG KE-1'), ['case']);
  assert.equal(o.utf8Length('aé😀'), 1 + 2 + 4);
  assert.ok(o.checkRegister({ username: 'abc', email: 'a@b.co', password: '😀'.repeat(19) }).password, '76 bytes > 72');
  assert.equal(o.riskBandLabel('MODERATE'), 'Moderat');
});

test('password change: current password needed, new one follows the register rules and differs', () => {
  const good = 'Kalimat panjang ke-1';
  assert.deepEqual(o.checkPasswordChange({ currentPassword: 'sandi lama', newPassword: good }), {});
  assert.deepEqual(Object.keys(o.checkPasswordChange({ currentPassword: '', newPassword: 'pendek' })), ['currentPassword', 'newPassword']);
  assert.ok(o.checkPasswordChange({ currentPassword: good, newPassword: good }).newPassword, 'the same password is refused');
});

test('register sends no token; application sends one Idempotency-Key, reused on retry', async () => {
  fakeFetch((path) =>
    path === '/applications' ? json(403, { error: { code: 'TERMS_NOT_ACCEPTED' } }) : json(201, { userId: 9 }),
  );
  await onboarding.register({ username: 'tester01', email: 't@example.com', password: 'kalimat panjang sekali' });
  assert.equal(calls[0].headers.Authorization, undefined);
  const key = onboarding.newApplicationKey();
  await assert.rejects(onboarding.submitApplication(key), { code: 'TERMS_NOT_ACCEPTED' });
  await assert.rejects(onboarding.submitApplication(key), { code: 'TERMS_NOT_ACCEPTED' });
  assert.equal(calls[1].headers['Idempotency-Key'], key);
  assert.equal(calls[2].headers['Idempotency-Key'], key);
  await onboarding.submitRiskAssessment('SIM-RQ-3', { q1: 'B' });
  assert.deepEqual(calls[3].body, { questionnaireVersion: 'SIM-RQ-3', answers: { q1: 'B' } });
});
