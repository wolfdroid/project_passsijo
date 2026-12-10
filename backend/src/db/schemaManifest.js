/**
 * The schema this code expects, as a manifest: { version, tables: { TABLE: { COLUMN: TYPE } } }.
 * Made from database_template/tools/schema_v11.json by `npm run schema:manifest`; the JSON file
 * ships with the API (the Docker image has no database_template folder).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const MANIFEST_PATH = fileURLToPath(new URL('./schemaManifest.json', import.meta.url));
export const DEFINITION_PATH = fileURLToPath(new URL('../../../database_template/tools/schema_v11.json', import.meta.url));

export const readSchemaDefinition = () => JSON.parse(readFileSync(DEFINITION_PATH, 'utf8'));
export const readSchemaManifest = () => JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));

/** "app_users" with prefix "BNS_" -> "BNS_APP_USERS"; types are kept as written ("VARCHAR2(50)"). */
export function buildSchemaManifest(definition) {
  const tables = {};
  for (const table of [...definition.tables].sort((a, b) => a.name.localeCompare(b.name))) {
    const name = `${definition.prefix}${table.name}`.toUpperCase();
    tables[name] = Object.fromEntries(table.cols.map((column) => [column.name.toUpperCase(), column.type.toUpperCase().replace(/\s+/g, '')]));
  }
  return { version: definition.version, source: 'database_template/tools/schema_v11.json', tables };
}
