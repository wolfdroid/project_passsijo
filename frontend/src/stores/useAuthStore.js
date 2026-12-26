import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { immer } from 'zustand/middleware/immer';
import { createSessionNotice } from '../utils/sessionNotice.js';
import { normalizeChallenge, normalizeProfile, normalizeUser, parseSessionTimes } from '../utils/authContract.js';

/**
 * Authentication state (FE guide §7.1, §7.4, §9.1, §9.3), with the `persist` and `immer` middlewares of zustand.
 *
 * Status (FE guide §9.1):
 *   checking                the session has not been checked yet: no private page may render
 *   anonymous               nobody is signed in
 *   verificationRequired    the password was right and a code was e-mailed: the code screen is next
 *   authenticated           a session exists (profile and token are kept here)
 *   temporarilyUnavailable  the session could not be checked because the service did not answer
 *
 * What is kept in MEMORY only (gone with the page, never written to any storage):
 *   user                 the checked profile (utils/authContract.js)
 *   accessToken          the short-lived Bearer token
 *   accessTokenExpiresAt when that token ends (UTC)
 *   sessionExpiresAt     when the whole session ends (UTC; the backend's refreshTokenExpiresAt is absolute)
 *   challenge            context of the code screen (challengeId, masked address, expiry, attempts left)
 *   sessionNotice        what /login or the guard tells about how the last session ended (generation-bound)
 *   lastUsername         the user name of the current or last session, so /login can offer it again after the session ENDED BY
 *                        ITSELF (expired, ended by the server). Forgotten at once by a sign-out: nothing of one user is left for the next.
 *
 * What `persist` keeps in sessionStorage (this tab only, cleared when the tab closes), under AUTH_STORAGE_KEY, and ONLY while a
 * "session ended" notice is waiting to be acknowledged (otherwise the key is removed and storage is empty):
 *   carriedNotice  that notice ({ kind, reason } only), so a reload between the end of the session and its acknowledgement still
 *                  shows it once the startup check finds nobody signed in
 *   lastUsername   the user name that goes with it, so /login offers it again after that reload (not a secret)
 * Nothing else reaches storage: no token, no profile, no challenge. A reload still keeps the user signed in, through the
 * HttpOnly refresh cookie and the startup check (services/sessionBootstrap.js), not through anything stored here.
 * Never kept anywhere: the password, the e-mailed code, the refresh token (an HttpOnly cookie that JavaScript can not read).
 *
 * `immer` lets an action write to a draft (`set((draft) => { draft.user = ... })`) instead of copying by hand; a whole new
 * context can still be returned from `set`, as before.
 *
 * `generation` identifies the authentication context. It goes up whenever the context changes and never goes down.
 * Asynchronous work remembers the generation it started under; the actions that accept a late result take it as an
 * argument and refuse it when it is no longer current.
 *
 * This module imports no HTTP client and no service (FE guide §4.1). It makes no request: the auth flow calls the API and
 * records the outcome here.
 */

export const AUTH_STORAGE_KEY = 'bions.auth';
const AUTH_STORAGE_VERSION = 1;
const USERNAME_MAX = 50; // the limit of utils/authContract.js
const MAX_STORED_CHARS = 1024;

/** The statuses from which a sign-in step may start and finish (not `checking`: the session check comes first; not `authenticated`). */
const SIGN_IN_STATUSES = Object.freeze(['anonymous', 'verificationRequired', 'temporarilyUnavailable']);

export const AUTH_STATUSES = Object.freeze(['checking', 'anonymous', 'verificationRequired', 'authenticated', 'temporarilyUnavailable']);

/** The statuses that wait for the startup check: a carried notice waits with them. */
const WAITING_STATUSES = Object.freeze(['checking', 'temporarilyUnavailable']);

const initialState = () => ({
  status: 'checking',
  user: null,
  accessToken: null,
  accessTokenExpiresAt: null,
  sessionExpiresAt: null,
  challenge: null,
  sessionNotice: null,
  lastUsername: null,
  carriedNotice: null,
  generation: 0,
});

/** Everything private forgotten, with the generation raised by one. A carried notice survives only while the session is still being checked. */
const emptyContext = (state, status) => ({
  status,
  user: null,
  accessToken: null,
  accessTokenExpiresAt: null,
  sessionExpiresAt: null,
  challenge: null,
  sessionNotice: null,
  carriedNotice: WAITING_STATUSES.includes(status) ? state.carriedNotice : null,
  generation: state.generation + 1,
});

/** The startup check found nobody signed in: an anonymous context that shows the notice carried over a reload, if there is one. */
function anonymousAfterCheck(state) {
  const context = emptyContext(state, 'anonymous');
  const carried = state.carriedNotice;
  const sessionNotice = carried ? createSessionNotice(carried.reason, context.generation) : null;
  return { ...context, sessionNotice };
}

function sessionContext({ user, accessToken, accessTokenExpiresAt, sessionExpiresAt } = {}, requireProfile = false) {
  if (typeof accessToken !== 'string' || accessToken.trim() === '') throw new TypeError('accessToken must be a non-empty string.');
  const times = parseSessionTimes({ accessTokenExpiresAt, sessionExpiresAt });
  const safeUser = requireProfile || Array.isArray(user?.staffRoles) ? normalizeProfile(user) : normalizeUser(user);
  return {
    status: 'authenticated', user: safeUser, accessToken, ...times, challenge: null, sessionNotice: null, carriedNotice: null, lastUsername: safeUser.username,
  };
}

function isBootstrapContext(state, generation) {
  return state.generation === generation && WAITING_STATUSES.includes(state.status);
}

/** No control character (code below 32, or DEL): a stored name that has one was not written by this store. */
const hasControlCharacter = (text) => [...text].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
const isStoredUsername = (value) => typeof value === 'string' && value.length > 0 && value.length <= USERNAME_MAX && !hasControlCharacter(value);

/**
 * Keep only what may come back from storage, after checking it: storage is untrusted (another script, an old version, a hand edit).
 * A notice comes back only as a "session ended" notice whose reason is on the allowlist of utils/sessionNotice.js.
 * @param {unknown} input
 * @returns {{ lastUsername: string | null, carriedNotice: { kind: 'sessionEnded', reason: string } | null }}
 */
export function sanitizeStoredAuth(input) {
  const clean = { lastUsername: null, carriedNotice: null };
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return clean;
  if (isStoredUsername(input.lastUsername)) clean.lastUsername = input.lastUsername;
  const notice = input.carriedNotice;
  if (notice !== null && typeof notice === 'object' && notice.kind === 'sessionEnded' && createSessionNotice(notice.reason, 0)?.kind === 'sessionEnded') {
    clean.carriedNotice = Object.freeze({ kind: 'sessionEnded', reason: notice.reason });
  }
  return clean;
}

/**
 * Exactly what is written to storage: an unacknowledged "session ended" notice ({ kind, reason }) and the user name that goes with
 * it. Without such a notice both are null, and the storage below removes the key instead of writing it.
 */
export function partializeAuth(state) {
  const live = state.sessionNotice?.kind === 'sessionEnded' ? { kind: 'sessionEnded', reason: state.sessionNotice.reason } : null;
  const carriedNotice = live ?? state.carriedNotice;
  return carriedNotice === null ? { lastUsername: null, carriedNotice: null } : { lastUsername: state.lastUsername, carriedNotice };
}

/**
 * A zustand PersistStorage over sessionStorage with every failure swallowed; a record that can not be read is removed.
 * It writes only while there is something to keep, and remembers (in memory) whether it wrote, so a state change with nothing to
 * keep touches storage only once, to remove the record it wrote earlier.
 */
function safeSessionStorage() {
  let written = false;
  const area = () => {
    try {
      return globalThis.sessionStorage ?? null;
    } catch {
      return null; // access itself can throw (blocked storage)
    }
  };
  return {
    getItem(name) {
      try {
        const text = area()?.getItem(name);
        if (text === null || text === undefined) return null;
        written = true;
        if (text.length > MAX_STORED_CHARS) throw new Error('too large');
        const parsed = JSON.parse(text);
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not a record');
        return parsed;
      } catch {
        try {
          written = false;
          area()?.removeItem(name);
        } catch {
          /* nothing more to do */
        }
        return null;
      }
    },
    setItem(name, value) {
      try {
        // nothing waiting to be acknowledged: leave no trace at all
        if (value?.state?.carriedNotice == null) {
          if (written) {
            written = false;
            area()?.removeItem(name);
          }
        } else {
          area()?.setItem(name, JSON.stringify(value));
          written = true;
        }
      } catch {
        /* storage full or blocked: the user name simply is not offered again */
      }
    },
    removeItem(name) {
      try {
        written = false;
        area()?.removeItem(name);
      } catch {
        /* ignore */
      }
    },
  };
}

export const useAuthStore = create(persist(immer((set, get) => ({
  ...initialState(),

  /**
   * A session was established (the context changed, so the generation goes up).
   * @param {{ user: object, accessToken: string, accessTokenExpiresAt: string, sessionExpiresAt: string }} session
   *   `user` is a User (from the sign-in answer: staff roles not loaded yet, `staffRoles: null`) or a Profile.
   */
  setSession(session) {
    const context = sessionContext(session);
    set((state) => ({ ...context, generation: state.generation + 1 }));
  },

  /**
   * The password was right and a code was e-mailed (the answer 202 CODE_REQUIRED). The context changes.
   * @param {object} challenge the CodeRequired answer; only the fields of the contract are kept
   */
  requireVerification(challenge) {
    const safeChallenge = normalizeChallenge(challenge);
    set((state) => ({ ...emptyContext(state, 'verificationRequired'), challenge: safeChallenge }));
  },

  /**
   * A sign-in step (login answer 202) left a challenge, for the context that STARTED the step. Refused (false) when the
   * context changed meanwhile (another sign-in, a bootstrap, a cancel) or a session is already open.
   * @param {object} challenge the CodeRequired answer; only the fields of the contract are kept
   * @param {number} expectedGeneration the generation the sign-in step started under
   */
  acceptChallenge(challenge, expectedGeneration) {
    const state = get();
    if (state.generation !== expectedGeneration || !SIGN_IN_STATUSES.includes(state.status)) return false;
    let safeChallenge;
    try {
      safeChallenge = normalizeChallenge(challenge);
    } catch {
      return false;
    }
    set({ ...emptyContext(state, 'verificationRequired'), challenge: safeChallenge });
    return true;
  },

  /**
   * A sign-in (login 200, or the right code) produced a session whose profile (with staff roles) was VERIFIED with GET /me.
   * Applied only for the context that started the step: any other generation, or an open session, is refused (false).
   * @param {{ user: object, accessToken: string, accessTokenExpiresAt: string, sessionExpiresAt: string }} session `user` is a Profile
   * @param {number} expectedGeneration
   */
  acceptSignedInSession(session, expectedGeneration) {
    const state = get();
    if (state.generation !== expectedGeneration || !SIGN_IN_STATUSES.includes(state.status)) return false;
    let context;
    try {
      context = sessionContext(session, true);
    } catch {
      return false;
    }
    set({ ...context, generation: expectedGeneration + 1 });
    return true;
  },

  /** "Change account": forget the challenge (and so refuse any answer still on its way). Only while a code is expected. @returns {boolean} */
  cancelVerification() {
    const state = get();
    if (state.status !== 'verificationRequired') return false;
    set(emptyContext(state, 'anonymous'));
    return true;
  },

  /** A wrong code left fewer attempts. Refused when the challenge is not the current one. @returns {boolean} */
  updateAttemptsLeft(attemptsLeft, startedAtGeneration) {
    const state = get();
    if (state.status !== 'verificationRequired' || state.challenge === null || state.generation !== startedAtGeneration) return false;
    if (!Number.isInteger(attemptsLeft) || attemptsLeft < 0 || attemptsLeft > 20) return false;
    set((draft) => {
      draft.challenge.attemptsLeft = attemptsLeft;
    });
    return true;
  },

  /**
   * A refresh produced a new access token for the SAME session. The result is applied only when the caller still
   * belongs to the generation it started under and the session is still open: a refresh that started before a
   * sign-out must not bring the session back (FE guide §9.3).
   * @param {string} accessToken
   * @param {number} startedAtGeneration
   * @param {{ accessTokenExpiresAt?: string, sessionExpiresAt?: string }} [times] new end times, when the answer has them
   * @returns {boolean} whether the token was accepted
   */
  acceptRefreshedToken(accessToken, startedAtGeneration, times = {}) {
    const state = get();
    if (state.status !== 'authenticated' || state.generation !== startedAtGeneration) return false;
    if (typeof accessToken !== 'string' || accessToken.trim() === '') return false;
    let parsed;
    try {
      parsed = parseSessionTimes({
        accessTokenExpiresAt: times.accessTokenExpiresAt ?? state.accessTokenExpiresAt,
        sessionExpiresAt: times.sessionExpiresAt ?? state.sessionExpiresAt,
      });
    } catch {
      return false;
    }
    set((draft) => {
      draft.accessToken = accessToken;
      draft.accessTokenExpiresAt = parsed.accessTokenExpiresAt;
      draft.sessionExpiresAt = parsed.sessionExpiresAt;
    });
    return true;
  },

  /** Settle only the bootstrap context that started this work. A pause preserves its verification generation. */
  completeBootstrap(status, expectedGeneration) {
    const state = get();
    if (!isBootstrapContext(state, expectedGeneration)) return false;
    if (status === 'temporarilyUnavailable') {
      if (state.status !== status) set({ ...emptyContext(state, status), generation: expectedGeneration });
    } else if (status === 'anonymous') {
      set(anonymousAfterCheck(state));
    } else return false;
    return true;
  },

  /** Install a verified Profile and the new token together, only for the original bootstrap generation. */
  acceptBootstrappedSession(session, expectedGeneration) {
    const state = get();
    if (!isBootstrapContext(state, expectedGeneration)) return false;
    let context;
    try {
      context = sessionContext(session, true);
    } catch {
      return false;
    }
    set({ ...context, generation: expectedGeneration + 1 });
    return true;
  },

  /** The startup check found no session (not signed in). A change of context only if there was something to change. */
  markAnonymous() {
    set((state) => {
      if (state.status === 'anonymous') return state;
      return WAITING_STATUSES.includes(state.status) ? anonymousAfterCheck(state) : emptyContext(state, 'anonymous');
    });
  },

  /** The session could not be checked because the service did not answer. Private data is hidden meanwhile. */
  markUnavailable() {
    set((state) => (state.status === 'temporarilyUnavailable' ? state : emptyContext(state, 'temporarilyUnavailable')));
  },

  /** End only the authenticated context that observed this failure, with one atomic state update. */
  endSession(reason, expectedGeneration, noticeOptions) {
    const state = get();
    if (state.status !== 'authenticated' || state.generation !== expectedGeneration) return false;
    const context = emptyContext(state, 'anonymous');
    const sessionNotice = createSessionNotice(reason, context.generation, noticeOptions);
    if (sessionNotice === null) return false;
    // a session that ended by itself keeps the user name for the next sign-in; a sign-out forgets it
    set({ ...context, sessionNotice, ...(sessionNotice.kind === 'sessionEnded' ? {} : { lastUsername: null }) });
    return true;
  },

  /** Consume the notice only for the anonymous generation that owns it. */
  consumeSessionNotice(expectedGeneration) {
    const state = get();
    if (state.status !== 'anonymous' || state.generation !== expectedGeneration || state.sessionNotice?.generation !== expectedGeneration) return null;
    set((draft) => {
      draft.sessionNotice = null;
    });
    return state.sessionNotice;
  },

  /** Sign-out, or the server ended the session: forget everything and invalidate all work in flight. */
  clearSession() {
    set((state) => ({ ...emptyContext(state, 'anonymous'), lastUsername: null }));
  },
})), {
  name: AUTH_STORAGE_KEY,
  version: AUTH_STORAGE_VERSION,
  storage: safeSessionStorage(),
  partialize: partializeAuth,
  // Whatever comes back from storage is checked field by field; the status, the token and the actions always come from the code.
  merge: (persisted, current) => ({ ...current, ...sanitizeStoredAuth(persisted) }),
  migrate: (persisted) => sanitizeStoredAuth(persisted),
}));

export const selectIsAuthenticated = (state) => state.status === 'authenticated';

/** Test helper: back to the initial state (generation included) and nothing in storage. Not for application code. */
export function resetAuthStoreForTests() {
  useAuthStore.setState(initialState());
  useAuthStore.persist.clearStorage();
}
