/**
 * Signing in from tests, now that sign-in can need an e-mailed code (slice E1).
 *
 * - `createFakeMailer()` stands in for shared/mailer.js and keeps every message, so a test can
 *   read the code that was "sent".
 * - `testDeviceKey(name)` gives each test user the same device key every time, so after the
 *   first sign-in the device is trusted and later sign-ins need no code (staff always need one).
 * - `useMailer(app, mailer)` tells the helpers which fake mailer an app sends with (buildTestApp
 *   and createOracleTestApp do this).
 * - `signIn(app, { username, password })` does the whole sign-in: POST /auth/login,
 *   and when the answer is 202, reads the code from the fake mailbox and sends it to
 *   POST /auth/login/verify. It returns the final 200 response.
 */
import { createHash } from 'node:crypto';
import request from 'supertest';

const CODE_LINE = /^ {4}(\d{6})$/m;
const mailers = new WeakMap();

/** Remembers the fake mailer of a test app, so `signIn(app, ...)` can read its codes. */
export function useMailer(app, mailer) {
  mailers.set(app, mailer);
}

/** The fake mailer of a test app. */
export function mailerOf(app) {
  const mailer = mailers.get(app);
  if (!mailer) throw new Error('This app has no fake mailer: build it with buildTestApp() or createOracleTestApp().');
  return mailer;
}

/** A mailer that keeps messages instead of sending them. `failNext()` makes the next send fail. */
export function createFakeMailer() {
  const sent = [];
  let failuresLeft = 0;
  return {
    sent,
    async send(message) {
      if (failuresLeft > 0) {
        failuresLeft -= 1;
        throw Object.assign(new Error('SMTP is down (test)'), { code: 'ECONNECTION' });
      }
      sent.push(message);
      return { messageId: message.messageId };
    },
    failNext(times = 1) {
      failuresLeft += times;
    },
    /** The code in the newest sign-in e-mail for this user name (the e-mail greets the user by name). */
    codeFor(username) {
      const message = sent.findLast((m) => m.text.includes(`Halo ${username},`) && CODE_LINE.test(m.text));
      if (!message) throw new Error(`No sign-in code e-mail was sent to ${username}.`);
      return message.text.match(CODE_LINE)[1];
    },
  };
}

/** A stable, valid device key (43 base64url characters) for a test user or test device name. */
export const testDeviceKey = (name) => createHash('sha256').update(`bions-test-device:${name}`).digest('base64url');

/** The Cookie header a browser would send with its device key. */
export const deviceCookie = (deviceKey) => `bions_device=${deviceKey}`;

/**
 * Starts a sign-in (step 1 only). Mobile sends the device key in the body, a browser in its cookie.
 * @returns the supertest response: 200 (trusted device) or 202 (a code was e-mailed)
 */
export function startSignIn(app, { username, password, clientType = 'MOBILE', deviceKey = testDeviceKey(username), deviceLabel }) {
  const body = { username, password, clientType };
  if (clientType === 'MOBILE') body.deviceKey = deviceKey;
  if (deviceLabel) body.deviceLabel = deviceLabel;
  const req = request(app).post('/api/v1/auth/login');
  if (clientType === 'WEB' && deviceKey) req.set('Cookie', deviceCookie(deviceKey));
  return req.send(body);
}

/**
 * Signs in completely and returns the final 200 response (body: accessToken, user, ...).
 * The response also gets `codeRequired: true|false`, telling whether a code was needed.
 * @param {object} app  an app from buildTestApp() or createOracleTestApp()
 */
export async function signIn(app, { username, password, clientType = 'MOBILE', deviceKey = testDeviceKey(username), deviceLabel }) {
  const first = await startSignIn(app, { username, password, clientType, deviceKey, deviceLabel });
  if (first.status === 200) return Object.assign(first, { codeRequired: false });
  if (first.status !== 202) {
    throw new Error(`Sign-in of ${username} answered ${first.status}: ${JSON.stringify(first.body)}`);
  }
  const code = mailerOf(app).codeFor(username);
  const verify = request(app).post('/api/v1/auth/login/verify');
  if (clientType === 'WEB') verify.set('Cookie', deviceCookie(deviceKey));
  const second = await verify.send({ challengeId: first.body.challengeId, code, ...(clientType === 'MOBILE' ? { deviceKey } : {}) });
  if (second.status !== 200) {
    throw new Error(`Code check of ${username} answered ${second.status}: ${JSON.stringify(second.body)}`);
  }
  return Object.assign(second, { codeRequired: true });
}
