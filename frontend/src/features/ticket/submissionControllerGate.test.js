// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createUnresolvedOrderStore } from '../../services/unresolvedOrderStore.js';
import { buildPlaceOrderRequest } from '../../utils/placeOrderContract.js';
import { createSubmissionController } from './submissionController.js';

/** Batch 17b-PM at the controller: the switch, the note that could not be kept, and the note that expired. No network: the services are doubles. */
const KEY = '3f0f6d0e-6a55-4b8e-9a55-0c2f6f3f7a11';
const request = () => buildPlaceOrderRequest({ accountId: 1, paperRunId: 2, instrumentId: 1, side: 'BUY', price: '5500.00', shares: '500' }).request;
const memory = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k), map };
};
function world({ enabled = () => true, storage = memory(), now } = {}) {
  const api = { placeOrder: vi.fn(async ({ request: sent }) => ({ order: { orderId: 9, accountId: sent.accountId, paperRunId: sent.paperRunId }, replayed: false })) };
  const recovery = { getReceipt: vi.fn(async () => ({ outcome: 'REJECTED' })), getOrder: vi.fn() };
  const context = { key: 'a', authGeneration: 1, accountId: 1, runId: 2, userId: 7 };
  const unresolved = createUnresolvedOrderStore(() => storage, now ? { now } : undefined);
  const controller = createSubmissionController({ api, recovery, readContext: () => context, newKey: () => KEY, unresolved, isEnabled: enabled });
  return { api, recovery, controller, storage, context, unresolved };
}

describe('the switch', () => {
  it('while submission is off, submit and retry send nothing, make no key, and write no note', async () => {
    const { api, controller, storage } = world({ enabled: () => false });
    expect(await controller.submit(request(), { label: 'BNSA' })).toEqual({ started: false, reason: 'SUBMISSION_DISABLED' });
    expect(await controller.retry()).toEqual({ started: false, reason: 'SUBMISSION_DISABLED' });
    expect(api.placeOrder).not.toHaveBeenCalled();
    expect(storage.map.size).toBe(0);
    expect(controller.getState().status).toBe('IDLE');
  });

  it('a check of an order that was sent before (a READ) stays possible while it is off', async () => {
    let on = true;
    const { api, controller, recovery } = world({ enabled: () => on });
    api.placeOrder.mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'AppError', code: 'NETWORK_ERROR', outcomeUncertain: true }));
    await controller.submit(request(), { label: 'BNSA' });
    expect(controller.getState().status).toBe('OUTCOME_UNCERTAIN');
    on = false;
    expect((await controller.recover()).started).toBe(true);
    expect(recovery.getReceipt).toHaveBeenCalledTimes(1);
    expect(api.placeOrder).toHaveBeenCalledTimes(1); // nothing was sent again
    expect((await controller.retry()).reason).toBe('SUBMISSION_DISABLED');
  });

  it('on, it sends once and a second submit while the first is open does nothing', async () => {
    const { api, controller } = world();
    const first = controller.submit(request(), { label: 'BNSA' });
    const second = await controller.submit(request(), { label: 'BNSA' });
    await first;
    expect(second.started).toBe(false);
    expect(api.placeOrder).toHaveBeenCalledTimes(1);
  });
});

describe('a note that could not be kept', () => {
  it('the order is still sent once, and the attempt says that a reload will not find it', async () => {
    const storage = memory();
    storage.setItem = () => { throw new Error('quota'); };
    const { api, controller } = world({ storage });
    api.placeOrder.mockImplementationOnce(() => new Promise(() => {})); // stays in flight
    controller.submit(request(), { label: 'BNSA' });
    const state = controller.getState();
    expect(state.status).toBe('SUBMITTING');
    expect(state.attempt.reloadProtected).toBe(false);
    expect(api.placeOrder).toHaveBeenCalledTimes(1);
  });

  it('a note that WAS kept leaves the attempt without that warning', async () => {
    const { api, controller } = world();
    api.placeOrder.mockImplementationOnce(() => new Promise(() => {}));
    controller.submit(request(), { label: 'BNSA' });
    expect(controller.getState().attempt.reloadProtected).toBeUndefined();
  });
});

describe('a note that expired', () => {
  it('is not restored: the state is idle, nothing is sent or checked, the note is reported once and can be dismissed', async () => {
    const storage = memory();
    let t = 1_000_000;
    const first = world({ storage, now: () => t });
    first.api.placeOrder.mockImplementationOnce(() => new Promise(() => {}));
    first.controller.submit(request(), { label: 'BNSA' });
    t += 7 * 60 * 60 * 1000; // seven hours later, on a reloaded page
    const reloaded = world({ storage, now: () => t });
    expect(reloaded.controller.getState().status).toBe('IDLE');
    const note = reloaded.controller.getNote();
    expect(note).toEqual({ label: 'BNSA' });
    expect(reloaded.controller.getNote()).toBe(note); // the same object: a screen can subscribe to it
    expect(reloaded.api.placeOrder).not.toHaveBeenCalled();
    expect(reloaded.recovery.getReceipt).not.toHaveBeenCalled();
    expect(storage.map.size).toBe(0);
    reloaded.controller.dismissNote();
    expect(reloaded.controller.getNote()).toBeNull();
  });

  it('a note that is still alive is restored as uncertain, with the same key, and is checked only when the customer asks', async () => {
    const storage = memory();
    let t = 1_000_000;
    const first = world({ storage, now: () => t });
    first.api.placeOrder.mockImplementationOnce(() => new Promise(() => {}));
    first.controller.submit(request(), { label: 'BNSA' });
    t += 60_000;
    const reloaded = world({ storage, now: () => t });
    const state = reloaded.controller.getState();
    expect(state.status).toBe('OUTCOME_UNCERTAIN');
    expect(state.attempt.key).toBe(KEY);
    expect(reloaded.api.placeOrder).not.toHaveBeenCalled();
    expect(reloaded.recovery.getReceipt).not.toHaveBeenCalled();
    expect(reloaded.controller.getNote()).toBeNull();
  });

  it('another account or run of the same user is a different place: the note is neither restored nor reported there', async () => {
    const storage = memory();
    const first = world({ storage });
    first.api.placeOrder.mockImplementationOnce(() => new Promise(() => {}));
    first.controller.submit(request(), { label: 'BNSA' });
    const other = world({ storage });
    other.context.key = 'b';
    other.context.runId = 3;
    expect(other.controller.getState().status).toBe('IDLE');
    expect(other.controller.getNote()).toBeNull();
  });
});
