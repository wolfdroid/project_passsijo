/**
 * `node src/selfCheck.js`: checks that this install has what the API and the worker need at run
 * time, without a database. CI runs it inside the built image (developer guide 19.1: "ensure
 * required runtime assets are copied; test PDF generation from the actual image").
 *
 * Checks: the time zone, bcrypt's native binding, oracledb in Thin mode, the OpenAPI file, a
 * real PDF confirmation, and that the file storage folder is writable.
 * Prints one line per check. Exit code 0 = all passed, 1 = something is missing.
 */
import bcrypt from 'bcrypt';
import oracledb from 'oracledb';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import YAML from 'yaml';
import { renderConfirmation } from './modules/documents/documents.render.js';

let failed = 0;

async function check(name, work) {
  try {
    const detail = await work();
    console.log(`ok   ${name}${detail ? `: ${detail}` : ''}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error.message}`);
  }
}

await check('node', () => process.versions.node);

await check('time zone', () => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (process.env.TZ && !['UTC', 'Etc/UTC'].includes(process.env.TZ)) throw new Error(`TZ is ${process.env.TZ}, must be UTC`);
  return `${process.env.TZ ?? '(not set: server.js and worker.js set UTC)'} -> ${zone}`;
});

await check('bcrypt (native binding)', async () => {
  const hash = await bcrypt.hash('self-check', 4);
  if (!(await bcrypt.compare('self-check', hash))) throw new Error('hash does not match');
  return 'hash and compare work';
});

await check('oracledb', () => {
  if (!oracledb.thin) throw new Error('not in Thin mode');
  return `${oracledb.versionString}, Thin mode`;
});

await check('OpenAPI file', () => {
  const spec = YAML.parse(readFileSync(new URL('../docs/openapi.yaml', import.meta.url), 'utf8'));
  return `openapi ${spec.openapi}, ${Object.keys(spec.paths ?? {}).length} paths`;
});

await check('PDF confirmation', async () => {
  const sen = (rupiah) => BigInt(Math.round(rupiah * 100));
  const pdf = await renderConfirmation({
    language: 'en',
    holder: 'self.check',
    accountId: 1,
    accountLabel: null,
    paperRunId: 1,
    versionNo: 1,
    templateVersion: 'SIM-DOC-1',
    cutoffAt: '2026-12-03T09:00:00.000Z',
    order: { orderId: 1, side: 'BUY', orderType: 'LIMIT', timeInForce: 'DAY', quantity: 100, limitPrice: '5000.00', status: 'FILLED', submittedAt: '2026-12-03T02:00:00.000Z' },
    instrument: { symbol: 'TEST', name: 'Self check' },
    fills: [{ executedAt: '2026-12-03T02:05:00.000Z', quantity: 100, priceMinor: sen(5000), feeMinor: sen(750) }],
    charges: { BROKER: sen(750) },
  });
  if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('the output is not a PDF');
  return `${pdf.length} bytes`;
});

await check('file storage is writable', async () => {
  const root = resolve(process.env.FILE_STORAGE_DIR || 'var/files');
  const probe = join(root, '.tmp', `self-check-${process.pid}`);
  await mkdir(join(root, '.tmp'), { recursive: true });
  await writeFile(probe, 'ok');
  await rm(probe);
  return root;
});

if (failed) {
  console.log(`Self check FAILED: ${failed} problem(s).`);
  process.exit(1);
}
console.log('Self check passed.');
