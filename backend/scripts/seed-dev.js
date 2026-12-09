/**
 * `npm run seed:dev` (or `npm run seed:test` for the test schema) — gives the demo users a
 * password so you can sign in locally and the integration tests can sign in as sim.budi.
 *
 * The database scripts create the demo users (sim.budi, sim.sari, ...) WITHOUT a password, because
 * passwords do not belong in shared SQL files. This script sets one bcrypt hash, made from
 * DEV_DEMO_PASSWORD in your local .env, for every active demo user.
 *
 * Safety:
 * - Runs only when BIONS_ENV is DEV or TEST and NODE_ENV is not production.
 * - Prints how many users changed, never the password or the hash.
 * - Safe to run again (for example after rebuilding the database).
 *
 * DEV only (slice D2): the seeded research versions also get a small generated PDF, recorded as a
 * PENDING upload, and the seeded post attachments get a generated file under their seed key (back
 * to PENDING with the true size and hash). The worker scans them with ClamAV; after a CLEAN result
 * they can be downloaded. TEST keeps them without a file (the integration tests expect that).
 */
import { loadConfig } from '../src/config.js';
import { createDatabase } from '../src/db/oracle.js';
import { attachSeedUploadFiles } from '../src/modules/files/files.fixtures.js';
import { createPasswordService } from '../src/modules/identity/passwords.js';
import { filesRepository } from '../src/modules/files/files.repository.js';
import { attachSeedResearchPdfs } from '../src/modules/research/research.fixtures.js';
import { createFileStorage } from '../src/shared/fileStorage.js';
import { createSilentLogger } from '../src/shared/logger.js';

// Demo users from database_template/tools/seed_v11.py (sim.sistem is a SYSTEM actor and never signs in).
const DEMO_USERNAMES = ['sim.budi', 'sim.rina', 'sim.sari', 'sim.support', 'sim.moderator', 'sim.analis', 'sim.editor', 'sim.admin'];

async function main() {
  const config = loadConfig(process.env);
  if (!['DEV', 'TEST'].includes(config.bionsEnv) || config.isProduction) {
    throw new Error('seed:dev only runs with BIONS_ENV=DEV or TEST and a non-production NODE_ENV.');
  }
  const password = process.env.DEV_DEMO_PASSWORD ?? '';
  const passwords = createPasswordService({ cost: config.auth.bcryptCost, minLength: config.auth.passwordMinLength });
  try {
    passwords.checkPolicy(password);
  } catch {
    throw new Error(`Set DEV_DEMO_PASSWORD in your env file (at least ${config.auth.passwordMinLength} characters, at most 72 bytes).`);
  }
  const passwordHash = await passwords.hash(password);

  const db = await createDatabase(config.db, createSilentLogger());
  try {
    const changed = await db.withTransaction(async (connection) => {
      const binds = Object.fromEntries(DEMO_USERNAMES.map((name, i) => [`u${i}`, name]));
      const result = await connection.execute(
        `UPDATE bns_app_users
            SET password_hash = :passwordHash,
                failed_login_count = 0,
                locked_until = NULL,
                password_changed_at = SYS_EXTRACT_UTC(SYSTIMESTAMP)
          WHERE status = 'ACTIVE'
            AND username IN (${DEMO_USERNAMES.map((_, i) => `:u${i}`).join(', ')})`,
        { passwordHash, ...binds },
      );
      return result.rowsAffected;
    });
    console.log(`Demo password set for ${changed} active demo user(s): ${DEMO_USERNAMES.join(', ')}.`);
    if (config.bionsEnv === 'DEV') {
      const storage = createFileStorage({ root: config.storage.root });
      const attached = await attachSeedResearchPdfs({ db, storage, filesRepository });
      console.log(`Research PDFs added for ${attached} seeded version(s); the worker scans them (needs CLAMAV_HOST).`);
      const files = await attachSeedUploadFiles({ db, storage });
      console.log(`Files written or re-recorded for ${files} seeded post attachment(s); they wait for the scan too.`);
    }
  } finally {
    await db.close(0);
  }
}

main().catch((error) => {
  console.error(`seed:dev failed: ${error.message}`);
  process.exitCode = 1;
});
