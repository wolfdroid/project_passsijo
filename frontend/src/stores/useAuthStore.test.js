import { beforeEach, describe, expect, it } from 'vitest';
import { ACCESS_EXPIRES_AT, CUSTOMER, SESSION_EXPIRES_AT, STAFF, sessionOf } from '../test/authFixtures.js';
import { AUTH_STATUSES, AUTH_STORAGE_KEY, partializeAuth, resetAuthStoreForTests, sanitizeStoredAuth, selectIsAuthenticated, useAuthStore } from './useAuthStore.js';

const act = () => useAuthStore.getState();
const session = sessionOf(CUSTOMER);
const CHALLENGE = Object.freeze({
  status: 'CODE_REQUIRED',
  challengeId: 'A'.repeat(43),
  purpose: 'NEW_DEVICE_SIGN_IN',
  method: 'EMAIL',
  sentTo: 'r*******@example.test',
  expiresAt: '2026-12-14T08:10:00Z',
  attemptsLeft: 5,
});

/** What persist wrote for this tab, parsed (null when nothing). */
const stored = () => {
  const text = sessionStorage.getItem(AUTH_STORAGE_KEY);
  return text === null ? null : JSON.parse(text);
};

/** Only the one allowed key in sessionStorage, nothing in localStorage, and only the allowlisted fields in it. */
function expectOnlyAllowedStorage() {
  expect(localStorage.length).toBe(0);
  for (let index = 0; index < sessionStorage.length; index += 1) expect(sessionStorage.key(index)).toBe(AUTH_STORAGE_KEY);
  const record = stored();
  if (record !== null) expect(Object.keys(record.state).sort()).toEqual(['carriedNotice', 'lastUsername']);
  const text = sessionStorage.getItem(AUTH_STORAGE_KEY) ?? '';
  expect(text).not.toMatch(/token|password|"code"|challenge|refresh|ExpiresAt|userId|email/i);
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetAuthStoreForTests();
});

describe('the five statuses (FE guide §9.1)', () => {
  it('are exactly checking, anonymous, verificationRequired, authenticated and temporarilyUnavailable', () => {
    expect([...AUTH_STATUSES].sort()).toEqual(['anonymous', 'authenticated', 'checking', 'temporarilyUnavailable', 'verificationRequired']);
  });

  it('starts as "checking": nothing private may render, and nothing is known', () => {
    expect(useAuthStore.getState()).toMatchObject({
      status: 'checking',
      user: null,
      accessToken: null,
      accessTokenExpiresAt: null,
      sessionExpiresAt: null,
      challenge: null,
      generation: 0,
    });
    expect(selectIsAuthenticated(act())).toBe(false);
  });

  it('each status is reachable through its action, and only "authenticated" counts as signed in', () => {
    act().markAnonymous();
    expect(act().status).toBe('anonymous');
    act().requireVerification(CHALLENGE);
    expect(act().status).toBe('verificationRequired');
    act().setSession(session);
    expect(act().status).toBe('authenticated');
    expect(selectIsAuthenticated(act())).toBe(true);
    act().markUnavailable();
    expect(act().status).toBe('temporarilyUnavailable');
    expect(selectIsAuthenticated(act())).toBe(false);
  });
});

describe('setSession', () => {
  it('authenticates, keeps a checked profile, the token, and both end times', () => {
    act().setSession(session);
    expect(act()).toMatchObject({
      status: 'authenticated',
      accessToken: 'test-only-token',
      accessTokenExpiresAt: ACCESS_EXPIRES_AT,
      sessionExpiresAt: SESSION_EXPIRES_AT,
      generation: 1,
      challenge: null,
    });
    expect(act().user).toEqual({ ...CUSTOMER, staffRoles: [] });
    expect(selectIsAuthenticated(act())).toBe(true);
  });

  it('drops fields that are not in the contract', () => {
    act().setSession(sessionOf({ ...CUSTOMER, passwordHash: 'x', internalNote: 'y', refreshToken: 'must-not-be-kept' }));
    expect(act().user).not.toHaveProperty('passwordHash');
    expect(act().user).not.toHaveProperty('internalNote');
    expect(JSON.stringify(act())).not.toMatch(/must-not-be-kept/);
  });

  it('does not share references with the object it was given', () => {
    const input = structuredClone(STAFF);
    act().setSession(sessionOf(input));
    input.staffRoles.push({ code: 'ADMIN', expiresAt: null });
    expect(act().user.staffRoles).toEqual([{ code: 'SUPPORT', expiresAt: null }]);
  });

  it('a User without staff roles (the sign-in answer) keeps them "not loaded" (null), not empty', () => {
    const { staffRoles, ...userOnly } = STAFF; // eslint-disable-line no-unused-vars
    act().setSession(sessionOf(userOnly));
    expect(act().user.staffRoles).toBeNull();
  });

  it.each([
    ['no argument', undefined],
    ['a missing token', { ...session, accessToken: undefined }],
    ['an empty token', { ...session, accessToken: '  ' }],
    ['a non-string token', { ...session, accessToken: 123 }],
    ['a missing user', { ...session, user: undefined }],
    ['a user without a positive id', { ...session, user: { ...CUSTOMER, userId: 0 } }],
    ['a user that is a list', { ...session, user: [] }],
    ['a role that is not in the contract', { ...session, user: { ...CUSTOMER, role: 'ADMIN' } }],
    ['a missing access token end time', { ...session, accessTokenExpiresAt: undefined }],
    ['an access token end time that is not UTC', { ...session, accessTokenExpiresAt: '2026-12-14T08:15:00+07:00' }],
    ['a session end time that is not a date', { ...session, sessionExpiresAt: 'next week' }],
  ])('rejects %s and changes nothing', (_label, input) => {
    expect(() => act().setSession(input)).toThrow(TypeError);
    expect(act()).toMatchObject({ status: 'checking', generation: 0, accessToken: null });
  });

  it('a second sign-in (another user) raises the generation again', () => {
    act().setSession(session);
    act().setSession(sessionOf({ ...CUSTOMER, userId: 2 }, { accessToken: 'tok2' }));
    expect(act().generation).toBe(2);
    expect(act().user.userId).toBe(2);
  });
});

describe('the challenge (the code screen) lives in memory only', () => {
  it('requireVerification keeps the checked challenge, hides everything private, and raises the generation', () => {
    act().setSession(session);
    act().requireVerification(CHALLENGE);
    expect(act()).toMatchObject({ status: 'verificationRequired', user: null, accessToken: null, accessTokenExpiresAt: null, sessionExpiresAt: null, generation: 2 });
    expect(act().challenge).toEqual({
      challengeId: 'A'.repeat(43),
      purpose: 'NEW_DEVICE_SIGN_IN',
      method: 'EMAIL',
      sentTo: 'r*******@example.test',
      expiresAt: '2026-12-14T08:10:00Z',
      attemptsLeft: 5,
    });
  });

  it('is gone as soon as the session starts, ends or can not be checked', () => {
    for (const leave of [() => act().setSession(session), () => act().clearSession(), () => act().markAnonymous(), () => act().markUnavailable()]) {
      act().requireVerification(CHALLENGE);
      leave();
      expect(act().challenge).toBeNull();
    }
  });

  it('refuses a challenge that is not what the contract describes', () => {
    for (const bad of [null, {}, { ...CHALLENGE, challengeId: 'short' }, { ...CHALLENGE, purpose: 'LOGIN' }, { ...CHALLENGE, attemptsLeft: -1 }, { ...CHALLENGE, expiresAt: 'soon' }]) {
      expect(() => act().requireVerification(bad)).toThrow(TypeError);
    }
    expect(act().status).toBe('checking');
  });

  it('a wrong code lowers the attempts left, but only for the current challenge', () => {
    act().requireVerification(CHALLENGE);
    const generation = act().generation;
    expect(act().updateAttemptsLeft(3, generation)).toBe(true);
    expect(act().challenge.attemptsLeft).toBe(3);
    expect(act().updateAttemptsLeft(-1, generation)).toBe(false);
    expect(act().updateAttemptsLeft(1.5, generation)).toBe(false);
    act().requireVerification(CHALLENGE); // a new challenge: the old context is over
    expect(act().updateAttemptsLeft(0, generation)).toBe(false);
    expect(act().challenge.attemptsLeft).toBe(5);
  });

  it('is never written to browser storage, and holds no code or password', () => {
    act().requireVerification(CHALLENGE);
    act().updateAttemptsLeft(2, act().generation);
    expectOnlyAllowedStorage();
    expect(JSON.stringify(stored())).not.toContain(CHALLENGE.challengeId);
    expect(Object.keys(act().challenge).sort()).toEqual(['attemptsLeft', 'challengeId', 'expiresAt', 'method', 'purpose', 'sentTo']);
    expect(JSON.stringify(act())).not.toMatch(/password|"code"|refreshToken/i);
  });
});

describe('clearSession, markAnonymous and markUnavailable', () => {
  it('clearSession forgets user, token and both end times, and raises the generation', () => {
    act().setSession(session);
    act().clearSession();
    expect(act()).toMatchObject({ status: 'anonymous', user: null, accessToken: null, accessTokenExpiresAt: null, sessionExpiresAt: null, generation: 2 });
  });

  it('clearSession always raises the generation, even when already signed out (in-flight work is invalidated)', () => {
    act().clearSession();
    act().clearSession();
    expect(act().generation).toBe(2);
  });

  it('markAnonymous at startup raises the generation once and is then a no-op', () => {
    act().markAnonymous();
    expect(act()).toMatchObject({ status: 'anonymous', generation: 1 });
    act().markAnonymous();
    expect(act().generation).toBe(1);
  });

  it('markUnavailable hides private data (it never keeps a session it could not check), once', () => {
    act().setSession(session);
    act().markUnavailable();
    expect(act()).toMatchObject({ status: 'temporarilyUnavailable', user: null, accessToken: null, generation: 2 });
    act().markUnavailable();
    expect(act().generation).toBe(2);
  });

  it('the generation never goes down', () => {
    const seen = [];
    useAuthStore.subscribe((state) => seen.push(state.generation));
    act().setSession(session);
    act().clearSession();
    act().markAnonymous();
    act().requireVerification(CHALLENGE);
    act().markUnavailable();
    act().setSession(session);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(new Set(seen).size).toBe(seen.length);
  });
});

describe('an old session is invalidated', () => {
  it('a refresh that started before sign-out can not bring the session back', () => {
    act().setSession(session);
    const startedAt = act().generation;
    act().clearSession();
    expect(act().acceptRefreshedToken('late-token', startedAt)).toBe(false);
    expect(act()).toMatchObject({ status: 'anonymous', accessToken: null });
  });

  it('a refresh for the current session is accepted and keeps the generation', () => {
    act().setSession(session);
    const startedAt = act().generation;
    expect(act().acceptRefreshedToken('new-token', startedAt)).toBe(true);
    expect(act()).toMatchObject({ accessToken: 'new-token', generation: startedAt, accessTokenExpiresAt: ACCESS_EXPIRES_AT });
  });

  it('a refresh answer can move the end times; bad times refuse the whole answer', () => {
    act().setSession(session);
    const startedAt = act().generation;
    expect(act().acceptRefreshedToken('t2', startedAt, { accessTokenExpiresAt: '2026-12-14T08:30:00Z', sessionExpiresAt: '2026-12-21T08:00:00Z' })).toBe(true);
    expect(act().accessTokenExpiresAt).toBe('2026-12-14T08:30:00Z');
    expect(act().acceptRefreshedToken('t3', startedAt, { accessTokenExpiresAt: 'later' })).toBe(false);
    expect(act()).toMatchObject({ accessToken: 't2', accessTokenExpiresAt: '2026-12-14T08:30:00Z' });
  });

  it('a refresh that started under another user is refused', () => {
    act().setSession(session);
    const startedAt = act().generation;
    act().setSession(sessionOf({ ...CUSTOMER, userId: 2 }, { accessToken: 'tok2' }));
    expect(act().acceptRefreshedToken('stale', startedAt)).toBe(false);
    expect(act().accessToken).toBe('tok2');
  });

  it('a refresh that started while the session was not authenticated is refused', () => {
    for (const status of ['checking', 'anonymous', 'verificationRequired', 'temporarilyUnavailable']) {
      useAuthStore.setState({ status });
      expect(act().acceptRefreshedToken('t', act().generation)).toBe(false);
    }
  });

  it('refuses an empty refreshed token', () => {
    act().setSession(session);
    expect(act().acceptRefreshedToken('', act().generation)).toBe(false);
    expect(act().accessToken).toBe(session.accessToken);
  });
});

describe('nothing sensitive reaches browser storage', () => {
  it('never writes the token, the profile or the challenge, whatever happens (only sessionStorage, only the allowlist)', () => {
    act().setSession(session);
    act().acceptRefreshedToken('another-token', act().generation);
    expectOnlyAllowedStorage();
    act().requireVerification(CHALLENGE);
    act().markUnavailable();
    act().clearSession();
    act().markAnonymous();
    expectOnlyAllowedStorage();
    act().setSession(session);
    act().acceptRefreshedToken('another-token', act().generation);
    act().endSession('SESSION_EXPIRED', act().generation); // the one case that writes
    expectOnlyAllowedStorage();
    expect(sessionStorage.getItem(AUTH_STORAGE_KEY)).not.toContain(session.accessToken);
    expect(sessionStorage.getItem(AUTH_STORAGE_KEY)).not.toContain('another-token');
  });

  it('is a persisted store (zustand persist) over sessionStorage, under one key, that writes only while a notice waits', () => {
    expect(typeof useAuthStore.persist?.rehydrate).toBe('function');
    expect(useAuthStore.persist.getOptions().name).toBe(AUTH_STORAGE_KEY);
    act().setSession(session);
    expect(localStorage.length + sessionStorage.length).toBe(0); // a session alone leaves no trace
    act().endSession('SESSION_EXPIRED', act().generation);
    expect(localStorage.length).toBe(0);
    expect(stored()).toEqual({ state: { lastUsername: CUSTOMER.username, carriedNotice: { kind: 'sessionEnded', reason: 'SESSION_EXPIRED' } }, version: 1 });
  });

  it('holds no password, no code and no refresh token', () => {
    act().setSession(session);
    const keys = Object.keys(act()).filter((key) => typeof act()[key] !== 'function');
    expect(keys.sort()).toEqual(['accessToken', 'accessTokenExpiresAt', 'carriedNotice', 'challenge', 'generation', 'lastUsername', 'sessionExpiresAt', 'sessionNotice', 'status', 'user']);
  });
});


describe('endSession and session notice', () => {
  it('clears the private context and stores an allowlisted notice in one transition', () => {
    act().setSession(sessionOf(STAFF));
    const expectedGeneration = act().generation;
    const updates = [];
    const stop = useAuthStore.subscribe((state) => updates.push(state));
    try {
      expect(act().endSession('SESSION_ENDED', expectedGeneration)).toBe(true);
      expect(act().endSession('TOKEN_INVALID', expectedGeneration)).toBe(false);
      expect(updates).toHaveLength(1);
      expect(updates[0]).toMatchObject({
        status: 'anonymous', generation: expectedGeneration + 1,
        user: null, challenge: null, accessToken: null, accessTokenExpiresAt: null, sessionExpiresAt: null,
        sessionNotice: { kind: 'sessionEnded', reason: 'SESSION_ENDED', generation: expectedGeneration + 1 },
      });
    } finally {
      stop();
    }
  });

  it('ignores stale, invalid, and duplicate failures and consumes notices for the current generation only', () => {
    act().setSession(sessionOf(CUSTOMER));
    const first = act().generation;
    act().setSession(sessionOf(STAFF));
    const second = act();
    expect(second.endSession('SESSION_ENDED', first)).toBe(false);
    expect(second.endSession('untrusted server text', second.generation)).toBe(false);
    expect(act()).toBe(second);

    expect(second.endSession('TOKEN_INVALID', second.generation)).toBe(true);
    const ended = act();
    expect(ended.consumeSessionNotice(second.generation)).toBeNull();
    expect(ended.consumeSessionNotice(ended.generation)).toBe(ended.sessionNotice);
    expect(act().consumeSessionNotice(ended.generation)).toBeNull();
    expect(act().generation).toBe(ended.generation);
  });

  it('drops an unconsumed notice when an explicit sign-in installs a new context', () => {
    act().setSession(sessionOf(CUSTOMER));
    act().endSession('REFRESH_USER_MISMATCH', act().generation);
    const { generation } = act();
    act().setSession(sessionOf(STAFF));
    expect(act().sessionNotice).toBeNull();
    expect(act().consumeSessionNotice(generation)).toBeNull();
    expect(act().user.userId).toBe(STAFF.userId);
  });
});


describe('acceptBootstrappedSession', () => {
  it('requires a complete Profile and installs the new verified context atomically', () => {
    const state = useAuthStore.getState();
    const generation = state.generation;
    const updates = [];
    const stop = useAuthStore.subscribe((next) => updates.push(next));
    try {
      expect(state.acceptBootstrappedSession(sessionOf({ ...CUSTOMER, staffRoles: null }), generation)).toBe(false);
      expect(state.acceptBootstrappedSession(sessionOf(CUSTOMER), generation + 1)).toBe(false);
      expect(updates).toHaveLength(0);
      expect(state.acceptBootstrappedSession(sessionOf(CUSTOMER), generation)).toBe(true);
      expect(updates).toHaveLength(1);
      expect(updates[0]).toMatchObject({ status: 'authenticated', user: CUSTOMER, generation: generation + 1 });
      expect(state.acceptBootstrappedSession(sessionOf(STAFF), generation)).toBe(false);
      expect(useAuthStore.getState()).toBe(updates[0]);
    } finally {
      stop();
    }
  });

  it('pauses an unverified context without replacing its verification generation', () => {
    const state = useAuthStore.getState();
    expect(state.completeBootstrap('temporarilyUnavailable', state.generation)).toBe(true);
    expect(useAuthStore.getState()).toMatchObject({
      status: 'temporarilyUnavailable', generation: state.generation, user: null, accessToken: null,
    });
    expect(state.acceptBootstrappedSession(sessionOf(STAFF), state.generation)).toBe(true);
    expect(useAuthStore.getState()).toMatchObject({ status: 'authenticated', user: STAFF, generation: state.generation + 1 });
  });
});


describe('guarded sign-in actions (Batch 8e-3)', () => {
  const profile = { ...CUSTOMER, staffRoles: [] };
  const fresh = () => ({ ...sessionOf(profile), accessToken: 'new-token' });

  it('acceptChallenge keeps the checked challenge for the generation that started the step, and raises the generation', () => {
    act().markAnonymous();
    const generation = act().generation;
    expect(act().acceptChallenge(CHALLENGE, generation)).toBe(true);
    expect(act()).toMatchObject({ status: 'verificationRequired', user: null, accessToken: null, generation: generation + 1 });
    expect(act().challenge).toMatchObject({ challengeId: CHALLENGE.challengeId, attemptsLeft: 5 });
  });

  it.each(['checking', 'authenticated'])('acceptChallenge is refused while the status is %s', (status) => {
    if (status === 'authenticated') act().setSession(session);
    const before = act();
    expect(act().acceptChallenge(CHALLENGE, before.generation)).toBe(false);
    expect(act().status).toBe(status);
    expect(act().challenge).toBeNull();
  });

  it('acceptChallenge is refused for another generation or an unreadable challenge', () => {
    act().markAnonymous();
    const generation = act().generation;
    expect(act().acceptChallenge(CHALLENGE, generation - 1)).toBe(false);
    expect(act().acceptChallenge({ ...CHALLENGE, attemptsLeft: -1 }, generation)).toBe(false);
    expect(act().acceptChallenge(null, generation)).toBe(false);
    expect(act().status).toBe('anonymous');
  });

  it.each(['anonymous', 'verificationRequired', 'temporarilyUnavailable'])('acceptSignedInSession installs a verified profile from %s', (status) => {
    if (status === 'anonymous') act().markAnonymous();
    if (status === 'verificationRequired') act().requireVerification(CHALLENGE);
    if (status === 'temporarilyUnavailable') act().markUnavailable();
    const generation = act().generation;
    expect(act().acceptSignedInSession(fresh(), generation)).toBe(true);
    expect(act()).toMatchObject({ status: 'authenticated', accessToken: 'new-token', challenge: null, user: { userId: profile.userId, staffRoles: [] }, generation: generation + 1 });
  });

  it('acceptSignedInSession refuses a stale generation, a session already open, and a user without the staff roles list', () => {
    act().markAnonymous();
    const generation = act().generation;
    expect(act().acceptSignedInSession(fresh(), generation - 1)).toBe(false);
    expect(act().acceptSignedInSession({ ...fresh(), user: { ...profile, staffRoles: null } }, generation)).toBe(false);
    expect(act().acceptSignedInSession({ ...fresh(), accessToken: '' }, generation)).toBe(false);
    expect(act().status).toBe('anonymous');
    expect(act().acceptSignedInSession(fresh(), generation)).toBe(true);
    expect(act().acceptSignedInSession({ ...fresh(), accessToken: 'other' }, act().generation)).toBe(false);
    expect(act().accessToken).toBe('new-token');
  });

  it('acceptSignedInSession is refused while the startup check runs (status checking)', () => {
    expect(act().acceptSignedInSession(fresh(), act().generation)).toBe(false);
    expect(act().status).toBe('checking');
  });

  it('cancelVerification forgets the challenge and raises the generation, only while a code is expected', () => {
    expect(act().cancelVerification()).toBe(false);
    act().requireVerification(CHALLENGE);
    const generation = act().generation;
    expect(act().cancelVerification()).toBe(true);
    expect(act()).toMatchObject({ status: 'anonymous', challenge: null, generation: generation + 1 });
    expect(act().cancelVerification()).toBe(false);
    act().setSession(session);
    expect(act().cancelVerification()).toBe(false);
    expect(act().status).toBe('authenticated');
  });

  it('keeps no browser storage', () => {
    act().requireVerification(CHALLENGE);
    act().acceptSignedInSession(fresh(), act().generation);
    expect(localStorage.length + sessionStorage.length).toBe(0);
    expect(act().lastUsername).toBe(act().user.username); // in memory, for a session that may end by itself
  });
});

describe('persist: what a reload may keep (sessionStorage, this tab only)', () => {
  /** A reload: the page starts again from "checking", then persist reads storage back. */
  async function reload() {
    const text = sessionStorage.getItem(AUTH_STORAGE_KEY);
    resetAuthStoreForTests();
    if (text !== null) sessionStorage.setItem(AUTH_STORAGE_KEY, text);
    await useAuthStore.persist.rehydrate();
  }

  it('a sign-out forgets the user name at once: nothing of one user is left for the next', async () => {
    act().setSession(session);
    act().clearSession();
    expect(act().lastUsername).toBeNull();
    act().setSession(session);
    act().endSession('SIGNED_OUT', act().generation, { explicitSignOut: true });
    expect(act().lastUsername).toBeNull();
    expect(localStorage.length + sessionStorage.length).toBe(0);
    await reload();
    expect(act()).toMatchObject({ status: 'checking', lastUsername: null, accessToken: null, user: null, carriedNotice: null });
  });

  it('a session that ended by itself keeps the user name with its notice, over a reload, and never the token', async () => {
    act().setSession(session);
    act().endSession('TOKEN_EXPIRED', act().generation);
    expect(act().lastUsername).toBe(CUSTOMER.username);
    await reload();
    expect(act()).toMatchObject({ status: 'checking', lastUsername: CUSTOMER.username, accessToken: null, user: null });
    expect(sessionStorage.getItem(AUTH_STORAGE_KEY)).not.toContain(session.accessToken);
  });

  it('carries an unacknowledged "session ended" notice over a reload, to the anonymous context the startup check settles on', async () => {
    act().setSession(session);
    expect(act().endSession('SESSION_EXPIRED', act().generation)).toBe(true);
    expect(stored().state.carriedNotice).toEqual({ kind: 'sessionEnded', reason: 'SESSION_EXPIRED' });
    await reload();
    expect(act()).toMatchObject({ status: 'checking', sessionNotice: null, carriedNotice: { kind: 'sessionEnded', reason: 'SESSION_EXPIRED' } });
    act().markUnavailable(); // the check had to wait: the notice waits with it
    expect(act().carriedNotice).toEqual({ kind: 'sessionEnded', reason: 'SESSION_EXPIRED' });
    const generation = act().generation;
    expect(act().completeBootstrap('anonymous', generation)).toBe(true);
    expect(act()).toMatchObject({ status: 'anonymous', carriedNotice: null, sessionNotice: { kind: 'sessionEnded', reason: 'SESSION_EXPIRED', generation: generation + 1 } });
    expect(act().consumeSessionNotice(generation + 1)).not.toBeNull();
    expect(sessionStorage.length).toBe(0); // acknowledged: the key is gone, a later reload shows nothing
    expect(act().lastUsername).toBe(CUSTOMER.username); // still offered on /login, from memory
  });

  it('drops the carried notice when the startup check finds a session, or when somebody signs in', async () => {
    act().setSession(session);
    act().endSession('SESSION_ENDED', act().generation);
    await reload();
    act().acceptBootstrappedSession(sessionOf(CUSTOMER), act().generation);
    expect(act()).toMatchObject({ status: 'authenticated', carriedNotice: null, sessionNotice: null });
    expect(sessionStorage.length).toBe(0);
  });

  it('does not keep the notices of a sign-out (they are shown once, on /login, and never come back on a reload)', () => {
    act().setSession(session);
    act().endSession('SIGNED_OUT', act().generation, { explicitSignOut: true });
    expect(act().sessionNotice.kind).toBe('signedOut');
    expect(sessionStorage.length).toBe(0);
  });

  it('treats storage as untrusted: only a valid user name and an allowlisted "session ended" notice come back', async () => {
    sessionStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify({ state: { lastUsername: 'raka\u0007', carriedNotice: { kind: 'signedOut', reason: 'SIGNED_OUT' }, accessToken: 'stolen', status: 'authenticated' }, version: 1 }));
    await useAuthStore.persist.rehydrate();
    expect(act()).toMatchObject({ status: 'checking', accessToken: null, lastUsername: null, carriedNotice: null });
    sessionStorage.setItem(AUTH_STORAGE_KEY, '{ not json');
    await useAuthStore.persist.rehydrate();
    expect(sessionStorage.getItem(AUTH_STORAGE_KEY)).toBeNull(); // a record that can not be read is removed
    expect(sanitizeStoredAuth({ lastUsername: 'x'.repeat(51), carriedNotice: { kind: 'sessionEnded', reason: 'NOT_A_REASON' } })).toEqual({ lastUsername: null, carriedNotice: null });
    expect(sanitizeStoredAuth({ lastUsername: 'raka_demo', carriedNotice: { kind: 'sessionEnded', reason: 'TOKEN_EXPIRED', message: '<b>x</b>' } }))
      .toEqual({ lastUsername: 'raka_demo', carriedNotice: { kind: 'sessionEnded', reason: 'TOKEN_EXPIRED' } });
  });

  it('partialize picks exactly the two allowlisted fields, and both only while a "session ended" notice waits', () => {
    act().setSession(session);
    expect(partializeAuth(act())).toEqual({ lastUsername: null, carriedNotice: null });
    act().endSession('SESSION_ENDED', act().generation);
    expect(partializeAuth(act())).toEqual({ lastUsername: CUSTOMER.username, carriedNotice: { kind: 'sessionEnded', reason: 'SESSION_ENDED' } });
  });
});

describe('immer: actions write to a draft and still hand out frozen, new objects', () => {
  it('a wrong code updates a copy of the challenge, never the old one', () => {
    act().requireVerification(CHALLENGE);
    const before = act().challenge;
    expect(act().updateAttemptsLeft(3, act().generation)).toBe(true);
    expect(before.attemptsLeft).toBe(5);
    expect(act().challenge).not.toBe(before);
    expect(act().challenge.attemptsLeft).toBe(3);
    expect(Object.isFrozen(act().challenge)).toBe(true);
  });
});
