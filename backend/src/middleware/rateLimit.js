/**
 * Limits how often one IP address may call the sign-in routes.
 *
 * This is the first line of defence against password guessing. The second line is the per-account
 * lock in the database (LOGIN_MAX_FAILED_ATTEMPTS).
 *
 * Note: the counter lives in this process's memory. With more than one API instance, each instance
 * counts separately; a shared store (or gateway limit) is needed before scaling out.
 */
import { rateLimit } from 'express-rate-limit';
import { AppError } from '../shared/errors.js';

export function loginRateLimit(maxPer15Minutes) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: maxPer15Minutes,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // express-rate-limit already sets Retry-After to the time left in this client's window.
    handler: (_req, _res, next) => {
      next(new AppError(429, 'TOO_MANY_REQUESTS', 'Too many attempts. Please wait and try again.'));
    },
  });
}
