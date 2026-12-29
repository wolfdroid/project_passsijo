// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { createHttpClient } from '../services/httpClient.js';
import { setupMockServer } from '../test/mockServer.js';
import { authClock, createRegisteredUser, createSession, findMockUserByUsername, issueAccessToken, resetAuthMock, revokeSession, setStaffGrantsForTests } from './auth/index.js';
import { SCAN_DELAY_MS, setStaffResearchFaultForTests, setUploadLimitForTests, setUploadsDisabledForTests, staffResearchWritesForTests } from './researchStaffState.js';

/**
 * Batch 21f: the Staff Research routes of the MOCK (handlers/staffResearch.js) for every identity, on the SAME documents as the customer's Research (researchState.js), through a real HTTP client. It documents the behaviour of the MOCK, which follows
 * the order of the backend (authenticate, requireStaffRole('RESEARCH_PUBLISHER'), validate, then the document; backend/src/modules/research and files, read only). What a customer's own API answers is read from the real payload, never from a screen.
 */
setupMockServer();
const client = createHttpClient({ baseUrl: 'http://localhost/api/v1' });
afterEach(() => resetAuthMock());

const as = (token) => (token === null ? {} : { headers: { Authorization: `Bearer ${token}` } });
const outcome = (promise) => promise.then((answer) => ({ status: answer.status, data: answer.data, headers: answer.headers }), (error) => ({ status: error.status ?? 'network', code: error.code, details: error.details }));
const tokenOf = (userId, { mfaVerified = true } = {}) => issueAccessToken(createSession({ userId, mfaVerified }).sessionId).token;
const signIn = (username, options) => {
  const user = findMockUserByUsername(username);
  return { token: tokenOf(user.userId, options), userId: user.userId };
};
const newCustomer = (username) => {
  const made = createRegisteredUser({ username, email: `${username}@example.test`, password: 'synthetic-test-password-one' });
  return { token: tokenOf(made.userId), userId: made.userId };
};
const hadi = () => signIn('penerbit_hadi');
const rina = () => signIn('penerbit_rina');

const list = (token, query = {}) => outcome(client.get('/staff/research/documents', { ...as(token), query }));
const get = (token, id) => outcome(client.get(`/staff/research/documents/${id}`, as(token)));
const create = (token, body) => outcome(client.post('/staff/research/documents', body, as(token)));
const patch = (token, id, body) => outcome(client.patch(`/staff/research/documents/${id}`, body, as(token)));
const upload = (token, bytes, type = 'application/pdf') => outcome(client.post('/staff/research/uploads', new Blob([bytes], { type }), as(token)));
const status = (token, fileId) => outcome(client.get(`/uploads/${fileId}`, as(token)));
const version = (token, id, body) => outcome(client.post(`/staff/research/documents/${id}/versions`, body, as(token)));
const editVersion = (token, id, no, body) => outcome(client.patch(`/staff/research/documents/${id}/versions/${no}`, body, as(token)));
const step = (token, id, no, body) => outcome(client.post(`/staff/research/documents/${id}/versions/${no}/workflow`, body, as(token)));
const review = (token, id, no) => outcome(client.get(`/staff/research/documents/${id}/versions/${no}/download`, { ...as(token), parseAs: 'blob' }));
const grants = (token, id) => outcome(client.get(`/staff/research/documents/${id}/grants`, as(token)));
const grant = (token, id, body) => outcome(client.post(`/staff/research/documents/${id}/grants`, body, as(token)));
const revoke = (token, id, grantId, body) => outcome(client.post(`/staff/research/documents/${id}/grants/${grantId}/revoke`, body, as(token)));
const authors = (token) => outcome(client.get('/staff/research/authors', as(token)));
const addAuthor = (token, body) => outcome(client.post('/staff/research/authors', body, as(token)));
const PDF = '%PDF-1.4\n% fixture\n%%EOF\n';
const DOC = { title: 'Prospek BNSA 2027', publisher: 'BIONS Riset', accessClass: 'ENTITLED', licenseReference: 'SIM-LIC-01', documentType: 'COMPANY', symbols: ['BNSA'] };
const AUTHORS = [{ authorId: 2, role: 'LEAD', conflictDisclosure: 'Tidak ada.' }];
const REASON = 'Alasan yang cukup panjang.';
const cleanFile = async (token, bytes = PDF) => {
  const made = await upload(token, bytes);
  authClock.advance(SCAN_DELAY_MS + 100);
  return made.data.fileId;
};
/** A document with a version in review: Hadi submitted it. */
async function inReview(documentOverrides = {}) {
  const a = hadi();
  const id = (await create(a.token, { ...DOC, ...documentOverrides })).data.documentId;
  const fileId = await cleanFile(a.token);
  await version(a.token, id, { fileId, authors: AUTHORS });
  await step(a.token, id, 1, { action: 'submit' });
  return id;
}
const customerList = async (who) => (await outcome(client.get('/research', { ...as(who.token), query: { pageSize: 100 } }))).data.data.map((item) => item.documentId);

describe('lessons for the AI assistant', () => {
  const LESSONS = [{ title: 'Apa itu obligasi', body: 'Obligasi adalah surat utang.' }];
  const ask = async (question) => (await outcome(client.post('/ai/education/questions', { question }, as(signIn('raka_demo').token)))).data;
  const knowledge = async () => (await outcome(client.get('/staff/ai/knowledge', as(hadi().token)))).data;

  it.each([
    ['Apa itu saham?', 'Apa itu saham'],
    ['apa itu saham syariah', 'Apa itu saham syariah'],
    ['Dividen itu apa?', 'Keuntungan membeli saham'],
    ['apa itu pbv', 'Arti PER, PBV, ROE, ROA, DER, dan NPM'],
    ['Berapa lembar per lot?', 'Satu lot itu berapa lembar'],
    ['What is an IPO?', 'Apa itu IPO'],
    ['What is diversification?', 'Apa itu diversifikasi'],
    ['Apa itu short selling?', 'Apa itu short selling'],
    ['Ciri investasi bodong?', 'Ciri investasi ilegal'],
    ['What are Sharia shares?', 'Apa itu saham syariah'],
  ])('"%s" is answered from "%s", and a general lesson links to an official page', async (question, sectionTitle) => {
    const { status, citations } = await ask(question);
    expect([status, citations[0].sectionTitle]).toEqual(['ANSWERED', sectionTitle]);
    if (citations[0].sourceCode !== 'SIMULATOR_RULES') expect(citations[0].sourceUrl).toMatch(/^https:\/\/([a-z]+\.)*(ojk\.go|idx\.co)\.id\//);
  });

  it.each(['Apa itu saham preferen?', 'Apa itu reksa dana syariah?', 'Berapa harga per lembar?'])('"%s" is not answered from a lesson about something else', async (question) => {
    expect(await ask(question)).toMatchObject({ status: 'NOT_FOUND', citations: [] });
  });

  it('need an EDUCATION document with an official source, reviewed by a second person; the assistant uses them only while they are published', async () => {
    const a = hadi();
    const company = (await create(a.token, DOC)).data.documentId;
    expect(await version(a.token, company, { fileId: await cleanFile(a.token), authors: AUTHORS, lessons: LESSONS })).toMatchObject({ status: 400, code: 'LESSONS_NOT_ALLOWED' });

    const id = (await create(a.token, { ...DOC, documentType: 'EDUCATION', accessClass: 'PUBLIC', canonicalUrl: 'https://ojk.go.id.example.com/a' })).data.documentId;
    const fileId = await cleanFile(a.token);
    for (const lessons of [[{ title: 'x' }], [{ title: 'x', body: 'y'.repeat(801) }], 'x']) expect((await version(a.token, id, { fileId, authors: AUTHORS, lessons })).status).toBe(400);
    expect((await version(a.token, id, { fileId, authors: AUTHORS, lessons: LESSONS })).data.versions[0].lessons).toEqual(LESSONS);
    expect(await step(a.token, id, 1, { action: 'submit' })).toMatchObject({ status: 409, code: 'SOURCE_NOT_TRUSTED' });
    await patch(a.token, id, { canonicalUrl: 'https://www.ojk.go.id/obligasi' });
    expect((await step(a.token, id, 1, { action: 'submit' })).status).toBe(200);
    expect(await patch(a.token, id, { canonicalUrl: 'https://www.ojk.go.id/lain' })).toMatchObject({ status: 409, code: 'SOURCE_LOCKED' });

    await step(rina().token, id, 1, { action: 'approve' });
    expect(await ask('Apa itu obligasi?')).toMatchObject({ status: 'NOT_FOUND', citations: [] });
    const before = await knowledge();
    await step(a.token, id, 1, { action: 'publish' });
    expect(await ask('Apa itu obligasi?')).toMatchObject({ status: 'ANSWERED', answer: LESSONS[0].body, citations: [{ sourceUrl: 'https://www.ojk.go.id/obligasi' }] });
    const after = await knowledge();
    expect(after.lessons.at(-1)).toMatchObject({ sectionTitle: 'Apa itu obligasi', documentId: id, withheld: null });
    expect(after.usedChars).toBeGreaterThan(before.usedChars);

    await step(rina().token, id, 1, { action: 'withdraw', reason: REASON });
    expect((await ask('Apa itu obligasi?')).status).toBe('NOT_FOUND');
    expect(await knowledge()).toEqual(before);
  });
});

describe('the gate comes first, on every operation', () => {
  const all = (token) => [
    () => list(token),
    () => create(token, DOC),
    () => get(token, 101),
    () => patch(token, 101, { title: 'x' }),
    () => upload(token, PDF),
    () => version(token, 101, { fileId: 1, authors: AUTHORS }),
    () => editVersion(token, 101, 1, { reportingPeriod: 'x' }),
    () => step(token, 101, 1, { action: 'submit' }),
    () => review(token, 101, 1),
    () => grants(token, 103),
    () => grant(token, 103, { userId: 1 }),
    () => revoke(token, 103, 1, { reason: REASON }),
    () => authors(token),
    () => addAuthor(token, { displayName: 'Penulis', authorType: 'EDITORIAL' }),
  ];

  it('anonymous 401; a token the mock never issued (the sentinel included) 401; an ended session 401; an expired token 401 TOKEN_EXPIRED', async () => {
    for (const call of all(null)) expect(await call()).toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
    for (const call of all('test-only-token')) expect(await call()).toMatchObject({ status: 401, code: 'TOKEN_INVALID' });
    const publisher = hadi();
    revokeSession(Number(publisher.token.split('.')[1]));
    for (const call of all(publisher.token)) expect(await call()).toMatchObject({ status: 401 });
    const old = hadi();
    authClock.advance(2 * 60 * 60 * 1000);
    for (const call of all(old.token)) expect(await call()).toMatchObject({ status: 401, code: 'TOKEN_EXPIRED' });
    expect(staffResearchWritesForTests()).toBe(0);
  });

  it('a customer is 403 STAFF_ONLY on every operation and nothing changes', async () => {
    for (const call of all(signIn('raka_demo').token)) expect(await call()).toMatchObject({ status: 403, code: 'STAFF_ONLY' });
    for (const call of all(newCustomer('pelanggan_a').token)) expect(await call()).toMatchObject({ status: 403, code: 'STAFF_ONLY' });
    expect(staffResearchWritesForTests()).toBe(0);
  });

  it('a publisher without the code step is 403 MFA_REQUIRED', async () => {
    for (const call of all(signIn('penerbit_hadi', { mfaVerified: false }).token)) expect(await call()).toMatchObject({ status: 403, code: 'MFA_REQUIRED' });
  });

  it('ADMIN without RESEARCH_PUBLISHER, SUPPORT, MODERATOR, the ops grants and a member with no grant are 403 ROLE_REQUIRED', async () => {
    for (const username of ['admin_bayu', 'sinta_ops', 'moderator_dina', 'staf_multi_sari', 'ops_trading_aji', 'ops_keamanan_tio', 'staf_lain']) for (const call of all(signIn(username).token)) expect(await call(), username).toMatchObject({ status: 403, code: 'ROLE_REQUIRED' });
    const bare = hadi();
    setStaffGrantsForTests(bare.userId, []);
    for (const call of all(bare.token)) expect(await call()).toMatchObject({ status: 403, code: 'ROLE_REQUIRED' });
    expect(staffResearchWritesForTests()).toBe(0);
  });

  it('a multi-grant member with RESEARCH_PUBLISHER is in; a grant revoked between two requests blocks the second', async () => {
    expect((await list(signIn('staf_semua_peran').token)).status).toBe(200);
    const publisher = hadi();
    expect((await list(publisher.token)).status).toBe(200);
    setStaffGrantsForTests(publisher.userId, [{ code: 'ADMIN', expiresAt: null }]);
    expect(await list(publisher.token)).toMatchObject({ status: 403, code: 'ROLE_REQUIRED' });
  });

  it('the gate is before the validation: a bad body from a customer or a moderator is 403, not 400', async () => {
    expect((await create(signIn('raka_demo').token, { nonsense: 1 })).status).toBe(403);
    expect((await step(signIn('moderator_dina').token, 'abc', 1, {})).status).toBe(403);
  });
});

describe('the upload of a PDF (raw bytes) and its scan', () => {
  it('stores it as PENDING, answers 202 with the id, and reads it back as the uploader only; another person gets 404', async () => {
    const made = await upload(hadi().token, PDF);
    expect(made.status).toBe(202);
    expect(made.headers.get('Location')).toBe(`/api/v1/uploads/${made.data.fileId}`);
    expect(made.data).toMatchObject({ purpose: 'RESEARCH_VERSION', status: 'PENDING', usable: false, type: 'application/pdf', sizeBytes: PDF.length });
    expect(made.data.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect((await status(hadi().token, made.data.fileId)).data.status).toBe('PENDING');
    expect(await status(rina().token, made.data.fileId)).toMatchObject({ status: 404, code: 'FILE_NOT_FOUND' });
    expect(await status(signIn('raka_demo').token, made.data.fileId)).toMatchObject({ status: 404 });
    expect(await status(null, made.data.fileId)).toMatchObject({ status: 401 });
    expect(await status(hadi().token, 'abc')).toMatchObject({ status: 400 });
  });

  it('becomes CLEAN once the scan is done (the clock of the mock); a marker makes it BLOCKED or FAILED; another marker keeps it PENDING like a scanner that does not run', async () => {
    const a = hadi();
    const ok = (await upload(a.token, PDF)).data.fileId;
    const blocked = (await upload(a.token, `${PDF}BIONS-MOCK-BLOCKED`)).data.fileId;
    const failed = (await upload(a.token, `${PDF}BIONS-MOCK-SCAN-FAILED`)).data.fileId;
    const hold = (await upload(a.token, `${PDF}BIONS-MOCK-HOLD`)).data.fileId;
    authClock.advance(SCAN_DELAY_MS + 100);
    expect((await status(a.token, ok)).data).toMatchObject({ status: 'CLEAN', usable: true });
    expect((await status(a.token, blocked)).data).toMatchObject({ status: 'BLOCKED', usable: false });
    expect((await status(a.token, failed)).data).toMatchObject({ status: 'FAILED', usable: false });
    expect((await status(a.token, hold)).data).toMatchObject({ status: 'PENDING', usable: false });
    authClock.advance(60 * 60 * 1000);
    expect((await status(hadi().token, hold)).data.status).toBe('PENDING'); // a new sign-in: the old token is an hour old
  });

  it('refuses what the backend refuses: not a PDF type, a body that is not a PDF, empty, too large, a query, uploads off', async () => {
    const a = hadi().token;
    expect(await upload(a, PDF, 'image/png')).toMatchObject({ status: 415, code: 'UNSUPPORTED_FILE_TYPE' });
    expect(await upload(a, 'bukan pdf sama sekali')).toMatchObject({ status: 415, code: 'FILE_TYPE_MISMATCH' });
    expect(await upload(a, '')).toMatchObject({ status: 400, code: 'EMPTY_FILE' });
    setUploadLimitForTests(10);
    expect(await upload(a, PDF)).toMatchObject({ status: 413, code: 'FILE_TOO_LARGE', details: { values: { maxBytes: 10 } } });
    setUploadLimitForTests(10 * 1024 * 1024);
    expect(await outcome(client.post('/staff/research/uploads', new Blob([PDF], { type: 'application/pdf' }), { ...as(a), query: { x: 1 } }))).toMatchObject({ status: 400 });
    setUploadsDisabledForTests(true);
    expect(await upload(a, PDF)).toMatchObject({ status: 503, code: 'UPLOADS_DISABLED' });
    expect(staffResearchWritesForTests()).toBe(0);
  });
});

describe('documents and authors', () => {
  it('lists every document newest first, with its newest version, and filters by the three document statuses only', async () => {
    const all = await list(hadi().token);
    expect(all.status).toBe(200);
    expect(all.data.data[0]).toMatchObject({ documentId: 113, status: 'DRAFT', latestVersion: { versionNo: 1, status: 'DRAFT' } });
    expect(all.data.data.find((item) => item.documentId === 106)).toMatchObject({ latestVersion: null });
    expect(all.data.total).toBe(16);
    expect((await list(hadi().token, { status: 'WITHDRAWN' })).data.data.map((item) => item.documentId)).toEqual([111]);
    expect((await list(hadi().token, { status: 'APPROVED' })).data.data.map((item) => item.documentId)).toEqual([105, 104, 103, 102, 101, 98, 97, 96]);
    for (const bad of [{ status: 'IN_REVIEW' }, { status: 'PUBLISHED' }, { page: 0 }, { pageSize: 101 }, { search: 'x' }]) expect(await list(hadi().token, bad), JSON.stringify(bad)).toMatchObject({ status: 400 });
  });

  it('creates a document in DRAFT with no version, and refuses what the contract refuses', async () => {
    const made = await create(hadi().token, DOC);
    expect(made.status).toBe(201);
    expect(made.data).toMatchObject({ title: DOC.title, status: 'DRAFT', accessClass: 'ENTITLED', canonicalUrl: null, symbols: ['BNSA'], versions: [] });
    for (const bad of [
      { ...DOC, title: '' }, { ...DOC, title: 'x'.repeat(201) }, { ...DOC, title: 'é'.repeat(101) }, { ...DOC, accessClass: 'SECRET' }, { ...DOC, documentType: 'NEWS' }, { ...DOC, canonicalUrl: 'http://x.test' },
      { ...DOC, symbols: ['BNSA', 'BNSA'] }, { ...DOC, symbols: Array.from({ length: 11 }, (_, i) => `S${i}`) }, { ...DOC, extra: 1 }, { ...DOC, licenseReference: undefined }, [],
    ]) expect(await create(hadi().token, bad), JSON.stringify(bad).slice(0, 70)).toMatchObject({ status: 400 });
    expect(await create(hadi().token, { ...DOC, symbols: ['ZZZZ'] })).toMatchObject({ status: 400, code: 'UNKNOWN_SYMBOL' });
    expect(staffResearchWritesForTests()).toBe(1);
  });

  it('changes details with PATCH: fields left out stay, at least one is needed, an unknown field is refused, and an access class change reaches the customer at once', async () => {
    const id = (await create(hadi().token, { ...DOC, accessClass: 'PUBLIC' })).data.documentId;
    const changed = await patch(hadi().token, id, { title: 'Judul baru' });
    expect(changed.data).toMatchObject({ title: 'Judul baru', publisher: 'BIONS Riset', accessClass: 'PUBLIC' });
    for (const bad of [{}, { id: 5 }, { accessClass: 'X' }, { canonicalUrl: 'ftp://x' }]) expect(await patch(hadi().token, id, bad)).toMatchObject({ status: 400 });
    expect(await patch(hadi().token, 9999, { title: 'x' })).toMatchObject({ status: 404, code: 'RESEARCH_NOT_FOUND' });
    expect((await patch(hadi().token, id, { canonicalUrl: 'https://riset.example.test/a' })).data.canonicalUrl).toBe('https://riset.example.test/a');
    expect((await patch(hadi().token, id, { canonicalUrl: null })).data.canonicalUrl).toBeNull();
  });

  it('lists the authors and adds one; an author linked to a user must be a staff user', async () => {
    expect((await authors(hadi().token)).data.data.map((item) => [item.authorId, item.status])).toEqual([[1, 'ACTIVE'], [2, 'ACTIVE'], [3, 'ACTIVE'], [4, 'INACTIVE']]);
    const added = await addAuthor(hadi().token, { displayName: 'Dewi Lestari', authorType: 'INTERNAL_ANALYST', organization: 'BIONS', userId: 902 });
    expect(added).toMatchObject({ status: 201, data: { displayName: 'Dewi Lestari', status: 'ACTIVE', userId: 902, credentialVerifiedAt: null } });
    expect(await addAuthor(hadi().token, { displayName: 'X', authorType: 'EDITORIAL', userId: 1 })).toMatchObject({ status: 400, code: 'INVALID_AUTHOR_USER' });
    for (const bad of [{ authorType: 'EDITORIAL' }, { displayName: 'X', authorType: 'ROBOT' }, { displayName: 'X', authorType: 'EDITORIAL', extra: 1 }]) expect(await addAuthor(hadi().token, bad)).toMatchObject({ status: 400 });
  });
});

describe('versions', () => {
  it('starts a DRAFT version from a file of mine, with the authors: exactly one LEAD, each once, all ACTIVE', async () => {
    const a = hadi();
    const id = (await create(a.token, DOC)).data.documentId;
    const fileId = await cleanFile(a.token);
    const made = await version(a.token, id, { fileId, authors: AUTHORS, reportingPeriod: 'Kuartal IV 2026' });
    expect(made.status).toBe(201);
    expect(made.data.versions[0]).toMatchObject({ versionNo: 1, status: 'DRAFT', reportingPeriod: 'Kuartal IV 2026', file: { fileId, status: 'CLEAN' }, authors: [{ authorId: 2, displayName: 'Rina Pratama', role: 'LEAD' }], events: [{ eventType: 'DRAFT_CREATED', actorUsername: 'penerbit_hadi' }] });
  });

  it('refuses bad authors (400 INVALID_AUTHORS), bad shapes (400), a file that is not mine (404), used (409), blocked (409), and a second version in preparation (409 VERSION_IN_PROGRESS)', async () => {
    const a = hadi();
    const id = (await create(a.token, DOC)).data.documentId;
    const fileId = await cleanFile(a.token);
    const lead = (authorId) => ({ authorId, role: 'LEAD', conflictDisclosure: 'x' });
    const co = (authorId) => ({ authorId, role: 'CO_AUTHOR', conflictDisclosure: 'x' });
    expect(await version(a.token, id, { fileId, authors: [] })).toMatchObject({ status: 400 }); // an empty list is the shape check of the contract
    for (const bad of [[co(2)], [lead(2), lead(1)], [lead(2), co(2)], [lead(4)], [lead(99)]]) expect(await version(a.token, id, { fileId, authors: bad }), JSON.stringify(bad)).toMatchObject({ status: 400, code: 'INVALID_AUTHORS' });
    for (const bad of [{ fileId, authors: [{ authorId: 2, role: 'LEAD' }] }, { fileId, authors: AUTHORS, extra: 1 }, { authors: AUTHORS }, { fileId, authors: AUTHORS, tradingIdeas: [{ symbol: 'BNSA' }] }, { fileId: 'x', authors: AUTHORS }]) expect(await version(a.token, id, bad)).toMatchObject({ status: 400 });
    expect(await version(rina().token, id, { fileId, authors: AUTHORS })).toMatchObject({ status: 404, code: 'FILE_NOT_FOUND' });
    expect(await version(a.token, 9999, { fileId, authors: AUTHORS })).toMatchObject({ status: 404, code: 'RESEARCH_NOT_FOUND' });
    const blocked = (await upload(a.token, `${PDF}BIONS-MOCK-BLOCKED`)).data.fileId;
    authClock.advance(SCAN_DELAY_MS + 100);
    expect(await version(a.token, id, { fileId: blocked, authors: AUTHORS })).toMatchObject({ status: 409, code: 'FILE_NOT_USABLE' });
    expect((await version(a.token, id, { fileId, authors: AUTHORS })).status).toBe(201);
    const other = (await create(a.token, DOC)).data.documentId;
    expect(await version(a.token, other, { fileId, authors: AUTHORS })).toMatchObject({ status: 409, code: 'FILE_ALREADY_USED' });
    const second = await cleanFile(a.token, `${PDF}2`);
    expect(await version(a.token, id, { fileId: second, authors: AUTHORS })).toMatchObject({ status: 409, code: 'VERSION_IN_PROGRESS', details: { values: { versionNo: 1, status: 'DRAFT' } } });
    expect((await get(a.token, id)).data.versions).toHaveLength(1); // no second draft
  });

  it('changes a DRAFT or CHANGES_REQUESTED version only; a list sent replaces the old one; fields left out stay', async () => {
    const a = hadi();
    expect((await editVersion(a.token, 107, 1, { reportingPeriod: 'Kuartal I 2027' })).data.versions[0]).toMatchObject({ reportingPeriod: 'Kuartal I 2027', authors: [{ authorId: 2 }] });
    expect((await editVersion(a.token, 109, 1, { authors: [{ authorId: 3, role: 'LEAD', conflictDisclosure: 'Tidak ada.' }] })).data.versions[0].authors).toEqual([expect.objectContaining({ authorId: 3, displayName: 'Bima Santoso' })]);
    for (const no of [108, 110, 111]) expect(await editVersion(a.token, no, 1, { reportingPeriod: 'x' })).toMatchObject({ status: 409, code: 'INVALID_WORKFLOW_STATE' });
    expect(await editVersion(a.token, 107, 1, {})).toMatchObject({ status: 400 });
    expect(await editVersion(a.token, 107, 5, { reportingPeriod: 'x' })).toMatchObject({ status: 404, code: 'VERSION_NOT_FOUND' });
    expect(await editVersion(a.token, 9999, 1, { reportingPeriod: 'x' })).toMatchObject({ status: 404, code: 'RESEARCH_NOT_FOUND' });
    const fresh = await cleanFile(a.token, `${PDF}new`);
    expect((await editVersion(a.token, 107, 1, { fileId: fresh })).data.versions[0].file.fileId).toBe(fresh);
  });
});

describe('the workflow and FOUR EYES, enforced by the server', () => {
  it('the person who submitted can neither approve nor ask for changes (403 SECOND_PERSON_REQUIRED); the other publisher can', async () => {
    const id = await inReview();
    expect(await step(hadi().token, id, 1, { action: 'approve' })).toMatchObject({ status: 403, code: 'SECOND_PERSON_REQUIRED' });
    expect(await step(hadi().token, id, 1, { action: 'requestChanges', reason: REASON })).toMatchObject({ status: 403, code: 'SECOND_PERSON_REQUIRED' });
    expect((await get(hadi().token, id)).data.versions[0].status).toBe('IN_REVIEW');
    const approved = await step(rina().token, id, 1, { action: 'approve' });
    expect(approved.status).toBe(200);
    expect(approved.data.versions[0]).toMatchObject({ status: 'APPROVED', approvedByUserId: 903 });
    expect(approved.data.versions[0].events.map((event) => [event.eventType, event.actorUsername])).toEqual([['DRAFT_CREATED', 'penerbit_hadi'], ['SUBMITTED', 'penerbit_hadi'], ['APPROVED', 'penerbit_rina']]);
  });

  it('a person with several grants is still one person; a publisher whose grant went away can not act at all', async () => {
    const id = await inReview();
    const all = signIn('staf_semua_peran');
    expect((await step(all.token, id, 1, { action: 'requestChanges', reason: REASON })).status).toBe(200); // a third person, with the grant
    const b = rina();
    setStaffGrantsForTests(b.userId, []);
    expect(await step(b.token, id, 1, { action: 'approve' })).toMatchObject({ status: 403, code: 'ROLE_REQUIRED' });
  });

  it('the whole path: submit, approve, publish; the version published before becomes SUPERSEDED; withdraw sets the document WITHDRAWN when none is published', async () => {
    const a = hadi();
    const b = rina();
    const id = await inReview();
    await step(b.token, id, 1, { action: 'approve' });
    const published = await step(a.token, id, 1, { action: 'publish' });
    expect(published.data).toMatchObject({ status: 'APPROVED' });
    expect(published.data.versions[0]).toMatchObject({ status: 'PUBLISHED' });
    expect(published.data.versions[0].publishedAt).not.toBeNull();
    const fileId = await cleanFile(a.token, `${PDF}v2`);
    await version(a.token, id, { fileId, authors: AUTHORS });
    await step(a.token, id, 2, { action: 'submit' });
    await step(b.token, id, 2, { action: 'approve' });
    const second = await step(a.token, id, 2, { action: 'publish' });
    expect(second.data.versions.map((item) => [item.versionNo, item.status])).toEqual([[1, 'SUPERSEDED'], [2, 'PUBLISHED']]);
    expect((await step(b.token, id, 2, { action: 'withdraw', reason: REASON })).data).toMatchObject({ status: 'WITHDRAWN' });
    expect((await get(a.token, id)).data.versions.map((item) => item.status)).toEqual(['SUPERSEDED', 'WITHDRAWN']);
  });

  it('refuses a step the state does not allow (409 INVALID_WORKFLOW_STATE), a file that is not CLEAN (409 FILE_NOT_CLEAN), a schedule in the past (400), and a scheduled version before its time (409 NOT_YET_DUE)', async () => {
    const a = hadi();
    expect(await step(a.token, 107, 1, { action: 'approve' })).toMatchObject({ status: 409, code: 'INVALID_WORKFLOW_STATE' });
    expect(await step(a.token, 107, 1, { action: 'publish' })).toMatchObject({ status: 409, code: 'INVALID_WORKFLOW_STATE' });
    expect(await step(a.token, 107, 1, { action: 'withdraw', reason: REASON })).toMatchObject({ status: 409, code: 'INVALID_WORKFLOW_STATE' });
    expect(await step(a.token, 108, 1, { action: 'submit' })).toMatchObject({ status: 409, code: 'INVALID_WORKFLOW_STATE' });
    expect(await step(a.token, 112, 1, { action: 'submit' })).toMatchObject({ status: 409, code: 'FILE_NOT_CLEAN' }); // BLOCKED
    expect(await step(a.token, 113, 1, { action: 'submit' })).toMatchObject({ status: 409, code: 'FILE_NOT_CLEAN' }); // PENDING: it is not safe
    const id = await inReview();
    expect(await step(rina().token, id, 1, { action: 'approve', scheduledPublishAt: '2020-01-01T00:00:00Z' })).toMatchObject({ status: 400, code: 'SCHEDULE_IN_PAST' });
    const later = new Date(authClock.now() + 3600_000).toISOString();
    expect((await step(rina().token, id, 1, { action: 'approve', scheduledPublishAt: later })).data.versions[0].scheduledPublishAt).toBe(later.replace(/\.\d{3}Z$/, 'Z'));
    expect(await step(hadi().token, id, 1, { action: 'publish' })).toMatchObject({ status: 409, code: 'NOT_YET_DUE' });
    authClock.advance(3600_000 + 1000);
    expect((await step(hadi().token, id, 1, { action: 'publish' })).status).toBe(200);
  });

  it('a file that is not CLEAN can not be approved or published even when it was CLEAN at the start (the status is read at each step)', async () => {
    const a = hadi();
    const id = (await create(a.token, DOC)).data.documentId;
    const made = await upload(a.token, PDF);
    await version(a.token, id, { fileId: made.data.fileId, authors: AUTHORS });
    expect(await step(a.token, id, 1, { action: 'submit' })).toMatchObject({ status: 409, code: 'FILE_NOT_CLEAN' }); // still PENDING
    authClock.advance(SCAN_DELAY_MS + 100);
    expect((await step(a.token, id, 1, { action: 'submit' })).status).toBe(200);
  });

  it('refuses bad bodies: unknown action, missing or short reason for requestChanges and withdraw, a schedule on another action, unknown fields', async () => {
    const id = await inReview();
    const b = rina().token;
    for (const bad of [{ action: 'delete' }, {}, { action: 'requestChanges' }, { action: 'requestChanges', reason: 'pendek' }, { action: 'withdraw', reason: 'x' }, { action: 'publish', scheduledPublishAt: '2030-01-01T00:00:00Z' }, { action: 'approve', scheduledPublishAt: 'besok' }, { action: 'approve', extra: 1 }, { action: 'approve', reason: 'x'.repeat(401) }]) expect(await step(b, id, 1, bad), JSON.stringify(bad)).toMatchObject({ status: 400 });
    expect(await step(b, id, 9, { action: 'approve' })).toMatchObject({ status: 404, code: 'VERSION_NOT_FOUND' });
    expect(await step(b, 9999, 1, { action: 'approve' })).toMatchObject({ status: 404, code: 'RESEARCH_NOT_FOUND' });
  });

  it('the review PDF: any state, CLEAN files only, as a download with its SHA-256; not CLEAN is 409', async () => {
    const a = hadi();
    const file = await review(a.token, 108, 1);
    expect(file.status).toBe(200);
    expect(file.headers.get('Content-Type')).toBe('application/pdf');
    expect(file.headers.get('Content-Disposition')).toBe('attachment; filename="research-108-v1.pdf"');
    expect(file.headers.get('X-Document-SHA256')).toMatch(/^[0-9a-f]{64}$/);
    expect(file.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await review(a.token, 112, 1)).toMatchObject({ status: 409, code: 'FILE_NOT_AVAILABLE' });
    expect(await review(a.token, 113, 1)).toMatchObject({ status: 409, code: 'FILE_NOT_AVAILABLE' });
    expect(await review(a.token, 106, 1)).toMatchObject({ status: 404, code: 'VERSION_NOT_FOUND' });
  });
});

describe('what the customer reads, on the SAME documents', () => {
  it('a new document is invisible until published; then it is in the customer list (PUBLIC) with the uploaded bytes; withdrawing makes it not found again', async () => {
    const raka = signIn('raka_demo');
    const a = hadi();
    const b = rina();
    const id = await inReview({ accessClass: 'PUBLIC' });
    expect(await customerList(raka)).not.toContain(id);
    expect(await outcome(client.get(`/research/${id}`, as(raka.token)))).toMatchObject({ status: 404, code: 'RESEARCH_NOT_FOUND' });
    await step(b.token, id, 1, { action: 'approve' });
    expect(await customerList(raka)).not.toContain(id); // approved is not published
    await step(a.token, id, 1, { action: 'publish' });
    expect(await customerList(raka)).toContain(id);
    const seen = await outcome(client.get(`/research/${id}`, as(raka.token)));
    expect(seen.data).toMatchObject({ documentId: id, title: DOC.title, accessClass: 'PUBLIC', currentVersion: { versionNo: 1, status: 'PUBLISHED', file: { available: true } } });
    expect(JSON.stringify(seen.data)).not.toMatch(/events|actorUserId|approvedByUserId|scheduledPublishAt|staffStatus/);
    const pdf = await outcome(client.get(`/research/${id}/versions/1/download`, { ...as(raka.token), parseAs: 'blob' }));
    expect(pdf.status).toBe(200);
    expect(await pdf.data.text()).toBe(PDF);
    await step(b.token, id, 1, { action: 'withdraw', reason: REASON });
    expect(await customerList(raka)).not.toContain(id);
    expect(await outcome(client.get(`/research/${id}`, as(raka.token)))).toMatchObject({ status: 404 });
    expect((await get(a.token, id)).data.status).toBe('WITHDRAWN');
  });

  it('a draft, a version in review and an approved one are never readable by a customer, whatever the access class', async () => {
    const raka = signIn('raka_demo');
    for (const id of [106, 107, 108, 109, 110, 111, 112, 113]) expect(await outcome(client.get(`/research/${id}`, as(raka.token))), String(id)).toMatchObject({ status: 404 });
    expect((await customerList(raka)).every((id) => id <= 105)).toBe(true);
  });

  it('a grant opens an ENTITLED document to that customer only, for its period; revoking it closes it at once; a document that is not ENTITLED takes no grant', async () => {
    const a = hadi();
    const b = rina();
    const friend = newCustomer('pelanggan_a');
    const other = newCustomer('pelanggan_b');
    const id = await inReview({ accessClass: 'ENTITLED' });
    await step(b.token, id, 1, { action: 'approve' });
    await step(a.token, id, 1, { action: 'publish' });
    expect(await customerList(friend)).not.toContain(id);
    const given = await grant(a.token, id, { userId: friend.userId });
    expect(given).toMatchObject({ status: 201, data: { userId: friend.userId, username: 'pe***a', documentId: id, active: true, revokedAt: null, validUntil: null } });
    expect(await customerList(friend)).toContain(id);
    expect(await customerList(other)).not.toContain(id);
    expect(await outcome(client.get(`/research/${id}`, as(other.token)))).toMatchObject({ status: 404 });
    expect((await outcome(client.get(`/research/${id}/versions/1/download`, { ...as(friend.token), parseAs: 'blob' }))).status).toBe(200);
    expect(await grant(a.token, id, { userId: friend.userId })).toMatchObject({ status: 409, code: 'GRANT_EXISTS', details: { values: { grantId: given.data.grantId } } });
    const revoked = await revoke(b.token, id, given.data.grantId, { reason: REASON });
    expect(revoked).toMatchObject({ status: 200, data: { grantId: given.data.grantId, active: false } });
    expect(revoked.data.revokedAt).not.toBeNull();
    expect(await customerList(friend)).not.toContain(id);
    expect(await outcome(client.get(`/research/${id}/versions/1/download`, { ...as(friend.token), parseAs: 'blob' }))).toMatchObject({ status: 404 });
    expect(await revoke(a.token, id, given.data.grantId, { reason: REASON })).toMatchObject({ status: 409, code: 'GRANT_ALREADY_REVOKED' });
    expect((await grant(a.token, id, { userId: friend.userId })).status).toBe(201); // a new grant after a revoked one is allowed
    const open = (await create(a.token, { ...DOC, accessClass: 'PUBLIC' })).data.documentId;
    expect(await grant(a.token, open, { userId: friend.userId })).toMatchObject({ status: 409, code: 'NOT_ENTITLED_DOCUMENT' });
  });

  it('the grant of the dataset (the demo customer reads 103) is a real grant record: listed, revocable, and then the demo customer loses 103', async () => {
    const raka = signIn('raka_demo');
    const a = hadi();
    expect(await customerList(raka)).toContain(103);
    const listed = await grants(a.token, 103);
    expect(listed.data.data).toEqual([expect.objectContaining({ userId: 1, username: 'ra***o', documentId: 103, active: true })]);
    await revoke(a.token, 103, listed.data.data[0].grantId, { reason: REASON });
    expect(await customerList(raka)).not.toContain(103);
    expect(await outcome(client.get('/research/103', as(raka.token)))).toMatchObject({ status: 404 });
  });

  it('a grant has a period: not yet valid is not access, and an ended one is not access', async () => {
    const a = hadi();
    const friend = newCustomer('pelanggan_a');
    const soon = new Date(authClock.now() + 3600_000).toISOString();
    expect((await grant(a.token, 103, { userId: friend.userId, validFrom: soon })).data.active).toBe(false);
    expect(await customerList(friend)).not.toContain(103);
    authClock.advance(3600_000 + 1000);
    expect(await customerList({ token: tokenOf(friend.userId) })).toContain(103);
    expect(await grant(hadi().token, 103, { userId: signIn('pengguna_baru').userId, validFrom: '2026-12-01T00:00:00Z', validUntil: '2026-11-01T00:00:00Z' })).toMatchObject({ status: 400, code: 'INVALID_PERIOD' });
  });

  it('refuses what the contract refuses for a grant: unknown or suspended users, bad bodies, an unknown document or grant', async () => {
    const a = hadi().token;
    expect(await grant(a, 103, { userId: 424242 })).toMatchObject({ status: 404, code: 'USER_NOT_FOUND' });
    expect(await grant(a, 103, { userId: findMockUserByUsername('akun_tersuspensi').userId })).toMatchObject({ status: 404, code: 'USER_NOT_FOUND' });
    for (const bad of [{}, { userId: 'x' }, { userId: 1, extra: 1 }, { userId: 1, validFrom: 'sekarang' }]) expect(await grant(a, 103, bad)).toMatchObject({ status: 400 });
    expect(await grant(a, 9999, { userId: 1 })).toMatchObject({ status: 404, code: 'RESEARCH_NOT_FOUND' });
    expect(await grants(a, 9999)).toMatchObject({ status: 404 });
    expect(await revoke(a, 103, 424242, { reason: REASON })).toMatchObject({ status: 404, code: 'GRANT_NOT_FOUND' });
    expect(await revoke(a, 101, 10, { reason: REASON })).toMatchObject({ status: 404, code: 'GRANT_NOT_FOUND' }); // a grant of another document
    expect(await revoke(a, 103, 10, {})).toMatchObject({ status: 400 });
  });
});

describe('a write whose answer is lost still happened exactly once', () => {
  it('lost: the document is created once; the client sees a network failure; a read shows it once', async () => {
    setStaffResearchFaultForTests('lost');
    expect(await create(hadi().token, DOC)).toMatchObject({ status: 'network' });
    expect(staffResearchWritesForTests()).toBe(1);
    expect((await list(hadi().token)).data.data.filter((item) => item.title === DOC.title)).toHaveLength(1);
  });

  it('error500 and garbage: committed too; a lost upload answer leaves a file the client does not know the id of', async () => {
    setStaffResearchFaultForTests('error500');
    expect((await upload(hadi().token, PDF)).status).toBe(500);
    setStaffResearchFaultForTests('garbage');
    expect((await create(hadi().token, DOC)).data).toEqual({ unexpected: true });
    expect(staffResearchWritesForTests()).toBe(2);
  });
});
