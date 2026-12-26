// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { AppError, ERROR_CODES } from './appError.js';
import { STAFF_RESEARCH_WRITE_OPERATIONS, matchStaffResearchOperation } from './staffResearchWritePolicy.js';
import { createStaffResearchApi } from './staffResearchApi.js';
import { createStaffResearchWriteApi } from './staffResearchWriteApi.js';
import { createStaffResearchWriteTransport } from './staffResearchWriteTransport.js';

/** Batch 21f: the Staff Research write boundary: exactly nine writes (POST and PATCH), sent once, never replayed, honest about what it can not know; and the reads that go with it. */
const REASON = 'Alasan yang cukup panjang.';
const author = (extra = {}) => ({ authorId: 2, displayName: 'Rina', organization: null, authorType: 'INTERNAL_ANALYST', role: 'LEAD', conflictDisclosure: 'Tidak ada.', ...extra });
const event = (eventType, extra = {}) => ({ eventType, actorUserId: 902, actorUsername: 'penerbit_hadi', occurredAt: '2026-12-20T01:00:00Z', reason: null, supersedesVersionId: null, ...extra });
const version = (extra = {}) => ({ versionNo: 1, status: 'DRAFT', reportingPeriod: null, publishedAt: null, scheduledPublishAt: null, approvedByUserId: null, sha256: 'a'.repeat(64), file: { fileId: 8001, status: 'CLEAN', sizeBytes: 30 }, createdAt: '2026-12-20T01:00:00Z', authors: [author()], tradingIdeas: [], events: [event('DRAFT_CREATED')], ...extra });
const document = (extra = {}) => ({ documentId: 7, title: 'Judul', publisher: 'BIONS Riset', documentType: 'COMPANY', accessClass: 'ENTITLED', canonicalUrl: null, licenseReference: 'SIM-LIC', symbols: ['BNSA'], status: 'DRAFT', createdAt: '2026-12-20T01:00:00Z', versions: [], ...extra });
const file = (extra = {}) => ({ fileId: 8001, purpose: 'RESEARCH_VERSION', status: 'PENDING', usable: false, type: 'application/pdf', sizeBytes: 5, sha256: 'b'.repeat(64), uploadedAt: '2026-12-20T01:00:00Z', scan: { scanner: null, result: null }, ...extra });
const grant = (extra = {}) => ({ grantId: 11, userId: 9, username: 'pelanggan', documentId: 7, validFrom: '2026-12-20T01:00:00Z', validUntil: null, revokedAt: null, createdAt: '2026-12-20T01:00:00Z', active: true, ...extra });
const pdf = () => new Blob(['%PDF-'], { type: 'application/pdf' });
const DOCBODY = { title: 'Judul', publisher: 'BIONS Riset', accessClass: 'ENTITLED', licenseReference: 'SIM-LIC', documentType: 'COMPANY', symbols: ['BNSA'] };
const AUTHORS = [{ authorId: 2, role: 'LEAD', conflictDisclosure: 'Tidak ada.' }];
const D = '/staff/research/documents/7';
const answers = (path) => {
  if (path === '/staff/research/uploads') return { status: 202, data: file() };
  if (path === '/staff/research/documents') return { status: 201, data: document() };
  if (path.endsWith('/grants')) return { status: 201, data: grant() };
  if (path.endsWith('/revoke')) return { status: 200, data: grant({ revokedAt: '2026-12-21T01:00:00Z', active: false }) };
  if (path === '/staff/research/authors') return { status: 201, data: { authorId: 5, userId: null, displayName: 'Dewi', organization: null, authorType: 'EDITORIAL', credentialReference: null, credentialVerifiedAt: null, status: 'ACTIVE' } };
  if (path.endsWith('/workflow')) return { status: 200, data: document({ versions: [version({ status: 'IN_REVIEW', events: [event('DRAFT_CREATED'), event('SUBMITTED')] })] }) };
  return { status: path.endsWith('/versions') ? 201 : 200, data: document({ versions: [version()] }) };
};
function setup({ post, patch, auth = { status: 'authenticated', generation: 1 } } = {}) {
  const state = { ...auth };
  const calls = { post: vi.fn(post ?? (async (path) => answers(path))), patch: vi.fn(patch ?? (async (path) => answers(path))) };
  const transport = createStaffResearchWriteTransport({ transport: calls, getAuth: () => ({ ...state }) });
  return { transport, calls, state };
}
const failure = (promise) => promise.then(() => null, (error) => error);
const refused = (status, code = 'VERSION_IN_PROGRESS') => new AppError('x', { status, code });
const bad = { code: ERROR_CODES.INVALID_RESPONSE, outcomeUncertain: true };

describe('the allowlist (closed: nine writes, POST and PATCH only)', () => {
  it('names exactly the nine and nothing else', () => {
    expect(STAFF_RESEARCH_WRITE_OPERATIONS.map((operation) => operation.name)).toEqual(['uploadPdf', 'createDocument', 'updateDocument', 'createVersion', 'updateVersion', 'workflow', 'createGrant', 'revokeGrant', 'createAuthor']);
    expect(STAFF_RESEARCH_WRITE_OPERATIONS.map((operation) => operation.method).every((method) => method === 'POST' || method === 'PATCH')).toBe(true);
    expect(Object.isFrozen(STAFF_RESEARCH_WRITE_OPERATIONS)).toBe(true);
  });

  it('matches only the nine method and path pairs with plain positive ids', () => {
    for (const [method, path, name, ids] of [
      ['POST', '/staff/research/uploads', 'uploadPdf', {}], ['POST', '/staff/research/documents', 'createDocument', {}], ['PATCH', D, 'updateDocument', { documentId: 7 }], ['POST', `${D}/versions`, 'createVersion', { documentId: 7 }],
      ['PATCH', `${D}/versions/2`, 'updateVersion', { documentId: 7, versionNo: 2 }], ['POST', `${D}/versions/2/workflow`, 'workflow', { documentId: 7, versionNo: 2 }], ['POST', `${D}/grants`, 'createGrant', { documentId: 7 }],
      ['POST', `${D}/grants/11/revoke`, 'revokeGrant', { documentId: 7, grantId: 11 }], ['POST', '/staff/research/authors', 'createAuthor', {}],
    ]) expect(matchStaffResearchOperation(method, path)).toMatchObject({ operation: { name }, ids });
    for (const [method, path] of [
      ['GET', D], ['PUT', D], ['DELETE', D], ['DELETE', `${D}/grants/11`], ['POST', D], ['PATCH', '/staff/research/documents'], ['PATCH', '/staff/research/uploads'], ['PATCH', `${D}/versions`], ['PUT', `${D}/versions/2`], ['POST', `${D}/versions/2`], ['PATCH', `${D}/versions/2/workflow`],
      ['POST', `${D}/versions/2/download`], ['POST', `${D}/grants/11`], ['PATCH', `${D}/grants/11/revoke`], ['POST', '/staff/research/authors/5'], ['PATCH', '/staff/research/authors'], ['post', D], [null, D],
      ['POST', `${D}?x=1`], ['POST', '/staff/research/documents/0/versions'], ['POST', '/staff/research/documents/01/versions'], ['POST', '/staff/research/documents/-1/versions'], ['POST', '/staff/research/documents/1.5/versions'], ['PATCH', '/staff/research/documents/abc'],
      ['POST', '/staff/research/documents/99999999999999999/versions'], ['POST', '//staff/research/uploads'], ['POST', '/uploads'], ['POST', '/staff/research'], ['POST', '/research/7/versions'], ['POST', '/staff/support/cases/5/assign'], ['POST', '/staff/moderation/queue'],
      ['POST', '/staff/ops/outbox/5/replay'], ['POST', '/posts'], ['POST', '/orders'], ['POST', `${D}/versions${'a'.repeat(200)}`],
    ]) expect(matchStaffResearchOperation(method, path), `${method} ${path}`).toBeNull();
  });
});

describe('what is refused BEFORE anything is sent', () => {
  const W = { action: 'submit' };
  const sets = [
    ['GET', D, { generation: 1 }], ['POST', '/uploads', { body: pdf(), generation: 1 }], ['POST', '/staff/research/uploads', { generation: 1 }], ['POST', '/staff/research/uploads', { body: new Blob(['x'], { type: 'text/plain' }), generation: 1 }],
    ['POST', '/staff/research/uploads', { body: new Blob([], { type: 'application/pdf' }), generation: 1 }], ['POST', '/staff/research/uploads', { body: { file: 'x' }, generation: 1 }], ['POST', '/staff/research/uploads', { body: '%PDF-', generation: 1 }],
    ['POST', '/staff/research/documents', { body: { ...DOCBODY, extra: 1 }, generation: 1 }], ['POST', '/staff/research/documents', { body: { ...DOCBODY, title: '' }, generation: 1 }], ['POST', '/staff/research/documents', { body: { ...DOCBODY, title: '  belum dibersihkan ' }, generation: 1 }],
    ['POST', '/staff/research/documents', { body: { ...DOCBODY, accessClass: 'SECRET' }, generation: 1 }], ['POST', '/staff/research/documents', { body: { ...DOCBODY, canonicalUrl: 'http://x.test' }, generation: 1 }], ['POST', '/staff/research/documents', { body: { ...DOCBODY, symbols: ['A', 'A'] }, generation: 1 }],
    ['POST', '/staff/research/documents', { body: { title: 'x' }, generation: 1 }], ['PATCH', D, { body: {}, generation: 1 }], ['PATCH', D, { body: { id: 1 }, generation: 1 }], ['PATCH', D, { body: { documentType: 'NEWS' }, generation: 1 }],
    ['POST', `${D}/versions`, { body: { authors: AUTHORS }, generation: 1 }], ['POST', `${D}/versions`, { body: { fileId: 1 }, generation: 1 }], ['POST', `${D}/versions`, { body: { fileId: 1, authors: [] }, generation: 1 }],
    ['POST', `${D}/versions`, { body: { fileId: 1, authors: [{ authorId: 2, role: 'CO_AUTHOR', conflictDisclosure: 'x' }] }, generation: 1 }], ['POST', `${D}/versions`, { body: { fileId: 1, authors: [...AUTHORS, { authorId: 2, role: 'REVIEWER', conflictDisclosure: 'x' }] }, generation: 1 }],
    ['POST', `${D}/versions`, { body: { fileId: 1, authors: AUTHORS, tradingIdeas: [] }, generation: 1 }], ['POST', `${D}/versions`, { body: { fileId: '1', authors: AUTHORS }, generation: 1 }],
    ['PATCH', `${D}/versions/1`, { body: {}, generation: 1 }], ['PATCH', `${D}/versions/1`, { body: { tradingIdeas: [] }, generation: 1 }], ['PATCH', `${D}/versions/1`, { body: { status: 'APPROVED' }, generation: 1 }],
    ['POST', `${D}/versions/1/workflow`, { body: { action: 'delete' }, generation: 1 }], ['POST', `${D}/versions/1/workflow`, { body: { action: 'requestChanges' }, generation: 1 }], ['POST', `${D}/versions/1/workflow`, { body: { action: 'withdraw', reason: 'pendek' }, generation: 1 }],
    ['POST', `${D}/versions/1/workflow`, { body: { action: 'publish', scheduledPublishAt: '2030-01-01T00:00:00Z' }, generation: 1 }], ['POST', `${D}/versions/1/workflow`, { body: { action: 'approve', scheduledPublishAt: 'besok' }, generation: 1 }],
    ['POST', `${D}/versions/1/workflow`, { body: { ...W, extra: 1 }, generation: 1 }], ['POST', `${D}/versions/1/workflow`, { generation: 1 }],
    ['POST', `${D}/grants`, { body: {}, generation: 1 }], ['POST', `${D}/grants`, { body: { userId: 'x' }, generation: 1 }], ['POST', `${D}/grants`, { body: { userId: 1, username: 'x' }, generation: 1 }],
    ['POST', `${D}/grants`, { body: { userId: 1, validFrom: '2030-01-02T00:00:00Z', validUntil: '2030-01-01T00:00:00Z' }, generation: 1 }], ['POST', `${D}/grants/11/revoke`, { body: {}, generation: 1 }], ['POST', `${D}/grants/11/revoke`, { body: { reason: REASON, x: 1 }, generation: 1 }],
    ['POST', '/staff/research/authors', { body: { displayName: 'x' }, generation: 1 }], ['POST', '/staff/research/authors', { body: { displayName: 'x', authorType: 'ROBOT' }, generation: 1 }], ['POST', '/staff/research/authors', { body: { displayName: 'x', authorType: 'EDITORIAL', userId: 1 }, generation: 1 }],
    ['POST', `${D}/grants`, { body: { userId: 1 }, generation: 1, headers: { 'Idempotency-Key': 'x' } }], ['POST', `${D}/grants`, { body: { userId: 1 }, generation: 1, idempotencyKey: 'x' }], ['POST', `${D}/grants`, { body: { userId: 1 }, generation: 1, replay: 'safe' }],
    ['POST', `${D}/grants`, { body: { userId: 1 }, generation: 1, query: { a: 1 } }], ['POST', `${D}/grants`, { body: { userId: 1 } }], ['POST', `${D}/grants`, { body: { userId: 1 }, generation: -1 }], ['POST', `${D}/grants`, { body: { userId: 1 }, generation: 1, signal: {} }],
  ];
  it.each(sets.map((entry, index) => [index, ...entry]))('#%i %s %s is INVALID_REQUEST and sends nothing', async (_index, method, path, input) => {
    const { transport, calls } = setup();
    const error = await failure(transport.request(method, path, input));
    expect(error).toBeInstanceOf(AppError);
    expect(error.code).toBe(ERROR_CODES.INVALID_REQUEST);
    expect(calls.post).not.toHaveBeenCalled();
    expect(calls.patch).not.toHaveBeenCalled();
  });

  it('refuses a request when the session is not the generation it started under (sent: false, not uncertain)', async () => {
    const { transport, calls } = setup({ auth: { status: 'authenticated', generation: 2 } });
    expect(await failure(transport.request('POST', `${D}/grants`, { body: { userId: 1 }, generation: 1 }))).toMatchObject({ code: ERROR_CODES.REQUEST_ABORTED, outcomeUncertain: false });
    expect(calls.post).not.toHaveBeenCalled();
  });

  it('needs a transport with post and patch and a getAuth; offers no put or delete', () => {
    expect(() => createStaffResearchWriteTransport({ transport: { post: vi.fn() }, getAuth: () => ({}) })).toThrow(TypeError);
    expect(() => createStaffResearchWriteTransport({ transport: { post: vi.fn(), patch: vi.fn() } })).toThrow(TypeError);
    expect(Object.keys(setup().transport).sort()).toEqual(['isCurrent', 'request']);
  });
});

describe('what is sent', () => {
  it('a JSON write is ONE call of post or patch with the Bearer option, replay never, the generation, no header and no Idempotency-Key', async () => {
    const { transport, calls } = setup({ patch: async () => ({ status: 200, data: document({ title: 'Baru' }) }) });
    await transport.request('POST', `${D}/grants`, { body: { userId: 9 }, generation: 1 });
    await transport.request('PATCH', D, { body: { title: 'Baru' }, generation: 1 });
    expect(calls.post).toHaveBeenCalledTimes(1);
    expect(calls.patch).toHaveBeenCalledTimes(1);
    expect(calls.post).toHaveBeenCalledWith(`${D}/grants`, { userId: 9 }, { auth: 'bearer', replay: 'never', generation: 1 });
    expect(calls.patch).toHaveBeenCalledWith(D, { title: 'Baru' }, { auth: 'bearer', replay: 'never', generation: 1 });
    expect(JSON.stringify([calls.post.mock.calls, calls.patch.mock.calls])).not.toMatch(/idempotency|headers/i);
  });

  it('the PDF is sent as the very Blob (raw, not wrapped in JSON or a form), with no header of its own', async () => {
    const { transport, calls } = setup();
    const body = pdf();
    await transport.request('POST', '/staff/research/uploads', { body, generation: 1 });
    expect(calls.post.mock.calls[0][1]).toBe(body);
    expect(calls.post.mock.calls[0][2]).toEqual({ auth: 'bearer', replay: 'never', generation: 1 });
  });

  it('shares ONE request among identical calls while one is on the wire (a double click) and sends again only after it ended; two different files are two requests', async () => {
    let release;
    const { transport, calls } = setup({ post: () => new Promise((resolve) => { release = () => resolve(answers(`${D}/grants`)); }) });
    const first = transport.request('POST', `${D}/grants`, { body: { userId: 9 }, generation: 1 });
    const second = transport.request('POST', `${D}/grants`, { body: { userId: 9 }, generation: 1 });
    release();
    await Promise.all([first, second]);
    expect(calls.post).toHaveBeenCalledTimes(1);
    calls.post.mockImplementation(async () => answers('/staff/research/uploads'));
    await Promise.all([transport.request('POST', '/staff/research/uploads', { body: pdf(), generation: 1 }), transport.request('POST', '/staff/research/uploads', { body: pdf(), generation: 1 })]);
    expect(calls.post).toHaveBeenCalledTimes(3);
  });
});

describe('what a failure means: refused, or uncertain', () => {
  it.each([[400], [401], [403], [404], [409]])('a documented %i is NOT uncertain: nothing was done', async (status) => {
    const { transport } = setup({ post: async () => { throw refused(status); } });
    expect(await failure(transport.request('POST', `${D}/grants`, { body: { userId: 9 }, generation: 1 }))).toMatchObject({ status, outcomeUncertain: false });
  });

  it.each([[413], [415], [429], [503]])('an upload refused with %i is NOT uncertain (the contract documents it); the same status on another write is uncertain', async (status) => {
    const { transport } = setup({ post: async () => { throw refused(status, 'X'); } });
    expect(await failure(transport.request('POST', '/staff/research/uploads', { body: pdf(), generation: 1 }))).toMatchObject({ status, outcomeUncertain: false });
    expect(await failure(transport.request('POST', `${D}/grants`, { body: { userId: 9 }, generation: 1 }))).toMatchObject({ status, outcomeUncertain: true });
  });

  it.each([[500], [502], [503], [504], [429], [418]])('a %i on a JSON write is UNCERTAIN: the server may have saved it', async (status) => {
    const { transport } = setup({ patch: async () => { throw refused(status, 'INTERNAL_ERROR'); } });
    expect(await failure(transport.request('PATCH', D, { body: { title: 'x' }, generation: 1 }))).toMatchObject({ status, outcomeUncertain: true });
  });

  it('a lost connection keeps the mark of the HTTP client (uncertain), also for an upload, and is not sent again', async () => {
    const { transport, calls } = setup({ post: async () => { throw new AppError('x', { code: ERROR_CODES.NETWORK_ERROR, outcomeUncertain: true }); } });
    expect(await failure(transport.request('POST', '/staff/research/uploads', { body: pdf(), generation: 1 }))).toMatchObject({ code: ERROR_CODES.NETWORK_ERROR, outcomeUncertain: true });
    expect(calls.post).toHaveBeenCalledTimes(1);
  });

  it('a session that changed while it was on the wire discards the answer: uncertain, never applied', async () => {
    const { transport, state } = setup({ post: async () => { state.generation = 2; return answers('/staff/research/documents'); } });
    expect(await failure(transport.request('POST', '/staff/research/documents', { body: DOCBODY, generation: 1 }))).toMatchObject({ code: ERROR_CODES.REQUEST_ABORTED, outcomeUncertain: true });
  });

  it('a success of another status than the contract\'s is INVALID_RESPONSE and uncertain; the text a person wrote is never in the error', async () => {
    const { transport } = setup({ post: async () => ({ status: 200, data: document() }) });
    expect(await failure(transport.request('POST', '/staff/research/documents', { body: DOCBODY, generation: 1 }))).toMatchObject(bad);
    const nonsense = setup({ post: async () => ({ status: 201, data: { nonsense: true } }) });
    const error = await failure(nonsense.transport.request('POST', '/staff/research/documents', { body: DOCBODY, generation: 1 }));
    expect(error).toMatchObject(bad);
    expect(`${error.message} ${JSON.stringify(error.details ?? '')}`).not.toContain('Judul');
  });
});

describe('an answer must be about what was asked (else INVALID_RESPONSE, uncertain)', () => {
  const okStatus = (path) => (path.endsWith('/revoke') || path.endsWith('/workflow') ? 200 : path.endsWith('/uploads') ? 202 : 201);
  const run = async (method, path, body, data) => failure(setup({ post: async () => ({ status: okStatus(path), data }), patch: async () => ({ status: 200, data }) }).transport.request(method, path, { body, generation: 1 }));

  it('an uploaded file: the size must be the file\'s and the purpose a research version', async () => {
    expect(await run('POST', '/staff/research/uploads', pdf(), file({ sizeBytes: 5 }))).toBeNull();
    expect(await run('POST', '/staff/research/uploads', pdf(), file({ sizeBytes: 99 }))).toMatchObject(bad);
    expect(await run('POST', '/staff/research/uploads', pdf(), file({ purpose: 'POST_ATTACHMENT' }))).toMatchObject(bad);
    expect(await run('POST', '/staff/research/uploads', pdf(), file({ usable: true }))).toMatchObject(bad); // PENDING and usable is a lie
  });

  it('a new document: the fields that were asked, DRAFT, no version', async () => {
    expect(await run('POST', '/staff/research/documents', DOCBODY, document())).toBeNull();
    expect(await run('POST', '/staff/research/documents', DOCBODY, document({ title: 'Lain' }))).toMatchObject(bad);
    expect(await run('POST', '/staff/research/documents', DOCBODY, document({ status: 'APPROVED' }))).toMatchObject(bad);
    expect(await run('POST', '/staff/research/documents', DOCBODY, document({ versions: [version()] }))).toMatchObject(bad);
    expect(await run('PATCH', D, { title: 'Baru' }, document({ title: 'Baru' }))).toBeNull();
    expect(await run('PATCH', D, { title: 'Baru' }, document({ title: 'Lama' }))).toMatchObject(bad);
    expect(await run('PATCH', D, { documentId: 1 }, document())).toMatchObject({ code: ERROR_CODES.INVALID_REQUEST });
    expect(await run('PATCH', D, { title: 'Baru' }, document({ documentId: 8, title: 'Baru' }))).toMatchObject(bad); // another document
  });

  it('a new version: the newest is a DRAFT with the file and authors that were asked', async () => {
    const ask = { fileId: 8001, authors: AUTHORS };
    expect(await run('POST', `${D}/versions`, ask, document({ versions: [version()] }))).toBeNull();
    expect(await run('POST', `${D}/versions`, ask, document({ versions: [version({ file: { fileId: 8002, status: 'CLEAN', sizeBytes: 1 } })] }))).toMatchObject(bad);
    expect(await run('POST', `${D}/versions`, ask, document({ versions: [version({ status: 'IN_REVIEW', events: [event('DRAFT_CREATED'), event('SUBMITTED')] })] }))).toMatchObject(bad);
    expect(await run('POST', `${D}/versions`, ask, document({ versions: [version({ authors: [author({ authorId: 3 })] })] }))).toMatchObject(bad);
    expect(await run('PATCH', `${D}/versions/1`, { reportingPeriod: 'Q1' }, document({ versions: [version({ reportingPeriod: 'Q1' })] }))).toBeNull();
    expect(await run('PATCH', `${D}/versions/1`, { reportingPeriod: 'Q1' }, document({ versions: [version({ reportingPeriod: 'Q2' })] }))).toMatchObject(bad);
    expect(await run('PATCH', `${D}/versions/4`, { reportingPeriod: 'Q1' }, document({ versions: [version({ reportingPeriod: 'Q1' })] }))).toMatchObject(bad); // no version 4
  });

  it('a workflow step leaves the version in its state, with the event, the reason and the schedule that were asked', async () => {
    const W = `${D}/versions/1/workflow`;
    const after = (status, eventType, extra = {}) => document({ versions: [version({ status, events: [event('DRAFT_CREATED'), event(eventType, extra.event)], ...extra.version })] });
    expect(await run('POST', W, { action: 'submit' }, after('IN_REVIEW', 'SUBMITTED'))).toBeNull();
    expect(await run('POST', W, { action: 'submit' }, after('APPROVED', 'APPROVED'))).toMatchObject(bad);
    expect(await run('POST', W, { action: 'submit' }, after('IN_REVIEW', 'APPROVED'))).toMatchObject(bad);
    expect(await run('POST', W, { action: 'requestChanges', reason: REASON }, after('CHANGES_REQUESTED', 'CHANGES_REQUESTED', { event: { reason: REASON } }))).toBeNull();
    expect(await run('POST', W, { action: 'requestChanges', reason: REASON }, after('CHANGES_REQUESTED', 'CHANGES_REQUESTED', { event: { reason: 'lain' } }))).toMatchObject(bad);
    expect(await run('POST', W, { action: 'approve', scheduledPublishAt: '2030-01-01T00:00:00Z' }, after('APPROVED', 'APPROVED', { version: { scheduledPublishAt: '2030-01-01T00:00:00Z' } }))).toBeNull();
    expect(await run('POST', W, { action: 'approve', scheduledPublishAt: '2030-01-01T00:00:00Z' }, after('APPROVED', 'APPROVED'))).toMatchObject(bad);
    expect(await run('POST', W, { action: 'publish' }, after('PUBLISHED', 'PUBLISHED'))).toBeNull();
    expect(await run('POST', W, { action: 'withdraw', reason: REASON }, after('WITHDRAWN', 'WITHDRAWN', { event: { reason: REASON } }))).toBeNull();
    expect(await run('POST', `${D}/versions/2/workflow`, { action: 'publish' }, after('PUBLISHED', 'PUBLISHED'))).toMatchObject(bad); // asked about version 2
  });

  it('a grant: the user and document that were asked, not revoked; a revoke: that very grant, ended', async () => {
    expect(await run('POST', `${D}/grants`, { userId: 9 }, grant())).toBeNull();
    expect(await run('POST', `${D}/grants`, { userId: 9 }, grant({ userId: 10 }))).toMatchObject(bad);
    expect(await run('POST', `${D}/grants`, { userId: 9 }, grant({ documentId: 8 }))).toMatchObject(bad);
    expect(await run('POST', `${D}/grants`, { userId: 9 }, grant({ revokedAt: '2026-12-21T01:00:00Z', active: false }))).toMatchObject(bad);
    expect(await run('POST', `${D}/grants`, { userId: 9, validUntil: '2030-01-01T00:00:00Z' }, grant())).toMatchObject(bad);
    expect(await run('POST', `${D}/grants/11/revoke`, { reason: REASON }, grant({ revokedAt: '2026-12-21T01:00:00Z', active: false }))).toBeNull();
    expect(await run('POST', `${D}/grants/11/revoke`, { reason: REASON }, grant({ grantId: 12, revokedAt: '2026-12-21T01:00:00Z', active: false }))).toMatchObject(bad);
    expect(await run('POST', `${D}/grants/11/revoke`, { reason: REASON }, grant())).toMatchObject(bad);
  });

  it('an author: the name and type that were asked, ACTIVE', async () => {
    const made = answers('/staff/research/authors').data;
    expect(await run('POST', '/staff/research/authors', { displayName: 'Dewi', authorType: 'EDITORIAL' }, made)).toBeNull();
    expect(await run('POST', '/staff/research/authors', { displayName: 'Lain', authorType: 'EDITORIAL' }, made)).toMatchObject(bad);
    expect(await run('POST', '/staff/research/authors', { displayName: 'Dewi', authorType: 'EDITORIAL' }, { ...made, status: 'INACTIVE' })).toMatchObject(bad);
  });
});

describe('the write API', () => {
  it('sends exactly the body of each call (the PDF re-typed as application/pdf) and needs a positive whole id', async () => {
    const { transport, calls } = setup();
    const api = createStaffResearchWriteApi({ writeTransport: transport });
    await api.uploadPdf({ file: new Blob(['%PDF-'], { type: '' }), generation: 1 });
    await api.createDocument({ body: DOCBODY, generation: 1 });
    await api.updateDocument({ documentId: 7, body: { title: 'x' }, generation: 1 }).catch(() => null);
    await api.createVersion({ documentId: 7, body: { fileId: 8001, authors: AUTHORS }, generation: 1 });
    await api.updateVersion({ documentId: 7, versionNo: 1, body: { reportingPeriod: 'Q1' }, generation: 1 }).catch(() => null);
    await api.workflow({ documentId: 7, versionNo: 1, body: { action: 'submit' }, generation: 1 });
    await api.createGrant({ documentId: 7, body: { userId: 9 }, generation: 1 });
    await api.revokeGrant({ documentId: 7, grantId: 11, body: { reason: REASON }, generation: 1 });
    await api.createAuthor({ body: { displayName: 'Dewi', authorType: 'EDITORIAL' }, generation: 1 });
    expect(calls.post.mock.calls[0][1].type).toBe('application/pdf');
    expect([...calls.post.mock.calls.map(([path]) => `POST ${path}`), ...calls.patch.mock.calls.map(([path]) => `PATCH ${path}`)].sort()).toEqual([
      `PATCH ${D}`, `PATCH ${D}/versions/1`, 'POST /staff/research/authors', 'POST /staff/research/documents', 'POST /staff/research/uploads', `POST ${D}/grants`, `POST ${D}/grants/11/revoke`, `POST ${D}/versions`, `POST ${D}/versions/1/workflow`,
    ].sort());
    for (const call of [() => api.updateDocument({ documentId: 0 }), () => api.createVersion({ documentId: '1' }), () => api.updateVersion({ documentId: 1, versionNo: 1.5 }), () => api.revokeGrant({ documentId: 1, grantId: 0 }), () => api.uploadPdf({ file: 'x' })]) expect(await failure(call())).toMatchObject({ code: ERROR_CODES.INVALID_REQUEST });
    expect(() => createStaffResearchWriteApi({})).toThrow(TypeError);
  });
});

describe('the reads', () => {
  const apiOf = (data, headers) => createStaffResearchApi({ get: vi.fn(async () => ({ data, headers })) });
  const item = (extra = {}) => ({ ...(({ versions: omitted, ...rest }) => rest)(document()), latestVersion: { versionNo: 1, status: 'DRAFT' }, ...extra }); // eslint-disable-line no-unused-vars

  it('the list asks only for a DOCUMENT status, and refuses an answer that is not the page or the status that was asked', async () => {
    const get = vi.fn(async () => ({ data: { data: [item()], page: 1, pageSize: 20, total: 1 } }));
    const api = createStaffResearchApi({ get });
    expect((await api.listDocuments({ status: 'DRAFT' })).items).toHaveLength(1);
    expect(get).toHaveBeenCalledWith('/staff/research/documents', { signal: undefined, query: { page: 1, pageSize: 20, status: 'DRAFT' } });
    await api.listDocuments();
    expect(get).toHaveBeenLastCalledWith('/staff/research/documents', { signal: undefined, query: { page: 1, pageSize: 20 } });
    for (const status of ['IN_REVIEW', 'PUBLISHED', 'CHANGES_REQUESTED', 'draft', '']) expect(await failure(api.listDocuments({ status })), status).toMatchObject({ code: ERROR_CODES.INVALID_REQUEST });
    expect(await failure(apiOf({ data: [item()], page: 2, pageSize: 20, total: 1 }).listDocuments())).toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
    expect(await failure(apiOf({ data: [item({ status: 'WITHDRAWN' })], page: 1, pageSize: 20, total: 1 }).listDocuments({ status: 'DRAFT' }))).toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
    expect(await failure(apiOf({ data: [item({ documentType: 'NEWS' })], page: 1, pageSize: 20, total: 1 }).listDocuments())).toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
    expect(await failure(apiOf({ data: [item(), item()], page: 1, pageSize: 20, total: 2 }).listDocuments())).toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
  });

  it('a document is read strictly: other document, unknown status or class, two versions in preparation, a file status that is unknown is kept and is not clean', async () => {
    expect((await apiOf(document({ versions: [version()] })).getDocument({ documentId: 7 })).versions[0].fileIsClean).toBe(true);
    const odd = await apiOf(document({ versions: [version({ file: { fileId: 1, status: 'QUARANTINED', sizeBytes: 3 } })] })).getDocument({ documentId: 7 });
    expect(odd.versions[0].file.status).toBe('QUARANTINED');
    expect(odd.versions[0].fileIsClean).toBe(false);
    for (const broken of [document({ documentId: 8 }), document({ accessClass: 'SECRET' }), document({ status: 'PUBLISHED' }), document({ versions: [version(), version({ versionNo: 2 })] }), document({ versions: [version({ status: 'LIVE' })] }), document({ versions: [version({ sha256: 'xyz' })] }), document({ createdAt: 'kemarin' })]) {
      expect(await failure(apiOf(broken).getDocument({ documentId: 7 })), JSON.stringify(broken).slice(0, 60)).toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
    }
    expect(await failure(apiOf({}).getDocument({ documentId: 0 }))).toMatchObject({ code: ERROR_CODES.INVALID_REQUEST });
  });

  it('who submitted a version is read from its events (the last SUBMITTED), for the four-eyes hint only', async () => {
    const read = await apiOf(document({ versions: [version({ status: 'IN_REVIEW', events: [event('DRAFT_CREATED'), event('SUBMITTED', { actorUserId: 903 })] })] })).getDocument({ documentId: 7 });
    expect(read.versions[0].submittedByUserId).toBe(903);
  });

  it('the grants, the authors and the scan state are read strictly; a file can not be usable unless it is CLEAN', async () => {
    expect((await apiOf({ data: [grant()] }).listGrants({ documentId: 7 })).data).toHaveLength(1);
    expect(await failure(apiOf({ data: [grant({ documentId: 8 })] }).listGrants({ documentId: 7 }))).toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
    expect((await apiOf({ data: [{ authorId: 1, userId: null, displayName: 'A', organization: null, authorType: 'EDITORIAL', credentialReference: null, credentialVerifiedAt: null, status: 'ACTIVE' }] }).listAuthors()).data).toHaveLength(1);
    expect((await apiOf(file({ status: 'CLEAN', usable: true })).getUpload({ fileId: 8001 })).usable).toBe(true);
    for (const broken of [file({ usable: true }), file({ status: 'SAFE' }), file({ sha256: 'x' }), file({ fileId: 9 }), file({ type: 'text/html' })]) expect(await failure(apiOf(broken).getUpload({ fileId: 8001 }))).toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
  });

  it('the review PDF is handed over only as a checked PDF under the app\'s own name', async () => {
    const headers = (type, sha) => new Headers({ 'Content-Type': type, 'Content-Disposition': 'attachment; filename="../../evil.exe"', ...(sha ? { 'X-Document-SHA256': sha } : {}) });
    const blob = new Blob(['%PDF-1.4 x'], { type: 'application/pdf' });
    const hex = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('%PDF-1.4 x')))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    const ok = await apiOf(blob, headers('application/pdf', hex)).downloadReview({ documentId: 7, versionNo: 1, expectedSha256: hex });
    expect(ok.filename).toBe('BIONS-riset-tinjau-7-v1.pdf');
    expect(await failure(apiOf(blob, headers('application/pdf', 'a'.repeat(64))).downloadReview({ documentId: 7, versionNo: 1 }))).toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
    expect(await failure(apiOf(blob, headers('application/pdf', hex)).downloadReview({ documentId: 7, versionNo: 1, expectedSha256: 'c'.repeat(64) }))).toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
    for (const type of ['text/html', 'application/octet-stream', 'image/png', '']) expect(await failure(apiOf(blob, headers(type)).downloadReview({ documentId: 7, versionNo: 1 })), type).toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
    expect(await failure(apiOf(new Blob(['<html>'], { type: 'application/pdf' }), headers('application/pdf')).downloadReview({ documentId: 7, versionNo: 1 }))).toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
    expect(await failure(apiOf(new Blob([]), headers('application/pdf')).downloadReview({ documentId: 7, versionNo: 1 }))).toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
  });
});
