// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createUnresolvedOrderStore, UNRESOLVED_MAX_AGE_MS, UNRESOLVED_ORDERS_KEY } from './unresolvedOrderStore.js';

const KEY = '3f0f6d0e-6a55-4b8e-9a55-0c2f6f3f7a11';
const OTHER = '8a1b6d0e-6a55-4b8e-9a55-0c2f6f3f7a22';
const request = (over = {}) => ({ accountId: 1, paperRunId: 2, instrumentId: 3, side: 'BUY', orderType: 'LIMIT', quantity: 500, limitPrice: '5500.00', timeInForce: 'DAY', ...over });
const record = (over = {}) => ({ key: KEY, request: request(), label: 'BNSA', userId: 7, ...over });
const memory = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k), map };
};
const place = { userId: 7, accountId: 1, runId: 2 };

describe('the note of an order without an answer', () => {
  it('is found for its own user, account and run only, and is gone once removed', () => {
    const storage = memory();
    const store = createUnresolvedOrderStore(() => storage);
    expect(store.save(record())).toBe(true);
    expect(store.find(place)).toEqual(record());
    expect(store.find({ ...place, accountId: 2 })).toBeNull();
    expect(store.find({ ...place, runId: 3 })).toBeNull();
    store.remove(KEY);
    expect(store.find(place)).toBeNull();
    expect(storage.map.size).toBe(0);
  });
  it('a look by another user removes the notes of everybody else', () => {
    const storage = memory();
    const store = createUnresolvedOrderStore(() => storage);
    store.save(record());
    expect(store.find({ ...place, userId: 8 })).toBeNull();
    expect(store.find(place)).toBeNull();
  });
  it('keeps one note per key and several keys', () => {
    const storage = memory();
    const store = createUnresolvedOrderStore(() => storage);
    store.save(record());
    store.save(record());
    store.save(record({ key: OTHER, request: request({ accountId: 3, paperRunId: 6 }) }));
    expect(JSON.parse(storage.getItem(UNRESOLVED_ORDERS_KEY))).toHaveLength(2);
  });
  it('writes only the five things it needs: the four and WHEN it was noted (nothing else of what it is given)', () => {
    const storage = memory();
    createUnresolvedOrderStore(() => storage).save({ ...record(), accessToken: 'secret-token', email: 'a@example.com' });
    expect(Object.keys(JSON.parse(storage.getItem(UNRESOLVED_ORDERS_KEY))[0]).sort()).toEqual(['key', 'label', 'request', 'savedAt', 'userId']);
  });
  it.each([['not JSON', '{'], ['not a list', '{"a":1}'], ['a bad key', JSON.stringify([record({ key: 'x' })])], ['a bad request', JSON.stringify([record({ request: request({ quantity: 0 }) })])], ['no user', JSON.stringify([record({ userId: null })])]])('what can not be read (%s) is ignored, never repaired', (_name, text) => {
    const storage = memory();
    storage.setItem(UNRESOLVED_ORDERS_KEY, text);
    expect(createUnresolvedOrderStore(() => storage).find(place)).toBeNull();
  });
  it('a browser that refuses storage breaks nothing: save answers false', () => {
    const store = createUnresolvedOrderStore(() => { throw new Error('denied'); });
    expect(store.save(record())).toBe(false);
    expect(store.find(place)).toBeNull();
    expect(() => store.remove(KEY)).not.toThrow();
  });
});

describe('the bounds of the note (Batch 17b-PM)', () => {
  const clock = (start = 1_000_000) => {
    let t = start;
    return { now: () => t, advance: (ms) => { t += ms; } };
  };

  it('a note is alive for six hours and EXPIRES after that: a look removes it, reports it, and never returns it', () => {
    const storage = memory();
    const c = clock();
    const store = createUnresolvedOrderStore(() => storage, { now: c.now });
    store.save(record());
    c.advance(UNRESOLVED_MAX_AGE_MS);
    expect(store.lookup(place).record).not.toBeNull(); // exactly at the bound it is still alive
    c.advance(1);
    const found = store.lookup(place);
    expect(found.record).toBeNull();
    expect(found.expired).toEqual({ key: KEY, label: 'BNSA' });
    expect(storage.map.size).toBe(0);
    expect(store.lookup(place)).toEqual({ record: null, expired: null }); // reported once, then gone
  });

  it('says nothing of an expired note of ANOTHER account, run or user (and removes it quietly)', () => {
    const storage = memory();
    const c = clock();
    const store = createUnresolvedOrderStore(() => storage, { now: c.now });
    store.save(record());
    c.advance(UNRESOLVED_MAX_AGE_MS + 1);
    expect(store.lookup({ ...place, accountId: 2 })).toEqual({ record: null, expired: null });
    expect(storage.map.size).toBe(0);
    store.save(record());
    c.advance(UNRESOLVED_MAX_AGE_MS + 1);
    expect(store.lookup({ ...place, runId: 9 })).toEqual({ record: null, expired: null });
    store.save(record());
    c.advance(UNRESOLVED_MAX_AGE_MS + 1);
    expect(store.lookup({ ...place, userId: 8 })).toEqual({ record: null, expired: null });
  });

  it('a note dated in the FUTURE (a clock that went back) counts as expired, so it can not live forever', () => {
    const storage = memory();
    const c = clock();
    const store = createUnresolvedOrderStore(() => storage, { now: c.now });
    store.save(record());
    c.advance(-5_000);
    expect(store.lookup(place).expired).not.toBeNull();
  });

  it('a note without a time (written by an older version) is unreadable and dropped, never trusted', () => {
    const storage = memory();
    storage.setItem(UNRESOLVED_ORDERS_KEY, JSON.stringify([record()]));
    expect(createUnresolvedOrderStore(() => storage).lookup(place)).toEqual({ record: null, expired: null });
  });

  it('clear() forgets every note, including those of other users, and breaks nothing when storage is missing', () => {
    const storage = memory();
    const store = createUnresolvedOrderStore(() => storage);
    store.save(record());
    store.save(record({ key: OTHER, userId: 8 }));
    store.clear();
    expect(storage.map.size).toBe(0);
    expect(() => createUnresolvedOrderStore(() => { throw new Error('denied'); }).clear()).not.toThrow();
  });

  it('save says false when the browser refuses (quota, private mode) and keeps nothing; a later save can work', () => {
    let refuse = true;
    const storage = memory();
    const guarded = { ...storage, setItem: (k, v) => { if (refuse) throw new Error('quota'); storage.setItem(k, v); } };
    const store = createUnresolvedOrderStore(() => guarded);
    expect(store.save(record())).toBe(false);
    expect(storage.map.size).toBe(0);
    refuse = false;
    expect(store.save(record())).toBe(true);
  });

  it('two TABS have two storages: a note of tab A is not seen by tab B (the order list of the server is the shared place)', () => {
    const a = createUnresolvedOrderStore(() => memory());
    const tabA = memory();
    const tabB = memory();
    createUnresolvedOrderStore(() => tabA).save(record());
    expect(createUnresolvedOrderStore(() => tabB).lookup(place)).toEqual({ record: null, expired: null });
    expect(createUnresolvedOrderStore(() => tabA).find(place)).toEqual(record());
    expect(a.find(place)).toBeNull();
  });

  it('the stored note still holds no token, no e-mail and no name', () => {
    const storage = memory();
    createUnresolvedOrderStore(() => storage).save({ ...record(), accessToken: 'secret-token', email: 'a@example.com', username: 'raka' });
    expect(storage.getItem(UNRESOLVED_ORDERS_KEY)).not.toMatch(/secret-token|a@example|raka/);
  });
});
