/**
 * Shared setup for integration tests against real Oracle.
 *
 * Reads .env.test (Jest gives each test file its own copy of process.env, so the file is parsed
 * here). Two safety switches keep the tests away from data you care about:
 *   1. INTEGRATION_DB_CONFIRM must equal DB_USER (otherwise the tests are skipped, not failed);
 *   2. DB_USER must end with "_test" (for example passsijo_test), a schema that only the tests use
 *      and that `npm run db:build:test` rebuilds at any time. Any other schema stops the run.
 */
import { existsSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { createDatabase } from '../../src/db/oracle.js';
import { createReadiness } from '../../src/modules/health/health.routes.js';
import { createServices } from '../../src/services.js';
import { systemClock } from '../../src/shared/clock.js';
import { createSilentLogger } from '../../src/shared/logger.js';
import { createFakeMailer, signIn, useMailer } from './signIn.js';

const ENV_FILE = fileURLToPath(new URL('../../.env.test', import.meta.url));
if (existsSync(ENV_FILE)) Object.assign(process.env, parseEnv(readFileSync(ENV_FILE, 'utf8')));

/** True when the integration tests are allowed to run. */
export const oracleEnabled = Boolean(process.env.DB_USER) && process.env.INTEGRATION_DB_CONFIRM === process.env.DB_USER;

if (oracleEnabled && !/_test$/i.test(process.env.DB_USER)) {
  throw new Error(
    `Integration tests refuse to run on schema "${process.env.DB_USER}": use a schema whose name ends with _test ` +
      '(see .env.test.example). The tests add users and orders, and some change shared data such as the calendar.',
  );
}

/**
 * INTEGRATION_REQUIRED=true (set in CI) turns a skip into a failure: a run that cannot reach
 * Oracle or ClamAV must not pass with green "skipped" tests.
 */
export const integrationRequired = process.env.INTEGRATION_REQUIRED === 'true';
if (integrationRequired && !oracleEnabled) {
  throw new Error('INTEGRATION_REQUIRED=true, but the Oracle settings are missing: set DB_USER and INTEGRATION_DB_CONFIRM (see .env.test.example).');
}

/** `describe` when enabled, `describe.skip` otherwise. */
export const describeOracle = oracleEnabled ? describe : describe.skip;

/** A test that needs the ClamAV scanner: skipped without CLAMAV_HOST, unless integration is required. */
export function scannerTest(name, fn, timeout) {
  if (process.env.CLAMAV_HOST) return test(name, fn, timeout);
  if (integrationRequired) return test(name, () => { throw new Error('INTEGRATION_REQUIRED=true, but CLAMAV_HOST is not set.'); });
  return test.skip(name, fn, timeout);
}

/** The password of the throwaway customers the tests register (not a secret: test schema only). */
export const TEST_CUSTOMER_PASSWORD = 'integration-test-passphrase';

/** The demo password set by `npm run seed:dev`. */
export const demoPassword = () => process.env.DEV_DEMO_PASSWORD;

/**
 * Builds the real app on a real pool. Call `close()` in afterAll.
 * Sign-in codes go to a fake mailer (`mailer` in the result), and the "codes per 15 minutes" limit
 * is raised, because the tests sign in far more often than a person would.
 * @param {object} [options]
 * @param {object} [options.envOverrides] settings to change for this test file (e.g. another dataset)
 * @param {object} [options.clock] a test clock shared by the API and the worker jobs
 * @param {Function} [options.fetchImpl] a fake Gemini
 */
export async function createOracleTestApp({ envOverrides = {}, clock = systemClock, scanner, fetchImpl } = {}) {
  const config = loadConfig({ ...process.env, SIGN_IN_CODES_PER_15_MIN: '1000', ...envOverrides });
  const logger = createSilentLogger();
  const db = await createDatabase(config.db, logger);
  const readiness = createReadiness();
  readiness.setReady(true);
  const mailer = createFakeMailer();
  const services = createServices({ config, db, clock, logger, mailer, scanner, fetchImpl });
  const app = createApp({ config, logger, db, readiness, services });
  useMailer(app, mailer);
  return { app, db, config, logger, services, mailer, close: () => db.close(0) };
}

/** Small helpers for calling the API as one user. */
export function apiClient(app, accessToken) {
  const auth = { Authorization: `Bearer ${accessToken}` };
  return {
    auth,
    get: (path) => request(app).get(path).set(auth),
    post: (path, body, key = randomUUID()) => request(app).post(path).set(auth).set('Idempotency-Key', key).send(body),
    put: (path, body) => request(app).put(path).set(auth).send(body),
    patch: (path, body) => request(app).patch(path).set(auth).send(body),
    delete: (path) => request(app).delete(path).set(auth),
  };
}

/**
 * Registers a brand-new customer (unique name and e-mail) and signs in, with the e-mailed code
 * because the device is new. Returns the access token.
 * By default the customer also accepts the current terms and completes the risk profile, which an
 * account application needs (slice C3); pass `{ acceptTerms: false }` and/or
 * `{ riskProfile: false }` to get a customer who has done neither yet.
 */
export async function newCustomer(app, { acceptTerms = true, riskProfile = acceptTerms } = {}) {
  const username = `it.${Date.now().toString(36)}.${Math.floor(Math.random() * 1e6)}`;
  const password = TEST_CUSTOMER_PASSWORD;
  const email = `${username}@it.bions.test`;
  await request(app).post('/api/v1/auth/register').send({ username, password, email }).expect(201);
  const login = await signIn(app, { username, password });
  const accessToken = login.body.accessToken;
  if (acceptTerms) await acceptCurrentTerms(app, accessToken);
  if (riskProfile) await completeRiskProfile(app, accessToken);
  return { username, password, email, accessToken, userId: login.body.user.userId };
}

/** Answers for the current questionnaire that give a MODERATE profile (score 50). */
export const MODERATE_ANSWERS = Object.freeze({ q1: 'B', q2: 'B', q3: 'B', q4: 'B', q5: 'B' });

/** Answers the current risk questionnaire (slice C3) and returns the result. */
export async function completeRiskProfile(app, accessToken, answers = MODERATE_ANSWERS) {
  const auth = { Authorization: `Bearer ${accessToken}` };
  const questionnaire = await request(app).get('/api/v1/risk-questionnaire').set(auth).expect(200);
  const res = await request(app)
    .post('/api/v1/risk-assessments')
    .set(auth)
    .send({ questionnaireVersion: questionnaire.body.questionnaireVersion, answers });
  if (![200, 201].includes(res.status)) throw new Error(`risk profile failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

/**
 * Opens the customer's paper account through an application (slice C3) and returns the account
 * part of the answer ({ accountId, activeRun: { paperRunId, ... }, ... }).
 */
export async function openPaperAccount(api, { label, key } = {}) {
  const res = await api.post('/api/v1/applications', label === undefined ? {} : { accountLabel: label }, key);
  if (res.status !== 201) throw new Error(`application failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.account;
}

/** Accepts the current version of the terms (TERMS_ACCEPTANCE) for the signed-in user. */
export async function acceptCurrentTerms(app, accessToken) {
  const auth = { Authorization: `Bearer ${accessToken}` };
  const consents = await request(app).get('/api/v1/me/consents').set(auth).expect(200);
  const terms = consents.body.data.find((c) => c.purposeCode === 'TERMS_ACCEPTANCE');
  await request(app).post('/api/v1/me/consents').set(auth).send({ purposeCode: 'TERMS_ACCEPTANCE', version: terms.version, action: 'ACCEPT' }).expect(201);
}
