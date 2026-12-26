import { describe, expect, it, vi } from 'vitest';
import { createStaffReadTransport, STAFF_READ_OPERATIONS } from './staffReadTransport.js';
import { createStaffSummaryApi } from './staffSummaryApi.js';

/** Batch 21b: the staff read boundary is a closed list of GETs. */
const ok = () => vi.fn().mockResolvedValue({ data: {} });

describe('createStaffReadTransport', () => {
  it('has sixteen reads (what the assistant knows; Batch 21f: the six of Staff Research too; Batch 21c: the status, the service controls, the dead outbox; Batch 21d: the support queue and one case; Batch 21e: the moderation queue, one revision, the restrictions of a user and an attachment), all GET, and offers get and nothing else', () => {
    expect(STAFF_READ_OPERATIONS.map((operation) => operation.name)).toEqual(['opsStatus', 'serviceControls', 'deadOutbox', 'supportCases', 'supportCase', 'moderationQueue', 'moderationRevision', 'moderationRestrictions', 'moderationAttachment', 'researchDocuments', 'researchDocument', 'researchGrants', 'researchAuthors', 'researchReview', 'researchUploadStatus', 'assistantKnowledge']);
    const transport = createStaffReadTransport({ get: ok() });
    expect(Object.keys(transport)).toEqual(['get']);
    expect(Object.isFrozen(transport)).toBe(true);
    expect(Object.isFrozen(STAFF_READ_OPERATIONS)).toBe(true);
  });

  it('sends the listed read once with the Bearer option and the signal, and passes the answer on', async () => {
    const get = vi.fn().mockResolvedValue({ data: { a: 1 } });
    const signal = new AbortController().signal;
    await expect(createStaffReadTransport({ get }).get('/staff/ops/status', { signal })).resolves.toEqual({ data: { a: 1 } });
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith('/staff/ops/status', { signal, auth: 'bearer' });
  });

  it('refuses, before any request, a path that is not on the list, a path with odd characters or a query string, a customer path and a non-text path', () => {
    const get = ok();
    const transport = createStaffReadTransport({ get });
    for (const path of ['/staff/ops/status/', '/staff/ops/status?x=1', '/staff/ops/service-controls/AI', '/staff/ops/service-controls/', '/staff/ops/outbox', '/staff/ops/outbox/dead/', '/staff/ops/outbox/dead?page=1', '/staff/ops/outbox/5/replay', '/staff/support/cases/', '/staff/support/cases/abc', '/staff/support/cases/0', '/staff/support/cases/01', '/staff/support/cases/5/assign', '/staff/support/cases/5/messages', '/staff/support/cases/5?x=1', '/accounts', '/me', '/support/cases', 'staff/ops/status', '//staff/ops/status', '/staff/ops/../ops/status', '/staff/ops/status%2F', '/staff/ops/status#x', '/staff/ops/status\n', '/staff/ops/status\u0000', 'https://evil.example/staff/ops/status', '', null, undefined, 5, {}, ['/staff/ops/status']]) {
      expect(() => transport.get(path), String(path)).toThrow(expect.objectContaining({ code: 'INVALID_REQUEST' }));
    }
    expect(get).not.toHaveBeenCalled();
  });

  it('takes no option but the signal and the query the operation lists: no header, body, method, auth or other', () => {
    const get = ok();
    const transport = createStaffReadTransport({ get });
    for (const options of [{ headers: { Authorization: 'x' } }, { body: '{}' }, { method: 'POST' }, { auth: 'none' }, { credentials: 'include' }, { query: { page: 1 } }, { query: { x: 'y' } }]) {
      expect(() => transport.get('/staff/ops/status', options), JSON.stringify(options)).toThrow(expect.objectContaining({ code: 'INVALID_REQUEST' }));
    }
    expect(get).not.toHaveBeenCalled();
  });

  it('checks the values of a query that an operation lists (a test list; the real list has none yet)', () => {
    const get = ok();
    const transport = createStaffReadTransport({ get }, [{ name: 'x', pattern: /^\/staff\/x$/, query: ['page'] }]);
    transport.get('/staff/x', { query: { page: 2 } });
    expect(get).toHaveBeenCalledWith('/staff/x', { signal: undefined, query: { page: 2 }, auth: 'bearer' });
    for (const query of [{ page: 1.5 }, { page: {} }, { page: null }, { page: ['1'] }, { other: 1 }]) expect(() => transport.get('/staff/x', { query })).toThrow(expect.objectContaining({ code: 'INVALID_REQUEST' }));
  });

  it('needs a transport with get', () => {
    expect(() => createStaffReadTransport({})).toThrow(TypeError);
    expect(() => createStaffReadTransport(null)).toThrow(TypeError);
  });
});

describe('createStaffSummaryApi', () => {
  it('reads the attention list once, strictly; a bad answer is INVALID_RESPONSE; a failure of the transport is passed on (a 403 stays a 403)', async () => {
    const good = createStaffSummaryApi({ get: vi.fn().mockResolvedValue({ data: { asOf: '2026-12-13T03:15:00Z', attention: ['POOL_FULL'] } }) });
    await expect(good.getAttention()).resolves.toEqual({ asOf: '2026-12-13T03:15:00Z', attention: ['POOL_FULL'] });
    await expect(createStaffSummaryApi({ get: vi.fn().mockResolvedValue({ data: { attention: [] } }) }).getAttention()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    const forbidden = Object.assign(new Error('x'), { status: 403, code: 'ROLE_REQUIRED' });
    await expect(createStaffSummaryApi({ get: vi.fn().mockRejectedValue(forbidden) }).getAttention()).rejects.toMatchObject({ status: 403, code: 'ROLE_REQUIRED' });
    expect(Object.keys(good)).toEqual(['getAttention']);
    expect(() => createStaffSummaryApi({})).toThrow(TypeError);
  });
});
