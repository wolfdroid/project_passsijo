/**
 * Research rules (slice D2): who may read, the workflow with four eyes, authors and trading ideas.
 */
import { authorsProblem, grantActive, ideaProblem, mayRead, planTransition } from '../../src/modules/research/research.rules.js';

const now = new Date('2026-12-04T03:00:00.000Z');
const state = (overrides) => ({ actorUserId: 2, submittedBy: 1, fileStatus: 'CLEAN', scheduledPublishAt: null, now, ...overrides });
const code = (result) => result.problem?.code ?? null;

describe('reading research', () => {
  test('PUBLIC for everyone, ENTITLED with a grant, INTERNAL for staff', () => {
    expect(mayRead({ accessClass: 'PUBLIC', role: 'CUSTOMER', hasGrant: false })).toBe(true);
    expect(mayRead({ accessClass: 'ENTITLED', role: 'CUSTOMER', hasGrant: false })).toBe(false);
    expect(mayRead({ accessClass: 'ENTITLED', role: 'CUSTOMER', hasGrant: true })).toBe(true);
    expect(mayRead({ accessClass: 'ENTITLED', role: 'STAFF', hasGrant: false })).toBe(false);
    expect(mayRead({ accessClass: 'INTERNAL', role: 'CUSTOMER', hasGrant: true })).toBe(false);
    expect(mayRead({ accessClass: 'INTERNAL', role: 'STAFF', hasGrant: false })).toBe(true);
  });

  test('a grant is active from validFrom until validUntil or its revocation', () => {
    const grant = { validFrom: '2026-12-01T00:00:00.000Z', validUntil: null, revokedAt: null };
    expect(grantActive(grant, now)).toBe(true);
    expect(grantActive({ ...grant, validFrom: '2026-12-05T00:00:00.000Z' }, now)).toBe(false);
    expect(grantActive({ ...grant, validUntil: '2026-12-04T03:00:00.000Z' }, now)).toBe(false); // ends exactly now
    expect(grantActive({ ...grant, revokedAt: '2026-12-04T02:59:59.000Z' }, now)).toBe(false);
    expect(grantActive({ ...grant, revokedAt: '2026-12-04T04:00:00.000Z' }, now)).toBe(true); // revocation in the future
  });
});

describe('workflow', () => {
  test('the happy path: submit, approve, publish, withdraw', () => {
    expect(planTransition('submit', state({ status: 'DRAFT', actorUserId: 1, submittedBy: null }))).toEqual({ newStatus: 'IN_REVIEW', eventType: 'SUBMITTED' });
    expect(planTransition('approve', state({ status: 'IN_REVIEW' }))).toEqual({ newStatus: 'APPROVED', eventType: 'APPROVED' });
    expect(planTransition('publish', state({ status: 'APPROVED', actorUserId: 1 }))).toEqual({ newStatus: 'PUBLISHED', eventType: 'PUBLISHED' });
    expect(planTransition('withdraw', state({ status: 'PUBLISHED' }))).toEqual({ newStatus: 'WITHDRAWN', eventType: 'WITHDRAWN' });
    expect(planTransition('submit', state({ status: 'CHANGES_REQUESTED', actorUserId: 1 })).newStatus).toBe('IN_REVIEW');
  });

  test('four eyes: whoever submitted cannot approve or ask for changes; publishing has no such rule', () => {
    expect(code(planTransition('approve', state({ status: 'IN_REVIEW', actorUserId: 1 })))).toBe('SECOND_PERSON_REQUIRED');
    expect(planTransition('approve', state({ status: 'IN_REVIEW', actorUserId: 1 })).problem.status).toBe(403);
    expect(code(planTransition('requestChanges', state({ status: 'IN_REVIEW', actorUserId: 1 })))).toBe('SECOND_PERSON_REQUIRED');
    expect(planTransition('requestChanges', state({ status: 'IN_REVIEW' })).newStatus).toBe('CHANGES_REQUESTED');
  });

  test('only a CLEAN file can be submitted, approved and published', () => {
    for (const fileStatus of ['PENDING', 'BLOCKED', 'FAILED', 'DELETED', null]) {
      expect(code(planTransition('submit', state({ status: 'DRAFT', fileStatus })))).toBe('FILE_NOT_CLEAN');
      expect(code(planTransition('approve', state({ status: 'IN_REVIEW', fileStatus })))).toBe('FILE_NOT_CLEAN');
      expect(code(planTransition('publish', state({ status: 'APPROVED', fileStatus })))).toBe('FILE_NOT_CLEAN');
    }
    // Withdrawing never waits for a scan.
    expect(planTransition('withdraw', state({ status: 'PUBLISHED', fileStatus: 'DELETED' })).newStatus).toBe('WITHDRAWN');
  });

  test('lessons for the assistant without an official source are never submitted, approved or published', () => {
    const steps = { submit: 'DRAFT', approve: 'IN_REVIEW', publish: 'APPROVED' };
    for (const [action, status] of Object.entries(steps)) {
      expect(code(planTransition(action, state({ status, lessonsWithoutSource: true })))).toBe('SOURCE_NOT_TRUSTED');
    }
    expect(planTransition('withdraw', state({ status: 'PUBLISHED', lessonsWithoutSource: true })).newStatus).toBe('WITHDRAWN');
  });

  test('steps from the wrong state are refused; a scheduled version waits for its time', () => {
    expect(code(planTransition('submit', state({ status: 'IN_REVIEW' })))).toBe('INVALID_WORKFLOW_STATE');
    expect(code(planTransition('approve', state({ status: 'DRAFT' })))).toBe('INVALID_WORKFLOW_STATE');
    expect(code(planTransition('publish', state({ status: 'IN_REVIEW' })))).toBe('INVALID_WORKFLOW_STATE');
    expect(code(planTransition('withdraw', state({ status: 'SUPERSEDED' })))).toBe('INVALID_WORKFLOW_STATE');
    expect(code(planTransition('publish', state({ status: 'APPROVED', scheduledPublishAt: '2026-12-04T03:00:01.000Z' })))).toBe('NOT_YET_DUE');
    expect(planTransition('publish', state({ status: 'APPROVED', scheduledPublishAt: '2026-12-04T03:00:00.000Z' })).newStatus).toBe('PUBLISHED');
    expect(() => planTransition('archive', state({ status: 'PUBLISHED' }))).toThrow('Unknown workflow action');
  });
});

describe('authors and trading ideas', () => {
  test('one to ten authors, each once, exactly one LEAD', () => {
    expect(authorsProblem([])).toMatch(/at least one/);
    expect(authorsProblem([{ authorId: 1, role: 'CO_AUTHOR' }])).toMatch(/exactly one LEAD/);
    expect(authorsProblem([{ authorId: 1, role: 'LEAD' }, { authorId: 2, role: 'LEAD' }])).toMatch(/exactly one LEAD/);
    expect(authorsProblem([{ authorId: 1, role: 'LEAD' }, { authorId: 1, role: 'REVIEWER' }])).toMatch(/once/);
    expect(authorsProblem([{ authorId: 1, role: 'LEAD' }, { authorId: 2, role: 'REVIEWER' }])).toBeNull();
  });

  test('prices follow the same rules as the database checks', () => {
    const buy = { direction: 'BUY', entryLow: '4500.00', entryHigh: '4600.00', targetPrice: '5200.00', stopPrice: '4300.00', validFrom: '2026-12-01T00:00:00Z', validUntil: '2027-03-01T00:00:00Z' };
    expect(ideaProblem(buy)).toBeNull();
    expect(ideaProblem({ ...buy, stopPrice: '4500.00' })).toMatch(/stopPrice must be below/);
    expect(ideaProblem({ ...buy, targetPrice: '4600.00' })).toMatch(/targetPrice must be above/);
    expect(ideaProblem({ ...buy, entryLow: '4700.00' })).toMatch(/entryLow must not be above/);
    expect(ideaProblem({ ...buy, validUntil: buy.validFrom })).toMatch(/validUntil/);
    // Only the given prices are compared.
    expect(ideaProblem({ ...buy, entryLow: null, stopPrice: '9999.00' })).toBeNull();

    const sell = { ...buy, direction: 'SELL', targetPrice: '4000.00', stopPrice: '4800.00' };
    expect(ideaProblem(sell)).toBeNull();
    expect(ideaProblem({ ...sell, stopPrice: '4600.00' })).toMatch(/stopPrice must be above/);
    expect(ideaProblem({ ...sell, targetPrice: '4500.00' })).toMatch(/targetPrice must be below/);
  });
});
