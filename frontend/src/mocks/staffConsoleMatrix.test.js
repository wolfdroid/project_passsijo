// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createHttpClient } from '../services/httpClient.js';
import { setupMockServer } from '../test/mockServer.js';
import { authClock, createRegisteredUser, createSession, findMockUserByUsername, issueAccessToken, resetAuthMock, revokeSession, setStaffGrantsForTests } from './auth/index.js';
import { SCAN_DELAY_MS } from './researchStaffState.js';

/**
 * Batch 21g: the AUTHORIZATION MATRIX of the whole Staff Console, and the three journeys that cross a Staff domain and its Customer domain, through a real HTTP client against the mock.
 * The expected grants below are written out HERE, apart from the mock and from the permission model of the app, and a first group of tests checks them against the BACKEND's own route files (read only): the matrix is the backend's, not a copy of the mock's.
 * ADMIN is not a superuser: it reaches Ops and Support, not Moderation and not Research.
 */
setupMockServer();
const client = createHttpClient({ baseUrl: 'http://localhost/api/v1' });
afterEach(() => resetAuthMock());

const T = 'TRADING_OPS';
const AI = 'AI_OPS';
const S = 'SECURITY_OPS';
const A = 'ADMIN';
const SUP = 'SUPPORT';
const MOD = 'MODERATOR';
const RES = 'RESEARCH_PUBLISHER';
const ALL_GRANTS = [SUP, MOD, RES, T, AI, S, A];

/** The 32 Staff operations (OpenAPI Staff tags, backend route files) and the grants that open each one. */
const OPERATIONS = [
  ['GET', '/staff/ops/status', [T, S, A]], ['GET', '/staff/ops/service-controls', [T, AI, S, A]], ['PUT', '/staff/ops/service-controls/AI', [T, AI, S, A]], ['GET', '/staff/ops/outbox/dead', [T, S, A]], ['POST', '/staff/ops/outbox/1/replay', [T, A]],
  ['GET', '/staff/support/cases', [SUP, A]], ['GET', '/staff/support/cases/901', [SUP, A]], ['POST', '/staff/support/cases/901/assign', [SUP, A]], ['POST', '/staff/support/cases/901/messages', [SUP, A]], ['POST', '/staff/support/cases/901/resolve', [SUP, A]],
  ['GET', '/staff/moderation/queue', [MOD]], ['GET', '/staff/moderation/revisions/202001', [MOD]], ['GET', '/staff/moderation/revisions/212001/attachments/5001', [MOD]], ['POST', '/staff/moderation/revisions/202001/actions', [MOD]],
  ['GET', '/staff/moderation/users/102/restrictions', [MOD]], ['POST', '/staff/moderation/users/102/restrictions', [MOD]], ['POST', '/staff/moderation/restrictions/1/revoke', [MOD]],
  ['POST', '/staff/research/uploads', [RES]], ['GET', '/staff/research/documents', [RES]], ['POST', '/staff/research/documents', [RES]], ['GET', '/staff/research/documents/101', [RES]], ['PATCH', '/staff/research/documents/101', [RES]],
  ['POST', '/staff/research/documents/101/versions', [RES]], ['PATCH', '/staff/research/documents/101/versions/1', [RES]], ['POST', '/staff/research/documents/101/versions/1/workflow', [RES]], ['GET', '/staff/research/documents/101/versions/1/download', [RES]],
  ['GET', '/staff/research/documents/103/grants', [RES]], ['POST', '/staff/research/documents/103/grants', [RES]], ['POST', '/staff/research/documents/103/grants/1/revoke', [RES]], ['GET', '/staff/research/authors', [RES]], ['POST', '/staff/research/authors', [RES]], ['GET', '/staff/ai/knowledge', [RES]],
];

/** Staff routes without a screen here, so without a mock: the assistant's own switch and model approval (AI_OPS or ADMIN). */
const API_ONLY = ['GET /staff/ai/capabilities', 'PUT /staff/ai/capabilities/{}', 'POST /staff/ai/capabilities/{}/approval'];

/** The Staff fixtures and the grants each one holds (independent of the mock's own table). */
const STAFF = {
  sinta_ops: [SUP], moderator_dina: [MOD], penerbit_hadi: [RES], penerbit_rina: [RES], ops_trading_aji: [T], ops_ai_maya: [AI], ops_keamanan_tio: [S], admin_bayu: [A], staf_multi_sari: [SUP, MOD], staf_lain: [], staf_semua_peran: ALL_GRANTS,
};

const outcome = (promise) => promise.then((answer) => ({ status: answer.status, data: answer.data, headers: answer.headers }), (error) => ({ status: error.status ?? 'network', code: error.code, details: error.details }));
const tokenOf = (userId, { mfaVerified = true } = {}) => issueAccessToken(createSession({ userId, mfaVerified }).sessionId).token;
const as = (token) => (token === null ? {} : { headers: { Authorization: `Bearer ${token}` } });
const signIn = (username, options) => {
  const user = findMockUserByUsername(username);
  return { token: tokenOf(user.userId, options), userId: user.userId };
};
const call = (method, path, token) => {
  const options = as(token);
  if (method === 'GET') return outcome(client.get(path, options));
  if (method === 'POST') return outcome(client.post(path, {}, options));
  if (method === 'PATCH') return outcome(client.patch(path, {}, options));
  return outcome(client.put(path, {}, options));
};
const GATE_CODES = ['STAFF_ONLY', 'MFA_REQUIRED', 'ROLE_REQUIRED'];
const passedTheGate = (answer) => answer.status !== 401 && !(answer.status === 403 && GATE_CODES.includes(answer.code));

describe('the matrix is the BACKEND\'s: its own route files say which grants open each Staff route (read only)', () => {
  const modules = join(import.meta.dirname, '..', '..', '..', 'backend', 'src', 'modules');
  const has = existsSync(modules);
  const source = (file) => readFileSync(join(modules, file), 'utf8');
  const roles = (text) => [...text.matchAll(/requireStaffRole\([^)]*?\{ authService, config \}, ([^)]*)\)/g)].map((match) => match[1].replaceAll("'", '').split(',').map((item) => item.trim()));

  it.skipIf(!has)('the grants of each domain are the ones in the table above, and no route accepts ADMIN where the table does not', () => {
    expect(roles(source('ops/opsStatus.routes.js'))).toEqual([[T, S, A]]);
    expect(roles(source('ops/outboxOps.routes.js'))).toEqual([[T, S, A], [T, A]]);
    expect(source('support/support.routes.js')).toMatch(/requireStaffRole\(\{ authService, config \}, 'SUPPORT', 'ADMIN'\)/);
    expect(source('moderation/moderation.routes.js')).toMatch(/requireStaffRole\(\{ authService, config \}, 'MODERATOR'\)/);
    expect(source('moderation/moderation.routes.js')).not.toMatch(/requireStaffRole\([^)]*ADMIN/);
    expect(source('research/research.routes.js')).toMatch(/requireStaffRole\(\{ authService, config \}, 'RESEARCH_PUBLISHER'\)/);
    expect(source('research/research.routes.js')).not.toMatch(/requireStaffRole\([^)]*ADMIN/);
    expect(source('education/education.routes.js')).toMatch(/requireStaffRole\(\{ authService, config \}, 'RESEARCH_PUBLISHER'\)/);
    expect(source('ops/serviceControls.routes.js').match(/requireStaffRole\(\{ authService, config \}, \.\.\.SWITCH_ROLES\)/g)).toHaveLength(2);
    expect(source('ops/serviceControls.service.js')).toMatch(/SWITCH_ROLES = \[\.\.\.new Set\(SERVICE_CODES\.flatMap\(switchRoles\)\)\]/);
  });

  it.skipIf(!has)('the backend has exactly the 32 Staff routes of the table above and the 3 without a screen (method and path, parameters ignored), no more and no fewer', () => {
    const files = ['ops/opsStatus.routes.js', 'ops/outboxOps.routes.js', 'ops/serviceControls.routes.js', 'support/support.routes.js', 'moderation/moderation.routes.js', 'research/research.routes.js', 'education/education.routes.js'];
    const shape = (path) => path.split('/').map((part) => (part.startsWith(':') || /^\d+$/.test(part) || part === 'AI' ? '{}' : part)).join('/');
    const backend = files.flatMap((file) => [...source(file).matchAll(/router\.(get|post|put|patch|delete)\(\s*'(\/staff\/[^']+)'/g)].map((match) => `${match[1].toUpperCase()} ${shape(match[2])}`)).sort();
    expect(backend).toHaveLength(35);
    expect([...OPERATIONS.map(([method, path]) => `${method} ${shape(path)}`), ...API_ONLY].sort()).toEqual(backend);
  });
});

describe('every Staff operation, every identity: the gate and the grants', () => {
  it('a Staff member passes the gate of an operation exactly when one of their ACTIVE grants is among the operation\'s (single grant, several grants, none)', async () => {
    const wrong = [];
    for (const [username, grants] of Object.entries(STAFF)) {
      const { token } = signIn(username);
      for (const [method, path, accepted] of OPERATIONS) {
        const answer = await call(method, path, token);
        const should = accepted.some((grant) => grants.includes(grant));
        if (should !== passedTheGate(answer) || (!should && (answer.status !== 403 || answer.code !== 'ROLE_REQUIRED'))) wrong.push(`${username} ${method} ${path}: ${answer.status} ${answer.code ?? ''}`);
      }
    }
    expect(wrong).toEqual([]);
  }, 120_000);

  it('ADMIN is not a superuser: it passes Ops and Support only, and is ROLE_REQUIRED on every Moderation and Research operation', async () => {
    const { token } = signIn('admin_bayu');
    for (const [method, path] of OPERATIONS.filter(([, path]) => /moderation|research|knowledge/.test(path))) expect(await call(method, path, token), `${method} ${path}`).toMatchObject({ status: 403, code: 'ROLE_REQUIRED' });
    for (const [method, path] of OPERATIONS.filter(([, path]) => /\/ops\/|support/.test(path) && !path.includes('/replay') || path.includes('/replay'))) expect(passedTheGate(await call(method, path, token)), `${method} ${path}`).toBe(true);
  });

  it('a CUSTOMER is 403 STAFF_ONLY on all 31 operations', async () => {
    const { token } = signIn('raka_demo');
    for (const [method, path] of OPERATIONS) expect(await call(method, path, token), `${method} ${path}`).toMatchObject({ status: 403, code: 'STAFF_ONLY' });
  });

  it('every grant holder WITHOUT the code step is 403 MFA_REQUIRED on all 31 operations', async () => {
    for (const username of Object.keys(STAFF).filter((name) => STAFF[name].length > 0)) {
      const { token } = signIn(username, { mfaVerified: false });
      for (const [method, path] of OPERATIONS) expect(await call(method, path, token), `${username} ${method} ${path}`).toMatchObject({ status: 403, code: 'MFA_REQUIRED' });
    }
  }, 60_000);

  it('anonymous, an unknown token (the old sentinel included) and an ended session are 401 on all 31 operations; an expired token is 401 TOKEN_EXPIRED', async () => {
    const ended = signIn('staf_semua_peran');
    revokeSession(Number(ended.token.split('.')[1]));
    for (const [method, path] of OPERATIONS) {
      expect(await call(method, path, null), `anon ${method} ${path}`).toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
      expect(await call(method, path, 'test-only-token'), `sentinel ${method} ${path}`).toMatchObject({ status: 401, code: 'TOKEN_INVALID' });
      expect((await call(method, path, ended.token)).status, `ended ${method} ${path}`).toBe(401);
    }
    const old = signIn('staf_semua_peran');
    authClock.advance(2 * 60 * 60 * 1000);
    for (const [method, path] of OPERATIONS) expect(await call(method, path, old.token), `expired ${method} ${path}`).toMatchObject({ status: 401, code: 'TOKEN_EXPIRED' });
  }, 60_000);

  it('a grant that has EXPIRED grants nothing, a grant that was REVOKED stops at the next request, and a grant ADDED during the session works at the next request', async () => {
    const person = signIn('penerbit_hadi');
    expect((await call('GET', '/staff/research/authors', person.token)).status).toBe(200);
    setStaffGrantsForTests(person.userId, [{ code: RES, expiresAt: '2020-01-01T00:00:00Z' }]);
    expect(await call('GET', '/staff/research/authors', person.token)).toMatchObject({ status: 403, code: 'ROLE_REQUIRED' });
    setStaffGrantsForTests(person.userId, []);
    expect(await call('GET', '/staff/research/authors', person.token)).toMatchObject({ status: 403, code: 'ROLE_REQUIRED' });
    setStaffGrantsForTests(person.userId, [{ code: RES, expiresAt: null }, { code: MOD, expiresAt: null }]);
    expect((await call('GET', '/staff/research/authors', person.token)).status).toBe(200);
    expect((await call('GET', '/staff/moderation/queue', person.token)).status).toBe(200); // the union of grants
    expect(await call('GET', '/staff/ops/status', person.token)).toMatchObject({ status: 403, code: 'ROLE_REQUIRED' }); // and nothing that the union does not contain
  });

  it('an unknown grant code (COMPLIANCE or invented) opens nothing, whatever it is called', async () => {
    const person = signIn('staf_lain');
    setStaffGrantsForTests(person.userId, [{ code: 'COMPLIANCE', expiresAt: null }, { code: 'SUPERUSER', expiresAt: null }, { code: 'admin', expiresAt: null }]);
    for (const [method, path] of OPERATIONS) expect(await call(method, path, person.token), `${method} ${path}`).toMatchObject({ status: 403, code: 'ROLE_REQUIRED' });
  });
});

describe('GET /uploads/{fileId}: the one route outside /staff (STF-BE-17)', () => {
  it('needs a sign-in and the caller\'s OWN file; it has no staff gate: a Staff session without the code step or without a grant is told 404 (nothing of its own to see), not 403', async () => {
    expect(await outcome(client.get('/uploads/8001', as(null)))).toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
    const made = await outcome(client.post('/staff/research/uploads', new Blob(['%PDF-'], { type: 'application/pdf' }), as(signIn('penerbit_hadi').token)));
    expect(made.status).toBe(202);
    expect((await outcome(client.get(`/uploads/${made.data.fileId}`, as(signIn('penerbit_hadi').token)))).data.status).toBe('PENDING');
    // the OWNER reads their own file even before the code step (the backend asks only for a sign-in and the owner: STF-BE-17); nobody else does
    expect((await outcome(client.get(`/uploads/${made.data.fileId}`, as(signIn('penerbit_hadi', { mfaVerified: false }).token)))).status).toBe(200);
    for (const [username, options] of [['penerbit_rina', {}], ['penerbit_rina', { mfaVerified: false }], ['admin_bayu', {}], ['staf_lain', {}], ['raka_demo', {}]]) {
      expect(await outcome(client.get(`/uploads/${made.data.fileId}`, as(signIn(username, options).token))), `${username} ${JSON.stringify(options)}`).toMatchObject({ status: 404, code: 'FILE_NOT_FOUND' });
    }
    // what the owner sees is the file's own state only: the scan result, the size, a hash. No name of a person, no document.
    expect(Object.keys((await outcome(client.get(`/uploads/${made.data.fileId}`, as(signIn('penerbit_hadi').token)))).data).sort()).toEqual(['fileId', 'purpose', 'scan', 'sha256', 'sizeBytes', 'status', 'type', 'uploadedAt', 'usable']);
  });
});

describe('Staff Support and Customer Support are the SAME cases', () => {
  it('open, take, reply, internal note, resolve: the customer reads the reply and the resolution and NEVER the note; ADMIN reads but does not work another agent\'s case; the notification names the case, not the text', async () => {
    const raka = signIn('raka_demo');
    const sinta = signIn('sinta_ops');
    const admin = signIn('admin_bayu');
    const SECRET = 'RAHASIA-INTERNAL-9981';
    const noticesBefore = (await outcome(client.get('/notifications', as(raka.token)))).data.data.filter((item) => item.type === 'SUPPORT_REPLY').length;
    const opened = (await outcome(client.post('/support/cases', { subject: 'Order saya belum terisi', category: 'TRADING', message: 'Kenapa order saya belum terisi?' }, as(raka.token)))).data;
    const id = opened.caseId;
    expect((await outcome(client.get('/staff/support/cases', { ...as(sinta.token), query: { scope: 'queue' } }))).data.data.map((item) => item.caseId)).toContain(id);
    expect((await outcome(client.post(`/staff/support/cases/${id}/messages`, { body: 'Terlalu dini', visibility: 'CUSTOMER' }, as(sinta.token))))).toMatchObject({ status: 409, code: 'CASE_NOT_ASSIGNED_TO_YOU' });
    expect((await outcome(client.post(`/staff/support/cases/${id}/assign`, undefined, as(sinta.token)))).status).toBe(200);
    expect(await outcome(client.post(`/staff/support/cases/${id}/assign`, undefined, as(signIn('staf_multi_sari').token)))).toMatchObject({ status: 409, code: 'CASE_NOT_ASSIGNABLE' });
    expect((await outcome(client.post(`/staff/support/cases/${id}/messages`, { body: 'Limit Anda di bawah harga pasar.', visibility: 'CUSTOMER' }, as(sinta.token)))).status).toBe(201);
    expect((await outcome(client.post(`/staff/support/cases/${id}/messages`, { body: SECRET, visibility: 'INTERNAL' }, as(sinta.token)))).status).toBe(201);
    const mine = await outcome(client.get(`/support/cases/${id}`, as(raka.token)));
    expect(mine.data.messages.map((message) => message.body)).toEqual(['Kenapa order saya belum terisi?', 'Limit Anda di bawah harga pasar.']);
    for (const answer of [mine, await outcome(client.get('/support/cases', as(raka.token))), await outcome(client.get('/notifications', as(raka.token)))]) expect(JSON.stringify(answer.data)).not.toMatch(new RegExp(`${SECRET}|INTERNAL|visibility|assignedTo|sinta_ops|authorUsername`));
    const asAdmin = await outcome(client.get(`/staff/support/cases/${id}`, as(admin.token)));
    expect(asAdmin.data.messages).toHaveLength(3);
    expect(await outcome(client.post(`/staff/support/cases/${id}/messages`, { body: 'Saya ikut membalas', visibility: 'CUSTOMER' }, as(admin.token)))).toMatchObject({ status: 409, code: 'CASE_NOT_ASSIGNED_TO_YOU' });
    expect((await outcome(client.get(`/staff/support/cases/${id}`, as(signIn('staf_semua_peran').token)))).status).toBe(200); // ADMIN among its grants: reads any case
    expect(await outcome(client.get(`/staff/support/cases/${id}`, as(signIn('moderator_dina').token)))).toMatchObject({ status: 403, code: 'ROLE_REQUIRED' });
    expect((await outcome(client.post(`/staff/support/cases/${id}/resolve`, { note: 'Silakan pasang limit lebih dekat ke harga pasar.' }, as(sinta.token)))).status).toBe(200);
    const done = await outcome(client.get(`/support/cases/${id}`, as(raka.token)));
    expect(done.data.status).toBe('RESOLVED');
    expect(done.data.messages.at(-1).body).toBe('Silakan pasang limit lebih dekat ke harga pasar.');
    expect(JSON.stringify(done.data)).not.toContain(SECRET);
    expect(await outcome(client.post(`/support/cases/${id}/messages`, { body: 'Masih ada pertanyaan' }, as(raka.token)))).toMatchObject({ status: 409, code: 'CASE_CLOSED' });
    const notices = (await outcome(client.get('/notifications', as(raka.token)))).data.data.filter((item) => item.type === 'SUPPORT_REPLY');
    expect(notices).toHaveLength(noticesBefore + 2); // the reply and the resolution, none for the internal note
    for (const item of notices.slice(0, 2)) expect(item.body).toMatch(/SUP-\d{8}-/);
    expect(JSON.stringify(notices)).not.toMatch(/Limit Anda|pasang limit|RAHASIA/);
  });
});

describe('Staff Moderation and Customer Community are the SAME posts', () => {
  it('a held post enters the queue, one exact revision is decided, the customer sees the outcome; a restriction stops the customer\'s own route and its revoke gives it back; nothing internal is in a customer answer', async () => {
    const raka = signIn('raka_demo');
    const dina = signIn('moderator_dina');
    const held = (await outcome(client.post('/posts', { body: 'Saham BMDK pasti untung besok.', conflictDisclosure: 'Tidak ada.' }, as(raka.token)))).data;
    expect(held.status).toBe('HELD_FOR_REVIEW');
    const revisionId = held.postId * 1000 + 1;
    const queue = (await outcome(client.get('/staff/moderation/queue', as(dina.token)))).data.data;
    expect(queue.find((item) => item.postRevisionId === revisionId)).toMatchObject({ postStatus: 'HELD_FOR_REVIEW', isCurrentRevision: true, authorHandle: 'raka_demo' });
    expect((await outcome(client.get('/feed', { ...as(raka.token), query: { pageSize: 50 } }))).data.data.map((post) => post.postId)).not.toContain(held.postId);
    const detail = (await outcome(client.get(`/staff/moderation/revisions/${revisionId}`, as(dina.token)))).data;
    expect(detail.flags[0]).toMatchObject({ detectorCode: 'SIM-GUARANTEE' });
    const secret = 'Alasan RAHASIA-ALASAN-31 untuk penulis.';
    expect((await outcome(client.post(`/staff/moderation/revisions/${revisionId}/actions`, { action: 'KEEP', reason: secret }, as(dina.token)))).status).toBe(201);
    expect((await outcome(client.get('/feed', { ...as(raka.token), query: { pageSize: 50 } }))).data.data.map((post) => post.postId)).toContain(held.postId);
    const restricted = await outcome(client.post('/staff/moderation/users/1/restrictions', { scope: 'POSTING', reason: 'Klaim keuntungan pasti berulang.' }, as(dina.token)));
    expect(restricted.status).toBe(201);
    expect(await outcome(client.post('/posts', { body: 'Tulisan baru.', conflictDisclosure: 'Tidak ada.' }, as(raka.token)))).toMatchObject({ status: 403, code: 'COMMUNITY_RESTRICTED' });
    expect((await outcome(client.post(`/staff/moderation/restrictions/${restricted.data.restrictionId}/revoke`, { reason: 'Sudah memperbaiki tulisannya.' }, as(dina.token)))).status).toBe(201);
    expect((await outcome(client.post('/posts', { body: 'Tulisan baru yang wajar.', conflictDisclosure: 'Tidak ada.' }, as(raka.token)))).status).toBe(201);
    const customerSide = JSON.stringify([(await outcome(client.get(`/posts/${held.postId}`, as(raka.token)))).data, (await outcome(client.get('/feed', { ...as(raka.token), query: { pageSize: 50 } }))).data, (await outcome(client.get('/notifications', as(raka.token)))).data]);
    for (const forbidden of ['reporter', 'reportId', 'detectorCode', 'moderatorUsername', 'moderator_dina', 'authorRestrictions']) expect(customerSide, forbidden).not.toContain(forbidden);
    // the author is shown the reason with the post (the contract says so); the NOTIFICATION never repeats it, and another customer never sees it
    expect(JSON.stringify((await outcome(client.get('/notifications', as(raka.token)))).data)).not.toContain('RAHASIA-ALASAN');
    const other = createRegisteredUser({ username: 'pelanggan_lain', email: 'pelanggan_lain@example.test', password: 'synthetic-test-password-one' });
    expect(await outcome(client.get(`/posts/${held.postId}`, as(tokenOf(other.userId))))).toMatchObject({ status: 200 });
    expect(JSON.stringify((await outcome(client.get(`/posts/${held.postId}`, as(tokenOf(other.userId))))).data)).not.toContain('RAHASIA-ALASAN');
    expect(await outcome(client.get(`/staff/moderation/revisions/${revisionId}`, as(signIn('admin_bayu').token)))).toMatchObject({ status: 403, code: 'ROLE_REQUIRED' });
  });
});

describe('Staff Research and Customer Research are the SAME documents', () => {
  it('create, upload, scan, version, submit (no self-approval), approve by the other publisher, publish; entitlement by grant; revoke; withdraw: the customer\'s own routes follow each step', async () => {
    const hadi = signIn('penerbit_hadi');
    const raka = signIn('raka_demo');
    const PDF = '%PDF-1.4\n% journey\n%%EOF\n';
    const doc = (await outcome(client.post('/staff/research/documents', { title: 'Prospek BNSA 2027', publisher: 'BIONS Riset', accessClass: 'ENTITLED', licenseReference: 'SIM-LIC-01', documentType: 'COMPANY', symbols: ['BNSA'] }, as(hadi.token)))).data;
    const id = doc.documentId;
    const upload = (await outcome(client.post('/staff/research/uploads', new Blob([PDF], { type: 'application/pdf' }), as(hadi.token)))).data;
    expect(upload.status).toBe('PENDING');
    const authors = [{ authorId: 2, role: 'LEAD', conflictDisclosure: 'Tidak ada.' }];
    expect((await outcome(client.post(`/staff/research/documents/${id}/versions`, { fileId: upload.fileId, authors }, as(hadi.token)))).status).toBe(201);
    expect(await outcome(client.post(`/staff/research/documents/${id}/versions/1/workflow`, { action: 'submit' }, as(hadi.token)))).toMatchObject({ status: 409, code: 'FILE_NOT_CLEAN' }); // PENDING is not safe
    authClock.advance(SCAN_DELAY_MS + 100);
    const hadi2 = signIn('penerbit_hadi');
    expect((await outcome(client.get(`/uploads/${upload.fileId}`, as(hadi2.token)))).data).toMatchObject({ status: 'CLEAN', usable: true });
    expect((await outcome(client.post(`/staff/research/documents/${id}/versions/1/workflow`, { action: 'submit' }, as(hadi2.token)))).status).toBe(200);
    expect(await outcome(client.post(`/staff/research/documents/${id}/versions/1/workflow`, { action: 'approve' }, as(hadi2.token)))).toMatchObject({ status: 403, code: 'SECOND_PERSON_REQUIRED' });
    expect(await outcome(client.get(`/research/${id}`, as(raka.token)))).toMatchObject({ status: 404 }); // in review: invisible
    expect((await outcome(client.post(`/staff/research/documents/${id}/versions/1/workflow`, { action: 'approve' }, as(signIn('penerbit_rina').token)))).status).toBe(200);
    expect(await outcome(client.get(`/research/${id}`, as(raka.token)))).toMatchObject({ status: 404 }); // approved is not published
    expect((await outcome(client.post(`/staff/research/documents/${id}/versions/1/workflow`, { action: 'publish' }, as(signIn('penerbit_hadi').token)))).status).toBe(200);
    expect(await outcome(client.get(`/research/${id}`, as(raka.token)))).toMatchObject({ status: 404 }); // ENTITLED without a grant
    expect((await outcome(client.get('/research', { ...as(raka.token), query: { pageSize: 100 } }))).data.data.map((item) => item.documentId)).not.toContain(id);
    const grant = await outcome(client.post(`/staff/research/documents/${id}/grants`, { userId: raka.userId }, as(signIn('penerbit_rina').token)));
    expect(grant).toMatchObject({ status: 201, data: { active: true } });
    const seen = await outcome(client.get(`/research/${id}`, as(raka.token)));
    expect(seen.status).toBe(200);
    expect(JSON.stringify(seen.data)).not.toMatch(/events|actorUserId|approvedByUserId|scheduledPublishAt|staffStatus|grantId|DRAFT_CREATED/);
    const pdf = await outcome(client.get(`/research/${id}/versions/1/download`, { ...as(raka.token), parseAs: 'blob' }));
    expect(pdf.status).toBe(200);
    expect(await pdf.data.text()).toBe(PDF);
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(PDF)))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    expect(pdf.headers.get('X-Document-SHA256')).toBe(digest);
    expect((await outcome(client.post(`/staff/research/documents/${id}/grants/${grant.data.grantId}/revoke`, { reason: 'Masa akses sudah berakhir.' }, as(signIn('penerbit_hadi').token)))).status).toBe(200);
    expect(await outcome(client.get(`/research/${id}`, as(raka.token)))).toMatchObject({ status: 404 });
    expect((await outcome(client.post(`/staff/research/documents/${id}/grants`, { userId: raka.userId }, as(signIn('penerbit_hadi').token)))).status).toBe(201);
    expect((await outcome(client.post(`/staff/research/documents/${id}/versions/1/workflow`, { action: 'withdraw', reason: 'Data sumber dikoreksi.' }, as(signIn('penerbit_rina').token)))).data.status).toBe('WITHDRAWN');
    expect(await outcome(client.get(`/research/${id}`, as(raka.token)))).toMatchObject({ status: 404 }); // withdrawn: gone, whatever the grant
    expect(await outcome(client.get(`/staff/research/documents/${id}`, as(signIn('admin_bayu').token)))).toMatchObject({ status: 403, code: 'ROLE_REQUIRED' });
  });
});

describe('Staff Operations: the status and the dead outbox of the same page agree (OPS-03)', () => {
  it('"failed for good" in the status is the size of the dead outbox, and a replay lowers both; the other numbers of the snapshot stay the mock\'s', async () => {
    const trader = signIn('ops_trading_aji');
    const dead = async () => (await outcome(client.get('/staff/ops/outbox/dead', { ...as(trader.token), query: { pageSize: 1 } }))).data.total;
    const status = async () => (await outcome(client.get('/staff/ops/status', as(trader.token)))).data;
    const before = await dead();
    expect(before).toBeGreaterThan(0);
    expect((await status()).outbox.dead).toBe(before);
    expect((await outcome(client.post('/staff/ops/outbox/501/replay', { reason: 'SMTP pulih, efeknya belum terjadi' }, as(trader.token)))).status).toBe(200);
    expect(await dead()).toBe(before - 1);
    expect((await status()).outbox.dead).toBe(before - 1);
    expect((await status()).outbox.due).toBe(37);
  });
});

