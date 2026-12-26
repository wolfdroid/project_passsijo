/**
 * Builds the real Express app with fake repositories, a fake database and a fixed clock.
 *
 * Usage:
 *   const t = await buildTestApp();
 *   await request(t.app).get('/health/live');
 *   t.clock.advance(16 * 60 * 1000);          // move time forward
 *   t.store.data.users[0].status = 'SUSPENDED'; // change data directly
 *   t.mailer.codeFor('budi');                   // the last sign-in code e-mailed to budi
 *   buildTestApp({ repositories: { support } }) // a fake of a repository that fakeRepositories.js does not have
 */
import { createApp } from '../../src/app.js';
import { createReadiness } from '../../src/modules/health/health.routes.js';
import { createServices } from '../../src/services.js';
import { createFixedClock } from '../../src/shared/clock.js';
import { createSilentLogger } from '../../src/shared/logger.js';
import { createFakeDb } from './fakeDb.js';
import { createFakeRepositories, createStore } from './fakeRepositories.js';
import { createFakeMailer, useMailer } from './signIn.js';
import { testConfig } from './testConfig.js';

export const DEMO_PASSWORD = 'correct-horse-battery-staple';

export async function buildTestApp({ configOverrides = {}, now = '2026-12-02T03:00:10.000Z', ready = true, logger = createSilentLogger(), repositories = {}, fetchImpl } = {}) {
  const config = testConfig(configOverrides);
  const clock = createFixedClock(now);
  const store = createStore();
  const db = createFakeDb(store);
  const mailer = createFakeMailer();
  const services = createServices({ config, db, clock, logger, repositories: { ...createFakeRepositories(store), ...repositories }, mailer, fetchImpl });

  // Give every demo user the same password (like scripts/seed-dev.js does).
  const hash = await services.passwords.hash(DEMO_PASSWORD);
  for (const user of store.data.users) user.passwordHash = hash;

  const readiness = createReadiness();
  readiness.setReady(ready);
  const app = createApp({ config, logger, db, readiness, services });
  useMailer(app, mailer);
  return { app, config, clock, store, db, readiness, services, mailer };
}
