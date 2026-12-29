/**
 * The one HTTP transport of the app (FE guide §8.2). Domain services build on it in later batches.
 *
 * What it does:  joins a trusted base and a relative path, adds JSON handling, passes an
 *                AbortSignal, applies a timeout, checks `response.ok`, reads 204/empty/non-JSON
 *                bodies safely and turns every failure into an AppError. Nothing raw (a TypeError,
 *                a Response) leaves the public API: a wrong call is INVALID_REQUEST.
 * What it does NOT do (on purpose, by scope): no automatic retry, no authentication or token
 *                refresh, no mock layer, no business endpoints.
 */

import { getConfig, normalizeApiBaseUrl } from '../config.js';
import { AppError, ERROR_CODES } from './appError.js';
import { cleanRequestId, createApiError, isOutcomeUncertain, normalizeError } from './errorNormalizer.js';

const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']);
const PARSE_MODES = new Set(['auto', 'json', 'text', 'blob']);
const CREDENTIALS_MODES = new Set(['omit', 'same-origin', 'include']);
const MAX_ERROR_BODY_CHARS = 64 * 1024;

/** Time a request may take (headers and body) unless the caller says otherwise. */
export const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_TIMEOUT_MS = 2_147_483_647; // the largest delay setTimeout accepts

// "%2e" is a dot, "%2f" a slash and "%5c" a backslash to a browser's URL parser, so they can climb out of the base.
const ENCODED_PATH_ESCAPES = /%(?:2e|2f|5c)/i;

/**
 * @typedef {object} HttpResult
 * @property {unknown} data parsed JSON, text, a Blob, or null for 204 / an empty body
 * @property {number} status
 * @property {Headers} headers
 * @property {string | null} requestId from the X-Request-Id header
 */

/**
 * @typedef {object} RequestOptions
 * @property {Record<string, unknown>} [query] appended to the URL; null and undefined values are skipped, arrays repeat the key
 * @property {Record<string, string | number> | Headers} [headers] per-request headers (win over the client defaults); values must be strings or numbers
 * @property {unknown} [body] a plain object or array is sent as JSON; FormData, Blob, URLSearchParams and strings are sent as they are
 * @property {AbortSignal} [signal] cancels the request; the request is aborted with REQUEST_ABORTED
 * @property {number} [timeoutMs] milliseconds before the request fails with REQUEST_TIMEOUT; 0 turns the timeout off (default 30000)
 * @property {'auto' | 'json' | 'text' | 'blob'} [parseAs='auto'] "auto" reads JSON when the response says so, otherwise text
 * @property {RequestCredentials} [credentials]
 */

function invalid(message, cause) {
  return new AppError(message, { code: ERROR_CODES.INVALID_REQUEST, cause });
}

function isPlainObject(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * The API base must satisfy exactly the rules of the configuration (config.js), so the client and the
 * configuration can not disagree about what a valid base is.
 * @param {unknown} baseUrl
 * @returns {string} the base without a trailing slash ("" for a base of "/")
 */
function checkBaseUrl(baseUrl) {
  if (typeof baseUrl !== 'string') throw invalid('baseUrl must be a string.');
  const normalized = normalizeApiBaseUrl(baseUrl);
  if (normalized === null) {
    throw invalid('baseUrl must be a path such as "/api/v1" or an absolute http(s) URL without credentials, query, hash, "..", or encoded dots or slashes.');
  }
  return normalized;
}

function basePathOf(base) {
  if (base === '' || base.startsWith('/')) return base;
  return new URL(base).pathname.replace(/\/+$/, '');
}

function appendQuery(params, query) {
  if (query === undefined || query === null) return;
  if (typeof query !== 'object' || Array.isArray(query)) throw invalid('query must be an object.');
  for (const [key, value] of Object.entries(query)) {
    const values = Array.isArray(value) ? value : [value];
    for (const item of values) {
      if (item === undefined || item === null) continue;
      if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean' || typeof item === 'bigint') {
        params.append(key, String(item));
      } else {
        throw invalid(`query "${key}" must be a string, number, boolean, or an array of them.`);
      }
    }
  }
}

function joinUrl(base, path, query) {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) {
    throw invalid('path must be a relative path that starts with a single "/".');
  }
  if (path.includes('://') || /[?#\\\s]/.test(path) || path.split('/').includes('..')) {
    throw invalid('path must not contain a URL, "?", "#", spaces, backslashes or "..". Use the query option for parameters.');
  }
  if (ENCODED_PATH_ESCAPES.test(path)) {
    throw invalid('path must not contain encoded dots or separators (%2e, %2f, %5c).');
  }
  const basePath = basePathOf(base);
  if (basePath !== '' && (path === basePath || path.startsWith(`${basePath}/`))) {
    throw invalid(`path must be relative to the API base; remove the repeated "${basePath}".`);
  }

  const params = new URLSearchParams();
  appendQuery(params, query);
  const search = params.toString();
  return `${base}${path}${search ? `?${search}` : ''}`;
}

/**
 * Join the API base, a relative path and a query into a URL.
 * The path must start with a single "/" and stay under the base: it can not be an absolute URL,
 * contain "..", "?", "#", spaces or backslashes, contain the encoded forms %2e, %2f or %5c (any case),
 * or repeat the base path (which would give "/api/v1/api/v1").
 *
 * @param {string} baseUrl
 * @param {string} path e.g. "/orders/12" (encode dynamic segments with encodeURIComponent)
 * @param {Record<string, unknown>} [query]
 * @returns {string}
 * @throws {AppError} INVALID_REQUEST
 */
export function buildRequestUrl(baseUrl, path, query) {
  return joinUrl(checkBaseUrl(baseUrl), path, query);
}

/**
 * Collect header name/value pairs from a plain object or a Headers object.
 * Values must be strings or finite numbers: null, undefined and objects are refused so that a missing
 * Idempotency-Key can never silently drop out of a request.
 * @returns {[string, string][]}
 */
function headerEntries(source, label) {
  if (source === undefined) return [];
  let pairs;
  if (typeof Headers !== 'undefined' && source instanceof Headers) pairs = [...source.entries()];
  else if (isPlainObject(source)) pairs = Object.entries(source);
  else throw invalid(`${label} must be an object of header names and values.`);

  return pairs.map(([name, value]) => {
    if (typeof value === 'string') return [name, value];
    if (typeof value === 'number' && Number.isFinite(value)) return [name, String(value)];
    throw invalid(`${label}: the value of header "${String(name).slice(0, 60)}" must be a string or a number.`);
  });
}

function applyHeaders(headers, entries, label) {
  for (const [name, value] of entries) {
    try {
      headers.set(name, value);
    } catch (cause) {
      // an invalid header name, or a value with characters a header can not carry (for example a line break)
      throw invalid(`${label}: invalid header "${String(name).slice(0, 60)}".`, cause);
    }
  }
}

function isJsonContentType(contentType) {
  return typeof contentType === 'string' && /^\s*(application|text)\/([a-z0-9.+-]+\+)?json\b/i.test(contentType);
}

function isPassThroughBody(body) {
  return (
    typeof body === 'string' ||
    (typeof FormData !== 'undefined' && body instanceof FormData) ||
    (typeof Blob !== 'undefined' && body instanceof Blob) ||
    (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) ||
    body instanceof ArrayBuffer ||
    ArrayBuffer.isView(body)
  );
}

/** @returns {{ body: BodyInit | undefined, json: boolean }} */
function prepareBody(body, method) {
  if (body === undefined || body === null) return { body: undefined, json: false };
  if (method === 'GET' || method === 'HEAD') throw invalid(`${method} requests can not have a body.`);
  if (isPassThroughBody(body)) return { body, json: false };
  if (isPlainObject(body) || Array.isArray(body)) {
    try {
      return { body: JSON.stringify(body), json: true };
    } catch (cause) {
      // e.g. a circular structure or a BigInt (money must stay a string)
      throw invalid('body can not be converted to JSON.', cause);
    }
  }
  throw invalid('body must be a plain object, an array, FormData, Blob, URLSearchParams or a string.');
}

function acceptFor(parseAs) {
  if (parseAs === 'blob') return '*/*';
  if (parseAs === 'text') return 'text/plain, */*;q=0.5';
  return 'application/json';
}

function checkTimeout(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX_TIMEOUT_MS) {
    throw invalid(`${label} must be a number of milliseconds between 0 and ${MAX_TIMEOUT_MS} (0 turns the timeout off).`);
  }
  return value;
}

function isAbortSignalLike(signal) {
  return typeof signal === 'object' && signal !== null && typeof signal.aborted === 'boolean' && typeof signal.addEventListener === 'function';
}

async function readErrorBody(response) {
  let text;
  try {
    text = await response.text();
  } catch (error) {
    if (error?.name === 'AbortError' || error?.name === 'TimeoutError') throw error;
    return { json: undefined }; // an unreadable error body is the same as no body
  }
  if (!isJsonContentType(response.headers.get('Content-Type')) || text.length > MAX_ERROR_BODY_CHARS) {
    return { json: undefined };
  }
  try {
    return { json: JSON.parse(text) };
  } catch {
    return { json: undefined };
  }
}

/**
 * What to report when the request was stopped: a timeout stays a timeout, a manual abort is an abort.
 * @param {AbortSignal | undefined} callerSignal the signal of the caller
 * @param {boolean} timedOut true when our own timer fired
 * @param {unknown} [error] what fetch rejected with
 */
function stopReason(callerSignal, timedOut, error) {
  if (timedOut) return new DOMException('The operation timed out.', 'TimeoutError');
  if (callerSignal?.reason?.name === 'TimeoutError') return callerSignal.reason; // the caller used AbortSignal.timeout()
  if (error?.name === 'AbortError' || error?.name === 'TimeoutError') return error;
  return new DOMException('The operation was aborted.', 'AbortError');
}

async function readSuccess(response, { method, parseAs }) {
  const requestId = cleanRequestId(response.headers.get('X-Request-Id'));
  const result = (data) => ({ data, status: response.status, headers: response.headers, requestId });

  if (response.status === 204 || response.status === 205 || method === 'HEAD') return result(null);
  if (parseAs === 'blob') return result(await response.blob());

  const text = await response.text();
  if (parseAs === 'text') return result(text);
  if (text.trim() === '') return result(null);

  const jsonResponse = isJsonContentType(response.headers.get('Content-Type'));
  if (parseAs === 'json' || jsonResponse) {
    try {
      return result(JSON.parse(text));
    } catch (cause) {
      throw new AppError('Respons dari server tidak dapat dibaca.', {
        status: response.status,
        code: ERROR_CODES.INVALID_RESPONSE,
        requestId,
        // a write that was answered with an unreadable body may well have been done (FE guide §12.3)
        outcomeUncertain: isOutcomeUncertain({ code: ERROR_CODES.INVALID_RESPONSE, method, status: response.status }),
        cause,
      });
    }
  }
  return result(text); // "auto" and the server did not say JSON: hand the text over unchanged
}

/**
 * Create an HTTP client bound to one API base.
 *
 * @param {object} options
 * @param {string} options.baseUrl trusted API base, e.g. "/api/v1"
 * @param {typeof fetch} [options.fetch] defaults to the global fetch (looked up on every request)
 * @param {Record<string, string | number> | Headers} [options.headers] default headers for every request
 * @param {RequestCredentials} [options.credentials]
 * @param {number} [options.timeoutMs=30000] default timeout for every request (0 turns it off)
 * @throws {AppError} INVALID_REQUEST when an option is not valid
 */
export function createHttpClient({ baseUrl, fetch: fetchImpl, headers: defaultHeaders, credentials, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const base = checkBaseUrl(baseUrl);
  const defaultEntries = headerEntries(defaultHeaders, 'default headers');
  applyHeaders(new Headers(), defaultEntries, 'default headers'); // fail now, not on the first request
  if (credentials !== undefined && !CREDENTIALS_MODES.has(credentials)) throw invalid('credentials must be "omit", "same-origin" or "include".');
  const clientTimeoutMs = checkTimeout(timeoutMs, 'timeoutMs');

  /** Validate everything about a call before anything is sent. Throws only AppError. */
  function prepare(method, path, options) {
    try {
      if (options === undefined) options = {};
      else if (options === null || typeof options !== 'object' || Array.isArray(options)) throw invalid('options must be an object.');

      const { query, headers, body, signal, parseAs = 'auto', credentials: requestCredentials, timeoutMs: requestTimeoutMs } = options;
      const verb = typeof method === 'string' ? method.toUpperCase() : '';
      if (!METHODS.has(verb)) throw invalid(`Unsupported HTTP method "${String(method).slice(0, 20)}".`);
      if (!PARSE_MODES.has(parseAs)) throw invalid(`Unsupported parseAs "${String(parseAs).slice(0, 20)}".`);
      if (signal !== undefined && !isAbortSignalLike(signal)) throw invalid('signal must be an AbortSignal.');
      if (requestCredentials !== undefined && !CREDENTIALS_MODES.has(requestCredentials)) {
        throw invalid('credentials must be "omit", "same-origin" or "include".');
      }
      const timeout = requestTimeoutMs === undefined ? clientTimeoutMs : checkTimeout(requestTimeoutMs, 'timeoutMs');

      const url = joinUrl(base, path, query);
      const prepared = prepareBody(body, verb);
      const send = fetchImpl ?? globalThis.fetch;
      if (typeof send !== 'function') throw invalid('fetch is not available in this environment.');

      const requestHeaders = new Headers();
      applyHeaders(requestHeaders, defaultEntries, 'default headers');
      applyHeaders(requestHeaders, headerEntries(headers, 'headers'), 'headers');
      if (!requestHeaders.has('Accept')) requestHeaders.set('Accept', acceptFor(parseAs));
      requestHeaders.set('X-Error-Status', 'header'); // an error then arrives as 200 with its status in this header: the browser prints every 4xx and 5xx in the console
      if (prepared.json && !requestHeaders.has('Content-Type')) requestHeaders.set('Content-Type', 'application/json');

      const init = { method: verb, headers: requestHeaders, redirect: 'error' }; // the API never redirects: a proxy that does is a fault, not an answer
      if (prepared.body !== undefined) init.body = prepared.body;
      const useCredentials = requestCredentials ?? credentials;
      if (useCredentials) init.credentials = useCredentials;

      return { url, init, send, verb, parseAs, callerSignal: signal, timeout };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw invalid('The request could not be prepared.', error);
    }
  }

  /**
   * @param {string} method
   * @param {string} path
   * @param {RequestOptions} [options]
   * @returns {Promise<HttpResult>}
   * @throws {AppError}
   */
  async function request(method, path, options) {
    const { url, init, send, verb, parseAs, callerSignal, timeout } = prepare(method, path, options);

    // An already aborted signal never reaches the network, so the outcome of a write is NOT uncertain.
    if (callerSignal?.aborted) {
      throw normalizeError(stopReason(callerSignal, false), { method: verb, transport: true, sent: false });
    }

    // With a timeout the request gets its own signal that follows the caller's signal, so neither can be lost.
    let timer = null;
    let timedOut = false;
    let onCallerAbort = null;
    if (timeout > 0) {
      const controller = new AbortController();
      if (callerSignal) {
        onCallerAbort = () => controller.abort(callerSignal.reason);
        callerSignal.addEventListener('abort', onCallerAbort, { once: true });
      }
      timer = setTimeout(() => {
        if (controller.signal.aborted) return;
        timedOut = true;
        controller.abort(new DOMException('The operation timed out.', 'TimeoutError'));
      }, timeout);
      init.signal = controller.signal;
    } else if (callerSignal) {
      init.signal = callerSignal;
    }

    try {
      const response = await send(url, init);
      const errorStatus = response.ok ? Number(response.headers.get('X-Error-Status')) : response.status;
      if (errorStatus) {
        const { json } = await readErrorBody(response);
        throw createApiError({ status: errorStatus, headers: response.headers, json, method: verb });
      }
      return await readSuccess(response, { method: verb, parseAs });
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (timedOut || callerSignal?.aborted) {
        throw normalizeError(stopReason(callerSignal, timedOut, error), { method: verb, transport: true });
      }
      throw normalizeError(error, { method: verb, transport: true });
    } finally {
      if (timer !== null) clearTimeout(timer);
      if (onCallerAbort) callerSignal.removeEventListener('abort', onCallerAbort);
    }
  }

  /** Put the body into the options. Options that are not an object are passed on so that request() rejects them. */
  function withBody(options, body) {
    if (options === undefined) return { body };
    return isPlainObject(options) ? { ...options, body } : options;
  }

  return {
    request,
    get: (path, options) => request('GET', path, options),
    post: (path, body, options) => request('POST', path, withBody(options, body)),
    put: (path, body, options) => request('PUT', path, withBody(options, body)),
    patch: (path, body, options) => request('PATCH', path, withBody(options, body)),
    delete: (path, options) => request('DELETE', path, options),
  };
}

/**
 * The client of the running app: base URL from the validated configuration.
 * @param {{ fetch?: typeof fetch, timeoutMs?: number }} [options]
 */
export function getHttpClient(options = {}) {
  return createHttpClient({ baseUrl: getConfig().apiBaseUrl, ...options });
}
