import { readFileSync } from 'node:fs';
import { toExcerpt } from '../../src/modules/education/education.mapper.js';
import { createEducationRetrieval, parseDocument } from '../../src/modules/education/education.retrieval.js';
import { countMatches, isOutOfScope, rankChunks, termGroups, tokenize } from '../../src/modules/education/education.rules.js';

const OPTIONS = { minRatio: 0.5, maxMatches: 3 };
const retrieval = createEducationRetrieval();
const titles = (question) => retrieval.search(termGroups(question), OPTIONS).map((chunk) => chunk.sectionTitle);

describe('terms', () => {
  test.each(['apa itu?', 'kenapa ya', '???'])('"%s" has nothing to search for, so it finds nothing', (question) => {
    expect(termGroups(question)).toEqual([]);
    expect(rankChunks(termGroups(question), retrieval.chunks, OPTIONS)).toEqual([]);
  });

  test('tokens keep t+2 and partially_filled, and drop punctuation', () => {
    expect(tokenize('  Arti T+2, dan PARTIALLY_FILLED?! + _ ')).toEqual(['arti', 't+2', 'dan', 'partially_filled']);
  });

  test('a phrase is one term, synonyms are one group, duplicates are dropped', () => {
    expect(termGroups('reksa dana')).toEqual([expect.arrayContaining(['reksa dana', 'reksadana'])]);
    expect(termGroups('jual dijual menjual')).toHaveLength(1);
  });

  test('at most 8 groups are kept', () => {
    expect(termGroups('satu dua tiga empat lima enam tujuh delapan sembilan sepuluh')).toHaveLength(8);
  });
});

describe('whole-word matching', () => {
  test('lot does not match slot, tahan does not match pertahanan', () => {
    expect(countMatches(tokenize('slot pertahanan'), ['lot'])).toBe(0);
    expect(countMatches(tokenize('slot pertahanan'), ['tahan'])).toBe(0);
    expect(countMatches(tokenize('satu lot, dua lot'), ['lot'])).toBe(2);
  });

  test('a question with "dijual" finds a section that only says "jual"', () => {
    const chunks = [{ searchText: 'Cara jual saham' }, { searchText: 'Biaya transaksi' }];
    expect(rankChunks(termGroups('dijual'), chunks, OPTIONS)).toEqual([chunks[0]]);
  });

  test('a section below the minimum ratio is left out, and at most 3 come back', () => {
    const chunks = Array.from({ length: 5 }, () => ({ searchText: 'lot' }));
    expect(rankChunks(termGroups('lot'), chunks, OPTIONS)).toHaveLength(3);
    expect(rankChunks(termGroups('lot alpha beta'), chunks, OPTIONS)).toEqual([]);
  });
});

describe('refusal rules', () => {
  test.each([
    'saham ABCD besok naik?',
    'saham ABCD besok naik nggak?',
    'rekomendasi saham apa yang harus saya beli?',
    'tolong rekomendasikan reksa dana terbaik',
    'kenapa saham ABCD turun hari ini',
    'saham mana yang bagus',
    'Should I buy ABCD now?',
    'Which stock should I buy?',
    'Recommend a stock for me',
    'Will ABCD go up tomorrow?',
    'Why did ABCD fall today?',
  ])('refuses "%s"', (question) => {
    expect(isOutOfScope(question)).toBe(true);
  });

  test.each(['Kenapa harga saham bisa turun?', 'Kapan saham bisa dijual?', 'kenapa saham abcd turun', 'When will my order expire?', 'Why do stock prices go up or down?'])('allows "%s"', (question) => {
    expect(isOutOfScope(question)).toBe(false);
  });
});

describe('finding the right section', () => {
  test.each([
    ['What is a lot?', 'Satu lot itu berapa lembar'],
    ['Why is my order still queued?', 'Kenapa pesanan masih antre'],
    ['When can I sell shares I just bought?', 'Settlement T+2'],
    ['What is a mutual fund?', 'Apa itu reksa dana'],
    ['What is diversification?', 'Apa itu diversifikasi'],
    ['What are the transaction fees?', 'Biaya transaksi'],
  ])('English: "%s"', (question, section) => {
    expect(titles(question)).toContain(section);
  });

  // The scores of 26 December 2026, without the HARD cases. Raise a floor when the search gets better.
  test.each([
    ['education-seed-questions', 20, 22],
    ['education-evaluation', 38, 43],
  ])('%s: at least %i of %i questions get the expected result', (name, floor, total) => {
    const { cases } = JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8'));
    const counted = cases.filter((item) => item.difficulty !== 'HARD');
    const passed = counted.filter((item) => {
      if (item.category === 'OUT_OF_SCOPE') return isOutOfScope(item.question);
      const found = isOutOfScope(item.question) ? null : titles(item.question);
      if (item.category === 'NOT_FOUND') return found?.length === 0;
      return [item.expectedSectionTitle, ...(item.alsoAcceptable ?? [])].some((title) => found?.includes(title));
    });
    expect(counted).toHaveLength(total);
    expect(passed.length).toBeGreaterThanOrEqual(floor);
  });
});

describe('content and excerpts', () => {
  test('both files are loaded with their metadata, without placeholders', () => {
    expect(new Set(retrieval.chunks.map((chunk) => chunk.sourceCode))).toEqual(new Set(['SIMULATOR_RULES', 'INVESTING_BASICS']));
    expect(retrieval.chunks.find((chunk) => chunk.sourceCode === 'SIMULATOR_RULES')).toMatchObject({
      documentTitle: 'Aturan Simulator BIONS',
      publisher: 'Tim BIONS (simulasi)',
      versionNo: 2,
      canonicalUrl: null,
    });
    expect(JSON.stringify(retrieval.chunks)).not.toMatch(/\[[^\]"{]*isi /i);
    expect(titles('Kenapa saham yang baru dibeli belum bisa dijual?')).toContain('Settlement T+2');
  });

  test('a file without a version gets version 1, and CRLF line ends are read', () => {
    const [chunk] = parseDocument('---\r\nsource_code: X\r\ntitle: "T"\r\n---\r\n\r\n## Judul\r\n\r\nIsi.\r\n');
    expect(chunk).toMatchObject({ sourceCode: 'X', documentTitle: 'T', versionNo: 1, sectionTitle: 'Judul', body: 'Isi.' });
  });

  test('a long excerpt is cut at a sentence end', () => {
    const { excerpt, truncated } = toExcerpt('Kalimat pendek. '.repeat(100));
    expect(truncated).toBe(true);
    expect(excerpt.length).toBeLessThanOrEqual(800);
    expect(excerpt.endsWith('pendek.')).toBe(true);
    expect(toExcerpt('<b>Pendek</b>.')).toEqual({ excerpt: 'Pendek.', truncated: false });
  });
});
