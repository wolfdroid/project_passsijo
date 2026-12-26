import { delay } from 'msw';
import { errorResponse } from './http.js';

/**
 * One central place that decides how every mock handler answers.
 *
 *   success   the normal answer (default)
 *   slow      the normal answer after `delayMs`
 *   error     an error envelope with the chosen status (401, 403, 409, 429, 500 or 503)
 *   empty     a valid answer with no data: lists are empty, cash and performance describe a fresh run
 *
 * A scenario applies to every domain, or only to the `domains` given. Input is validated strictly (an unknown
 * name, status or domain throws), the dataset is frozen and handlers answer with copies, so a scenario can
 * never change the data.
 *
 * "empty" is a per-endpoint state ("this screen has nothing to show"), not a state of the whole world:
 * to test one screen, scope it with `domains`.
 */

export const SCENARIO_NAMES = Object.freeze(['success', 'slow', 'error', 'empty', 'refreshServiceError']);
export const ERROR_STATUSES = Object.freeze([401, 403, 409, 429, 500, 503]);
export const SCENARIO_DOMAINS = Object.freeze(['auth', 'user', 'accounts', 'instruments', 'market', 'orders', 'positions', 'cash', 'performance', 'research', 'community', 'watchlists', 'documents', 'notifications', 'settings', 'support', 'education']);
export const DEFAULT_DELAY_MS = 1500;

const KNOWN_KEYS = new Set(['name', 'delayMs', 'status', 'code', 'retryAfterSeconds', 'domains']);

/**
 * ASUMSI: codes and messages of the generic errors. The contract documents 401 (SESSION_EXPIRED on refresh; TOKEN_EXPIRED and others on bearer routes), 403 (the code of a generic 403 is NOT DOCUMENTED),
 * 409 (PAPER_RUN_CLOSED) and 503 (DATABASE_BUSY with Retry-After: 2). The codes for a generic 429 and 500 are
 * NOT DOCUMENTED, and the 401 code of a bearer-protected route is not stated either.
 */
const ERROR_DEFAULTS = Object.freeze({
  401: { code: 'SESSION_EXPIRED', message: 'The session is no longer valid. Please sign in again.', retryAfterSeconds: null },
  403: { code: 'FORBIDDEN', message: 'This account is not allowed to do this.', retryAfterSeconds: null },
  409: { code: 'PAPER_RUN_CLOSED', message: 'The simulation run was reset. Reload to see the active run.', retryAfterSeconds: null },
  429: { code: 'TOO_MANY_REQUESTS', message: 'Too many requests. Try again later.', retryAfterSeconds: 30 },
  500: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.', retryAfterSeconds: null },
  503: { code: 'DATABASE_BUSY', message: 'The service is busy. Try again in a moment.', retryAfterSeconds: 2 },
});

const SUCCESS = Object.freeze({ name: 'success', delayMs: DEFAULT_DELAY_MS, status: 500, code: null, retryAfterSeconds: null, domains: null });

let active = SUCCESS;

function fail(message) {
  throw new RangeError(`Invalid mock scenario: ${message}`);
}

/**
 * Normalize and validate a scenario. Throws RangeError for anything unknown.
 * @param {string | { name: string, delayMs?: number, status?: number, code?: string, retryAfterSeconds?: number, domains?: string[] }} input
 */
export function normalizeScenario(input) {
  const raw = typeof input === 'string' ? { name: input } : input;
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) fail('expected a name or an object.');
  for (const key of Object.keys(raw)) if (!KNOWN_KEYS.has(key)) fail(`unknown option "${key}".`);
  if (!SCENARIO_NAMES.includes(raw.name)) fail(`name must be one of ${SCENARIO_NAMES.join(', ')}.`);

  const delayMs = raw.delayMs ?? DEFAULT_DELAY_MS;
  if (!Number.isInteger(delayMs) || delayMs < 0 || delayMs > 60_000) fail('delayMs must be a whole number from 0 to 60000.');

  const status = raw.status ?? 500;
  if (!ERROR_STATUSES.includes(status)) fail(`status must be one of ${ERROR_STATUSES.join(', ')}.`);
  const defaults = ERROR_DEFAULTS[status];

  const code = raw.code ?? defaults.code;
  if (typeof code !== 'string' || !/^[A-Z][A-Z0-9_]{1,63}$/.test(code)) fail('code must look like "ERROR_CODE".');

  const retryAfterSeconds = raw.retryAfterSeconds ?? defaults.retryAfterSeconds;
  if (retryAfterSeconds !== null && (!Number.isInteger(retryAfterSeconds) || retryAfterSeconds < 0 || retryAfterSeconds > 86_400)) {
    fail('retryAfterSeconds must be a whole number from 0 to 86400.');
  }

  let domains = null;
  if (raw.domains !== undefined) {
    if (!Array.isArray(raw.domains) || raw.domains.length === 0 || raw.domains.some((domain) => !SCENARIO_DOMAINS.includes(domain))) {
      fail(`domains must be a non-empty list of: ${SCENARIO_DOMAINS.join(', ')}.`);
    }
    domains = Object.freeze([...new Set(raw.domains)]);
  }

  if (raw.name === 'refreshServiceError' && ![500, 503].includes(status)) fail('refresh service failures require 500 or 503.');
  return Object.freeze({ name: raw.name, delayMs, status, code, retryAfterSeconds, domains });
}

/** Make a scenario active. @returns {Readonly<object>} the normalized scenario */
export function setScenario(input) {
  active = normalizeScenario(input);
  return active;
}

export function getScenario() {
  return active;
}

export function resetScenario() {
  active = SUCCESS;
}

/** The scenario that applies to a domain: the active one, or "success" when the domain is outside its scope. */
export function scenarioFor(domain) {
  if (!SCENARIO_DOMAINS.includes(domain)) throw new RangeError(`Unknown mock domain "${domain}".`);
  return active.domains === null || active.domains.includes(domain) ? active : SUCCESS;
}

/**
 * Wrap a handler resolver with the scenario of its domain.
 * The resolver receives MSW's argument plus `empty` (true in the "empty" scenario).
 */
export function withScenario(domain, resolver) {
  return async (info) => {
    const scenario = scenarioFor(domain);
    if (scenario.name === 'slow') await delay(scenario.delayMs);
    if (scenario.name === 'error') {
      return errorResponse({
        status: scenario.status,
        code: scenario.code,
        message: ERROR_DEFAULTS[scenario.status].message,
        retryAfterSeconds: scenario.retryAfterSeconds,
      });
    }
    return resolver({ ...info, empty: scenario.name === 'empty', refreshServiceError: scenario.name === 'refreshServiceError' ? scenario : null });
  };
}
