import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { stockLogos } from '../src/components/atoms/stockLogos.js';

const WEB_LOGOS = new URL('../../../frontend/public/assets/logos/', import.meta.url);

test('stock logos are the same as on the web', { skip: !existsSync(WEB_LOGOS) }, () => {
  const web = Object.fromEntries(
    readdirSync(WEB_LOGOS)
      .filter((file) => file.endsWith('.svg'))
      .map((file) => [file.replace('.svg', '').toUpperCase(), readFileSync(new URL(file, WEB_LOGOS), 'utf8').trim()]),
  );
  assert.deepEqual({ ...stockLogos }, web);
});
