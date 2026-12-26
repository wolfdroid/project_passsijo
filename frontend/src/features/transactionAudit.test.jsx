// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readRequestContext } from '../hooks/requestContext.js';
import { server } from '../mocks/server.js';
import { createAuthTransport } from '../services/authTransport.js';
import { readAuthSnapshot } from '../services/authTransportSetup.js';
import { createHttpClient } from '../services/httpClient.js';
import { createOrderCancelApi } from '../services/orderCancelApi.js';
import { createOrderCancelRecoveryApi } from '../services/orderCancelRecoveryApi.js';
import { createRunCreationApi } from '../services/runCreationApi.js';
import { createRunCreationRecoveryApi } from '../services/runCreationRecoveryApi.js';
import { resetAuthStoreForTests, useAuthStore } from '../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests, useWorkspaceStore } from '../stores/useWorkspaceStore.js';
import { CUSTOMER, sessionOf } from '../test/authFixtures.js';
import { createCancelMock, makeOrder } from '../test/cancelMock.js';
import { setupMockServer } from '../test/mockServer.js';
import { createNewRunMock, makeRun } from '../test/newRunMock.js';
import { buildCancelRequest } from '../utils/cancelOrderContract.js';
import { newIdempotencyKey } from '../utils/idempotencyKey.js';
import { buildNewRunRequest } from '../utils/newRunContract.js';
import { cancellationContextOf } from './cancellation/cancelContext.js';
import { createCancelController } from './cancellation/cancelController.js';
import { CANCEL_STATUS as C, createCancelAttempt, INITIAL_CANCELLATION, transitionCancellation } from './cancellation/cancelModel.js';
import { reconcileOrder } from './cancellation/orderReconcile.js';
import { newRunContextOf } from './runCreation/newRunContext.js';
import { createNewRunController } from './runCreation/newRunController.js';
import { createRunAttempt, INITIAL_NEW_RUN, RUN_STATUS as R, transitionRun } from './runCreation/newRunModel.js';
import { applyRunSyncPlan } from './runCreation/runSync.js';
import { AppError, ERROR_CODES } from '../services/appError.js';

/**
 * Batch 15d: the final audit of the two transactions of Batch 15 (cancellation and "Mulai run baru"), side by side. What it adds to the per-feature suites: the HARDENING of what a transaction does when something it did not expect happens (a refused answer, a
 * listener that throws), the idempotency audit in one place (the ten points of the brief), the exhaustive state-machine matrices (every state against every event), the order-version invariants (CAN-08), and the proof that neither controller touches the workspace.
 * Everything uses the isolated mocks (src/test/cancelMock.js, newRunMock.js): their behaviour is OpenAPI text, backend code or a test mechanism, as written in their headers. Nothing here proves how the real server behaves.
 */
setupMockServer();

const K1 = '11111111-1111-4111-8111-111111111111';
const K2 = '22222222-2222-4222-8222-222222222222';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const signIn = (token = 'token-one') => useAuthStore.getState().setSession(sessionOf(CUSTOMER, { accessToken: token }));
const err = (status, code, extra = {}) => new AppError('x', { status, code, ...extra });

// ------------------------------------------------------------------------------------------------------------ hand-made controllers (no HTTP): the API is a fake
const orderOnScreen = (over = {}) => ({ orderId: 1042, accountId: 1, paperRunId: 2, symbol: 'BNSA', side: 'BUY', quantity: 500, filledQuantity: 200, limitPrice: '5500.00', status: 'PARTIALLY_FILLED', version: 4, ...over });
const cancelWorld = ({ api, recovery, newKey } = {}) => {
  const place = { accountId: 1, runId: 2, orderId: 1042, authGeneration: 1 };
  const controller = createCancelController({ api: api ?? { cancelOrder: vi.fn() }, recovery, readContext: () => cancellationContextOf(place), newKey: newKey ?? (() => K1) });
  return { controller, place };
};
const runWorld = ({ api, recovery, newKey } = {}) => {
  const place = { accountId: 1, runId: 2, authGeneration: 1 };
  const controller = createNewRunController({ api: api ?? { createRun: vi.fn() }, recovery, readContext: () => newRunContextOf(place), newKey: newKey ?? (() => K1) });
  return { controller, place };
};
const account = { accountId: 1, status: 'ACTIVE' };
const runOnScreen = { paperRunId: 2, status: 'ACTIVE', startedAt: '2026-12-01T01:30:00Z' };

describe('hardening: an answer the model refuses never leaves an attempt stuck in flight', () => {
  it('cancellation: a "success" that is not the cancelled order of this attempt becomes OUTCOME_UNCERTAIN (unreadable), keeps its key, and can only be recovered', async () => {
    const api = { cancelOrder: vi.fn().mockResolvedValue({ order: orderOnScreen({ status: 'WORKING' }), replayed: false }) };
    const recovery = { getReceipt: vi.fn().mockRejectedValue(err(404, 'REQUEST_NOT_FOUND')), getOrder: vi.fn().mockRejectedValue(err(null, ERROR_CODES.NETWORK_ERROR)) };
    const { controller } = cancelWorld({ api, recovery });
    controller.open(orderOnScreen());
    await controller.confirm();
    expect(controller.getState()).toMatchObject({ status: C.OUTCOME_UNCERTAIN, outcome: { kind: 'OUTCOME_UNCERTAIN', reason: 'UNREADABLE_RESPONSE' }, attempt: { key: K1 } });
    expect(await controller.retry()).toMatchObject({ started: false });
    expect(controller.dismiss()).toMatchObject({ done: false });
    expect(api.cancelOrder).toHaveBeenCalledTimes(1);
    expect(await controller.recover()).toEqual({ started: true }); // the one way forward is open
    expect(controller.getState().status).toBe(C.OUTCOME_UNCERTAIN);
  });

  it('cancellation: a recovery result the model refuses (a receipt about another order) becomes OUTCOME_UNCERTAIN, not stuck in RECOVERING', async () => {
    const api = { cancelOrder: vi.fn().mockRejectedValue(err(null, ERROR_CODES.NETWORK_ERROR, { outcomeUncertain: true })) };
    const recovery = { getReceipt: vi.fn().mockResolvedValue({ outcome: 'COMPLETED', order: orderOnScreen({ orderId: 999, status: 'CANCELED', version: 6 }) }), getOrder: vi.fn().mockRejectedValue(err(null, ERROR_CODES.NETWORK_ERROR)) };
    const { controller } = cancelWorld({ api, recovery });
    controller.open(orderOnScreen());
    await controller.confirm();
    expect(controller.getState().status).toBe(C.OUTCOME_UNCERTAIN);
    await controller.recover();
    expect(controller.getState()).toMatchObject({ status: C.OUTCOME_UNCERTAIN, outcome: { reason: 'RECEIPT_UNREADABLE' } });
    expect(await controller.recover()).toEqual({ started: true }); // it can be asked again: nothing is stuck
  });

  it('new run: a "success" that is not the new run of this attempt becomes OUTCOME_UNCERTAIN, keeps its key, and can only be recovered', async () => {
    const api = { createRun: vi.fn().mockResolvedValue({ run: { accountId: 1, previousPaperRunId: 2, paperRunId: 2, startedAt: null, rulesVersion: null, startingCash: null }, replayed: false }) };
    const recovery = { getReceipt: vi.fn().mockRejectedValue(err(404, 'REQUEST_NOT_FOUND')), getRuns: vi.fn().mockRejectedValue(err(null, ERROR_CODES.NETWORK_ERROR)) };
    const { controller } = runWorld({ api, recovery });
    controller.open(account, runOnScreen);
    await controller.confirm();
    expect(controller.getState()).toMatchObject({ status: R.OUTCOME_UNCERTAIN, outcome: { kind: 'OUTCOME_UNCERTAIN', reason: 'UNREADABLE_RESPONSE' }, attempt: { key: K1 } });
    expect(await controller.retry()).toMatchObject({ started: false });
    expect(controller.dismiss()).toMatchObject({ done: false });
    expect(api.createRun).toHaveBeenCalledTimes(1);
    expect(await controller.recover()).toEqual({ started: true });
  });

  it('new run: a recovery result the model refuses (a receipt about another run) becomes OUTCOME_UNCERTAIN, not stuck in RECOVERING', async () => {
    const api = { createRun: vi.fn().mockRejectedValue(err(null, ERROR_CODES.NETWORK_ERROR, { outcomeUncertain: true })) };
    const recovery = { getReceipt: vi.fn().mockResolvedValue({ outcome: 'COMPLETED', run: { accountId: 1, previousPaperRunId: 2, paperRunId: 2, startedAt: null, rulesVersion: null, startingCash: null } }), getRuns: vi.fn().mockRejectedValue(err(null, ERROR_CODES.NETWORK_ERROR)) };
    const { controller } = runWorld({ api, recovery });
    controller.open(account, runOnScreen);
    await controller.confirm();
    await controller.recover();
    expect(controller.getState()).toMatchObject({ status: R.OUTCOME_UNCERTAIN, outcome: { reason: 'RECEIPT_UNREADABLE' } });
    expect(await controller.recover()).toEqual({ started: true });
  });
});

describe('hardening: a screen that throws while being told of a change can not break a transaction', () => {
  it('cancellation: the request is still sent ONCE, the state still reaches CANCELED, the failures are counted, and the other listener is still told', async () => {
    const api = { cancelOrder: vi.fn().mockResolvedValue({ order: orderOnScreen({ status: 'CANCELED', version: 5 }), replayed: false }) };
    const { controller } = cancelWorld({ api });
    const good = vi.fn();
    controller.subscribe(() => { throw new Error('a broken screen'); });
    controller.subscribe(good);
    controller.open(orderOnScreen());
    await controller.confirm();
    expect(api.cancelOrder).toHaveBeenCalledTimes(1);
    expect(controller.getState().status).toBe(C.CANCELED);
    expect(controller.listenerFailures()).toBeGreaterThanOrEqual(3); // open, creating, canceled
    expect(good).toHaveBeenCalled();
  });

  it('new run: the same, with the run created exactly once', async () => {
    const api = { createRun: vi.fn().mockResolvedValue({ run: { accountId: 1, previousPaperRunId: 2, paperRunId: 3, startedAt: null, rulesVersion: null, startingCash: null }, replayed: false }) };
    const { controller } = runWorld({ api });
    const good = vi.fn();
    controller.subscribe(() => { throw new Error('a broken screen'); });
    controller.subscribe(good);
    controller.open(account, runOnScreen);
    await controller.confirm();
    expect(api.createRun).toHaveBeenCalledTimes(1);
    expect(controller.getState().status).toBe(R.CREATED);
    expect(controller.listenerFailures()).toBeGreaterThanOrEqual(3);
    expect(good).toHaveBeenCalled();
  });
});

// ------------------------------------------------------------------------------------------------------------ the idempotency audit with the real services
let place;
beforeEach(() => {
  place = { accountId: 1, runId: 2, orderId: 1042 };
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  signIn();
});
afterEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
});

function realCancel({ newKey = newIdempotencyKey, ...mockOptions } = {}) {
  const mock = createCancelMock(mockOptions);
  server.use(...mock.handlers);
  const transport = createAuthTransport({ client: createHttpClient({ baseUrl: 'http://localhost/api/v1' }), getAuth: readAuthSnapshot });
  const reads = Object.freeze({ get: (path, options = {}) => transport.get(path, { ...options, auth: 'bearer' }) });
  const controller = createCancelController({ api: createOrderCancelApi(transport), recovery: createOrderCancelRecoveryApi(reads), readContext: () => cancellationContextOf({ authGeneration: useAuthStore.getState().generation, ...place }), newKey });
  return { mock, controller };
}
function realRun({ newKey = newIdempotencyKey, ...mockOptions } = {}) {
  const mock = createNewRunMock(mockOptions);
  server.use(...mock.handlers);
  const transport = createAuthTransport({ client: createHttpClient({ baseUrl: 'http://localhost/api/v1' }), getAuth: readAuthSnapshot });
  const reads = Object.freeze({ get: (path, options = {}) => transport.get(path, { ...options, auth: 'bearer' }) });
  const controller = createNewRunController({ api: createRunCreationApi(transport), recovery: createRunCreationRecoveryApi(reads), readContext: () => newRunContextOf({ authGeneration: useAuthStore.getState().generation, ...place }), newKey });
  return { mock, controller };
}

describe('idempotency audit (the ten points of the brief), both transactions', () => {
  it('1-3. one intent, one key; two separate intents, two keys; duplicate clicks produce ONE request (cancellation and new run)', async () => {
    const c = realCancel({ directive: (call) => (call.index === 0 ? { delayMs: 80 } : undefined) });
    c.controller.open(orderOnScreen());
    await Promise.all([c.controller.confirm(), c.controller.confirm(), c.controller.confirm()]);
    expect(c.mock.calls).toHaveLength(1);
    const r = realRun({ directive: (call) => (call.index === 0 ? { delayMs: 80 } : undefined) });
    r.controller.open(account, runOnScreen);
    await Promise.all([r.controller.confirm(), r.controller.confirm(), r.controller.confirm()]);
    expect(r.mock.calls).toHaveLength(1);
  });

  it('1-2 (keys across the two operations). The keys the two controllers make are distinct, and each request carries exactly its own key', async () => {
    const c = realCancel();
    c.controller.open(orderOnScreen());
    await c.controller.confirm();
    const r = realRun();
    r.controller.open(account, runOnScreen);
    await r.controller.confirm();
    const keys = [c.mock.calls[0].key, r.mock.calls[0].key];
    expect(new Set(keys).size).toBe(2);
    expect(c.mock.calls[0].headers['idempotency-key']).toBe(keys[0]);
    expect(r.mock.calls[0].headers['idempotency-key']).toBe(keys[1]);
  });

  it('4. no automatic POST retry: after every uncertain or refused answer, waiting makes no second request (cancellation and new run)', async () => {
    for (const plan of [{ cancelThenNetworkError: true }, { networkError: true }, { unreadable: true }, { refuse: { status: 503, code: 'DATABASE_BUSY' } }]) {
      resetAuthStoreForTests();
      signIn();
      const c = realCancel({ directive: () => plan });
      c.controller.open(orderOnScreen());
      await c.controller.confirm();
      await sleep(40);
      expect(c.mock.calls, `cancel ${JSON.stringify(plan)}`).toHaveLength(1);
    }
    for (const plan of [{ createThenNetworkError: true }, { networkError: true }, { unreadable: true }, { refuse: { status: 503, code: 'DATABASE_BUSY' } }]) {
      resetAuthStoreForTests();
      signIn();
      const r = realRun({ directive: () => plan });
      r.controller.open(account, runOnScreen);
      await r.controller.confirm();
      await sleep(40);
      expect(r.mock.calls, `run ${JSON.stringify(plan)}`).toHaveLength(1);
    }
  });

  it('5. no key replacement after uncertainty: the key made for the intent is the only key made, whatever happens next (cancellation and new run)', async () => {
    const newKey = vi.fn(newIdempotencyKey);
    const c = realCancel({ newKey, directive: () => ({ cancelThenNetworkError: true }) });
    c.controller.open(orderOnScreen());
    await c.controller.confirm();
    await c.controller.retry();
    await c.controller.confirm();
    c.controller.open(orderOnScreen());
    c.controller.dismiss();
    await c.controller.recover();
    expect(newKey).toHaveBeenCalledTimes(1);
    const newKey2 = vi.fn(newIdempotencyKey);
    const r = realRun({ newKey: newKey2, directive: () => ({ createThenNetworkError: true }) });
    r.controller.open(account, runOnScreen);
    await r.controller.confirm();
    await r.controller.retry();
    await r.controller.confirm();
    r.controller.open(account, runOnScreen);
    r.controller.dismiss();
    await r.controller.recover();
    expect(newKey2).toHaveBeenCalledTimes(1);
  });

  it('6. a changed payload can not reuse a key: a key that collides with the attempt before is refused by the model, and no second request is sent', async () => {
    const c = realCancel({ newKey: () => K1 });
    c.mock.held.set(1042, makeOrder({ version: 4 }));
    c.controller.open(orderOnScreen());
    await c.controller.confirm();
    expect(c.controller.getState()).toMatchObject({ status: C.CANCELED });
    // another intent after a refusal, with the SAME key made again (a collision of the generator): the model refuses it
    const refused = realCancel({ newKey: () => K1, directive: (call) => (call.index === 0 ? { refuse: { status: 409, code: 'ORDER_NOT_CANCELABLE', stored: false } } : undefined) });
    refused.controller.open(orderOnScreen());
    await refused.controller.confirm();
    refused.controller.open(orderOnScreen());
    expect(await refused.controller.confirm()).toMatchObject({ started: false, reason: 'NEW_INTENT_NEEDS_NEW_KEY' });
    expect(refused.mock.calls).toHaveLength(1);
    const r = realRun({ newKey: () => K1, blockers: { OPEN_ORDERS: 1 } });
    r.controller.open(account, runOnScreen);
    await r.controller.confirm();
    r.controller.open(account, runOnScreen);
    expect(await r.controller.confirm()).toMatchObject({ started: false, reason: 'NEW_INTENT_NEEDS_NEW_KEY' });
    expect(r.mock.calls).toHaveLength(1);
  });

  it('7. the scope of a key is the OPERATION on the server [OpenAPI text]; the frontend never lets one operation touch another\'s key', async () => {
    // the cancel service refuses to send a run request, and the run service refuses to send a cancel request, whatever key is given
    const transport = { post: vi.fn() };
    const cancel = createOrderCancelApi(transport);
    const run = createRunCreationApi(transport);
    const cancelRequest = buildCancelRequest({ orderId: 1042, accountId: 1, paperRunId: 2, expectedVersion: 4, observedFilledQuantity: 200 }).request;
    const runRequest = buildNewRunRequest({ accountId: 1, currentPaperRunId: 2 }).request;
    await expect(cancel.cancelOrder({ request: runRequest, idempotencyKey: K1 })).rejects.toMatchObject({ code: ERROR_CODES.INVALID_REQUEST });
    await expect(run.createRun({ request: cancelRequest, idempotencyKey: K1 })).rejects.toMatchObject({ code: ERROR_CODES.INVALID_REQUEST });
    expect(transport.post).not.toHaveBeenCalled();
    // and the receipt reads ask for their own operation only
    const get = vi.fn().mockRejectedValue(err(404, 'REQUEST_NOT_FOUND'));
    await createOrderCancelRecoveryApi({ get }).getReceipt({ key: K1, request: cancelRequest }).catch(() => {});
    await createRunCreationRecoveryApi({ get }).getReceipt({ key: K1, request: runRequest }).catch(() => {});
    expect(get.mock.calls.map((call) => call[1].query.operation)).toEqual(['CANCEL_ORDER', 'RESET_RUN']);
  });

  it('8. a stored rejection is replayed for the same key and request, and only a NEW intent with a NEW key can succeed (cancellation and new run)', async () => {
    const r = realRun({ blockers: { OPEN_ORDERS: 1 } });
    r.controller.open(account, runOnScreen);
    await r.controller.confirm();
    expect(r.controller.getState()).toMatchObject({ outcome: { category: 'BLOCKED' } });
    const firstKey = r.mock.calls[0].key;
    expect(await r.controller.retry()).toMatchObject({ started: false });
    r.mock.setBlockers({});
    r.controller.open(account, runOnScreen);
    await r.controller.confirm();
    expect(r.mock.calls[1].key).not.toBe(firstKey);
    expect(r.controller.getState().status).toBe(R.CREATED);
    const c = realCancel({ orders: [makeOrder({ status: 'FILLED', filledQuantity: 500, version: 9 })] });
    c.controller.open(orderOnScreen());
    await c.controller.confirm();
    expect(c.controller.getState()).toMatchObject({ outcome: { category: 'ALREADY_FINAL' } });
    expect(await c.controller.retry()).toMatchObject({ started: false });
  });

  it('9. context isolation: an attempt of account 1 is never visible in account 5, and the key of account 1 is not reachable from there', async () => {
    const r = realRun({ directive: () => ({ createThenNetworkError: true }) });
    r.controller.open(account, runOnScreen);
    await r.controller.confirm();
    place.accountId = 5;
    expect(r.controller.getState()).toMatchObject({ status: R.IDLE, attempt: null });
    expect(await r.controller.recover()).toMatchObject({ started: false });
    place.accountId = 1;
    expect(r.controller.getState().status).toBe(R.OUTCOME_UNCERTAIN);
  });

  it('10. the consequence of a LOST key is stated, not hidden: after a session change the handle is gone and counted; a new intent gets a NEW key and the SERVER\'S STATE decides. For these two operations the state is the backstop (an order is cancelled once; a run is replaced once). That is NOT a claim for an order submission (SUB-04/SUB-12 stay OPEN)', async () => {
    const c = realCancel({ directive: (call) => (call.index === 0 ? { cancelThenNetworkError: true } : undefined) });
    c.controller.open(orderOnScreen());
    await c.controller.confirm();
    signIn('token-two'); // a new session: the key is lost
    expect(c.controller.getState().status).toBe(C.IDLE);
    expect(c.controller.lostOnSessionChange()).toBe(1);
    c.controller.open(orderOnScreen()); // the screen still shows the order as open
    await c.controller.confirm();
    expect(c.mock.calls).toHaveLength(2);
    expect(c.mock.calls[1].key).not.toBe(c.mock.calls[0].key);
    expect(c.controller.getState()).toMatchObject({ outcome: { code: 'ORDER_NOT_CANCELABLE' } });
    expect(c.mock.held.get(1042).version).toBe(5); // cancelled once
    resetAuthStoreForTests();
    signIn();
    const r = realRun({ directive: (call) => (call.index === 0 ? { createThenNetworkError: true } : undefined) });
    r.controller.open(account, runOnScreen);
    await r.controller.confirm();
    signIn('token-two');
    expect(r.controller.lostOnSessionChange()).toBe(1);
    r.controller.open(account, runOnScreen);
    await r.controller.confirm();
    expect(r.controller.getState()).toMatchObject({ outcome: { code: 'PAPER_RUN_CLOSED' } });
    expect(r.mock.held.get(1).runs.map((run) => run.paperRunId)).toEqual([1, 2, 3]); // replaced once
  });
});

// ------------------------------------------------------------------------------------------------------------ exhaustive state machines
describe('the state machines: every state against every event (the legal transitions are exactly these, and no others)', () => {
  const cancelContext = cancellationContextOf({ authGeneration: 1, accountId: 1, runId: 2, orderId: 1042 });
  const cReq = buildCancelRequest({ orderId: 1042, accountId: 1, paperRunId: 2, expectedVersion: 4, observedFilledQuantity: 200 }).request;
  const cDraft = { order: orderOnScreen(), request: cReq, assessment: { verdict: 'ELIGIBLE', remaining: 300 } };
  const cAttempt = (key) => createCancelAttempt({ key, request: cReq, context: cancelContext });
  const cConfirming = transitionCancellation(INITIAL_CANCELLATION, { type: 'OPEN', draft: cDraft }).state;
  const cCancelling = transitionCancellation(cConfirming, { type: 'CONFIRM', attempt: cAttempt(K1) }).state;
  const cFail = (error) => transitionCancellation(cCancelling, { type: 'FAILED', error }).state;
  const cStates = {
    IDLE: INITIAL_CANCELLATION,
    CONFIRMING: cConfirming,
    CANCELLING: cCancelling,
    CANCELED: transitionCancellation(cCancelling, { type: 'SUCCEEDED', order: orderOnScreen({ status: 'CANCELED', version: 6 }) }).state,
    'REJECTED(retryable)': cFail(err(503, 'DATABASE_BUSY')),
    'REJECTED(stored)': cFail(err(409, 'VERSION_CONFLICT')),
    AUTH_REQUIRED: cFail(err(401, 'TOKEN_EXPIRED')),
    OUTCOME_UNCERTAIN: cFail(new AppError('x', { code: ERROR_CODES.NETWORK_ERROR, outcomeUncertain: true })),
  };
  cStates.RECOVERING = transitionCancellation(cStates.OUTCOME_UNCERTAIN, { type: 'RECOVER' }).state;
  const cEvents = (state) => ({
    OPEN: { type: 'OPEN', draft: cDraft },
    CLOSE: { type: 'CLOSE' },
    CONFIRM: { type: 'CONFIRM', attempt: cAttempt(K2) },
    RETRY: { type: 'RETRY', attempt: state.attempt },
    SUCCEEDED: { type: 'SUCCEEDED', order: orderOnScreen({ status: 'CANCELED', version: 6 }) },
    FAILED: { type: 'FAILED', error: err(409, 'ORDER_NOT_CANCELABLE') },
    RECOVER: { type: 'RECOVER' },
    RECOVERED: { type: 'RECOVERED', result: { kind: 'OUTCOME_UNCERTAIN', reason: 'RECEIPT_NOT_FOUND' } },
    RECOVERY_FAILED: { type: 'RECOVERY_FAILED', error: err(404, 'REQUEST_NOT_FOUND') },
    DISMISS: { type: 'DISMISS' },
    UNKNOWN_EVENT: { type: 'EXPLODE' },
  });
  const cLegal = {
    IDLE: ['OPEN'],
    CONFIRMING: ['CLOSE', 'CONFIRM'],
    CANCELLING: ['SUCCEEDED', 'FAILED'],
    CANCELED: ['DISMISS'],
    'REJECTED(retryable)': ['OPEN', 'RETRY', 'DISMISS'],
    'REJECTED(stored)': ['OPEN', 'DISMISS'],
    AUTH_REQUIRED: ['OPEN', 'RETRY', 'DISMISS'],
    OUTCOME_UNCERTAIN: ['RECOVER'],
    RECOVERING: ['RECOVERED', 'RECOVERY_FAILED'],
  };

  it('cancellation: the accepted (state, event) pairs are exactly the legal table', () => {
    const accepted = {};
    for (const [name, state] of Object.entries(cStates)) {
      accepted[name] = Object.entries(cEvents(state)).filter(([, event]) => transitionCancellation(state, event).ok).map(([type]) => type).sort();
    }
    for (const name of Object.keys(cLegal)) cLegal[name].sort();
    expect(accepted).toEqual(cLegal);
  });

  it('cancellation: no state is a dead end (every state has at least one way out), and an in-flight state has no DISMISS and no RETRY', () => {
    for (const [name, list] of Object.entries(cLegal)) expect(list.length, name).toBeGreaterThan(0);
    for (const name of ['CANCELLING', 'OUTCOME_UNCERTAIN', 'RECOVERING']) {
      expect(cLegal[name]).not.toContain('DISMISS');
      expect(cLegal[name]).not.toContain('RETRY');
      expect(cLegal[name]).not.toContain('OPEN');
    }
  });

  const runContext = newRunContextOf({ authGeneration: 1, accountId: 1, runId: 2 });
  const nReq = buildNewRunRequest({ accountId: 1, currentPaperRunId: 2 }).request;
  const nDraft = { request: nReq, run: { paperRunId: 2, startedAt: null }, assessment: { verdict: 'ELIGIBLE' } };
  const nAttempt = (key) => createRunAttempt({ key, request: nReq, context: runContext });
  const created = { accountId: 1, previousPaperRunId: 2, paperRunId: 3, startedAt: null, rulesVersion: null, startingCash: null };
  const nConfirming = transitionRun(INITIAL_NEW_RUN, { type: 'OPEN', draft: nDraft }).state;
  const nCreating = transitionRun(nConfirming, { type: 'CONFIRM', attempt: nAttempt(K1) }).state;
  const nFail = (error) => transitionRun(nCreating, { type: 'FAILED', error }).state;
  const nStates = {
    IDLE: INITIAL_NEW_RUN,
    CONFIRMING: nConfirming,
    CREATING: nCreating,
    CREATED: transitionRun(nCreating, { type: 'SUCCEEDED', run: created }).state,
    'REJECTED(retryable)': nFail(err(503, 'DATABASE_BUSY')),
    'REJECTED(stored)': nFail(err(409, 'RUN_RESET_BLOCKED')),
    AUTH_REQUIRED: nFail(err(401, 'TOKEN_EXPIRED')),
    OUTCOME_UNCERTAIN: nFail(new AppError('x', { code: ERROR_CODES.NETWORK_ERROR, outcomeUncertain: true })),
  };
  nStates.RECOVERING = transitionRun(nStates.OUTCOME_UNCERTAIN, { type: 'RECOVER' }).state;
  const nEvents = (state) => ({
    OPEN: { type: 'OPEN', draft: nDraft },
    CLOSE: { type: 'CLOSE' },
    CONFIRM: { type: 'CONFIRM', attempt: nAttempt(K2) },
    RETRY: { type: 'RETRY', attempt: state.attempt },
    SUCCEEDED: { type: 'SUCCEEDED', run: created },
    FAILED: { type: 'FAILED', error: err(409, 'RUN_RESET_BLOCKED') },
    RECOVER: { type: 'RECOVER' },
    RECOVERED: { type: 'RECOVERED', result: { kind: 'OUTCOME_UNCERTAIN', reason: 'RECEIPT_NOT_FOUND' } },
    RECOVERY_FAILED: { type: 'RECOVERY_FAILED', error: err(404, 'REQUEST_NOT_FOUND') },
    DISMISS: { type: 'DISMISS' },
    UNKNOWN_EVENT: { type: 'EXPLODE' },
  });
  const nLegal = {
    IDLE: ['OPEN'],
    CONFIRMING: ['CLOSE', 'CONFIRM'],
    CREATING: ['SUCCEEDED', 'FAILED'],
    CREATED: ['DISMISS'],
    'REJECTED(retryable)': ['OPEN', 'RETRY', 'DISMISS'],
    'REJECTED(stored)': ['OPEN', 'DISMISS'],
    AUTH_REQUIRED: ['OPEN', 'RETRY', 'DISMISS'],
    OUTCOME_UNCERTAIN: ['RECOVER'],
    RECOVERING: ['RECOVERED', 'RECOVERY_FAILED'],
  };

  it('new run: the accepted (state, event) pairs are exactly the legal table', () => {
    const accepted = {};
    for (const [name, state] of Object.entries(nStates)) {
      accepted[name] = Object.entries(nEvents(state)).filter(([, event]) => transitionRun(state, event).ok).map(([type]) => type).sort();
    }
    for (const name of Object.keys(nLegal)) nLegal[name].sort();
    expect(accepted).toEqual(nLegal);
  });

  it('new run: no state is a dead end, and an in-flight or uncertain state has no DISMISS, no RETRY and no OPEN', () => {
    for (const [name, list] of Object.entries(nLegal)) expect(list.length, name).toBeGreaterThan(0);
    for (const name of ['CREATING', 'OUTCOME_UNCERTAIN', 'RECOVERING']) {
      expect(nLegal[name]).not.toContain('DISMISS');
      expect(nLegal[name]).not.toContain('RETRY');
      expect(nLegal[name]).not.toContain('OPEN');
    }
  });

  it('both models agree on the shape: the same legal events for the same kind of state (only the names of the in-flight and done states differ)', () => {
    const rename = (name) => name.replace('CANCELLING', 'INFLIGHT').replace('CREATING', 'INFLIGHT').replace('CANCELED', 'DONE').replace('CREATED', 'DONE');
    const norm = (table) => Object.fromEntries(Object.entries(table).map(([name, list]) => [rename(name), list.map((event) => event)]));
    expect(norm(cLegal)).toEqual(norm(nLegal));
  });

  it('a timeout (an uncertain failure) never leads to REJECTED or to a done state, and a failed check never leads to either: only a verified receipt does', () => {
    const uncertainC = cStates.OUTCOME_UNCERTAIN;
    expect(uncertainC.status).toBe(C.OUTCOME_UNCERTAIN);
    for (const error of [err(404, 'REQUEST_NOT_FOUND'), err(401, 'TOKEN_EXPIRED'), err(null, ERROR_CODES.NETWORK_ERROR), err(null, ERROR_CODES.REQUEST_TIMEOUT), err(503, 'SERVICE_UNAVAILABLE'), new Error('x')]) {
      expect(transitionCancellation(cStates.RECOVERING, { type: 'RECOVERY_FAILED', error }).state.status).toBe(C.OUTCOME_UNCERTAIN);
      expect(transitionRun(nStates.RECOVERING, { type: 'RECOVERY_FAILED', error }).state.status).toBe(R.OUTCOME_UNCERTAIN);
    }
  });
});

// ------------------------------------------------------------------------------------------------------------ CAN-08: the order-version invariants over a whole matrix
describe('CAN-08: reconcileOrder invariants over every combination of status, version and fills', () => {
  const STATUSES = ['QUEUED', 'PENDING_ACK', 'WORKING', 'PARTIALLY_FILLED', 'FILLED', 'CANCELED', 'REJECTED', 'EXPIRED', 'UNKNOWN', 'NEW_THING'];
  const TERMINAL = ['FILLED', 'CANCELED', 'REJECTED', 'EXPIRED'];
  const VERSIONS = [null, 0, 1, 5, 6, 7];
  const FILLS = [0, 200, 500];
  const make = (status, version, filledQuantity, over = {}) => ({ orderId: 1042, accountId: 1, paperRunId: 2, symbol: 'BNSA', side: 'BUY', quantity: 500, filledQuantity, limitPrice: '5500.00', status, version, ...over });
  const combos = [];
  for (const ks of STATUSES) for (const kv of VERSIONS) for (const kf of FILLS) for (const is of STATUSES) for (const iv of VERSIONS) for (const inf of FILLS) combos.push([make(ks, kv, kf), make(is, iv, inf)]);

  // The matrix is large, so every combination is checked with plain conditions and the violations are COLLECTED; one expectation at the end says there are none (a per-combination `expect` would spend most of the run on assertion bookkeeping, and this suite shares the
  // machine with the timing-sensitive tests of the whole project: F-17/F-25/F-26).
  it(`holds for all ${combos.length} combinations`, () => {
    const violations = [];
    let accepted = 0;
    for (const [known, incoming] of combos) {
      const verdict = reconcileOrder(known, incoming);
      const label = `${known.status} v${known.version} f${known.filledQuantity} <- ${incoming.status} v${incoming.version} f${incoming.filledQuantity}`;
      const bothValid = Number.isSafeInteger(known.version) && Number.isSafeInteger(incoming.version);
      const changes = incoming.status !== known.status || incoming.filledQuantity !== known.filledQuantity;
      // the order the screen should hold is one of the two readings it was given: nothing is ever made up
      if (verdict.order !== known && verdict.order !== incoming) violations.push(`made up: ${label}`);
      if (verdict.accept !== (verdict.order === incoming)) violations.push(`accept flag: ${label}`);
      // an OLDER valid version is never accepted, whatever it says
      if (bothValid && incoming.version < known.version && verdict.accept) violations.push(`older accepted: ${label}`);
      // a version that is missing is never treated as 0 (it is "not comparable", never "older")
      if (!bothValid && verdict.comparable !== false) violations.push(`null compared: ${label}`);
      // a FINISHED order is never changed into another state by any reading
      if (TERMINAL.includes(known.status) && changes && verdict.accept) violations.push(`terminal changed: ${label}`);
      // the same version with another state is a contradiction, not a newer reading
      if (bothValid && incoming.version === known.version && changes && verdict.accept) violations.push(`same version, other state: ${label}`);
      if (verdict.accept) accepted += 1;
    }
    expect(violations.slice(0, 5)).toEqual([]);
    expect(accepted).toBeGreaterThan(0);
    expect(accepted).toBeLessThan(combos.length);
  });

  it('a reading of another order, account or run is never accepted, whatever its version', () => {
    for (const over of [{ orderId: 1043 }, { accountId: 2 }, { paperRunId: 3 }]) {
      for (const v of VERSIONS) expect(reconcileOrder(make('WORKING', 5, 200), make('CANCELED', v, 200, over)).accept).toBe(false);
    }
  });
});

// ------------------------------------------------------------------------------------------------------------ neither controller touches the workspace
describe('the workspace is never changed by a transaction controller (account/run/session safety)', () => {
  const seedWorkspace = () => {
    const store = useWorkspaceStore.getState();
    store.setAccounts([{ accountId: 1, label: 'A', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', activeRun: { paperRunId: 2, status: 'ACTIVE', startedAt: '2026-12-01T01:30:00Z' } }]);
    store.selectAccount(1);
    store.setRuns(1, [{ paperRunId: 1, status: 'ARCHIVED' }, { paperRunId: 2, status: 'ACTIVE', startedAt: '2026-12-01T01:30:00Z' }]);
    store.selectRun(2);
  };
  const snapshot = () => {
    const s = useWorkspaceStore.getState();
    return JSON.stringify({ accountId: s.accountId, runId: s.runId, runs: s.runs, generation: s.generation, accounts: s.accounts });
  };

  it('a confirmed cancellation changes no run, no account, no workspace generation and no request context', async () => {
    seedWorkspace();
    const before = snapshot();
    const context = readRequestContext();
    const c = realCancel();
    c.controller.open(orderOnScreen());
    await c.controller.confirm();
    expect(c.controller.getState().status).toBe(C.CANCELED);
    expect(snapshot()).toBe(before);
    expect(readRequestContext()).toBe(context);
  });

  it('a confirmed new run changes NOTHING in the workspace by itself: the old run stays selected until a plan is applied by a caller', async () => {
    seedWorkspace();
    const before = snapshot();
    const context = readRequestContext();
    const r = realRun();
    r.controller.open(account, runOnScreen);
    await r.controller.confirm();
    expect(r.controller.getState().status).toBe(R.CREATED);
    expect(useWorkspaceStore.getState().runId).toBe(2); // not optimistically switched
    expect(snapshot()).toBe(before);
    expect(readRequestContext()).toBe(context);
  });

  it('an old-session success never changes the workspace of the new session: the attempt is dropped, nothing is planned and nothing is applied', async () => {
    seedWorkspace();
    const r = realRun({ directive: (call) => (call.index === 0 ? { delayMs: 80 } : undefined) });
    r.controller.open(account, runOnScreen);
    const pending = r.controller.confirm();
    signIn('token-two'); // another session: the generation goes up and the workspace is cleared
    seedWorkspace(); // the next session's own workspace
    const before = snapshot();
    await pending;
    expect(r.controller.getState().status).toBe(R.IDLE);
    expect(await r.controller.syncPlan()).toEqual({ apply: false, reason: 'NOT_CREATED' });
    expect(snapshot()).toBe(before);
  });

  it('applying a verified plan DOES change the request context (that is how the reads of the old run are dropped): the context string changes, and only then', async () => {
    seedWorkspace();
    const r = realRun();
    r.controller.open(account, runOnScreen);
    await r.controller.confirm();
    const plan = await r.controller.syncPlan();
    expect(plan).toMatchObject({ apply: true, selectRunId: 3 });
    const before = readRequestContext();
    expect(applyRunSyncPlan(plan, useWorkspaceStore.getState())).toEqual({ applied: true, reason: 'APPLIED' });
    expect(readRequestContext()).not.toBe(before);
    expect(useWorkspaceStore.getState().runId).toBe(3);
  });

  it('a user who chose to look at an archived run is not moved by a confirmed new run', async () => {
    seedWorkspace();
    useWorkspaceStore.getState().selectRun(1); // the user looks at the archived run on purpose
    const r = realRun({ accounts: [{ accountId: 1, status: 'ACTIVE', runs: [makeRun({ paperRunId: 1, status: 'ARCHIVED', endedAt: '2026-11-30T01:00:00Z' }), makeRun({ paperRunId: 2 })] }] });
    place.runId = 2;
    r.controller.open(account, runOnScreen);
    await r.controller.confirm();
    place.runId = 1; // the screen moved to the archived run while the attempt is done
    const plan = await r.controller.syncPlan();
    expect(plan.apply).toBe(false);
    expect(useWorkspaceStore.getState().runId).toBe(1);
  });
});
