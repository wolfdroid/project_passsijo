/**
 * The startup schema check compares every table and column with the manifest (guide 5.1).
 */
import { existsSync } from 'node:fs';
import { columnType, compareSchema } from '../../src/db/schemaCheck.js';
import { buildSchemaManifest, DEFINITION_PATH, readSchemaDefinition, readSchemaManifest } from '../../src/db/schemaManifest.js';

const row = (table, column, type, extra = {}) => ({ TABLE_NAME: table, COLUMN_NAME: column, DATA_TYPE: type, CHAR_USED: null, ...extra });

describe('schema check', () => {
  const expected = { BNS_X: { ID: 'NUMBER', AMOUNT: 'NUMBER(15,2)', NAME: 'VARCHAR2(80)', AT: 'TIMESTAMP', DAY: 'DATE', N: 'NUMBER(10)' } };
  const good = [
    row('BNS_X', 'ID', 'NUMBER'),
    row('BNS_X', 'AMOUNT', 'NUMBER', { DATA_PRECISION: 15, DATA_SCALE: 2 }),
    row('BNS_X', 'NAME', 'VARCHAR2', { CHAR_LENGTH: 80, CHAR_USED: 'B' }),
    row('BNS_X', 'AT', 'TIMESTAMP(6)'),
    row('BNS_X', 'DAY', 'DATE'),
    row('BNS_X', 'N', 'NUMBER', { DATA_PRECISION: 10, DATA_SCALE: 0 }),
  ];

  test('the same tables and types pass', () => {
    expect(compareSchema(expected, good)).toEqual({ missing: [], different: [], extra: [] });
  });

  test('a missing column, another size or a CHAR column is reported; extra columns only listed', () => {
    const changed = good.filter((r) => r.COLUMN_NAME !== 'DAY').map((r) => (r.COLUMN_NAME === 'NAME' ? { ...r, CHAR_LENGTH: 40 } : r));
    changed.push(row('BNS_X', 'NEW_COL', 'DATE'));
    expect(compareSchema(expected, changed)).toEqual({
      missing: ['BNS_X.DAY'],
      different: ['BNS_X.NAME: expected VARCHAR2(80), found VARCHAR2(40)'],
      extra: ['BNS_X.NEW_COL'],
    });
    expect(columnType(row('T', 'C', 'VARCHAR2', { CHAR_LENGTH: 80, CHAR_USED: 'C' }))).toBe('VARCHAR2(80 CHAR)');
  });

  const definitionHere = existsSync(DEFINITION_PATH);
  (definitionHere ? test : test.skip)('the shipped manifest matches database_template/tools/schema_v11.json (run npm run schema:manifest)', () => {
    const manifest = readSchemaManifest();
    expect(manifest).toEqual(buildSchemaManifest(readSchemaDefinition()));
    expect(Object.keys(manifest.tables)).toHaveLength(118);
  });
});
