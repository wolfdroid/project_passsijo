import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.EXPO_PUBLIC_API_BASE_URL = 'http://api.test';
const { onlineManager, QueryObserver } = await import('@tanstack/react-query');
const { useAuthStore } = await import('../src/store/useAuthStore.js');
const { ApiError, request } = await import('../src/services/apiClient.js');
const { queryClient, refreshAfter, retryWait, shouldRetryRead } = await import('../src/query/queryClient.js');
const { readKey, readOptions, readResult } = await import('../src/query/read.js');
const { isConnected } = await import('../src/query/connection.js');
const { REVIEW_MAX_AGE_MS, whyNotSend } = await import('../src/query/sendGuard.js');
const { classifySendError } = await import('../src/services/orderSubmission.js');

const signedIn = (userId) => useAuthStore.setState({ status: 'signedIn', accessToken: 'tok', user: { userId } });
const held = { data: null, updatedAt: null };
const read = (fetcher, extra = {}) =>
  readOptions({
    userId: 1,
    key: 'cash:501',
    fetcher,
    enabled: true,
    isLocal: false,
    isOneTime: false,
    isVisible: () => true,
    isQuiet: () => false,
    ...extra,
  });
const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));
const realFetch = globalThis.fetch;
queryClient.mount(); // di app dilakukan QueryClientProvider
let stops = [];
const watch = (options) => {
  const observer = new QueryObserver(queryClient, options);
  stops.push(observer.subscribe(() => {}));
  return observer;
};

beforeEach(() => {
  onlineManager.setOnline(true);
  signedIn(1);
  queryClient.clear();
});
afterEach(() => {
  stops.forEach((stop) => stop());
  stops = [];
  onlineManager.setOnline(true);
  queryClient.clear();
  globalThis.fetch = realFetch;
});

test('only passing trouble of a read is retried, at most twice', () => {
  const network = new ApiError({ code: 'NETWORK_ERROR' });
  assert.deepEqual([0, 1, 2].map((n) => shouldRetryRead(n, network)), [true, true, false]);
  assert.equal(shouldRetryRead(0, new ApiError({ status: 503, code: 'DATABASE_BUSY', retryAfter: 2 })), true);
  assert.equal(shouldRetryRead(0, new ApiError({ status: 503, code: 'DATABASE_BUSY', retryAfter: 30 })), false);
  assert.equal(shouldRetryRead(0, new ApiError({ status: 503, code: 'SERVICE_PAUSED' })), false);
  assert.equal(shouldRetryRead(0, new ApiError({ status: 502, code: 'UNKNOWN_ERROR' })), true);
  for (const status of [400, 401, 403, 404, 409, 429, 500]) {
    assert.equal(shouldRetryRead(0, new ApiError({ status, code: 'X' })), false, String(status));
  }
  assert.equal(shouldRetryRead(0, new ApiError({ code: 'TIMEOUT' })), false);
  assert.equal(retryWait(0, network), 1000);
  assert.equal(retryWait(1, network), 2000);
  assert.equal(retryWait(0, { retryAfter: 4 }), 4000);
});

test('writes are never retried or queued', () => {
  const { mutations } = queryClient.getDefaultOptions();
  assert.equal(mutations.retry, false);
  assert.equal(mutations.networkMode, 'always');
});

test('two screens with the same key share one request; data under 30 seconds is not asked again', async () => {
  let calls = 0;
  const options = read(async () => ({ calls: ++calls }));
  const first = watch(options);
  watch(options);
  await tick();
  assert.equal(calls, 1);
  assert.deepEqual(first.getCurrentResult().data, { calls: 1 });
  watch(options);
  await tick();
  assert.equal(calls, 1);
  queryClient.setQueryData(options.queryKey, { calls: 1 }, { updatedAt: Date.now() - 31_000 });
  watch(options);
  await tick();
  assert.equal(calls, 2);
});

test('offline: a read waits, says so, keeps the last data, and runs once when the phone is back', async () => {
  onlineManager.setOnline(false);
  let calls = 0;
  const observer = watch(read(async () => ({ calls: ++calls })));
  await tick();
  assert.equal(calls, 0);
  const old = { data: { calls: 'old' }, updatedAt: 5 };
  const waiting = readResult(observer.getCurrentResult(), old, true);
  assert.equal(waiting.error.code, 'OFFLINE');
  assert.equal(waiting.isLoading, false);
  assert.deepEqual([waiting.data, waiting.updatedAt], [old.data, 5]);
  assert.equal(waiting.isSwitching, false);
  onlineManager.setOnline(true);
  await tick();
  assert.equal(calls, 1);
  assert.equal(readResult(observer.getCurrentResult(), held, true).error, null);
});

test('another page or filter: the old list stays, marked as switching, until the new one is there', async () => {
  const observer = watch(read(async () => 'page 2'));
  const old = { data: 'page 1', updatedAt: 5 };
  const waiting = readResult(observer.getCurrentResult(), old, true);
  assert.deepEqual([waiting.data, waiting.isSwitching], ['page 1', true]);
  assert.equal(readResult(observer.getCurrentResult(), { data: null, updatedAt: null }, true).isSwitching, false); // first load
  await tick();
  assert.equal(readResult(observer.getCurrentResult(), old, true).isSwitching, false);
});

test('offline: what is stored on the phone can still be read', async () => {
  onlineManager.setOnline(false);
  const observer = watch(read(async () => 'on the phone', { isLocal: true }));
  await tick();
  assert.equal(observer.getCurrentResult().data, 'on the phone');
});

test('offline: a write is refused before any request, and the order may be sent again', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response('{}', { status: 200 });
  };
  onlineManager.setOnline(false);
  for (const method of ['POST', 'PUT', 'DELETE']) {
    await assert.rejects(request('/orders', { method, body: {} }), { code: 'OFFLINE_NOT_SENT' });
  }
  assert.equal(calls, 0);
  assert.equal(classifySendError(new ApiError({ code: 'OFFLINE_NOT_SENT' })), 'retryable');
});

test('after an order: what is on screen is asked again, what is only stored goes away, the rest stays', async () => {
  let calls = 0;
  watch(read(async () => ++calls));
  await tick();
  queryClient.setQueryData(readKey(1, 'positions:501'), ['old']);
  queryClient.setQueryData(readKey(1, 'research:9'), 'stays');
  queryClient.setQueryData(readKey(2, 'positions:777'), 'someone else');
  refreshAfter('order');
  await tick();
  assert.equal(calls, 2);
  assert.equal(queryClient.getQueryData(readKey(1, 'positions:501')), undefined);
  assert.equal(queryClient.getQueryData(readKey(1, 'research:9')), 'stays');
  assert.equal(queryClient.getQueryData(readKey(2, 'positions:777')), 'someone else');
});

test('signing out or another user empties the cache; a refreshed token does not', () => {
  const key = readKey(1, 'cash:501');
  queryClient.setQueryData(key, 'mine');
  useAuthStore.setState({ accessToken: 'tok-2' });
  assert.equal(queryClient.getQueryData(key), 'mine');
  signedIn(2);
  assert.equal(queryClient.getQueryData(key), undefined);
  queryClient.setQueryData(readKey(2, 'cash:502'), 'mine');
  useAuthStore.setState({ status: 'signedOut', accessToken: null, user: null });
  assert.equal(queryClient.getQueryData(readKey(2, 'cash:502')), undefined);
});

test('connected on a local network without internet counts, unless the server is on the internet', () => {
  const noInternet = { isConnected: true, isInternetReachable: false };
  assert.equal(isConnected(noInternet, false), true);
  assert.equal(isConnected(noInternet, true), false);
  assert.equal(isConnected({ isConnected: true, isInternetReachable: null }, true), true);
  assert.equal(isConnected({ isConnected: false }, false), false);
  assert.equal(isConnected({ isConnected: null }, true), null);
});

test('a confirmation is refused in the background, offline, for another owner, or when the review is old', () => {
  const good = { appState: 'active', isOnline: true, isSameOwner: true, reviewedAt: 1000, time: 1000 + REVIEW_MAX_AGE_MS };
  assert.equal(whyNotSend(good), null);
  assert.equal(whyNotSend({ ...good, appState: 'background' }), 'APP_INACTIVE');
  assert.equal(whyNotSend({ ...good, appState: 'inactive' }), 'APP_INACTIVE');
  assert.equal(whyNotSend({ ...good, isOnline: false }), 'OFFLINE_NOT_SENT');
  assert.equal(whyNotSend({ ...good, isSameOwner: false }), 'REVIEW_CHANGED');
  assert.equal(whyNotSend({ ...good, time: good.time + 1 }), 'REVIEW_STALE');
  assert.equal(whyNotSend({ ...good, reviewedAt: null }), null);
});
