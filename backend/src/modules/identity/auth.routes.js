/**
 * Routes for signing in and out, and for the signed-in user's profile.
 *
 *   POST /api/v1/auth/register       public, rate-limited
 *   POST /api/v1/auth/login          public, rate-limited; 200 tokens, or 202 when a code was e-mailed
 *   POST /api/v1/auth/login/verify   public, rate-limited; the e-mailed code (slice E1)
 *   POST /api/v1/auth/refresh        public (needs a refresh token), origin-checked, rate-limited
 *   POST /api/v1/auth/logout         signed in, origin-checked
 *   POST /api/v1/auth/password       signed in, origin-checked, rate-limited; ends every other session
 *   POST /api/v1/auth/password/forgot  public, rate-limited; e-mails a code to a customer, and answers the same for an unknown address
 *   POST /api/v1/auth/password/reset   public, rate-limited; that code and the new password; ends every session
 *   GET  /api/v1/me                  signed in
 */
import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { loginRateLimit } from '../../middleware/rateLimit.js';
import { requireAllowedOrigin } from '../../middleware/requireAllowedOrigin.js';
import {
  changePasswordBodySchema,
  emptyBodySchema,
  forgotPasswordBodySchema,
  loginBodySchema,
  refreshBodySchema,
  registerBodySchema,
  resetPasswordBodySchema,
  verifyCodeBodySchema,
} from './auth.schemas.js';
import { REFRESH_COOKIE_NAME, readCookie } from './refreshCookie.js';

/**
 * @param {object} deps
 * @param {object} deps.controller  auth controller
 * @param {Function} deps.authenticate  middleware that requires a signed-in user
 * @param {object} deps.config
 */
export function createAuthRouter({ controller, authenticate, config }) {
  const router = Router();
  const limitSignIn = loginRateLimit(config.auth.loginRateLimitPer15Min);
  // Its own counter, successes included: a successful request here creates an account.
  const limitRegister = loginRateLimit(config.auth.loginRateLimitPer15Min, { skipSuccessfulRequests: false });
  // Every request counts: each one may send an e-mail.
  const limitForgot = loginRateLimit(config.auth.loginRateLimitPer15Min, { skipSuccessfulRequests: false });
  // Refused tokens only. The web app asks at every page load, also when nobody is signed in: without a token
  // nothing is looked up, so that does not count (it would lock out a whole Wi-Fi).
  const limitRefresh = loginRateLimit(300, { skip: (req) => !req.body?.refreshToken && !readCookie(req, REFRESH_COOKIE_NAME) });
  // Per user, not per address: who holds a stolen session cannot go on guessing from other addresses.
  const limitPassword = loginRateLimit(config.auth.loginRateLimitPer15Min, { keyGenerator: (req) => String(req.auth.userId) });
  const checkOrigin = requireAllowedOrigin(config.http.corsOrigins);

  router.post('/auth/register', limitRegister, validate({ body: registerBodySchema }), controller.register);
  router.post('/auth/login', limitSignIn, validate({ body: loginBodySchema }), controller.login);
  router.post('/auth/login/verify', limitSignIn, validate({ body: verifyCodeBodySchema }), controller.verifyCode);
  router.post('/auth/refresh', checkOrigin, limitRefresh, validate({ body: refreshBodySchema }), controller.refresh);
  router.post('/auth/logout', checkOrigin, authenticate, validate({ body: emptyBodySchema }), controller.logout);
  router.post('/auth/password', checkOrigin, authenticate, limitPassword, validate({ body: changePasswordBodySchema }), controller.changePassword);
  router.post('/auth/password/forgot', limitForgot, validate({ body: forgotPasswordBodySchema }), controller.forgotPassword);
  router.post('/auth/password/reset', limitSignIn, validate({ body: resetPasswordBodySchema }), controller.resetPassword);
  router.get('/me', authenticate, controller.me);

  return router;
}
