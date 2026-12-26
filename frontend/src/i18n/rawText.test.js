// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { rawTextIn } from '../../tools/rawText.js';

const root = join(import.meta.dirname, '..', '..');
const walk = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));
const rel = (p) => relative(root, p).split(sep).join('/');
const screens = walk(join(root, 'src'))
  .map(rel)
  .filter((p) => p.endsWith('.jsx') && !p.endsWith('.test.jsx') && !p.startsWith('src/test/') && !p.startsWith('src/mocks/'));
const found = (file) => rawTextIn(readFileSync(join(root, file), 'utf8'));

describe('every screen takes its words from src/i18n', () => {
  it('no screen writes words itself: they are in a messages.js, in Indonesian and English', () => {
    const problems = screens.flatMap((file) => found(file).map(({ line, text }) => `${file}:${line}  ${text}`));
    expect(problems, 'Put these words in the messages.js of the folder and use t(key) (src/i18n/README.md)').toEqual([]);
  });

  it('finds words in text and in the props a person reads, and not in class names or keys', () => {
    const source = `export const A = () => <div className="text-ink" data-x="abc"><p>Halo</p><b aria-label="Tutup" /><i title={'Judul'} />{t('key')} · BIONS<Button loadingLabel="Memuat…" /></div>;`;
    expect(rawTextIn(source).map(({ text }) => text)).toEqual(['Halo', 'aria-label="Tutup"', 'title="Judul"', 'loadingLabel="Memuat…"']);
  });
});
