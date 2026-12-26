// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { AppError, ERROR_CODES } from '../../services/appError.js';
import { buildCancelRequest } from '../../utils/cancelOrderContract.js';
import { cancellationContextOf } from './cancelContext.js';
import {
  assessCancellation, CANCEL_STATUS as S, classifyCancelFailure, classifyCancelLookupFailure, classifyCancelRecoveryFailure, createCancelAttempt, decideCancelRecovery, ELIGIBILITY as E,
  INITIAL_CANCELLATION, transitionCancellation,
} from './cancelModel.js';

const K1 = '11111111-1111-4111-8111-111111111111';
const K2 = '22222222-2222-4222-8222-222222222222';
const context = cancellationContextOf({ authGeneration: 1, accountId: 1, runId: 2, orderId: 1042 });
const place = { accountId: 1, runId: 2 };
const order = (over = {}) => ({ orderId: 1042, accountId: 1, paperRunId: 2, symbol: 'BNSA', side: 'BUY', quantity: 500, filledQuantity: 200, limitPrice: '5500.00', status: 'PARTIALLY_FILLED', version: 4, ...over });
const canceled = (over = {}) => order({ status: 'CANCELED', version: 6, ...over });
const request = (over = {}) => buildCancelRequest({ orderId: 1042, accountId: 1, paperRunId: 2, expectedVersion: 4, observedFilledQuantity: 200, ...over }).request;
const draftOf = (over = {}) => ({ order: order(), request: request(over), assessment: { verdict: 'ELIGIBLE', remaining: 300 } });
const attemptOf = (key = K1, over = {}) => createCancelAttempt({ key, request: request(over), context });
const err = (status, code, extra = {}) => new AppError('x', { status, code, ...extra });

const confirming = (previous = null) => transitionCancellation({ ...INITIAL_CANCELLATION, attempt: previous }, { type: 'OPEN', draft: draftOf() }).state;
const cancelling = (key = K1) => transitionCancellation(confirming(), { type: 'CONFIRM', attempt: attemptOf(key) }).state;
const rejectedOf = (category, key = K1) => transitionCancellation(cancelling(key), { type: 'FAILED', error: category === 'STALE_VERSION' ? err(409, 'VERSION_CONFLICT') : err(503, 'DATABASE_BUSY') }).state;
const uncertain = () => transitionCancellation(cancelling(), { type: 'FAILED', error: new AppError('x', { code: ERROR_CODES.NETWORK_ERROR, outcomeUncertain: true }) }).state;

describe('assessCancellation: whether the app may OFFER a cancel (advisory; the server decides)', () => {
  it.each([['QUEUED', 0], ['PENDING_ACK', 0], ['WORKING', 0], ['PARTIALLY_FILLED', 200]])('%s with something left and a version is ELIGIBLE, with the version frozen and the remainder', (status, filledQuantity) => {
    const result = assessCancellation({ order: order({ status, filledQuantity }), context: place });
    expect(result).toMatchObject({ verdict: E.ELIGIBLE, advisory: true, expectedVersion: 4, remaining: 500 - filledQuantity });
  });

  it.each([['FILLED'], ['CANCELED'], ['REJECTED'], ['EXPIRED']])('%s is INELIGIBLE (a finished order)', (status) => {
    expect(assessCancellation({ order: order({ status }), context: place })).toMatchObject({ verdict: E.INELIGIBLE, reason: 'ALREADY_FINAL', status });
  });

  it('UNKNOWN (the server does not know the outcome yet) is not offered: verdict UNKNOWN, not "open"', () => {
    expect(assessCancellation({ order: order({ status: 'UNKNOWN' }), context: place })).toMatchObject({ verdict: E.UNKNOWN, reason: 'OUTCOME_NOT_KNOWN' });
  });

  it.each([['SOMETHING_NEW'], [''], [null], [7], [undefined]])('a status that is not one of the contract\'s (%j) is never eligible', (status) => {
    expect(assessCancellation({ order: order({ status }), context: place }).verdict).toBe(E.UNKNOWN);
  });

  it('no order, or no account and run on screen, is UNKNOWN', () => {
    expect(assessCancellation({ order: null, context: place })).toMatchObject({ verdict: E.UNKNOWN, reason: 'NO_ORDER' });
    expect(assessCancellation({ order: order(), context: { accountId: null, runId: 2 } })).toMatchObject({ verdict: E.UNKNOWN, reason: 'NO_CONTEXT' });
    expect(assessCancellation({})).toMatchObject({ verdict: E.UNKNOWN });
  });

  it('an order of another account or another run is INELIGIBLE, however open it is', () => {
    expect(assessCancellation({ order: order({ accountId: 2 }), context: place })).toMatchObject({ verdict: E.INELIGIBLE, reason: 'OTHER_ACCOUNT_OR_RUN' });
    expect(assessCancellation({ order: order({ paperRunId: 3 }), context: place })).toMatchObject({ verdict: E.INELIGIBLE, reason: 'OTHER_ACCOUNT_OR_RUN' });
  });

  it('a missing version is never invented: UNVERIFIED (the version of the order the user sees is what the cancel is bound to)', () => {
    for (const version of [null, undefined, -1, 1.5, '4']) {
      const result = assessCancellation({ order: order({ version }), context: place });
      expect(result).toMatchObject({ verdict: E.UNVERIFIED, reason: 'VERSION_MISSING' });
      expect(result.expectedVersion).toBeUndefined();
    }
    expect(assessCancellation({ order: order({ version: 0 }), context: place })).toMatchObject({ verdict: E.ELIGIBLE, expectedVersion: 0 });
  });

  it('an unknown filled quantity, or nothing left, is not offered; stale data never implies permission', () => {
    expect(assessCancellation({ order: order({ filledQuantity: null }), context: place })).toMatchObject({ verdict: E.UNVERIFIED, reason: 'REMAINING_UNKNOWN' });
    expect(assessCancellation({ order: order({ filledQuantity: 500, status: 'PARTIALLY_FILLED' }), context: place })).toMatchObject({ verdict: E.INELIGIBLE, reason: 'NOTHING_LEFT' });
    expect(assessCancellation({ order: order(), context: place, stale: true })).toMatchObject({ verdict: E.UNVERIFIED, reason: 'STALE' });
  });

  it('is advisory in every verdict', () => {
    for (const status of ['WORKING', 'FILLED', 'UNKNOWN', 'X']) expect(assessCancellation({ order: order({ status }), context: place }).advisory).toBe(true);
  });
});

describe('createCancelAttempt', () => {
  it('binds the key, the request and the context, and freezes it', () => {
    const attempt = attemptOf();
    expect(attempt).toMatchObject({ key: K1, contextKey: context.key, authGeneration: 1, accountId: 1, runId: 2, orderId: 1042 });
    expect(Object.isFrozen(attempt)).toBe(true);
  });
  it('refuses a key that is not a UUID, a request that is not a cancel request, and a request for another account, run or order than the context', () => {
    expect(() => createCancelAttempt({ key: 'nope', request: request(), context })).toThrow(TypeError);
    expect(() => createCancelAttempt({ key: K1, request: { orderId: 1 }, context })).toThrow(TypeError);
    expect(() => createCancelAttempt({ key: K1, request: request({ accountId: 9 }), context })).toThrow(/not for the account/);
    expect(() => createCancelAttempt({ key: K1, request: request({ paperRunId: 9 }), context })).toThrow(/not for the account/);
    expect(() => createCancelAttempt({ key: K1, request: request({ orderId: 9 }), context })).toThrow(/not for the account/);
  });
});

describe('classifyCancelFailure: what a failed POST means (as data; anything unknown is uncertain, never a definite failure)', () => {
  it.each([
    [409, 'ORDER_NOT_CANCELABLE', 'ALREADY_FINAL'],
    [409, 'VERSION_CONFLICT', 'STALE_VERSION'],
    [409, 'IDEMPOTENCY_KEY_REUSED', 'KEY_CONFLICT'],
    [404, 'ORDER_NOT_FOUND', 'NOT_FOUND'],
    [400, 'VALIDATION_FAILED', 'INPUT'],
    [503, 'DATABASE_BUSY', 'UNAVAILABLE_NOW'],
    [503, 'SERVICE_UNAVAILABLE', 'UNAVAILABLE_NOW'],
    [409, 'ORDER_STATUS_UNCERTAIN', 'UNAVAILABLE_NOW'],
  ])('%s %s is REJECTED (%s)', (status, code, category) => {
    expect(classifyCancelFailure(err(status, code))).toMatchObject({ kind: 'REJECTED', category, code });
  });

  it('ORDER_STATUS_UNCERTAIN is judged by its code even though the transport flags it "may have changed data": a temporary refusal that made nothing', () => {
    expect(classifyCancelFailure(err(409, 'ORDER_STATUS_UNCERTAIN', { outcomeUncertain: true }))).toMatchObject({ kind: 'REJECTED', category: 'UNAVAILABLE_NOW' });
  });

  it('a 401 is AUTH_REQUIRED', () => {
    expect(classifyCancelFailure(err(401, 'TOKEN_EXPIRED'))).toMatchObject({ kind: 'AUTH_REQUIRED', code: 'TOKEN_EXPIRED' });
  });

  it.each([
    [ERROR_CODES.REQUEST_TIMEOUT, 'TIMEOUT'],
    [ERROR_CODES.NETWORK_ERROR, 'NETWORK'],
    [ERROR_CODES.REQUEST_ABORTED, 'ABORTED'],
    [ERROR_CODES.INVALID_RESPONSE, 'UNREADABLE_RESPONSE'],
    ['OUTCOME_UNCONFIRMED', 'OUTCOME_UNCONFIRMED'],
    ['REQUEST_IN_PROGRESS', 'IN_PROGRESS'],
  ])('an uncertain %s is OUTCOME_UNCERTAIN (%s), never a failure', (code, reason) => {
    expect(classifyCancelFailure(err(null, code, { outcomeUncertain: true }))).toMatchObject({ kind: 'OUTCOME_UNCERTAIN', reason });
  });

  it('a request that never left is REJECTED NOT_SENT', () => {
    expect(classifyCancelFailure(err(null, ERROR_CODES.INVALID_REQUEST))).toMatchObject({ kind: 'REJECTED', category: 'NOT_SENT' });
    expect(classifyCancelFailure(err(null, ERROR_CODES.REQUEST_ABORTED))).toMatchObject({ kind: 'REJECTED', category: 'NOT_SENT' });
  });

  it('anything not listed is OUTCOME_UNCERTAIN UNRECOGNIZED: a 500, a 429, an unfamiliar 409, a 404 with another code, a plain Error', () => {
    for (const failure of [err(500, 'INTERNAL_ERROR'), err(429, 'RATE_LIMITED'), err(409, 'SOMETHING_NEW'), err(404, 'PAPER_RUN_NOT_FOUND'), new Error('x'), 'text', null]) {
      expect(classifyCancelFailure(failure)).toMatchObject({ kind: 'OUTCOME_UNCERTAIN', reason: 'UNRECOGNIZED' });
    }
  });

  it('carries no raw server message', () => {
    expect(JSON.stringify(classifyCancelFailure(err(409, 'ORDER_NOT_CANCELABLE', { requestId: 'r-1' })))).not.toMatch(/The order is|message/);
  });
});

describe('classifyCancelRecoveryFailure / classifyCancelLookupFailure: a failed check proves nothing about the order', () => {
  it.each([
    [err(404, 'REQUEST_NOT_FOUND'), 'RECEIPT_NOT_FOUND'],
    [err(401, 'TOKEN_EXPIRED'), 'RECOVERY_AUTH_REQUIRED'],
    [err(200, ERROR_CODES.INVALID_RESPONSE), 'RECEIPT_UNREADABLE'],
    [err(null, ERROR_CODES.REQUEST_TIMEOUT), 'TIMEOUT'],
    [err(null, ERROR_CODES.NETWORK_ERROR), 'NETWORK'],
    [err(null, ERROR_CODES.REQUEST_ABORTED), 'ABORTED'],
    [err(503, 'SERVICE_UNAVAILABLE'), 'SERVER_UNAVAILABLE'],
    [err(418, 'TEAPOT'), 'UNRECOGNIZED'],
    [new Error('x'), 'UNRECOGNIZED'],
  ])('%#: OUTCOME_UNCERTAIN %s', (error, reason) => {
    expect(classifyCancelRecoveryFailure(error)).toMatchObject({ kind: 'OUTCOME_UNCERTAIN', reason });
  });
  it('a failure of the order read is MISSING (404), MISMATCH (not the order asked for) or FAILED (says nothing)', () => {
    expect(classifyCancelLookupFailure(err(404, 'ORDER_NOT_FOUND'))).toBe('MISSING');
    expect(classifyCancelLookupFailure(err(200, ERROR_CODES.INVALID_RESPONSE))).toBe('MISMATCH');
    expect(classifyCancelLookupFailure(err(null, ERROR_CODES.NETWORK_ERROR))).toBe('FAILED');
    expect(classifyCancelLookupFailure(new Error('x'))).toBe('FAILED');
  });
});

describe('decideCancelRecovery: only a RECEIPT says this request cancelled the order', () => {
  const receiptDone = { outcome: 'COMPLETED', order: canceled() };

  it('a COMPLETED receipt and the order read agreeing (CANCELED): CANCELED, with the order as it is now', () => {
    const now = canceled({ version: 7 });
    expect(decideCancelRecovery({ receipt: receiptDone, lookup: { status: 'CONFIRMED', order: now } })).toMatchObject({ kind: 'CANCELED', source: 'RECEIPT_AND_ORDER', lookup: 'CONFIRMED', order: now });
  });
  it('a COMPLETED receipt whose order read failed to answer is still CANCELED (the receipt is the server\'s own record)', () => {
    expect(decideCancelRecovery({ receipt: receiptDone, lookup: { status: 'FAILED' } })).toMatchObject({ kind: 'CANCELED', source: 'RECEIPT', lookup: 'UNAVAILABLE' });
    expect(decideCancelRecovery({ receipt: receiptDone })).toMatchObject({ kind: 'CANCELED', lookup: 'UNAVAILABLE' });
  });
  it('a receipt whose order is missing or is another order stays uncertain', () => {
    expect(decideCancelRecovery({ receipt: receiptDone, lookup: { status: 'MISSING' } })).toMatchObject({ kind: 'OUTCOME_UNCERTAIN', reason: 'RECEIPT_ORDER_MISSING' });
    expect(decideCancelRecovery({ receipt: receiptDone, lookup: { status: 'MISMATCH' } })).toMatchObject({ kind: 'OUTCOME_UNCERTAIN', reason: 'RECEIPT_ORDER_MISMATCH' });
  });
  it('a receipt that says CANCELED while the order is open now (or has fewer fills) is a CONTRADICTION: nothing is decided, and the reading is shown as an observation', () => {
    const open = decideCancelRecovery({ receipt: receiptDone, lookup: { status: 'CONFIRMED', order: order({ status: 'WORKING', version: 5 }) } });
    expect(open).toMatchObject({ kind: 'OUTCOME_UNCERTAIN', reason: 'RECEIPT_ORDER_CONTRADICTS', observation: { status: 'WORKING', version: 5 } });
    const fewer = decideCancelRecovery({ receipt: receiptDone, lookup: { status: 'CONFIRMED', order: canceled({ filledQuantity: 100 }) } });
    expect(fewer.kind).toBe('OUTCOME_UNCERTAIN');
  });
  it('a stored refusal is REJECTED (source RECEIPT) with the category of the stored code; an unknown stored code is uncertain', () => {
    expect(decideCancelRecovery({ receipt: { outcome: 'REJECTED', httpStatus: 409, code: 'ORDER_NOT_CANCELABLE' } })).toMatchObject({ kind: 'REJECTED', category: 'ALREADY_FINAL', source: 'RECEIPT' });
    expect(decideCancelRecovery({ receipt: { outcome: 'REJECTED', httpStatus: 409, code: 'VERSION_CONFLICT' } })).toMatchObject({ kind: 'REJECTED', category: 'STALE_VERSION' });
    expect(decideCancelRecovery({ receipt: { outcome: 'REJECTED', httpStatus: 409, code: 'SOMETHING_NEW' } })).toMatchObject({ kind: 'OUTCOME_UNCERTAIN', reason: 'UNRECOGNIZED' });
  });
  it('a receipt that is not usable (no order, an order that is not CANCELED, an outcome that is not listed) is uncertain', () => {
    for (const receipt of [{ outcome: 'COMPLETED' }, { outcome: 'COMPLETED', order: order({ status: 'WORKING' }) }, { outcome: 'PENDING' }]) {
      expect(decideCancelRecovery({ receipt })).toMatchObject({ kind: 'OUTCOME_UNCERTAIN', reason: 'RECEIPT_UNREADABLE' });
    }
  });
  it('WITHOUT a receipt, an order that is CANCELED NOW is only an observation: it is NOT success (another request may have cancelled it); an order still WORKING is NOT failure', () => {
    const failure = classifyCancelRecoveryFailure(err(404, 'REQUEST_NOT_FOUND'));
    const nowCanceled = decideCancelRecovery({ failure, lookup: { status: 'CONFIRMED', order: canceled() } });
    expect(nowCanceled).toMatchObject({ kind: 'OUTCOME_UNCERTAIN', reason: 'RECEIPT_NOT_FOUND', observation: { status: 'CANCELED', version: 6 } });
    expect(nowCanceled.kind).not.toBe('CANCELED');
    const stillOpen = decideCancelRecovery({ failure, lookup: { status: 'CONFIRMED', order: order({ status: 'WORKING', version: 5 }) } });
    expect(stillOpen).toMatchObject({ kind: 'OUTCOME_UNCERTAIN', observation: { status: 'WORKING' } });
    expect(stillOpen.kind).not.toBe('REJECTED');
  });
});

describe('the state machine: legal transitions', () => {
  it('IDLE -> CONFIRMING (OPEN, no key yet) -> CLOSE -> IDLE', () => {
    const opened = transitionCancellation(INITIAL_CANCELLATION, { type: 'OPEN', draft: draftOf() });
    expect(opened.state).toMatchObject({ status: S.CONFIRMING, attempt: null });
    expect(JSON.stringify(opened.state)).not.toContain(K1);
    expect(transitionCancellation(opened.state, { type: 'CLOSE' }).state).toEqual(INITIAL_CANCELLATION);
  });
  it('CONFIRMING -> CANCELLING (CONFIRM with a new key) -> CANCELED (SUCCEEDED with the cancelled order)', () => {
    const now = cancelling();
    expect(now.status).toBe(S.CANCELLING);
    const done = transitionCancellation(now, { type: 'SUCCEEDED', order: canceled(), replayed: false }).state;
    expect(done).toMatchObject({ status: S.CANCELED, outcome: { kind: 'CANCELED', replayed: false } });
  });
  it('CANCELLING -> REJECTED | AUTH_REQUIRED | OUTCOME_UNCERTAIN (FAILED)', () => {
    expect(rejectedOf('STALE_VERSION').status).toBe(S.REJECTED);
    expect(transitionCancellation(cancelling(), { type: 'FAILED', error: err(401, 'TOKEN_EXPIRED') }).state.status).toBe(S.AUTH_REQUIRED);
    expect(uncertain().status).toBe(S.OUTCOME_UNCERTAIN);
  });
  it('OUTCOME_UNCERTAIN -> RECOVERING (counts) -> CANCELED | REJECTED | OUTCOME_UNCERTAIN', () => {
    const recovering = transitionCancellation(uncertain(), { type: 'RECOVER' }).state;
    expect(recovering).toMatchObject({ status: S.RECOVERING, recoveries: 1 });
    expect(transitionCancellation(recovering, { type: 'RECOVERED', result: { kind: 'CANCELED', order: canceled(), source: 'RECEIPT', lookup: 'UNAVAILABLE' } }).state).toMatchObject({ status: S.CANCELED, outcome: { recovered: true } });
    expect(transitionCancellation(recovering, { type: 'RECOVERED', result: { kind: 'REJECTED', category: 'ALREADY_FINAL' } }).state).toMatchObject({ status: S.REJECTED, outcome: { recovered: true } });
    expect(transitionCancellation(recovering, { type: 'RECOVERED', result: { kind: 'OUTCOME_UNCERTAIN', reason: 'RECEIPT_NOT_FOUND' } }).state).toMatchObject({ status: S.OUTCOME_UNCERTAIN, outcome: { recoveryAttempts: 1 } });
    const failed = transitionCancellation(recovering, { type: 'RECOVERY_FAILED', error: err(404, 'REQUEST_NOT_FOUND'), lookup: { status: 'CONFIRMED', order: canceled() } }).state;
    expect(failed).toMatchObject({ status: S.OUTCOME_UNCERTAIN, outcome: { reason: 'RECEIPT_NOT_FOUND', observation: { status: 'CANCELED' } } });
  });
  it('RETRY: the SAME attempt after AUTH_REQUIRED or a retryable rejection', () => {
    const rejected = rejectedOf('UNAVAILABLE_NOW');
    const again = transitionCancellation(rejected, { type: 'RETRY', attempt: rejected.attempt });
    expect(again.state).toMatchObject({ status: S.CANCELLING, attempt: { key: K1 } });
    const auth = transitionCancellation(cancelling(), { type: 'FAILED', error: err(401, 'X') }).state;
    expect(transitionCancellation(auth, { type: 'RETRY', attempt: auth.attempt }).state.status).toBe(S.CANCELLING);
  });
  it('DISMISS from CANCELED, REJECTED and AUTH_REQUIRED goes to IDLE', () => {
    const done = transitionCancellation(cancelling(), { type: 'SUCCEEDED', order: canceled() }).state;
    for (const state of [done, rejectedOf('STALE_VERSION'), transitionCancellation(cancelling(), { type: 'FAILED', error: err(401, 'X') }).state]) {
      expect(transitionCancellation(state, { type: 'DISMISS' }).state).toEqual(INITIAL_CANCELLATION);
    }
  });
  it('after a refusal the user may OPEN a new intent (REJECTED -> CONFIRMING), which keeps the old attempt only to hold the next key to a NEW one', () => {
    const rejected = rejectedOf('STALE_VERSION');
    const reopened = transitionCancellation(rejected, { type: 'OPEN', draft: draftOf({ expectedVersion: 5 }) }).state;
    expect(reopened).toMatchObject({ status: S.CONFIRMING, attempt: { key: K1 } });
    expect(transitionCancellation(reopened, { type: 'CONFIRM', attempt: attemptOf(K1, { expectedVersion: 5 }) })).toMatchObject({ ok: false, reason: 'NEW_INTENT_NEEDS_NEW_KEY' });
    expect(transitionCancellation(reopened, { type: 'CONFIRM', attempt: attemptOf(K2, { expectedVersion: 5 }) }).state).toMatchObject({ status: S.CANCELLING, attempt: { key: K2 } });
  });
});

describe('the state machine: what is refused', () => {
  const ok = (state, event) => transitionCancellation(state, event).ok;

  it('OPEN only from IDLE, REJECTED, AUTH_REQUIRED; never twice (no duplicate CONFIRMING), never while in flight, uncertain or done', () => {
    for (const state of [confirming(), cancelling(), uncertain(), transitionCancellation(uncertain(), { type: 'RECOVER' }).state, transitionCancellation(cancelling(), { type: 'SUCCEEDED', order: canceled() }).state]) {
      expect(transitionCancellation(state, { type: 'OPEN', draft: draftOf() })).toMatchObject({ ok: false, reason: 'OPEN_NOT_ALLOWED_HERE' });
    }
  });
  it('a draft must be valid: a request with no version, or for another order than the draft, is not opened (no invented version)', () => {
    expect(transitionCancellation(INITIAL_CANCELLATION, { type: 'OPEN', draft: { order: order(), request: request({ expectedVersion: null }) } })).toMatchObject({ ok: false, reason: 'DRAFT_NOT_VALID' });
    expect(transitionCancellation(INITIAL_CANCELLATION, { type: 'OPEN', draft: { order: order({ orderId: 7 }), request: request() } })).toMatchObject({ ok: false, reason: 'DRAFT_NOT_VALID' });
    expect(transitionCancellation(INITIAL_CANCELLATION, { type: 'OPEN', draft: null })).toMatchObject({ ok: false, reason: 'DRAFT_NOT_VALID' });
  });
  it('CONFIRM only from CONFIRMING, only with an attempt for the draft (same order and version), and not twice (no duplicate CANCELLING)', () => {
    expect(transitionCancellation(INITIAL_CANCELLATION, { type: 'CONFIRM', attempt: attemptOf() })).toMatchObject({ ok: false, reason: 'NOT_CONFIRMING' });
    expect(transitionCancellation(cancelling(), { type: 'CONFIRM', attempt: attemptOf(K2) })).toMatchObject({ ok: false, reason: 'NOT_CONFIRMING' });
    expect(transitionCancellation(confirming(), { type: 'CONFIRM', attempt: attemptOf(K1, { expectedVersion: 9 }) })).toMatchObject({ ok: false, reason: 'ATTEMPT_NOT_FOR_DRAFT' });
    expect(transitionCancellation(confirming(), { type: 'CONFIRM', attempt: { key: 'nope' } })).toMatchObject({ ok: false, reason: 'ATTEMPT_NOT_VALID' });
  });
  it('a changed expectedVersion can never reuse the key of the attempt before (the new intent needs a new key)', () => {
    const stale = rejectedOf('STALE_VERSION');
    const reopened = transitionCancellation(stale, { type: 'OPEN', draft: draftOf({ expectedVersion: 7 }) }).state;
    expect(ok(reopened, { type: 'CONFIRM', attempt: attemptOf(K1, { expectedVersion: 7 }) })).toBe(false);
  });
  it('RETRY is refused after STALE_VERSION, ALREADY_FINAL, KEY_CONFLICT, from CANCELED, CANCELLING, uncertain and recovering, and with another key or request than the attempt\'s', () => {
    const stale = rejectedOf('STALE_VERSION');
    expect(transitionCancellation(stale, { type: 'RETRY', attempt: stale.attempt })).toMatchObject({ ok: false, reason: 'RETRY_NOT_ALLOWED_HERE' });
    for (const code of ['ORDER_NOT_CANCELABLE', 'IDEMPOTENCY_KEY_REUSED']) {
      const refused = transitionCancellation(cancelling(), { type: 'FAILED', error: err(409, code) }).state;
      expect(ok(refused, { type: 'RETRY', attempt: refused.attempt })).toBe(false);
    }
    for (const state of [cancelling(), uncertain(), transitionCancellation(uncertain(), { type: 'RECOVER' }).state, transitionCancellation(cancelling(), { type: 'SUCCEEDED', order: canceled() }).state]) {
      expect(ok(state, { type: 'RETRY', attempt: state.attempt })).toBe(false);
    }
    const rejected = rejectedOf('UNAVAILABLE_NOW');
    expect(transitionCancellation(rejected, { type: 'RETRY', attempt: attemptOf(K2) })).toMatchObject({ ok: false, reason: 'RETRY_MUST_REUSE_ATTEMPT' });
    expect(transitionCancellation(rejected, { type: 'RETRY', attempt: attemptOf(K1, { expectedVersion: 9 }) })).toMatchObject({ ok: false, reason: 'RETRY_MUST_REUSE_ATTEMPT' });
  });
  it('an uncertain result has NO way to retry: the only way forward is RECOVER (no automatic retry after an uncertain result)', () => {
    const state = uncertain();
    expect(ok(state, { type: 'RETRY', attempt: state.attempt })).toBe(false);
    expect(ok(state, { type: 'CONFIRM', attempt: attemptOf(K2) })).toBe(false);
    expect(ok(state, { type: 'OPEN', draft: draftOf() })).toBe(false);
    expect(ok(state, { type: 'RECOVER' })).toBe(true);
  });
  it('SUCCEEDED needs the CANCELED order of THIS attempt; never from another state; a status other than CANCELED is not success', () => {
    expect(transitionCancellation(cancelling(), { type: 'SUCCEEDED', order: order({ status: 'WORKING' }) })).toMatchObject({ ok: false, reason: 'NOT_THE_CANCELED_ORDER' });
    expect(transitionCancellation(cancelling(), { type: 'SUCCEEDED', order: canceled({ orderId: 7 }) })).toMatchObject({ ok: false, reason: 'NOT_THE_CANCELED_ORDER' });
    expect(transitionCancellation(cancelling(), { type: 'SUCCEEDED' })).toMatchObject({ ok: false });
    expect(transitionCancellation(confirming(), { type: 'SUCCEEDED', order: canceled() })).toMatchObject({ ok: false, reason: 'NOT_CANCELLING' });
    expect(transitionCancellation(INITIAL_CANCELLATION, { type: 'FAILED', error: err(409, 'X') })).toMatchObject({ ok: false, reason: 'NOT_CANCELLING' });
  });
  it('RECOVER only from OUTCOME_UNCERTAIN; RECOVERED/RECOVERY_FAILED only from RECOVERING; an unknown or malformed result is refused', () => {
    expect(ok(rejectedOf('STALE_VERSION'), { type: 'RECOVER' })).toBe(false);
    expect(ok(cancelling(), { type: 'RECOVER' })).toBe(false);
    expect(ok(uncertain(), { type: 'RECOVERED', result: { kind: 'CANCELED', order: canceled() } })).toBe(false);
    expect(ok(uncertain(), { type: 'RECOVERY_FAILED', error: err(404, 'X') })).toBe(false);
    const recovering = transitionCancellation(uncertain(), { type: 'RECOVER' }).state;
    expect(transitionCancellation(recovering, { type: 'RECOVERED', result: { kind: 'CANCELED', order: order({ status: 'WORKING' }) } })).toMatchObject({ ok: false, reason: 'RESULT_NOT_VALID' });
    expect(transitionCancellation(recovering, { type: 'RECOVERED', result: { kind: 'CANCELED', order: canceled({ orderId: 7 }) } })).toMatchObject({ ok: false, reason: 'RESULT_NOT_VALID' });
    expect(transitionCancellation(recovering, { type: 'RECOVERED', result: { kind: 'SOMETHING' } })).toMatchObject({ ok: false, reason: 'RESULT_NOT_VALID' });
  });
  it('DISMISS never silently loses an unresolved attempt: refused from CANCELLING, OUTCOME_UNCERTAIN, RECOVERING, CONFIRMING and IDLE', () => {
    for (const state of [cancelling(), uncertain(), transitionCancellation(uncertain(), { type: 'RECOVER' }).state, confirming(), INITIAL_CANCELLATION]) {
      expect(transitionCancellation(state, { type: 'DISMISS' })).toMatchObject({ ok: false, reason: 'DISMISS_NOT_ALLOWED_HERE' });
    }
  });
  it('CLOSE only from CONFIRMING; an unknown event is refused; a transition never changes the state it was given', () => {
    expect(transitionCancellation(cancelling(), { type: 'CLOSE' })).toMatchObject({ ok: false, reason: 'NOT_CONFIRMING' });
    expect(transitionCancellation(INITIAL_CANCELLATION, { type: 'EXPLODE' })).toMatchObject({ ok: false, reason: 'UNKNOWN_EVENT' });
    expect(transitionCancellation(INITIAL_CANCELLATION, undefined)).toMatchObject({ ok: false });
    const before = cancelling();
    const snapshot = JSON.stringify(before);
    transitionCancellation(before, { type: 'FAILED', error: err(409, 'ORDER_NOT_CANCELABLE') });
    expect(JSON.stringify(before)).toBe(snapshot);
  });
});

describe('cancellationContextOf', () => {
  it('has no workspace generation: A -> B -> A finds the same key; account, run and order must all be known', () => {
    const a = cancellationContextOf({ authGeneration: 1, accountId: 1, runId: 2, orderId: 1042 });
    expect(a.key).toBe('1:1:2:1042');
    expect(cancellationContextOf({ authGeneration: 1, accountId: 1, runId: 2, orderId: 1042 }).key).toBe(a.key);
    expect(cancellationContextOf({ authGeneration: 1, accountId: null, runId: 2, orderId: 1042 })).toMatchObject({ key: '1:-:2:1042', accountId: null });
    expect(cancellationContextOf({ authGeneration: 1, accountId: 1, runId: 2, orderId: 0 }).orderId).toBeNull();
    expect(cancellationContextOf({ authGeneration: 2, accountId: 1, runId: 2, orderId: 1042 }).key).not.toBe(a.key);
    expect(() => cancellationContextOf({ authGeneration: -1, accountId: 1, runId: 2, orderId: 1 })).toThrow(TypeError);
  });
});
