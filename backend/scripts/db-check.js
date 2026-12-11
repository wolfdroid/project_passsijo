/**
 * `npm run db:check` — checks the database connection and schema version, then exits.
 *
 * Prints only safe facts (user name, connect string, counts). Never prints the password.
 * Exit code 0 = everything fine, 1 = a problem (the message says what to do).
 */
import { loadConfig } from '../src/config.js';
import { createDatabase } from '../src/db/oracle.js';
import { checkSchema } from '../src/db/schemaCheck.js';
import { createSilentLogger } from '../src/shared/logger.js';

async function main() {
  const config = loadConfig(process.env);
  console.log(`Connecting as ${config.db.user} to ${config.db.connectString} ...`);
  const db = await createDatabase(config.db, createSilentLogger());
  try {
    const { schema, tableCount } = await db.withConnection(async (connection) => {
      const tables = await connection.execute(`SELECT COUNT(*) AS n FROM user_tables WHERE table_name LIKE 'BNS\\_%' ESCAPE '\\'`);
      return { schema: await checkSchema(connection), tableCount: Number(tables.rows[0].N) };
    });
    console.log(`Connected. BNS_ tables found: ${tableCount}`);
    if (!schema.ok) {
      console.error(`Schema does not match version ${schema.version} that this code expects.`);
      if (schema.missing.length) console.error(`Missing: ${schema.missing.join(', ')}`);
      if (schema.different.length) console.error(`Different: ${schema.different.join('; ')}`);
      console.error('Fix: rebuild the database with database_template/db/00-run-all.sql');
      process.exitCode = 1;
      return;
    }
    console.log('Schema check passed.');
  } finally {
    await db.close(0);
  }
}

main().catch((error) => {
  console.error(`Database check failed: ${error.code ?? ''} ${error.message}`.trim());
  process.exitCode = 1;
});
