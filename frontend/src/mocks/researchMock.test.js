// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { createHttpClient } from '../services/httpClient.js';
import { setupMockServer } from '../test/mockServer.js';
import { authClock, createRegisteredUser, createSession, issueAccessToken, resetAuthMock, revokeSession } from './auth/index.js';
import { RESEARCH_DOCUMENTS } from './data/researchDocuments.js';
import { RESEARCH_FILES } from './data/researchFiles.js';
import { grantResearchTo, pdfBytes, pdfSha256, seedResearchDocuments, setResearchDownloadFailure, withdrawResearch } from './researchState.js';
import { resetScenario, setScenario } from './scenarios.js';

/**
 * Batch 20b: the MOCK of the customer Research (handlers/research.js, researchState.js), read only. It documents the behaviour of the MOCK (not the real backend). What it must keep: access follows the contract's `accessClass` (PUBLIC, ENTITLED with a
 * grant, INTERNAL for staff); a document the reader may not read answers EXACTLY like one that does not exist; every route is FAIL-CLOSED for no token, a token the mock never issued, an expired one and an ended session (no exception: Batch 20b-R); and there is NO exception for the old tests' sentinel.
 */
setupMockServer();
const client = createHttpClient({ baseUrl: 'http://localhost/api/v1' });
afterEach(() => { resetScenario(); resetAuthMock(); });

const as = (token) => (token === null ? {} : { headers: { Authorization: `Bearer ${token}` } });
const outcome = async (promise) => promise.then((answer) => ({ status: answer.status, data: answer.data, headers: answer.headers }), (error) => ({ status: error.status ?? 'network', code: error.code, details: error.details }));
const list = (token, query) => outcome(client.get('/research', { ...as(token), ...(query ? { query } : {}) }));
const detail = (token, id) => outcome(client.get(`/research/${id}`, as(token)));
const versionOf = (token, id, no) => outcome(client.get(`/research/${id}/versions/${no}`, as(token)));
const pdf = (token, id, no) => outcome(client.get(`/research/${id}/versions/${no}/download`, { ...as(token), parseAs: 'blob' }));
const ids = (answer) => answer.data.data.map((item) => item.documentId);

const signedIn = (userId) => {
  const session = createSession({ userId, mfaVerified: true });
  return { token: issueAccessToken(session.sessionId).token, sessionId: session.sessionId, userId };
};
const registered = (username) => signedIn(createRegisteredUser({ username, email: `${username}@example.test`, password: 'synthetic-test-password-one' }).userId);
const DEMO = 1;
const STAFF = 3;

describe('who may read what (accessClass)', () => {
  it('the demo customer holds the grant for the ENTITLED 103; a newly registered customer does not; nobody but staff sees the INTERNAL 105; staff do not see an ENTITLED document without a grant', async () => {
    expect(ids(await list(signedIn(DEMO).token))).toEqual([101, 98, 102, 103, 97, 104, 96]);
    expect(ids(await list(registered('reader_a').token))).toEqual([101, 98, 102, 97, 104, 96]);
    expect(ids(await list(signedIn(STAFF).token))).toEqual([101, 98, 102, 105, 97, 104, 96]);
  });

  it('an unreadable document is EXACTLY a missing one: the same 404 RESEARCH_NOT_FOUND for ENTITLED without a grant, INTERNAL for a customer, a withdrawn document and an id that never existed (list, detail, version and PDF)', async () => {
    const a = registered('reader_b');
    const missing = await detail(a.token, 424242);
    expect(missing).toMatchObject({ status: 404, code: 'RESEARCH_NOT_FOUND' });
    for (const id of [103, 105]) {
      for (const answer of [await detail(a.token, id), await versionOf(a.token, id, 1), await pdf(a.token, id, 1)]) expect({ ...answer, details: undefined, headers: undefined }).toEqual({ ...missing, details: undefined, headers: undefined });
    }
    withdrawResearch(101);
    expect(await detail(a.token, 101)).toMatchObject({ status: 404, code: 'RESEARCH_NOT_FOUND' });
    expect(ids(await list(a.token))).not.toContain(101);
  });

  it('a grant given later makes the ENTITLED document readable for that customer only', async () => {
    const a = registered('reader_c');
    const b = registered('reader_d');
    grantResearchTo(a.userId, 103);
    expect((await detail(a.token, 103)).status).toBe(200);
    expect((await detail(b.token, 103)).status).toBe(404);
    expect(ids(await list(a.token))).toContain(103);
    expect(ids(await list(b.token))).not.toContain(103);
  });
});

describe('who may ask at all (fail-closed)', () => {
  it('no token: 401 AUTH_REQUIRED on the list, the document, the version and the PDF', async () => {
    for (const answer of [await list(null), await detail(null, 101), await versionOf(null, 101, 1), await pdf(null, 101, 1)]) expect(answer).toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
  });

  it('a token the mock never issued (the old tests\' sentinel, a made-up text) is 401 TOKEN_INVALID on the list, the document, the version and the PDF, for a PUBLIC, an ENTITLED and an INTERNAL document alike (no exception, RES-02)', async () => {
    for (const token of ['test-only-token', 'mock-access.999.999', 'x']) {
      for (const answer of [await list(token), await list(token, { documentType: 'COMPANY' }), await list(token, { page: 0 })]) expect(answer).toMatchObject({ status: 401, code: 'TOKEN_INVALID' });
      for (const id of [101, 103, 105, 424242]) {
        for (const answer of [await detail(token, id), await versionOf(token, id, 1), await pdf(token, id, 1)]) expect(answer, `${token} ${id}`).toMatchObject({ status: 401, code: 'TOKEN_INVALID' });
      }
    }
  });

  it('an ended session and an expired token are 401 on every route, the list included (no exception for them)', async () => {
    const ended = signedIn(DEMO);
    revokeSession(ended.sessionId);
    for (const answer of [await list(ended.token), await detail(ended.token, 101), await versionOf(ended.token, 101, 1), await pdf(ended.token, 101, 1)]) expect(answer).toMatchObject({ status: 401, code: 'SESSION_ENDED' });
    const old = signedIn(DEMO);
    authClock.advance(2 * 60 * 60 * 1000);
    for (const answer of [await list(old.token), await detail(old.token, 101), await versionOf(old.token, 101, 1), await pdf(old.token, 101, 1)]) expect(answer).toMatchObject({ status: 401, code: 'TOKEN_EXPIRED' });
  });

  it('a bad id or query is 400 VALIDATION_FAILED (checked after the sign-in), not a 404', async () => {
    const demo = signedIn(DEMO);
    for (const id of ['abc', '0', '-1', '1.5', '007']) expect(await detail(demo.token, id)).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
    expect(await versionOf(demo.token, 101, 'x')).toMatchObject({ status: 400 });
    for (const query of [{ page: 0 }, { pageSize: 101 }, { documentType: 'NEWS' }, { symbol: 'bnsa' }, { symbol: '<b>' }]) expect(await list(demo.token, query)).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
    expect(await list(null, { page: 0 })).toMatchObject({ status: 401 });
  });
});

describe('what a reader is given', () => {
  it('the list: newest publication first, the server\'s total, a page of the size asked for, the current version with its hash and file flag; NO summary or text', async () => {
    const demo = signedIn(DEMO);
    const answer = await list(demo.token, { page: 1, pageSize: 2 });
    expect(answer.data).toMatchObject({ page: 1, pageSize: 2, total: 7 });
    expect(ids(answer)).toEqual([101, 98]);
    expect(answer.data.data[0].currentVersion).toMatchObject({ versionNo: 2, status: 'PUBLISHED', file: { available: true } });
    expect(answer.data.data[0].currentVersion.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(answer.data)).not.toMatch(/summary|ringkasan|body|content/i);
    expect(ids(await list(demo.token, { page: 2, pageSize: 2 }))).toEqual([102, 103]);
    expect(await list(demo.token, { page: 9, pageSize: 2 })).toMatchObject({ data: { data: [], total: 7 } });
  });

  it('the filters: documentType and symbol, together too; nothing else filters', async () => {
    const demo = signedIn(DEMO);
    expect(ids(await list(demo.token, { documentType: 'EDUCATION' }))).toEqual([101, 102]);
    expect(ids(await list(demo.token, { symbol: 'BNSA' }))).toEqual([98, 103, 104]);
    expect(ids(await list(demo.token, { documentType: 'SECTOR', symbol: 'BMDK' }))).toEqual([104]);
    expect(ids(await list(demo.token, { symbol: 'ZZZZ' }))).toEqual([]);
    expect(ids(await list(demo.token, { q: 'order', sort: 'title' }))).toEqual([101, 98, 102, 103, 97, 104, 96]); // not parameters of the contract: ignored
  });

  it('the document: metadata, licence, versions newest first, the current version WITH authors, and the trading ideas list present but empty; the canonical link is null', async () => {
    const answer = (await detail(signedIn(DEMO).token, 103)).data;
    expect(answer).toMatchObject({ documentId: 103, accessClass: 'ENTITLED', symbols: ['BNSA'], canonicalUrl: null });
    expect(answer.versions.map((entry) => [entry.versionNo, entry.status])).toEqual([[3, 'PUBLISHED'], [2, 'SUPERSEDED'], [1, 'SUPERSEDED']]);
    expect(answer.currentVersion).toMatchObject({ versionNo: 3, reportingPeriod: 'Kuartal III 2026' });
    expect(answer.currentVersion.authors.length).toBeGreaterThan(0);
    expect(answer.currentVersion.tradingIdeas).toEqual([]);
  });

  it('a superseded version is still readable with its authors; a version that does not exist is 404 VERSION_NOT_FOUND (a different code from a missing document)', async () => {
    const demo = signedIn(DEMO);
    expect((await versionOf(demo.token, 103, 1)).data).toMatchObject({ documentId: 103, versionNo: 1, status: 'SUPERSEDED' });
    expect(await versionOf(demo.token, 103, 9)).toMatchObject({ status: 404, code: 'VERSION_NOT_FOUND' });
  });
});

describe('the PDF', () => {
  it('EVERY version of every document has its own real PDF: it opens (header, page tree, end), it is the file the document describes, and no file is left over', async () => {
    const keys = RESEARCH_DOCUMENTS.flatMap((item) => item.versions.map((entry) => `${item.documentId}-v${entry.versionNo}`));
    expect(Object.keys(RESEARCH_FILES).sort()).toEqual([...keys].sort());
    for (const item of RESEARCH_DOCUMENTS) {
      for (const { versionNo, file } of item.versions) {
        const bytes = await pdfBytes(item.documentId, versionNo);
        const text = new TextDecoder('latin1').decode(bytes);
        const sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
        expect({ available: true, sizeBytes: bytes.length, sha256 }, `${item.documentId} v${versionNo}`).toEqual({ available: file.available, sizeBytes: file.sizeBytes, sha256: await pdfSha256(item.documentId, versionNo) });
        expect(text).toMatch(/^%PDF-1\.\d/);
        expect(text.slice(Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text)?.[1])).trimStart()).toMatch(/^xref/);
        expect(text.match(/\/Type \/Page\b/g)?.length, 'pages').toBeGreaterThan(0);
      }
    }
  });

  it('is application/pdf, an attachment, never cached, with the SHA-256 of ITS OWN bytes (which is the hash the document gave)', async () => {
    const demo = signedIn(DEMO);
    const document = (await detail(demo.token, 101)).data;
    const answer = await pdf(demo.token, 101, 2);
    expect(answer.status).toBe(200);
    expect(answer.headers.get('Content-Type')).toBe('application/pdf');
    expect(answer.headers.get('Content-Disposition')).toBe('attachment; filename="research-101-v2.pdf"');
    expect(answer.headers.get('Cache-Control')).toBe('private, no-store');
    const bytes = new Uint8Array(await answer.data.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    expect(answer.headers.get('X-Document-SHA256')).toBe(digest);
    expect(document.currentVersion.sha256).toBe(digest);
  });

  it('a version whose file is not available is 409 FILE_NOT_AVAILABLE; a stored file that is missing is 503 FILE_UNAVAILABLE; neither is a PDF', async () => {
    const demo = signedIn(DEMO);
    seedResearchDocuments(RESEARCH_DOCUMENTS.map((item) => (item.documentId === 104 ? { ...item, versions: [{ ...item.versions[0], file: { available: false, sizeBytes: null } }] } : item)));
    expect(await pdf(demo.token, 104, 1)).toMatchObject({ status: 409, code: 'FILE_NOT_AVAILABLE' });
    setResearchDownloadFailure(101, 2);
    expect(await pdf(demo.token, 101, 2)).toMatchObject({ status: 503, code: 'FILE_UNAVAILABLE' });
    expect(await pdf(demo.token, 101, 9)).toMatchObject({ status: 404, code: 'VERSION_NOT_FOUND' });
  });
});

describe('more than one page, and the scenarios of the domain "research"', () => {
  it('25 documents: pages of 10, the server\'s total, a last page that is short', async () => {
    const many = Array.from({ length: 25 }, (_, index) => ({ ...RESEARCH_DOCUMENTS[1], documentId: 200 + index, title: `Dokumen ${index}`, versions: [{ ...RESEARCH_DOCUMENTS[1].versions[0], publishedAt: new Date(Date.parse('2026-10-01T00:00:00Z') + index * 3600_000).toISOString().replace('.000Z', 'Z') }] }));
    seedResearchDocuments(many);
    const demo = signedIn(DEMO);
    expect((await list(demo.token, { page: 1 })).data).toMatchObject({ total: 25, pageSize: 20 });
    const third = await list(demo.token, { page: 3, pageSize: 10 });
    expect(ids(third)).toHaveLength(5);
    expect(ids(await list(demo.token, { page: 1, pageSize: 10 }))[0]).toBe(224); // the newest
  });

  it('an error scenario refuses every read, an empty one answers an empty list and "not found"; another domain changes nothing; the staff route is not here', async () => {
    const demo = signedIn(DEMO);
    setScenario({ name: 'error', status: 503, domains: ['research'] });
    for (const answer of [await list(demo.token), await detail(demo.token, 101), await pdf(demo.token, 101, 2)]) expect(answer.status).toBe(503);
    setScenario({ name: 'empty', domains: ['research'] });
    expect((await list(demo.token)).data.total).toBe(0);
    expect(await detail(demo.token, 101)).toMatchObject({ status: 404, code: 'RESEARCH_NOT_FOUND' });
    setScenario({ name: 'error', status: 503, domains: ['support'] });
    expect((await list(demo.token)).status).toBe(200);
  });
});
