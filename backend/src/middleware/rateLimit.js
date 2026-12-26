/**
 * Rate limits: how often one IP address may call the sign-in routes, and how many questions one user
 * may ask the education chatbot.
 *
 * The sign-in limit is the first line of defence against password guessing. The second line is the per-account
 * lock in the database (LOGIN_MAX_FAILED_ATTEMPTS).
 *
 * Note: the counters live in this process's memory. With more than one API instance, each instance
 * counts separately; a shared store (or gateway limit) is needed before scaling out.
 */
import { rateLimit } from 'express-rate-limit';
import { AppError } from '../shared/errors.js';

export function loginRateLimit(maxPer15Minutes, { skipSuccessfulRequests = true } = {}) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: maxPer15Minutes,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // Only failed attempts count: people on one Wi-Fi share one address, and the account lock and the
    // 5 tries per code already stop guessing (counting successes locked out the 7th person in a room).
    skipSuccessfulRequests,
    // express-rate-limit already sets Retry-After to the time left in this client's window.
    handler: (_req, _res, next) => {
      next(new AppError(429, 'TOO_MANY_REQUESTS', 'Too many attempts. Please wait and try again.'));
    },
  });
}

/** Per user, not per IP (use it after `authenticate`): each question may cost a paid Gemini call. */
export function questionRateLimit(perHour) {
  return rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: perHour,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => String(req.auth.userId),
    handler: (_req, _res, next) => {
      next(new AppError(429, 'TOO_MANY_QUESTIONS', `You can ask at most ${perHour} questions per hour.`));
    },
  });
}
