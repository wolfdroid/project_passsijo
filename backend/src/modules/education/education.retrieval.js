/**
 * The knowledge source: the Markdown files in backend/education-content/, read once at startup,
 * split into one chunk per "##" section and kept in memory.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { rankChunks } from './education.rules.js';

const CONTENT_DIR = new URL('../../../education-content/', import.meta.url);
export const CONTENT_FILES = Object.freeze(['simulator-rules.md', 'investing-basics.md']);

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

/** The chunks of one file. Unfilled placeholders are left out, so they never reach a user. */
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
      const sectionTitle = heading.trim();
      const body = rest.join('\n').replace(PLACEHOLDER, '').trim();
      return { ...document, sectionTitle, body, searchText: `${sectionTitle} ${body}` };
    })
    .filter((chunk) => chunk.body);
}

/**
 * Loads every content file. A missing or unreadable file stops the startup.
 * @returns {{ chunks: object[], search: (groups: string[][], options: object) => object[] }}
 */
export function createEducationRetrieval({ logger, directory = CONTENT_DIR, files = CONTENT_FILES } = {}) {
  const chunks = files.flatMap((name) => {
    const path = fileURLToPath(new URL(name, directory));
    const raw = readFileSync(path, 'utf8');
    if (raw.match(PLACEHOLDER)) logger?.warn({ event: 'education_content_placeholder', file: name });
    return parseDocument(raw);
  });
  return { chunks, search: (groups, options) => rankChunks(groups, chunks, options) };
}
