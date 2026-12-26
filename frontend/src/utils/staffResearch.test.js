import { describe, expect, it } from 'vitest';
import { changedFields, draftOfDocument } from '../features/staffResearch/staffResearchModel.js';
import { checkAuthorInput, checkDocumentInput, checkGrantInput, checkPdfFile, checkPdfSignature, checkPlain, checkSchedule, checkSymbols, checkVersionAuthors, checkWorkflowReason } from './staffResearchContract.js';
import { canUseStaffResearch, workflowStepsFor } from './staffResearchPermissions.js';
import { canUseStaffPage } from './staffPermissions.js';

/** Batch 21f: the form checks and the permission model of Staff Research. Pure. */
const staff = (...codes) => ({ role: 'STAFF', status: 'ACTIVE', userId: 902, staffRoles: codes.map((code) => (typeof code === 'string' ? { code, expiresAt: null } : code)) });

describe('who may use research: only an ACTIVE RESEARCH_PUBLISHER grant', () => {
  it('a publisher, alone or with other grants', () => {
    expect(canUseStaffResearch(staff('RESEARCH_PUBLISHER'))).toBe(true);
    expect(canUseStaffResearch(staff('SUPPORT', 'RESEARCH_PUBLISHER'))).toBe(true);
  });

  it('ADMIN is not a superuser; nor MODERATOR, SUPPORT, an unknown grant, an expired one, a suspended account, a customer or nobody', () => {
    for (const user of [staff('ADMIN'), staff('MODERATOR'), staff('SUPPORT'), staff('TRADING_OPS', 'AI_OPS', 'SECURITY_OPS'), staff('COMPLIANCE'), staff(), staff({ code: 'RESEARCH_PUBLISHER', expiresAt: '2020-01-01T00:00:00Z' }), { ...staff('RESEARCH_PUBLISHER'), status: 'SUSPENDED' }, { role: 'CUSTOMER', staffRoles: [{ code: 'RESEARCH_PUBLISHER', expiresAt: null }] }, null, undefined]) expect(canUseStaffResearch(user)).toBe(false);
  });

  it('is the same rule as the page of the menu', () => {
    for (const user of [staff('RESEARCH_PUBLISHER'), staff('ADMIN'), staff('MODERATOR', 'RESEARCH_PUBLISHER'), staff()]) expect(canUseStaffResearch(user)).toBe(canUseStaffPage(user, 'research'));
  });
});

describe('the workflow steps a person is offered (a hint: the server decides)', () => {
  const v = (status, extra = {}) => ({ status, fileIsClean: true, submittedByUserId: null, scheduledPublishAt: null, ...extra });
  const names = (steps) => steps.filter((step) => step.available).map((step) => step.action);

  it('each state has its own steps and no other', () => {
    expect(names(workflowStepsFor(v('DRAFT'), { userId: 1 }))).toEqual(['submit']);
    expect(names(workflowStepsFor(v('CHANGES_REQUESTED'), { userId: 1 }))).toEqual(['submit']);
    expect(names(workflowStepsFor(v('IN_REVIEW', { submittedByUserId: 902 }), { userId: 903 }))).toEqual(['requestChanges', 'approve']);
    expect(names(workflowStepsFor(v('APPROVED'), { userId: 1 }))).toEqual(['publish']);
    expect(names(workflowStepsFor(v('PUBLISHED'), { userId: 1 }))).toEqual(['withdraw']);
    for (const status of ['SUPERSEDED', 'WITHDRAWN']) expect(workflowStepsFor(v(status), { userId: 1 })).toEqual([]);
  });

  it('FOUR EYES: the person who submitted is not offered approve or request changes, and the reason is named', () => {
    const steps = workflowStepsFor(v('IN_REVIEW', { submittedByUserId: 902 }), { userId: 902 });
    expect(steps).toEqual([{ action: 'requestChanges', available: false, why: 'SECOND_PERSON' }, { action: 'approve', available: false, why: 'SECOND_PERSON' }]);
    expect(workflowStepsFor(v('IN_REVIEW', { submittedByUserId: null }), { userId: 902 }).every((step) => step.available)).toBe(true); // unknown submitter: the server decides
  });

  it('a file that is not CLEAN blocks submit, approve and publish (and says why), never withdraw or request changes', () => {
    expect(workflowStepsFor(v('DRAFT', { fileIsClean: false }), { userId: 1 })).toEqual([{ action: 'submit', available: false, why: 'FILE_NOT_CLEAN' }]);
    expect(workflowStepsFor(v('IN_REVIEW', { fileIsClean: false, submittedByUserId: 5 }), { userId: 1 })).toEqual([{ action: 'requestChanges', available: true, why: null }, { action: 'approve', available: false, why: 'FILE_NOT_CLEAN' }]);
    expect(workflowStepsFor(v('APPROVED', { fileIsClean: false }), { userId: 1 })[0]).toMatchObject({ available: false, why: 'FILE_NOT_CLEAN' });
  });

  it('a scheduled version is not due before its time', () => {
    const now = Date.parse('2026-12-20T00:00:00Z');
    expect(workflowStepsFor(v('APPROVED', { scheduledPublishAt: '2026-12-25T00:00:00Z' }), { userId: 1 }, now)[0]).toMatchObject({ available: false, why: 'NOT_YET_DUE', at: '2026-12-25T00:00:00Z' });
    expect(workflowStepsFor(v('APPROVED', { scheduledPublishAt: '2026-12-19T00:00:00Z' }), { userId: 1 }, now)[0]).toMatchObject({ available: true });
  });
});

describe('text as the backend reads it', () => {
  it('cleans the text, then limits characters and bytes (the title is 200 bytes too)', () => {
    expect(checkPlain('  Judul\r\nbaris  ', { max: 200, maxBytes: 200, required: true })).toEqual({ ok: true, value: 'Judul\nbaris', problem: null });
    expect(checkPlain('x'.repeat(201), { max: 200, maxBytes: 200, required: true }).ok).toBe(false);
    expect(checkPlain('é'.repeat(101), { max: 200, maxBytes: 200, required: true }).problem).toMatch(/byte/);
    expect(checkPlain('', { max: 5, required: true }).ok).toBe(false);
    expect(checkPlain('   ', { max: 5 })).toEqual({ ok: true, value: null, problem: null });
  });

  it('stock codes: each once, at most ten, valid codes', () => {
    expect(checkSymbols('BNSA, BMDK')).toEqual({ ok: true, value: ['BNSA', 'BMDK'], problem: null });
    expect(checkSymbols('').value).toEqual([]);
    for (const text of ['BNSA BNSA', 'demo-a', 'A B C D E F G H I J K', 'TOOLONGSYMBOL123', 'A_B']) expect(checkSymbols(text).ok, text).toBe(false);
  });

  it('the reason of a step: required and 10+ for request changes and withdraw, optional otherwise', () => {
    expect(checkWorkflowReason('requestChanges', '').ok).toBe(false);
    expect(checkWorkflowReason('withdraw', 'pendek').problem).toMatch(/minimal 10/);
    expect(checkWorkflowReason('withdraw', 'Alasan yang cukup.').ok).toBe(true);
    expect(checkWorkflowReason('submit', '')).toEqual({ ok: true, value: null, problem: null });
    expect(checkWorkflowReason('approve', 'x'.repeat(401)).ok).toBe(false);
  });

  it('a schedule is a time in the future, or nothing', () => {
    const now = Date.parse('2026-12-20T00:00:00Z');
    expect(checkSchedule('', now)).toEqual({ ok: true, value: null, problem: null });
    expect(checkSchedule('2026-12-25T10:00:00Z', now)).toEqual({ ok: true, value: '2026-12-25T10:00:00Z', problem: null });
    expect(checkSchedule('2026-12-01T10:00:00Z', now).ok).toBe(false);
    expect(checkSchedule('besok', now).ok).toBe(false);
  });
});

describe('the document form', () => {
  const draft = { title: 'Judul', publisher: 'BIONS', accessClass: 'ENTITLED', licenseReference: 'LIC', documentType: 'COMPANY', canonicalUrl: '', symbols: 'BNSA' };
  it('a new document needs every required field and sends exactly the contract fields', () => {
    expect(checkDocumentInput(draft, { creating: true })).toEqual({ ok: true, body: { title: 'Judul', publisher: 'BIONS', licenseReference: 'LIC', accessClass: 'ENTITLED', documentType: 'COMPANY', symbols: ['BNSA'] }, problems: {} });
    const empty = checkDocumentInput({ ...draft, title: '', accessClass: null, documentType: null }, { creating: true });
    expect(Object.keys(empty.problems).sort()).toEqual(['accessClass', 'documentType', 'title']);
    expect(checkDocumentInput({ ...draft, canonicalUrl: 'http://x.test' }, { creating: true }).problems.canonicalUrl).toMatch(/https/);
    expect(checkDocumentInput({ ...draft, canonicalUrl: 'https://riset.example.test/a' }, { creating: true }).body.canonicalUrl).toBe('https://riset.example.test/a');
  });

  it('a change sends only the named fields, an emptied address becomes null, and nothing changed is a problem', () => {
    expect(checkDocumentInput({ ...draft, title: 'Baru' }, { creating: false, changed: ['title'] }).body).toEqual({ title: 'Baru' });
    expect(checkDocumentInput({ ...draft, canonicalUrl: '' }, { creating: false, changed: ['canonicalUrl'] }).body).toEqual({ canonicalUrl: null });
    expect(checkDocumentInput(draft, { creating: false, changed: [] }).problems.form).toBeTruthy();
  });

  it('knows which fields of a form differ from the document', () => {
    const document = { title: 'Judul', publisher: 'BIONS', accessClass: 'ENTITLED', licenseReference: 'LIC', documentType: 'COMPANY', canonicalUrl: null, symbols: ['BNSA', 'BMDK'] };
    expect(changedFields(draftOfDocument(document), document)).toEqual([]);
    expect(changedFields({ ...draftOfDocument(document), accessClass: 'PUBLIC', symbols: 'BNSA' }, document)).toEqual(['accessClass', 'symbols']);
  });
});

describe('the authors of a version', () => {
  const known = [{ authorId: 1, status: 'ACTIVE' }, { authorId: 2, status: 'ACTIVE' }, { authorId: 4, status: 'INACTIVE' }];
  const row = (authorId, role, conflictDisclosure = 'Tidak ada.') => ({ authorId, role, conflictDisclosure });
  it('accepts one LEAD and the others once, all ACTIVE, each with a disclosure', () => {
    expect(checkVersionAuthors([row(1, 'LEAD'), row(2, 'CO_AUTHOR')], known)).toMatchObject({ ok: true, value: [row(1, 'LEAD'), row(2, 'CO_AUTHOR')] });
  });

  it('refuses none, two LEADs, no LEAD, a duplicate, an inactive or unknown author, a missing disclosure, more than ten', () => {
    for (const [rows, words] of [[[], /sedikitnya satu/], [[row(1, 'LEAD'), row(2, 'LEAD')], /tepat satu penulis utama/], [[row(1, 'CO_AUTHOR')], /tepat satu penulis utama/], [[row(1, 'LEAD'), row(1, 'REVIEWER')], /hanya sekali/], [[row(4, 'LEAD')], /nonaktif/], [[row(9, 'LEAD')], /tidak dikenal/], [[row(1, 'LEAD', '')], /wajib diisi/]]) {
      const checked = checkVersionAuthors(rows, known);
      expect(checked.ok).toBe(false);
      expect(checked.problems.join(' ')).toMatch(words);
    }
    expect(checkVersionAuthors(Array.from({ length: 11 }, (_, i) => row(i + 1, i === 0 ? 'LEAD' : 'CO_AUTHOR')), known).problems.join(' ')).toMatch(/Paling banyak 10/);
  });
});

describe('a grant and an author from a form', () => {
  it('a grant is for an EXACT id (plain digits) and an optional period; the end is after the start and in the future', () => {
    const now = Date.parse('2026-12-20T00:00:00Z');
    expect(checkGrantInput({ userId: ' 9 ', validFrom: '', validUntil: '' }, now)).toEqual({ ok: true, body: { userId: 9 }, problems: {} });
    for (const userId of ['', 'raka', '0', '-1', '1.5', '1e3', '0012', '9'.repeat(16)]) expect(checkGrantInput({ userId, validFrom: '', validUntil: '' }, now).problems.userId, userId).toBeTruthy();
    expect(checkGrantInput({ userId: '9', validFrom: '2026-12-25T10:00:00Z', validUntil: '2026-12-24T10:00:00Z' }, now).problems.validUntil).toMatch(/setelah waktu mulai/);
    expect(checkGrantInput({ userId: '9', validFrom: '', validUntil: '2026-12-01T10:00:00Z' }, now).problems.validUntil).toMatch(/masa depan/);
  });

  it('an author needs a name and a type; the optional fields are sent only when filled', () => {
    expect(checkAuthorInput({ displayName: ' Dewi ', authorType: 'EDITORIAL', organization: '', credentialReference: 'X' })).toEqual({ ok: true, body: { displayName: 'Dewi', authorType: 'EDITORIAL', credentialReference: 'X' }, problems: {} });
    expect(Object.keys(checkAuthorInput({ displayName: '', authorType: 'ROBOT', organization: '', credentialReference: '' }).problems).sort()).toEqual(['authorType', 'displayName']);
  });
});

describe('the PDF that was chosen', () => {
  const file = (name, type, size) => ({ name, type, size });
  it('is a PDF by name and type, not empty, within the advisory size', () => {
    expect(checkPdfFile(file('laporan.pdf', 'application/pdf', 100)).ok).toBe(true);
    for (const bad of [null, undefined, file('laporan.txt', 'text/plain', 100), file('laporan.pdf', 'text/plain', 100), file('laporan.exe', 'application/pdf', 100), file('laporan.pdf', 'application/pdf', 0), file('laporan.pdf', 'application/pdf', 11 * 1024 * 1024)]) expect(checkPdfFile(bad).ok).toBe(false);
  });

  it('starts with "%PDF-", or the browser can not tell', async () => {
    expect(await checkPdfSignature(new Blob(['%PDF-1.7 x']))).toBe(true);
    expect(await checkPdfSignature(new Blob(['<html>']))).toBe(false);
    expect(await checkPdfSignature({ slice: () => { throw new Error('x'); } })).toBeNull();
  });
});
