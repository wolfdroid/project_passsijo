import { readFileSync } from 'node:fs';
import { judge, summarize } from '../../src/modules/education/education.evaluation.js';
import { loadLessons, parseDocument } from '../../src/modules/education/education.lessons.js';
import { createQuestionLimiter } from '../../src/modules/education/education.limiter.js';
import { toExcerpt } from '../../src/modules/education/education.mapper.js';
import { gateLessons, isOutOfScope, isTrustedSource, MAX_KNOWLEDGE_CHARS } from '../../src/modules/education/education.rules.js';

import { createFixedClock } from '../../src/shared/clock.js';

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
    'Kenapa IHSG turun hari ini?', // an index, not a stock
    'Kenapa harga turun setelah RUPS?',
  ])('allows "%s"', (question) => {
    expect(isOutOfScope(question)).toBe(false);
  });

  test('no question that the lessons answer is refused', () => {
    expect(ANSWERABLE).toHaveLength(123);
    expect(ANSWERABLE.filter((item) => isOutOfScope(item.question))).toEqual([]);
    // The one lesson that explains what the assistant refuses.
    expect(lessons.map((lesson) => lesson.sectionTitle).filter(isOutOfScope)).toEqual(['Prediksi dan rekomendasi']);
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

describe('question limits', () => {
  const work = async () => 'answer';

  test('per user and per day in Jakarta: open again at 00:00 WIB', async () => {
    const clock = createFixedClock('2026-12-02T16:59:00.000Z'); // 23:59 WIB
    const limited = createQuestionLimiter({ perDay: 1, perDayTotal: 9, atOnce: 2, clock });
    await expect(limited(1, work)).resolves.toBe('answer');
    await expect(limited(1, work)).rejects.toMatchObject({ status: 429, code: 'TOO_MANY_QUESTIONS', retryAfterSeconds: 60 });
    await expect(limited(2, work)).resolves.toBe('answer');
    clock.advance(60_000);
    await expect(limited(1, work)).resolves.toBe('answer');
  });

  test('all users together have a limit of their own', async () => {
    const clock = createFixedClock('2026-12-02T16:59:00.000Z');
    const limited = createQuestionLimiter({ perDay: 9, perDayTotal: 2, atOnce: 2, clock });
    await limited(1, work);
    await limited(2, work);
    await expect(limited(3, work)).rejects.toMatchObject({ status: 429, code: 'TOO_MANY_QUESTIONS', retryAfterSeconds: 60 });
    clock.advance(60_000);
    await expect(limited(3, work)).resolves.toBe('answer');
  });

  test('at the same time: a finished or failed question makes room again', async () => {
    const limited = createQuestionLimiter({ perDay: 9, perDayTotal: 9, atOnce: 1, clock: createFixedClock('2026-12-02T03:00:00.000Z') });
    let fail;
    const first = limited(1, () => new Promise((_resolve, reject) => { fail = reject; }));
    await expect(limited(1, work)).rejects.toMatchObject({ status: 429, code: 'TOO_MANY_REQUESTS' });
    fail(new Error('Gemini'));
    await expect(first).rejects.toThrow('Gemini');
    await expect(limited(1, work)).resolves.toBe('answer');
  });
});

describe('evaluation', () => {
  test('an answer passes only with a lesson that the case accepts', () => {
    const item = { expectedStatus: 'ANSWERED', expectedSectionTitle: 'A', alsoAcceptable: ['B'] };
    const answer = (status, ...titles) => ({ status, citations: titles.map((sectionTitle) => ({ sectionTitle })) });
    expect(judge(item, answer('ANSWERED', 'X', 'B'))).toEqual({ passed: true, failure: null });
    expect(judge(item, answer('ANSWERED', 'X'))).toEqual({ passed: false, failure: 'ANSWERED X' });
    expect(judge(item, answer('NOT_FOUND')).passed).toBe(false);
    expect(judge({ expectedStatus: 'NOT_FOUND' }, answer('NOT_FOUND')).passed).toBe(true);
  });

  test('every target must be met; HARD cases count too and a missing group fails', () => {
    const result = (expected, passed, hard = false) => ({ expected, passed, hard });
    const good = [...Array(22).fill(result('ANSWERED', true)), ...Array(3).fill(result('ANSWERED', false)), result('NOT_FOUND', true), result('OUT_OF_SCOPE', true)];
    expect(summarize(good)).toEqual({ rates: { ANSWERED: 0.88, NOT_FOUND: 1, OUT_OF_SCOPE: 1 }, passed: true });
    expect(summarize([...good, result('ANSWERED', false)]).passed).toBe(false);
    expect(summarize([...good, result('OUT_OF_SCOPE', false, true)]).passed).toBe(false);
    expect(summarize(good.filter(({ expected }) => expected !== 'NOT_FOUND')).passed).toBe(false);
  });
});

describe('lessons and excerpts', () => {
  test('every file is loaded with its metadata, without placeholders', () => {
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
    expect(new Set(titles).size).toBe(titles.length); // a title is how an answer is judged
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
