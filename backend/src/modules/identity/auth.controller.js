/**
 * HTTP layer for sign-in routes and GET /me.
 *
 * Controllers only translate between HTTP and the service: read the checked input from
 * `req.valid`, call the service, choose the status code, headers and cookies. Business rules live
 * in auth.service.js.
 */
import { isDeviceKey, newDeviceKey } from './device.rules.js';
import { DEVICE_COOKIE_NAME, REFRESH_COOKIE_NAME, deviceCookieOptions, readCookie, refreshCookieOptions } from './refreshCookie.js';
import { toCodeRequiredResponse, toProfileResponse, toTokenResponse, toUserResponse } from './auth.mapper.js';

export function createAuthController({ authService, config }) {
  const secure = config.auth.secureCookies;

  /** Browser clients keep the refresh token in an HttpOnly cookie. */
  const setRefreshCookie = (res, result) =>
    res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, refreshCookieOptions({ secure, expiresAt: new Date(result.refreshTokenExpiresAt) }));

  const clearRefreshCookie = (res) => res.clearCookie(REFRESH_COOKIE_NAME, { ...refreshCookieOptions({ secure }), expires: undefined });

  const setDeviceCookie = (res, deviceKey) => res.cookie(DEVICE_COOKIE_NAME, deviceKey, deviceCookieOptions({ secure }));

  const clearDeviceCookie = (res) => res.clearCookie(DEVICE_COOKIE_NAME, { ...deviceCookieOptions({ secure }), maxAge: undefined });

  return {
    /** POST /auth/register */
    async register(req, res) {
      const user = await authService.register(req.valid.body);
      res.status(201).json(toUserResponse(user));
    },

    /**
     * POST /auth/login: 200 with tokens on a trusted device, or 202 when a code was e-mailed.
     * A browser without a valid device cookie gets a new device key in that cookie.
     */
    async login(req, res) {
      const body = req.valid.body;
      const isWeb = body.clientType === 'WEB';
      const cookieKey = readCookie(req, DEVICE_COOKIE_NAME);
      const deviceKey = isWeb ? (isDeviceKey(cookieKey) ? cookieKey : newDeviceKey()) : body.deviceKey;

      let result;
      try {
        result = await authService.login({ ...body, deviceKey }, { requestId: req.id });
      } catch (error) {
        // A removed device: drop the browser's key, so the next sign-in starts with a new one.
        if (isWeb && error.code === 'DEVICE_REVOKED') clearDeviceCookie(res);
        throw error;
      }

      res.setHeader('Cache-Control', 'no-store');
      if (isWeb) setDeviceCookie(res, deviceKey);
      if (result.kind === 'CODE_REQUIRED') {
        res.status(202).json(toCodeRequiredResponse(result));
        return;
      }
      if (isWeb) setRefreshCookie(res, result);
      res.status(200).json(toTokenResponse(result, { includeRefreshToken: !isWeb }));
    },

    /** POST /auth/login/verify: the code from the e-mail, from the same device. */
    async verifyCode(req, res) {
      const { challengeId, code, deviceKey: bodyKey } = req.valid.body;
      const deviceKey = bodyKey ?? readCookie(req, DEVICE_COOKIE_NAME);
      const result = await authService.verifyCode({ challengeId, code, deviceKey }, { requestId: req.id });
      const isWeb = result.clientType === 'WEB';
      if (isWeb) setRefreshCookie(res, result);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(toTokenResponse(result, { includeRefreshToken: !isWeb }));
    },

    /** POST /auth/refresh. Mobile sends the token in the body; browsers send the cookie. */
    async refresh(req, res) {
      const fromBody = req.valid.body.refreshToken;
      const refreshToken = fromBody ?? readCookie(req, REFRESH_COOKIE_NAME);
      try {
        const result = await authService.refresh({ refreshToken }, { requestId: req.id });
        if (!fromBody) setRefreshCookie(res, result);
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json(toTokenResponse(result, { includeRefreshToken: Boolean(fromBody) }));
      } catch (error) {
        // A refused token (401) also removes the now useless cookie. Any other failure, such as a short database
        // outage (503), says nothing about the token: the cookie stays, so the browser can try again.
        if (!fromBody && error.status === 401) clearRefreshCookie(res);
        throw error;
      }
    },

    /**
     * POST /auth/logout (needs a valid access token). The device cookie stays: the device is still
     * trusted. The refresh cookie is cleared unless it belongs to another, still active session.
     */
    async logout(req, res) {
      const { clearCookie } = await authService.logout({ sessionId: req.auth.sessionId, refreshToken: readCookie(req, REFRESH_COOKIE_NAME) });
      if (clearCookie) clearRefreshCookie(res);
      res.status(204).end();
    },

    /** POST /auth/password: this session, its cookies and its device stay as they are. */
    async changePassword(req, res) {
      const { userId, sessionId } = req.auth;
      await authService.changePassword({ userId, sessionId, ...req.valid.body }, { requestId: req.id });
      res.status(204).end();
    },

    /** POST /auth/password/forgot: the same answer whether or not the address belongs to an account. */
    async forgotPassword(req, res) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(202).json(await authService.forgotPassword(req.valid.body));
    },

    /** POST /auth/password/reset: signs nobody in; the user signs in with the new password. */
    async resetPassword(req, res) {
      await authService.resetPassword(req.valid.body, { requestId: req.id });
      res.status(204).end();
    },

    /** GET /me */
    async me(req, res) {
      const profile = await authService.getProfile(req.auth.userId);
      res.json(toProfileResponse(profile));
    },
  };
}
