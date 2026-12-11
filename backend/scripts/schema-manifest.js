/**
 * Writes src/db/schemaManifest.json from the schema definition the database is built from
 * (database_template/tools/schema_v11.json): every table, every column and its type.
 * The API and the worker compare the database against it at startup (src/db/schemaCheck.js).
 *
 * Run after the schema changes:   npm run schema:manifest
 * A unit test fails when the manifest no longer matches the definition.
 */
import { writeFileSync } from 'node:fs';
import { buildSchemaManifest, MANIFEST_PATH, readSchemaDefinition } from '../src/db/schemaManifest.js';

const manifest = buildSchemaManifest(readSchemaDefinition());
writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Schema manifest ${manifest.version}: ${Object.keys(manifest.tables).length} tables written to ${MANIFEST_PATH}`);
