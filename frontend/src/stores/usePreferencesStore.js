import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { LANGUAGES } from '../i18n/translate.js';

/**
 * Presentation preferences: the ONLY store that persists, and only the allowlist below (FE guide §7.1, §7.4).
 *
 * Allowlist (FE guide §7.1: "Theme, compact layout, balance masking preference"):
 *   theme          'light' | 'dark' | 'system'   ASUMSI: the guide names "theme" but not its values. Default 'light' (most conservative).
 *                                                Drawn by src/app/usePreferenceEffects.js; the colours are in src/styles/index.css.
 *   language       'id' | 'en'                   the language of the screens (src/i18n). Default 'id'. For a signed-in user
 *                                                the server keeps all four too (src/app/usePreferenceSync.js).
 *   compactLayout  boolean
 *   maskBalances   boolean                       hide the balances on every page with the eye button
 *
 * Nothing else is stored, so no token, profile, account, order or portfolio data can end up in the browser.
 * Data read back from storage is untrusted: every field is validated and anything invalid falls back to its default.
 * A broken storage (unavailable, full, corrupted JSON) never throws into the app.
 */

export const PREFERENCES_STORAGE_KEY = 'bions.preferences';
const STORAGE_VERSION = 1;

export const THEMES = Object.freeze(['light', 'dark', 'system']);

export { LANGUAGES };

export const DEFAULT_PREFERENCES = Object.freeze({ theme: 'light', language: 'id', compactLayout: false, maskBalances: false });

/** The field name -> "is this value acceptable" rules. The keys ARE the persistence allowlist. */
const VALIDATORS = Object.freeze({
  theme: (value) => THEMES.includes(value),
  language: (value) => LANGUAGES.includes(value),
  compactLayout: (value) => typeof value === 'boolean',
  maskBalances: (value) => typeof value === 'boolean',
});
export const PERSISTED_PREFERENCE_KEYS = Object.freeze(Object.keys(VALIDATORS));

/**
 * Keep only valid allowlisted fields of untrusted data; the rest is ignored.
 * @param {unknown} input
 * @returns {Partial<typeof DEFAULT_PREFERENCES>}
 */
export function sanitizePreferences(input) {
  const clean = {};
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return clean;
  for (const key of PERSISTED_PREFERENCE_KEYS) {
    if (Object.hasOwn(input, key) && VALIDATORS[key](input[key])) clean[key] = input[key];
  }
  return clean;
}

/** Whether balances are hidden now: by the eye button, or because the saved choice of this user is not known yet (src/app/usePreferenceSync.js). */
export const selectHidesBalances = (state) => state.maskBalances || state.isMaskUnknown;

/** Exactly the allowlisted fields of the state (this is what reaches storage). */
export function partializePreferences(state) {
  const picked = {};
  for (const key of PERSISTED_PREFERENCE_KEYS) picked[key] = state[key];
  return picked;
}

const MAX_STORED_CHARS = 4096;

/** A zustand PersistStorage over localStorage (it reads and writes the JSON itself) with every failure swallowed; a corrupted record is removed. */
function safeLocalStorage() {
  const area = () => {
    try {
      return globalThis.localStorage ?? null;
    } catch {
      return null; // access itself can throw (blocked storage)
    }
  };
  return {
    getItem(name) {
      try {
        const text = area()?.getItem(name);
        if (text === null || text === undefined) return null;
        if (text.length > MAX_STORED_CHARS) throw new Error('too large');
        const parsed = JSON.parse(text);
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not a record');
        return parsed;
      } catch {
        try {
          area()?.removeItem(name);
        } catch {
          /* nothing more to do */
        }
        return null;
      }
    },
    setItem(name, value) {
      try {
        // Nothing stored and nothing chosen: there is nothing to keep (`isMaskUnknown` changes at every sign-in and is never part of `value`).
        if (area()?.getItem(name) === null && JSON.stringify(value.state) === JSON.stringify(DEFAULT_PREFERENCES)) return;
        area()?.setItem(name, JSON.stringify(value));
      } catch {
        /* storage full or blocked: the preference simply is not remembered */
      }
    },
    removeItem(name) {
      try {
        area()?.removeItem(name);
      } catch {
        /* ignore */
      }
    },
  };
}

export const usePreferencesStore = create(
  persist(
    (set) => ({
      ...DEFAULT_PREFERENCES,
      /** Never stored: true from sign-in until the user's own choice about hidden balances is read, or made with the eye button. */
      isMaskUnknown: false,

      /** Change one or more allowlisted preferences. Throws TypeError for an unknown field or an invalid value. */
      setPreferences(changes) {
        if (changes === null || typeof changes !== 'object' || Array.isArray(changes)) throw new TypeError('changes must be an object.');
        for (const [key, value] of Object.entries(changes)) {
          if (!PERSISTED_PREFERENCE_KEYS.includes(key)) throw new TypeError(`Unknown preference "${key}".`);
          if (!VALIDATORS[key](value)) throw new TypeError(`Invalid value for preference "${key}".`);
        }
        set(Object.hasOwn(changes, 'maskBalances') ? { ...changes, isMaskUnknown: false } : { ...changes });
      },

      /** Back to the defaults, and forget what was stored. */
      resetPreferences() {
        set({ ...DEFAULT_PREFERENCES });
        usePreferencesStore.persist.clearStorage();
      },
    }),
    {
      name: PREFERENCES_STORAGE_KEY,
      version: STORAGE_VERSION,
      storage: safeLocalStorage(),
      partialize: partializePreferences,
      // Whatever comes back from storage is validated field by field; actions always come from the code.
      merge: (persisted, current) => ({ ...current, ...sanitizePreferences(persisted) }),
      migrate: (persisted) => sanitizePreferences(persisted),
    },
  ),
);

// A choice made in another tab is followed here; without this an old tab writes its own old choice (balances shown) over it.
globalThis.addEventListener?.('storage', (event) => {
  if (event.key === PREFERENCES_STORAGE_KEY) usePreferencesStore.persist.rehydrate();
});
