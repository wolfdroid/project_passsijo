/**
 * A very small JSON logger.
 *
 * Every log line is one JSON object on stdout, for example:
 *   {"time":"2026-12-02T07:00:00.000Z","level":"info","event":"server_started","port":3000}
 *
 * Secret-looking fields (passwords, tokens, cookies, ...) are replaced with "[REDACTED]" before
 * writing, so a careless log call cannot leak them.
 */

import { currentRequestId } from './requestContext.js';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

// Field names that must never be written to the log (compared in lower case).
const SECRET_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'token',
  'accesstoken',
  'refreshtoken',
  'authorization',
  'cookie',
  'secret',
  'jwtsecret',
  'jwtprevioussecret',
  'pass', // Nodemailer's auth.pass (SMTP password)
  'smtppassword',
  'apikey',
  'x-goog-api-key',
]);

/** Returns a copy of `value` with secret fields replaced. Handles nested objects and arrays. */
export function redact(value, depth = 0) {
  if (value === null || typeof value !== 'object' || depth > 5) return value;
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  const copy = {};
  for (const [key, item] of Object.entries(value)) {
    copy[key] = SECRET_KEYS.has(key.toLowerCase()) ? '[REDACTED]' : redact(item, depth + 1);
  }
  return copy;
}

/**
 * Creates a logger.
 * @param {{ level?: string, bindings?: object, write?: (line: string) => void }} options
 *   `bindings` are fields added to every line (for example a request id).
 *   `write` lets tests capture the output.
 */
export function createLogger({ level = 'info', bindings = {}, write = (line) => process.stdout.write(`${line}\n`) } = {}) {
  const minimum = LEVELS[level] ?? LEVELS.info;

  function log(lineLevel, fields) {
    if (LEVELS[lineLevel] < minimum) return;
    // Inside a request, the line carries its id unless the caller already gave one.
    const requestId = currentRequestId();
    const entry = { time: new Date().toISOString(), level: lineLevel, ...(requestId ? { requestId } : {}), ...bindings, ...redact(fields) };
    try {
      write(JSON.stringify(entry));
    } catch {
      // Logging must never crash the request that called it.
    }
  }

  return {
    debug: (fields) => log('debug', fields),
    info: (fields) => log('info', fields),
    warn: (fields) => log('warn', fields),
    error: (fields) => log('error', fields),
    /** A logger that adds `extra` fields to every line. */
    child: (extra) => createLogger({ level, bindings: { ...bindings, ...extra }, write }),
  };
}

/** A logger that writes nothing. Used by tests. */
export function createSilentLogger() {
  return createLogger({ write: () => {} });
}
