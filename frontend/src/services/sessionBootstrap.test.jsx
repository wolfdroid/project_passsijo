// @vitest-environment jsdom
import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore, resetAuthStoreForTests } from '../stores/useAuthStore.js';
import { CUSTOMER, sessionOf } from '../test/authFixtures.js';
import { createFakeLockManager, installLocks } from '../test/fakeLocks.js';
import { currentLocation, rememberedPage, renderApp } from '../test/routerHelpers.jsx';
import { bootstrapSession } from './authRefreshSetup.js';
import { createRefreshLock, REFRESH_LOCK_NAME } from './refreshLock.js';
import { createSessionBootstrap } from './sessionBootstrap.js';
import { readSignOutMarker, SIGN_OUT_MARKER_KEY, SIGN_OUT_MARKER_TTL_MS } from './signOutMarker.js';

const store = () => useAuthStore.getState();
const seed = (age = 0) => localStorage.setItem(SIGN_OUT_MARKER_KEY, JSON.stringify({
  v: 1, at: new Date(Date.now() - age).toISOString(),
}));

let manager;
let restoreLocks;
let network;
beforeEach(() => {
  vi.stubEnv('VITE_API_MODE', 'real');
  vi.stubEnv('VITE_API_BASE_URL', '/api/v1');
  resetAuthStoreForTests();
  localStorage.clear();
  manager = createFakeLockManager();
  restoreLocks = installLocks(manager);
  network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('simulated network failure'));
});

afterEach(() => {
  restoreLocks();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  localStorage.clear();
  store().clearSession();
  resetAuthStoreForTests();
});

function testBootstrap(runExclusive, readMarker = readSignOutMarker) {
  return createSessionBootstrap({
    getContext: store,
    runExclusive,
    readMarker,
    verifier: { run: vi.fn().mockResolvedValue(sessionOf(CUSTOMER)), clear: vi.fn() },
    acceptSession: (session, generation) => store().acceptBootstrappedSession(session, generation),
    completeBootstrap: (status, generation) => store().completeBootstrap(status, generation),
  }).bootstrapSession;
}

describe('bootstrap shared lock and marker gate', () => {
  it('shares one in-flight bootstrap, reads under the lock and issues at most one failed refresh', async () => {
    const original = Storage.prototype.getItem;
    const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (key) {
      expect(manager.holder(REFRESH_LOCK_NAME)).not.toBeNull();
      return original.call(this, key);
    });
    const first = bootstrapSession();
    expect(bootstrapSession()).toBe(first);
    expect(await first).toMatchObject({ kind: 'sessionUnavailable', code: 'NETWORK_ERROR', outcomeUncertain: true });
    expect(store()).toMatchObject({ status: 'temporarilyUnavailable', user: null, accessToken: null, sessionNotice: null });
    expect(await bootstrapSession()).toEqual({ kind: 'skipped', status: 'temporarilyUnavailable' });
    expect(read).toHaveBeenCalledExactlyOnceWith(SIGN_OUT_MARKER_KEY);
    expect(manager.events.map(({ name, type }) => [name, type])).toEqual(
      ['requested', 'granted', 'released'].map((type) => [REFRESH_LOCK_NAME, type]),
    );
    expect(network).toHaveBeenCalledExactlyOnceWith('/api/v1/auth/refresh', expect.objectContaining({ method: 'POST' }));
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });

  it.each([
    ['valid', () => seed()],
    ['stale', () => seed(SIGN_OUT_MARKER_TTL_MS)],
    ['malformed', () => localStorage.setItem(SIGN_OUT_MARKER_KEY, '{')],
  ])('blocks a %s marker, preserves it and never renders the protected route', async (markerStatus, prepare) => {
    renderApp('/app/portfolio');
    prepare();
    const raw = localStorage.getItem(SIGN_OUT_MARKER_KEY);
    const before = store().generation;
    expect(screen.getByText('Memeriksa sesi\u2026')).toBeInTheDocument();
    expect(screen.queryByText('Portofolio')).not.toBeInTheDocument();

    await act(async () => {
      expect(await bootstrapSession()).toEqual({ kind: 'markerBlocked', markerStatus });
    });

    expect(store()).toMatchObject({ status: 'anonymous', generation: before + 1, sessionNotice: null, accessToken: null });
    expect(screen.queryByText('Portofolio')).not.toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(currentLocation()).toBe('/login');
    expect(rememberedPage()).toBe('/app/portfolio');
    expect(localStorage.getItem(SIGN_OUT_MARKER_KEY)).toBe(raw);
    expect(network).not.toHaveBeenCalled();
  });

  it('fails closed for storage denial and presents temporary unavailability on the protected route', async () => {
    renderApp('/staff/log-audit');
    const original = Storage.prototype.getItem;
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (key) {
      if (key === SIGN_OUT_MARKER_KEY) throw new DOMException('private detail', 'SecurityError');
      return original.call(this, key);
    });
    await act(async () => {
      expect(await bootstrapSession()).toEqual({ kind: 'storageUnavailable', reason: 'SECURITY_ERROR' });
    });

    expect(store()).toMatchObject({ status: 'temporarilyUnavailable', sessionNotice: null });
    expect(screen.getByRole('heading', { name: 'Layanan belum dapat dihubungi' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Navigasi staf' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(currentLocation()).toBe('/staff/log-audit');
    expect(network).not.toHaveBeenCalled();
  });

  it.each([
    ['missing adapter', undefined, null],
    ['SecurityError', { request: () => { throw new DOMException('private detail', 'SecurityError'); } }, 'SECURITY_ERROR'],
  ])('reports lock failure with %s without reading storage or ending a session', async (_label, adapter, reason) => {
    restoreLocks();
    restoreLocks = installLocks(adapter);
    const reader = vi.spyOn(Storage.prototype, 'getItem');
    expect(await bootstrapSession()).toEqual({ kind: 'lockUnavailable', code: 'AUTH_LOCK_UNAVAILABLE', reason });
    expect(reader).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
    expect(store()).toMatchObject({ status: 'temporarilyUnavailable', sessionNotice: null });
  });

  it('preserves the wait timeout code and never reads the marker for the timed-out operation', async () => {
    const barrier = Promise.withResolvers();
    const held = manager.request(REFRESH_LOCK_NAME, () => barrier.promise);
    const reader = vi.fn(readSignOutMarker);
    const start = testBootstrap(createRefreshLock({ locks: manager, waitLimitMs: 25 }).runExclusive, reader);
    try {
      expect(await start()).toEqual({ kind: 'lockUnavailable', code: 'REQUEST_TIMEOUT', reason: null });
      expect(manager.waiting(REFRESH_LOCK_NAME)).toBe(0);
    } finally {
      barrier.resolve();
      await held;
    }
    expect(reader).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
    expect(store()).toMatchObject({ status: 'temporarilyUnavailable', sessionNotice: null });
  });
});

describe('bootstrap generation boundaries', () => {
  it('skips an already authenticated context without altering it', async () => {
    store().setSession(sessionOf(CUSTOMER));
    const before = store();
    expect(await bootstrapSession()).toEqual({ kind: 'skipped', status: 'authenticated' });
    expect(store()).toBe(before);
    expect(manager.events).toEqual([]);
    expect(network).not.toHaveBeenCalled();
  });

  it('does not read the marker once a new session starts while waiting for the lock', async () => {
    const held = Promise.withResolvers();
    const lock = manager.request(REFRESH_LOCK_NAME, () => held.promise);
    const reader = vi.spyOn(Storage.prototype, 'getItem');
    const pending = bootstrapSession();
    try {
      await vi.waitFor(() => expect(manager.waiting(REFRESH_LOCK_NAME)).toBe(1));
      store().setSession(sessionOf(CUSTOMER, { accessToken: 'new-session' }));
      held.resolve();
      expect(await pending).toEqual({ kind: 'generationChanged' });
      expect(reader).not.toHaveBeenCalled();
      expect(store()).toMatchObject({ status: 'authenticated', accessToken: 'new-session' });
    } finally {
      held.resolve();
      await lock;
    }
  });

  it('does not apply a gate result when generation changes after the marker read', async () => {
    const { runExclusive } = createRefreshLock({ locks: manager });
    const reader = vi.fn(() => {
      const outcome = readSignOutMarker();
      store().setSession(sessionOf(CUSTOMER, { accessToken: 'new-session' }));
      return outcome;
    });
    const start = testBootstrap(runExclusive, reader);

    expect(await start()).toEqual({ kind: 'generationChanged' });
    expect(reader).toHaveBeenCalledTimes(1);
    expect(store()).toMatchObject({ status: 'authenticated', accessToken: 'new-session' });
    expect(network).not.toHaveBeenCalled();
  });

  it('does not let a late lock rejection overwrite a new session or its notice', async () => {
    const refusal = Promise.withResolvers();
    const runExclusive = vi.fn(() => refusal.promise);
    const start = testBootstrap(runExclusive, vi.fn(readSignOutMarker));
    const pending = start();
    await vi.waitFor(() => expect(runExclusive).toHaveBeenCalledTimes(1));
    store().setSession(sessionOf(CUSTOMER));
    store().endSession('SESSION_EXPIRED', store().generation);
    const current = store();
    refusal.reject(new DOMException('denied', 'SecurityError'));

    expect(await pending).toEqual({ kind: 'generationChanged' });
    expect(store()).toBe(current);
    expect(store().sessionNotice).toMatchObject({ reason: 'SESSION_EXPIRED' });
  });
});
