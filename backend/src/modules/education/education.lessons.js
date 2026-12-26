/**
 * BIONS's own lessons: the Markdown files in backend/education-content/, read once at startup, split
 * into one lesson per "##" section and kept in memory. Staff add more as research (research.routes.js).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const CONTENT_DIR = new URL('../../../education-content/', import.meta.url);
// One file per official page, because the source link belongs to the file. The order is what goes first when the room runs out.
export const CONTENT_FILES = Object.freeze([
  'simulator-rules.md',
  'idx-saham.md',
  'idx-reksa-dana.md',
  'ojk-instrumen-pasar-modal.md',
  'ojk-saham-dan-obligasi.md',
  'ojk-pasar-perdana.md',
  'ojk-rekening-saham.md',
  'ojk-hak-dan-kewajiban.md',
  'uu-perseroan-terbatas.md',
  'ojk-bias-psikologi.md',
  'ojk-diversifikasi.md',
  'ojk-risiko-investasi.md',
  'ojk-dasar-berinvestasi.md',
  'ojk-investasi-ilegal.md',
  'idx-perlindungan-investor.md',
  'ojk-strategi-dan-analisis.md',
  'idx-rasio-keuangan.md',
  'ojk-saham-tidak-wajar.md',
  'ojk-delisting.md',
  'ojk-perhitungan-saham.md',
  'idx-saham-syariah.md',
  'idx-kriteria-saham-syariah.md',
  'idx-transaksi-syariah.md',
  'idx-short-selling.md',
]);

// "[...]" text the content team still has to fill in. A Markdown link "[text](url)" is not one.
const PLACEHOLDER = /\[[^\]]*\](?!\()/g;

/** Splits a file into its front matter ("key: value" lines between two "---") and the text. */
export function parseFrontMatter(text) {
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!match) return { meta: {}, content: text };
  const meta = {};
  for (const line of match[1].split('\n')) {
    const pair = /^(\w+):\s*(.*)$/.exec(line);
    if (!pair) continue;
    const value = pair[2].trim().replace(/^(["'])(.*)\1$/, '$2');
    meta[pair[1]] = value === 'null' || value === '' ? null : value;
  }
  return { meta, content: text.slice(match[0].length) };
}

/** The lessons of one file. Unfilled placeholders are left out, so they never reach a user. */
export function parseDocument(raw) {
  const { meta, content } = parseFrontMatter(raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'));
  const clean = (value) => (value ?? '').replace(PLACEHOLDER, '').trim() || null;
  const document = {
    sourceCode: meta.source_code,
    documentTitle: meta.title,
    publisher: clean(meta.publisher),
    versionNo: Number.parseInt(meta.version, 10) || 1,
    canonicalUrl: clean(meta.canonical_url),
  };
  return content
    .split(/^## /m)
    .slice(1)
    .map((section) => {
      const [heading, ...rest] = section.split('\n');
      return { ...document, sectionTitle: heading.trim(), body: rest.join('\n').replace(PLACEHOLDER, '').trim() };
    })
    .filter((lesson) => lesson.body);
}

/** The lessons of every content file. A missing or unreadable file stops the startup. */
export function loadLessons({ logger } = {}) {
  return CONTENT_FILES.flatMap((name) => {
    const raw = readFileSync(fileURLToPath(new URL(name, CONTENT_DIR)), 'utf8');
    if (raw.match(PLACEHOLDER)) logger?.warn({ event: 'education_content_placeholder', file: name });
    return parseDocument(raw);
  });
}
