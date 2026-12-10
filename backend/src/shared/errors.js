/**
 * Errors the application throws on purpose.
 *
 * Services throw an `AppError` with a stable machine code (for example `INVALID_CREDENTIALS`).
 * The central error handler turns it into the standard JSON error response. Codes stay the same
 * over time so the frontend can translate them; the `message` is only a short English hint.
 */
export class AppError extends Error {
  /**
   * @param {number} status HTTP status code
   * @param {string} code stable machine-readable code
   * @param {string} message short, safe text for the client
   * @param {object|Array} [details] extra safe information (never secrets or raw database errors)
   */
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (code, message, details) => new AppError(400, code, message, details);
export const unauthorized = (code = 'AUTH_REQUIRED', message = 'Please sign in.') => new AppError(401, code, message);
export const forbidden = (code = 'FORBIDDEN', message = 'You are not allowed to do this.') => new AppError(403, code, message);
export const notFound = (code = 'NOT_FOUND', message = 'Not found.') => new AppError(404, code, message);
export const conflict = (code, message, details) => new AppError(409, code, message, details);

/**
 * A 409 that only means "not right now": the same request, sent again unchanged, may succeed
 * (for example while an order's outcome is still being confirmed). Such an answer is never
 * stored as the final result of an Idempotency-Key.
 */
export const temporaryConflict = (code, message, details) => Object.assign(conflict(code, message, details), { temporary: true });
export const serviceUnavailable = (code, message) => new AppError(503, code, message);

/**
 * A 429 "too many in a time window". `retryAfterSeconds` becomes the Retry-After header (guide 11.3):
 * the longest the client may have to wait before the window lets it in again.
 */
export const tooManyRequests = (code, message, retryAfterSeconds, details) =>
  Object.assign(new AppError(429, code, message, details), { retryAfterSeconds });
