/**
 * Customers' usernames are masked in every staff answer, and shown one at a time by POST /staff/username-reveals,
 * which needs the role of the page the name is on and writes one audit record.
 * The repositories Oracle fills are small fakes here; the services, routes and role checks are the real ones.
 */
import request from 'supertest';
import { createUsernameRevealsService } from '../../src/modules/identity/usernameReveals.service.js';
import { maskUsername } from '../../src/shared/text.js';
import { buildTestApp, DEMO_PASSWORD } from '../helpers/buildTestApp.js';
import { signIn } from '../helpers/signIn.js';

const AT = '2026-12-01T03:00:00.000Z';
const BUDI = { userId: 1, username: 'budi' };
const SARI = { userId: 2, username: 'sari' };

/** Case 50 (budi) is taken by another agent, 51 is in the queue. Revision 60 is by budi, reported by sari. Document 70 is granted to sari. */
function fakes() {
  const cases = [50, 51].map((caseId) => ({
    caseId, caseNumber: `SUP-${caseId}`, userId: BUDI.userId, customerUsername: BUDI.username, subject: 'Order', status: caseId === 50 ? 'ASSIGNED' : 'OPEN',
    assignedUserId: caseId === 50 ? 99 : null, assignedUsername: caseId === 50 ? 'agent.lain' : null, openedAt: AT,
  }));
  const messages = [
    { messageId: 1, authorType: 'CUSTOMER', authorUsername: BUDI.username, visibility: 'CUSTOMER', body: 'Halo', createdAt: AT },
    { messageId: 2, authorType: 'STAFF', authorUsername: 'agent.lain', visibility: 'INTERNAL', body: 'Cek', createdAt: AT },
  ];
  const grant = { grantId: 80, ...SARI, documentId: 70, validFrom: AT, validUntil: null, revokedAt: null, createdAt: AT };
  const users = [{ ...BUDI, role: 'CUSTOMER', status: 'ACTIVE' }, { ...SARI, role: 'CUSTOMER', status: 'ACTIVE' }, { userId: 3, username: 'admin', role: 'STAFF', status: 'ACTIVE' }];
  const findCase = async (_c, caseId) => cases.find((c) => c.caseId === caseId) ?? null;
  const findUser = async (_c, userId) => users.find((u) => u.userId === userId) ?? null;
  return {
    support: {
      findCase,
      lockCase: findCase,
      assignCase: async () => {},
      countStaffCases: async () => 1,
      listStaffCases: async () => [cases[1]],
      listMessages: async () => messages,
    },
    community: { revisionExtras: async (_c, [id]) => new Map([[id, { attachments: [], researchLinks: [] }]]) },
    moderation: {
      findUser,
      listRestrictionEvents: async () => [],
      findRevision: async (_c, id) => (id === 60 ? { postRevisionId: 60, postId: 6, revisionNo: 1, post: { currentRevisionNo: 1 }, author: { ...BUDI, handle: 'budi_s', displayName: 'Budi S' } } : null),
      listRevisionIds: async () => [],
      listReports: async () => [{ reportId: 1, reporter: { ...SARI }, reasonCode: 'SPAM' }],
      listFlags: async () => [],
      listActions: async () => [],
    },
    research: { findDocument: async (_c, id) => (id === 70 ? { documentId: 70 } : null), listGrants: async () => [grant] },
    staffUsers: {
      findUser: async (_c, { userId, username }) => users.find((u) => u.userId === userId || u.username === username),
      listRoleGrants: async () => [],
      countActiveSessions: async () => 0,
    },
  };
}

async function setUp(...roles) {
  const t = await buildTestApp({ repositories: fakes() });
  t.store.data.roleGrants = roles.map((code) => ({ userId: 3, code, validFrom: '2026-01-01T00:00:00.000Z', expiresAt: null, revokedAt: null }));
  const login = await signIn(t.app, { username: 'admin', password: DEMO_PASSWORD });
  const headers = { Authorization: `Bearer ${login.body.accessToken}` };
  return {
    ...t,
    get: (path) => request(t.app).get(`/api/v1/staff${path}`).set(headers),
    post: (path, body) => request(t.app).post(`/api/v1/staff${path}`).set(headers).send(body),
    reveal: (source, sourceId, userId) => request(t.app).post('/api/v1/staff/username-reveals').set(headers).send({ source, sourceId, userId }),
    reveals: () => t.store.data.auditEvents.filter((e) => e.action === 'PERSONAL_DATA_REVEALED'),
  };
}

test('the mask keeps the first two characters and the last; a short name keeps only its first', () => {
  expect(['raka_demo', 'budi', 'abc', 'a'].map(maskUsername)).toEqual(['ra***o', 'bu***i', 'a***', 'a***']);
});

test("no staff answer holds a customer's full username; colleagues' names stay readable", async () => {
  const t = await setUp('ADMIN', 'MODERATOR', 'RESEARCH_PUBLISHER');
  await signIn(t.app, { username: 'budi', password: DEMO_PASSWORD }); // a customer in the audit log (DEVICE_TRUSTED)
  const answers = [
    await t.get('/support/cases').expect(200),
    await t.get('/support/cases/50').expect(200),
    await t.post('/support/cases/51/assign', {}).expect(200),
    await t.get('/moderation/revisions/60').expect(200),
    await t.get('/moderation/users/1/restrictions').expect(200),
    await t.get('/research/documents/70/grants').expect(200),
    await t.get('/users?username=budi').expect(200),
    await t.get('/users/2').expect(200),
    await t.get('/audit-events?actorUserId=1').expect(200),
  ].map((res) => JSON.stringify(res.body));
  for (const answer of answers) {
    expect(answer).not.toMatch(/"(budi|sari)"/);
    expect(answer).toMatch(/"(bu|sa)\*\*\*i"/);
  }
  expect(answers[1]).toContain('"agent.lain"');
  expect((await t.get('/users/3').expect(200)).body.username).toBe('admin');
  expect(t.reveals()).toEqual([]);
});

test.each([
  ['SUPPORT_CASE', 51, BUDI, 'SUPPORT'],
  ['MODERATION_REVISION', 60, BUDI, 'MODERATOR'],
  ['MODERATION_REVISION', 60, SARI, 'MODERATOR'],
  ['MODERATION_USER', 1, BUDI, 'MODERATOR'],
  ['RESEARCH_DOCUMENT', 70, SARI, 'RESEARCH_PUBLISHER'],
  ['STAFF_USER', 2, SARI, 'SECURITY_OPS'],
])('%s %i: shows %o to %s and writes one audit record', async (source, sourceId, user, role) => {
  const t = await setUp(role);
  const res = await t.reveal(source, sourceId, user.userId).expect(200);
  expect(res.body).toEqual(user);
  expect(res.headers['cache-control']).toContain('no-store');
  expect(t.reveals()).toEqual([
    expect.objectContaining({
      actorUserId: 3, resourceType: 'app_user', resourceKey: user.userId, correlationId: res.headers['x-request-id'],
      occurredAt: expect.any(String), metadata: { field: 'username', source, sourceId },
    }),
  ]);
});

test('without the role of that page nothing is shown and nothing is recorded', async () => {
  const t = await setUp('COMPLIANCE');
  for (const source of ['SUPPORT_CASE', 'MODERATION_REVISION', 'MODERATION_USER', 'RESEARCH_DOCUMENT', 'STAFF_USER']) {
    expect((await t.reveal(source, 1, 1).expect(403)).body.error.code).toBe('ROLE_REQUIRED');
  }
  const customer = await signIn(t.app, { username: 'sari', password: DEMO_PASSWORD });
  const res = await request(t.app).post('/api/v1/staff/username-reveals').set({ Authorization: `Bearer ${customer.body.accessToken}` }).send({ source: 'STAFF_USER', sourceId: 1, userId: 1 }).expect(403);
  expect(res.body.error.code).toBe('STAFF_ONLY');
  expect(t.reveals()).toEqual([]);
});

test('a page this person may not open, or a user who is not on it, is a 404; a bad body a 400', async () => {
  const t = await setUp('SUPPORT', 'MODERATOR', 'RESEARCH_PUBLISHER');
  expect((await t.reveal('SUPPORT_CASE', 50, 1).expect(404)).body.error.code).toBe('CASE_NOT_FOUND'); // another agent's case
  expect((await t.reveal('SUPPORT_CASE', 51, 2).expect(404)).body.error.code).toBe('USER_NOT_FOUND');
  await t.reveal('MODERATION_REVISION', 60, 3).expect(404);
  await t.reveal('RESEARCH_DOCUMENT', 70, 1).expect(404);
  await t.reveal('MODERATION_USER', 1, 2).expect(404);
  await t.reveal('ELSEWHERE', 1, 1).expect(400);
  await t.post('/username-reveals', { source: 'SUPPORT_CASE', sourceId: 51, userId: 1, field: 'email' }).expect(400);
  expect(t.reveals()).toEqual([]);
});

test('the name is not shown when the audit record cannot be written', async () => {
  const service = createUsernameRevealsService({
    db: { withTransaction: (work) => work({}) },
    staffUsersRepository: { findUser: async () => BUDI },
    auditRepository: { addEvent: () => Promise.reject(new Error('audit table down')) },
    clock: { now: () => new Date(AT) },
  });
  await expect(service.reveal({ staff: { userId: 3, roles: ['ADMIN'] }, source: 'STAFF_USER', sourceId: 1, userId: 1, requestId: 'r1' })).rejects.toThrow('audit table down');
});
