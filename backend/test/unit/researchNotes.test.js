import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';

const FOLDER = new URL('../../scripts/research-notes/files/', import.meta.url);
const notes = JSON.parse(readFileSync(new URL('notes.json', FOLDER), 'utf8'));
const versions = notes.flatMap((note) => note.versions.map((version) => ({ ...version, title: note.title })));

describe('the research notes that seed:research puts in the database', () => {
  it('has one PDF for every version, and no PDF that no note uses', () => {
    expect(readdirSync(FOLDER).filter((name) => name.endsWith('.pdf')).sort()).toEqual(versions.map(({ file }) => file).sort());
    expect(new Set(notes.map(({ title }) => title)).size).toBe(notes.length);
  });

  it.each(versions)('$file opens and is the file notes.json describes', ({ file, sizeBytes, sha256 }) => {
    const bytes = readFileSync(new URL(file, FOLDER));
    const text = bytes.toString('latin1');
    expect({ sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }).toEqual({ sizeBytes, sha256 });
    expect(text).toMatch(/^%PDF-1\.\d/);
    expect(text.slice(Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text)?.[1])).trimStart()).toMatch(/^xref/);
    expect(text.match(/\/Type \/Page\b/g)?.length).toBeGreaterThan(0);
  });

  it('is published on a weekday, by made-up authors who say what they hold, and quotes no price from after that day', () => {
    for (const note of notes) {
      const last = note.versions[0].publishedAt?.slice(0, 10) ?? '9999';
      const weekend = note.versions.filter(({ publishedAt }) => publishedAt && [0, 6].includes(new Date(publishedAt).getUTCDay()));
      const authors = note.versions.flatMap((version) => version.authors);
      expect({
        title: note.title,
        weekend: note.template ? 0 : weekend.length, // the template published one lesson on a Saturday
        withoutAuthor: note.versions.filter((version) => version.authors.length === 0).length,
        notMarked: authors.filter(({ displayName, conflictDisclosure }) => !displayName.includes('(SIM)') || !conflictDisclosure).length,
        laterPrices: note.prices.filter(({ date }) => date > last).length,
      }).toEqual({ title: note.title, weekend: 0, withoutAuthor: 0, notMarked: 0, laterPrices: 0 });
    }
  });
});
