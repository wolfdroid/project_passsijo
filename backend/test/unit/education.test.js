import { readFileSync } from 'node:fs';
import { loadLessons, parseDocument } from '../../src/modules/education/education.lessons.js';
import { toExcerpt } from '../../src/modules/education/education.mapper.js';
import { gateLessons, isOutOfScope, isTrustedSource, MAX_KNOWLEDGE_CHARS } from '../../src/modules/education/education.rules.js';

const lessons = loadLessons();
const fixture = (name) => JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8')).cases;
const EVALUATION = fixture('education-evaluation');
const ANSWERABLE = [...fixture('education-seed-questions'), ...EVALUATION.filter((item) => item.category === 'ANSWERABLE')];

describe('refusal rules', () => {
  test.each([
    'saham ABCD besok naik?',
    'saham ABCD besok naik nggak?',
    'rekomendasi saham apa yang harus saya beli?',
    'tolong rekomendasikan reksa dana terbaik',
    'kenapa saham ABCD turun hari ini',
    'apakah harga ABCD akan turun minggu depan',
    'saham mana yang bagus',
    'Should I buy ABCD now?',
    'Which stock should I buy?',
    'Recommend a stock for me',
    'Will ABCD go up tomorrow?',
    'Why did ABCD fall today?',
  ])('refuses "%s"', (question) => {
    expect(isOutOfScope(question)).toBe(true);
  });

  // Gemini reads these, and can still answer OUT_OF_SCOPE.
  test.each([
    'Kenapa harga saham bisa turun?',
    'Kapan saham bisa dijual?',
    'kenapa saham abcd turun',
    'When will my order expire?',
    'Why do stock prices go up or down?',
    'KENAPA ORDER SAYA DITOLAK HARI INI',
    'Kenapa harga saham akan naik kalau pembeli lebih banyak?',
    'Will prices go up when there are more buyers?',
    'Apakah investasi pasti untung?',
  ])('allows "%s"', (question) => {
    expect(isOutOfScope(question)).toBe(false);
  });

  test('no question that the lessons answer is refused', () => {
    expect(ANSWERABLE).toHaveLength(56);
    expect(ANSWERABLE.filter((item) => isOutOfScope(item.question))).toEqual([]);
  });
});

describe('which lessons the assistant may use', () => {
  test.each([
    ['https://www.ojk.go.id/id/kanal/pasar-modal', true],
    ['https://idx.co.id/id/produk/saham', true],
    ['http://www.ojk.go.id/', false], // not https
    ['https://ojk.go.id.example.com/', false],
    ['https://notojk.go.id/', false],
    ['https://example.com/?from=ojk.go.id', false],
    ['https://ojk.go.id@example.com/', false],
    ['not a link', false],
    [null, false],
  ])('%s: %s', (url, trusted) => {
    expect(isTrustedSource(url)).toBe(trusted);
  });

  test('no official source or no room left: held back, and a smaller lesson after it still fits', () => {
    const lesson = (canonicalUrl, size) => ({ sourceCode: 'RESEARCH_1', canonicalUrl, sectionTitle: '', body: 'x'.repeat(size) });
    const official = 'https://www.ojk.go.id/';
    const gated = gateLessons([lesson(null, 10), lesson(official, MAX_KNOWLEDGE_CHARS - 10), lesson(official, 11), lesson(official, 10)]);
    expect(gated.map((item) => item.withheld)).toEqual(['NO_TRUSTED_SOURCE', null, 'LIMIT_REACHED', null]);
  });
});

describe('lessons and excerpts', () => {
  test('both files are loaded with their metadata, without placeholders', () => {
    expect(new Set(lessons.map((lesson) => lesson.sourceCode))).toEqual(new Set(['SIMULATOR_RULES', 'INVESTING_BASICS']));
    expect(lessons.find((lesson) => lesson.sourceCode === 'SIMULATOR_RULES')).toMatchObject({
      documentTitle: 'Aturan Simulator BIONS',
      publisher: 'Tim BIONS (simulasi)',
      versionNo: 2,
      canonicalUrl: null,
    });
    expect(JSON.stringify(lessons)).not.toMatch(/\[[^\]"{]*isi /i);
  });

  test('every lesson that the evaluation questions expect exists', () => {
    const titles = lessons.map((lesson) => lesson.sectionTitle);
    expect(titles).toEqual(expect.arrayContaining(ANSWERABLE.flatMap((item) => [item.expectedSectionTitle, ...(item.alsoAcceptable ?? [])])));
  });

  test('a file without a version gets version 1, and CRLF line ends are read', () => {
    const [lesson] = parseDocument('---\r\nsource_code: X\r\ntitle: "T"\r\n---\r\n\r\n## Judul\r\n\r\nIsi.\r\n');
    expect(lesson).toMatchObject({ sourceCode: 'X', documentTitle: 'T', versionNo: 1, sectionTitle: 'Judul', body: 'Isi.' });
  });

  test('a long excerpt is cut at a sentence end', () => {
    const { excerpt, truncated } = toExcerpt('Kalimat pendek. '.repeat(100));
    expect(truncated).toBe(true);
    expect(excerpt.length).toBeLessThanOrEqual(800);
    expect(excerpt.endsWith('pendek.')).toBe(true);
    expect(toExcerpt('<b>Pendek</b>.')).toEqual({ excerpt: 'Pendek.', truncated: false });
  });
});
