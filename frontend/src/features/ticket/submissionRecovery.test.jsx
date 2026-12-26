// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../../mocks/server.js';
import { createAuthTransport } from '../../services/authTransport.js';
import { readAuthSnapshot } from '../../services/authTransportSetup.js';
import { createHttpClient } from '../../services/httpClient.js';
import { createOrderRecoveryApi } from '../../services/orderRecoveryApi.js';
import { createOrderSubmissionApi } from '../../services/orderSubmissionApi.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests, useWorkspaceStore } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER, sessionOf } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { createSubmissionMock } from '../../test/submissionMock.js';
import { newIdempotencyKey } from '../../utils/idempotencyKey.js';
import { buildPlaceOrderRequest } from '../../utils/placeOrderContract.js';
import { submissionContextOf } from './submissionContext.js';
import { createSubmissionController } from './submissionController.js';
import { SUBMISSION_STATUS as S } from './submissionModel.js';

/**
 * Recovery of an uncertain order submission (Batch 14c) with the real service, HTTP client, auth transport, auth store AND workspace store, against the isolated MSW mock (src/test/submissionMock.js; its directives are test
 * mechanisms, not API guarantees). The context is built from the real stores with submissionContextOf.
 */
setupMockServer();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const A = { accountId: 1, paperRunId: 2 };
const B = { accountId: 3, paperRunId: 6 };
const request = (account = A, over = {}) => buildPlaceOrderRequest({ ...account, instrumentId: 3, side: 'BUY', price: '5500.00', shares: '500', ...over }).request;
const signIn = (token = 'token-one') => useAuthStore.getState().setSession(sessionOf(CUSTOMER, { accessToken: token }));
const goTo = (account) => useWorkspaceStore.getState().selectAccount(account.accountId);
const lost = { createThenNetworkError: true }; // the order IS made, the answer never arrives

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  signIn();
  useWorkspaceStore.getState().setAccounts([{ accountId: 1, activeRun: { paperRunId: 2 } }, { accountId: 3, activeRun: { paperRunId: 6 } }]);
  goTo(A);
});
afterEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
});

const readContext = () => {
  const { accountId, runId } = useWorkspaceStore.getState();
  return submissionContextOf({ authGeneration: useAuthStore.getState().generation, accountId, runId, userId: useAuthStore.getState().user?.userId });
};

function world({ newKey = vi.fn(newIdempotencyKey), timeoutMs, expiredTokens = new Set(), unresolved = null, ...mockOptions } = {}) {
  const mock = createSubmissionMock({ expiredTokens, ...mockOptions });
  server.use(...mock.handlers);
  const transport = createAuthTransport({ client: createHttpClient({ baseUrl: 'http://localhost/api/v1', timeoutMs }), getAuth: readAuthSnapshot });
  const reads = Object.freeze({ get: (path, options = {}) => transport.get(path, { ...options, auth: 'bearer' }) });
  const controller = createSubmissionController({ api: createOrderSubmissionApi(transport), recovery: createOrderRecoveryApi(reads), readContext, newKey, unresolved });
  return { mock, controller, newKey, expiredTokens };
}
/** An attempt in OUTCOME_UNCERTAIN: sent once, the answer lost. */
async function uncertain(over = {}) {
  const w = world({ directive: () => lost, ...over });
  await w.controller.submit(request());
  expect(w.controller.getState().status).toBe(S.OUTCOME_UNCERTAIN);
  return w;
}

describe('a recovery that finds an accepted order', () => {
  it('lost response -> recover(): RECOVERING at once, then ACCEPTED with the order as it is now; ZERO further POST, no new key, and the key of the attempt in the GET', async () => {
    const { controller, mock, newKey } = await uncertain({ readDirective: (call) => (call.kind === 'order' ? { order: 'progressed' } : undefined) });
    const key = controller.getState().attempt.key;
    const seen = [];
    controller.subscribe(() => seen.push(controller.getState().status));
    expect(await controller.recover()).toEqual({ started: true });
    expect(seen).toEqual([S.RECOVERING, S.ACCEPTED]);
    expect(controller.getState().outcome).toMatchObject({ kind: 'ACCEPTED', recovered: true, executed: false, source: 'ORDER_LOOKUP', lookup: 'CONFIRMED', order: { orderId: 1000, status: 'WORKING', reservedCash: '551000.00' } });
    expect(mock.calls).toHaveLength(1); // the one POST of the submission
    expect(mock.reads.filter((read) => read.kind === 'receipt').map((read) => read.key)).toEqual([key]);
    expect(newKey).toHaveBeenCalledTimes(1);
    expect(mock.created).toHaveLength(1);
  });
  it('ACCEPTED means accepted for processing: executed:false even though the order is open, and the receipt is the evidence when the order lookup fails', async () => {
    const { controller } = await uncertain({ readDirective: (call) => (call.kind === 'order' ? { networkError: true } : undefined) });
    await controller.recover();
    expect(controller.getState().outcome).toMatchObject({ kind: 'ACCEPTED', executed: false, recovered: true, source: 'RECEIPT', lookup: 'UNAVAILABLE', order: { status: 'PENDING_ACK' } });
  });
  it('a receipt whose order is MISSING (404), or is another order, does NOT become accepted: still uncertain', async () => {
    for (const [order, reason] of [['missing', 'RECEIPT_ORDER_MISSING'], ['other', 'RECEIPT_ORDER_MISMATCH'], ['unreadable', 'RECEIPT_ORDER_MISMATCH']]) {
      const { controller } = await uncertain({ readDirective: (call) => (call.kind === 'order' ? { order } : undefined) });
      await controller.recover();
      expect(controller.getState()).toMatchObject({ status: S.OUTCOME_UNCERTAIN, outcome: { reason } });
    }
  });
  it('after an accepted recovery the screen dismisses, and the next submit is a NEW intent with a NEW key', async () => {
    const { controller, newKey, mock } = await uncertain();
    await controller.recover();
    expect(controller.dismiss()).toEqual({ done: true });
    await controller.submit(request());
    expect(newKey).toHaveBeenCalledTimes(2);
    expect(new Set(mock.calls.map((call) => call.key)).size).toBe(2);
  });
});

describe('a recovery that finds a refusal', () => {
  it('a stored 409 whose answer was lost: recover() -> REJECTED (confirmed by the receipt), and no order exists', async () => {
    const { controller, mock } = await uncertain({ directive: () => ({ refuse: { status: 409, code: 'INSUFFICIENT_BUYING_POWER' }, loseResponse: true }) });
    await controller.recover();
    expect(controller.getState()).toMatchObject({ status: S.REJECTED, outcome: { kind: 'REJECTED', category: 'FUNDS', recovered: true, source: 'RECEIPT' } });
    expect(mock.created).toHaveLength(0);
  });
  it('a stored refusal with a code the model does not know stays uncertain (not a definite failure)', async () => {
    const { controller } = await uncertain({ readDirective: (call) => (call.kind === 'receipt' ? { receipt: 'storedRefusalUnknown' } : undefined) });
    await controller.recover();
    expect(controller.getState()).toMatchObject({ status: S.OUTCOME_UNCERTAIN, outcome: { reason: 'UNRECOGNIZED' } });
  });
});

describe('a recovery that learns nothing leaves the attempt uncertain, with its key', () => {
  it('NOT FOUND for an order that never reached the server: still uncertain (a missing receipt is not proof), the key is kept, and nothing is sent again', async () => {
    const { controller, mock, newKey } = await uncertain({ directive: () => ({ networkError: true }) });
    const key = controller.getState().attempt.key;
    await controller.recover();
    expect(controller.getState()).toMatchObject({ status: S.OUTCOME_UNCERTAIN, outcome: { reason: 'RECEIPT_NOT_FOUND', recoveryAttempts: 1 } });
    expect(controller.getState().attempt.key).toBe(key);
    await controller.recover();
    expect(controller.getState().outcome.recoveryAttempts).toBe(2);
    await sleep(60);
    expect(mock.calls).toHaveLength(1); // no automatic POST, ever
    expect(newKey).toHaveBeenCalledTimes(1);
    expect(mock.created).toHaveLength(0);
  });
  it('DELAYED visibility: the receipt is not there on the first check and is on the second', async () => {
    const { controller } = await uncertain({ readDirective: (call) => (call.kind === 'receipt' && call.index === 0 ? { hide: true } : undefined) });
    await controller.recover();
    expect(controller.getState().outcome.reason).toBe('RECEIPT_NOT_FOUND');
    await controller.recover();
    expect(controller.getState()).toMatchObject({ status: S.ACCEPTED, outcome: { recovered: true } });
  });
  it('STILL PROCESSING: a check while the first request is still running finds no receipt; after it ends the same key answers', async () => {
    const { controller, mock } = world({ timeoutMs: 40, directive: () => ({ delayMs: 250 }) });
    await controller.submit(request());
    expect(controller.getState().outcome.reason).toBe('TIMEOUT');
    await controller.recover();
    expect(controller.getState().outcome.reason).toBe('RECEIPT_NOT_FOUND');
    await sleep(350);
    expect(mock.created).toHaveLength(1);
    await controller.recover();
    expect(controller.getState()).toMatchObject({ status: S.ACCEPTED, outcome: { recovered: true } });
    expect(mock.calls).toHaveLength(1);
  });
  it.each([
    ['a network failure of the check', { networkError: true }, 'NETWORK'],
    ['an unreadable receipt', { receipt: 'badBody' }, 'RECEIPT_UNREADABLE'],
    ['a receipt for another operation', { receipt: 'wrongOperation' }, 'RECEIPT_UNREADABLE'],
    ['a receipt for another key', { receipt: 'wrongKey' }, 'RECEIPT_UNREADABLE'],
    ['a receipt about another order', { receipt: 'otherOrder' }, 'RECEIPT_UNREADABLE'],
    ['a receipt that points to another order id', { receipt: 'badResource' }, 'RECEIPT_UNREADABLE'],
    ['a 503 with Retry-After', { status: 503, retryAfterSeconds: 10 }, 'SERVER_UNAVAILABLE'],
  ])('%s -> OUTCOME_UNCERTAIN(%s); the key is kept and no key is regenerated', async (_name, readDirective, reason) => {
    const { controller, newKey, mock } = await uncertain({ readDirective: (call) => (call.kind === 'receipt' ? readDirective : undefined) });
    const key = controller.getState().attempt.key;
    await controller.recover();
    expect(controller.getState()).toMatchObject({ status: S.OUTCOME_UNCERTAIN, outcome: { reason } });
    expect(controller.getState().attempt.key).toBe(key);
    expect(newKey).toHaveBeenCalledTimes(1);
    expect(mock.calls).toHaveLength(1);
    if (readDirective.retryAfterSeconds) expect(controller.getState().outcome.retryAfterSeconds).toBe(10);
  });
  it('a TIMEOUT of the check is uncertain too', async () => {
    const { controller } = await uncertain({ timeoutMs: 40, readDirective: (call) => (call.kind === 'receipt' ? { delayMs: 300 } : undefined) });
    await controller.recover();
    expect(controller.getState().outcome.reason).toBe('TIMEOUT');
  });
  it('an expired sign-in during the check does NOT make the attempt AUTH_REQUIRED (that would say "nothing was created"): it stays uncertain with RECOVERY_AUTH_REQUIRED, and still cannot be dismissed or replaced', async () => {
    const { controller, expiredTokens, newKey } = await uncertain();
    expiredTokens.add('token-one');
    await controller.recover();
    expect(controller.getState()).toMatchObject({ status: S.OUTCOME_UNCERTAIN, outcome: { reason: 'RECOVERY_AUTH_REQUIRED' } });
    expect(controller.dismiss()).toMatchObject({ done: false });
    expect(await controller.submit(request())).toEqual({ started: false, reason: 'UNRESOLVED' });
    expect(await controller.retry()).toMatchObject({ started: false });
    expect(newKey).toHaveBeenCalledTimes(1);
  });
});

describe('what recover() refuses, and what it never does', () => {
  it('two clicks send ONE check: the second is IN_FLIGHT; while RECOVERING no submit, retry, dismiss or second recovery is accepted', async () => {
    const { controller, mock } = await uncertain({ readDirective: (call) => (call.kind === 'receipt' ? { delayMs: 80 } : undefined) });
    const first = controller.recover();
    expect(controller.getState().status).toBe(S.RECOVERING);
    expect(await controller.recover()).toEqual({ started: false, reason: 'IN_FLIGHT' });
    expect(await controller.submit(request())).toEqual({ started: false, reason: 'IN_FLIGHT' });
    expect(await controller.retry()).toEqual({ started: false, reason: 'IN_FLIGHT' });
    expect(controller.dismiss()).toMatchObject({ done: false });
    await first;
    expect(mock.reads.filter((read) => read.kind === 'receipt')).toHaveLength(1);
  });
  it('nothing to check: IDLE has no attempt (NO_ATTEMPT), ACCEPTED/REJECTED are not uncertain (NOT_UNCERTAIN); no request is made', async () => {
    const w = world();
    expect(await w.controller.recover()).toEqual({ started: false, reason: 'NO_ATTEMPT' });
    await w.controller.submit(request());
    expect(await w.controller.recover()).toEqual({ started: false, reason: 'NOT_UNCERTAIN' });
    expect(w.mock.reads).toHaveLength(0);
  });
  it('without a recovery service it does nothing (RECOVERY_NOT_CONFIGURED)', async () => {
    const mock = createSubmissionMock({ directive: () => lost });
    server.use(...mock.handlers);
    const transport = createAuthTransport({ client: createHttpClient({ baseUrl: 'http://localhost/api/v1' }), getAuth: readAuthSnapshot });
    const controller = createSubmissionController({ api: createOrderSubmissionApi(transport), readContext });
    await controller.submit(request());
    expect(await controller.recover()).toEqual({ started: false, reason: 'RECOVERY_NOT_CONFIGURED' });
  });
  it('a recovery never calls the POST service and never makes a key or an attempt (a spy on both)', async () => {
    const placeOrder = vi.fn(async () => { throw new Error('no POST may happen'); });
    const newKey = vi.fn(newIdempotencyKey);
    const mock = createSubmissionMock({ directive: () => lost });
    server.use(...mock.handlers);
    const transport = createAuthTransport({ client: createHttpClient({ baseUrl: 'http://localhost/api/v1' }), getAuth: readAuthSnapshot });
    const send = createOrderSubmissionApi(transport);
    const reads = Object.freeze({ get: (path, options = {}) => transport.get(path, { ...options, auth: 'bearer' }) });
    const controller = createSubmissionController({ api: { placeOrder: (input) => (mock.calls.length === 0 ? send.placeOrder(input) : placeOrder(input)) }, recovery: createOrderRecoveryApi(reads), readContext, newKey });
    await controller.submit(request());
    await controller.recover();
    await controller.recover();
    expect(placeOrder).not.toHaveBeenCalled();
    expect(newKey).toHaveBeenCalledTimes(1);
    expect(mock.calls).toHaveLength(1);
  });
});

describe('the attempt is not the screen (SUB-11): session, account, run', () => {
  it('A -> B -> A: the unresolved attempt of A is still there when the screen comes back (the context is the session and the exact ids, not the workspace generation), and it can be checked', async () => {
    const { controller } = await uncertain();
    const key = controller.getState().attempt.key;
    const generationBefore = useWorkspaceStore.getState().generation;
    goTo(B);
    expect(controller.getState().status).toBe(S.IDLE);
    goTo(A);
    expect(useWorkspaceStore.getState().generation).toBeGreaterThan(generationBefore); // requestContextOf would have called this another context
    expect(controller.getState()).toMatchObject({ status: S.OUTCOME_UNCERTAIN });
    expect(controller.getState().attempt.key).toBe(key);
    await controller.recover();
    expect(controller.getState().status).toBe(S.ACCEPTED);
  });
  it('a recovery that finishes after the screen moved to B lands on A only; B shows nothing of it, and A shows it when the screen is back', async () => {
    const { controller } = await uncertain({ readDirective: (call) => (call.kind === 'receipt' ? { delayMs: 100 } : undefined) });
    const pending = controller.recover();
    goTo(B);
    expect(controller.getState().status).toBe(S.IDLE);
    await pending;
    expect(controller.getState().status).toBe(S.IDLE);
    expect(JSON.stringify(controller.getState())).not.toContain('1000');
    goTo(A);
    expect(controller.getState()).toMatchObject({ status: S.ACCEPTED, outcome: { recovered: true } });
  });
  it('a delayed ORDER answer (the lookup) from the old context is applied to the old context only', async () => {
    const { controller } = await uncertain({ readDirective: (call) => (call.kind === 'order' ? { delayMs: 100, order: 'progressed' } : undefined) });
    const pending = controller.recover();
    await sleep(30);
    goTo(B);
    await pending;
    expect(controller.getState().status).toBe(S.IDLE);
    goTo(A);
    expect(controller.getState().outcome.order.status).toBe('WORKING');
  });
  it('multiple independent attempts: A and B are uncertain at once with different keys, and recovering B does not touch A', async () => {
    const w = world({ directive: () => lost });
    await w.controller.submit(request(A));
    goTo(B);
    await w.controller.submit(request(B));
    const keyB = w.controller.getState().attempt.key;
    await w.controller.recover();
    expect(w.controller.getState()).toMatchObject({ status: S.ACCEPTED, outcome: { order: { accountId: 3 } } });
    goTo(A);
    expect(w.controller.getState()).toMatchObject({ status: S.OUTCOME_UNCERTAIN });
    expect(w.controller.getState().attempt.key).not.toBe(keyB);
  });
  it('LOGOUT during a recovery: the answer is dropped, nothing of that session is shown, it is COUNTED as a lost attempt, and logging out is not taken as proof of anything about the order', async () => {
    const { controller, mock } = await uncertain({ readDirective: (call) => (call.kind === 'receipt' ? { delayMs: 100 } : undefined) });
    const pending = controller.recover();
    useAuthStore.getState().clearSession();
    expect(controller.getState().status).toBe(S.IDLE);
    await pending;
    expect(controller.getState().status).toBe(S.IDLE);
    expect(controller.lostOnSessionChange()).toBe(1);
    expect(mock.created).toHaveLength(1); // the order exists on the server
  });
  it('LOGIN AGAIN after losing the attempt: recover() FAILS CLOSED (NO_ATTEMPT): no check, no replacement key, no POST; only the order list can tell', async () => {
    const { controller, mock, newKey } = await uncertain();
    useAuthStore.getState().clearSession();
    signIn('token-two');
    useWorkspaceStore.getState().setAccounts([{ accountId: 1, activeRun: { paperRunId: 2 } }]);
    goTo(A);
    expect(controller.getState().status).toBe(S.IDLE);
    expect(controller.lostOnSessionChange()).toBe(1);
    expect(await controller.recover()).toEqual({ started: false, reason: 'NO_ATTEMPT' });
    expect(newKey).toHaveBeenCalledTimes(1);
    expect(mock.reads).toHaveLength(0);
    expect(mock.calls).toHaveLength(1);
  });
  it('UNMOUNT during a recovery: unsubscribing stops the listening, never the check, and nothing is marked failed', async () => {
    const { controller } = await uncertain({ readDirective: (call) => (call.kind === 'receipt' ? { delayMs: 80 } : undefined) });
    const listener = vi.fn();
    const stop = controller.subscribe(listener);
    const pending = controller.recover();
    stop();
    const calls = listener.mock.calls.length;
    await pending;
    expect(listener.mock.calls.length).toBe(calls);
    expect(controller.getState().status).toBe(S.ACCEPTED);
  });
});

describe('submissionContextOf', () => {
  it('is session + account + run, with no workspace generation', () => {
    expect(submissionContextOf({ authGeneration: 4, accountId: 1, runId: 2 })).toEqual({ key: '4:1:2', authGeneration: 4, accountId: 1, runId: 2, userId: null });
    expect(submissionContextOf({ authGeneration: 4, accountId: 1, runId: 2, userId: 9 })).toMatchObject({ key: '4:1:2', userId: 9 }); // says whose order may be restored; not part of the key
    expect(submissionContextOf({ authGeneration: 4, accountId: null, runId: 2 })).toMatchObject({ key: '4:-:2', accountId: null });
  });
  it('an unknown or invalid account or run is null (never a number), and a bad generation throws', () => {
    expect(submissionContextOf({ authGeneration: 0, accountId: 0, runId: -1 })).toMatchObject({ accountId: null, runId: null });
    expect(submissionContextOf({ authGeneration: 0, accountId: '1', runId: 1.5 })).toMatchObject({ accountId: null, runId: null });
    for (const authGeneration of [-1, 1.5, '1', null, undefined]) expect(() => submissionContextOf({ authGeneration, accountId: 1, runId: 2 })).toThrow(TypeError);
  });
  it('a context without an account or run can not submit: the request must match it', async () => {
    useWorkspaceStore.getState().clearWorkspace();
    const w = world();
    expect(await w.controller.submit(request())).toEqual({ started: false, reason: 'CONTEXT_MISMATCH' });
    expect(w.mock.calls).toHaveLength(0);
  });
});

describe('Batch 14e: the note of an unresolved attempt (SUB-04)', () => {
  const notes = () => {
    const map = new Map();
    return { map, save: vi.fn((record) => { map.set(record.key, record); return true; }), remove: vi.fn((key) => map.delete(key)), find: ({ userId, accountId, runId }) => [...map.values()].find((r) => r.userId === userId && r.request.accountId === accountId && r.request.paperRunId === runId) ?? null };
  };
  it('is written BEFORE the order is sent and removed when the outcome is known', async () => {
    const unresolved = notes();
    const { controller, mock } = world({ unresolved });
    const running = controller.submit(request(), { label: 'BNSA' });
    expect(unresolved.map.size).toBe(1);
    expect(mock.calls).toHaveLength(0);
    await running;
    expect(controller.getState().status).toBe(S.ACCEPTED);
    expect(unresolved.map.size).toBe(0);
  });
  it('a definite refusal removes it; an uncertain outcome keeps it', async () => {
    const refused = notes();
    await world({ unresolved: refused, directive: () => ({ refuse: { status: 409, code: 'INSUFFICIENT_SHARES' } }) }).controller.submit(request());
    expect(refused.map.size).toBe(0);
    const kept = notes();
    await uncertain({ unresolved: kept });
    expect(kept.map.size).toBe(1);
  });
  it('a new controller (a page load) restores it for the same user, account and run, with the same key; reading the state notifies nobody', async () => {
    const unresolved = notes();
    const first = await uncertain({ unresolved });
    const { key } = first.controller.getState().attempt;
    const second = world({ unresolved }).controller;
    const listener = vi.fn();
    second.subscribe(listener);
    const state = second.getState();
    expect(state).toMatchObject({ status: S.OUTCOME_UNCERTAIN, attempt: { key }, outcome: { reason: 'PAGE_RELOADED' } });
    expect(second.getState()).toBe(state); // stable between reads, as React needs
    expect(listener).not.toHaveBeenCalled();
    goTo(B);
    expect(second.getState().status).toBe(S.IDLE);
    goTo(A);
    expect(second.getState().attempt.key).toBe(key);
  });
  it('it can not be submitted over, and is gone after "abandon" (which needs a check first)', async () => {
    const unresolved = notes();
    await uncertain({ unresolved });
    const { controller, newKey } = world({ unresolved, readDirective: () => ({ hide: true }) });
    await controller.submit(request());
    expect(newKey).not.toHaveBeenCalled();
    expect(controller.abandon()).toMatchObject({ done: false });
    await controller.recover();
    expect(controller.abandon()).toEqual({ done: true });
    expect(controller.getState().status).toBe(S.IDLE);
    expect(unresolved.map.size).toBe(0);
  });
  it('a browser that keeps nothing does not stop the order', async () => {
    const { controller } = world({ unresolved: { save: () => false, remove: () => {}, find: () => null } });
    await controller.submit(request());
    expect(controller.getState().status).toBe(S.ACCEPTED);
  });
});
