/**
 * Orphaned-file cleanup (developer guide 15.1 and 15.2): listing old stored files, removing the
 * ones no row points to, and the worker job's schedule. The database is a fake here; the Oracle
 * lookup across the four file tables is tested in test/integration/documents.test.js.
 */
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOrphanFileJob } from '../../src/modules/files/files.job.js';
import { createOrphanFileService } from '../../src/modules/files/orphanFiles.service.js';
import { createFixedClock } from '../../src/shared/clock.js';
import { createFileStorage } from '../../src/shared/fileStorage.js';

const DAY_MS = 24 * 3600 * 1000;
const age = async (path, ms) => {
  const when = new Date(Date.now() - ms);
  await utimes(path, when, when);
};

describe('orphaned-file cleanup', () => {
  let root;
  let storage;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'bions-orphans-'));
    storage = createFileStorage({ root });
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  /** Stores a file under a fresh key and makes it look `ageMs` old. */
  async function stored(folder, ageMs) {
    const key = storage.newKey(folder, 'pdf');
    await storage.put(key, Buffer.from('%PDF-1.7 test'));
    if (ageMs) await age(join(root, ...key.split('/')), ageMs);
    return key;
  }

  test('listFiles returns only old files with valid keys, in name order, and skips temporary files', async () => {
    const oldDoc = await stored('documents', 2 * DAY_MS);
    const oldUpload = await stored('uploads', 3 * DAY_MS);
    await stored('documents', 0); // new: inside the grace time
    await mkdir(join(root, '.tmp'), { recursive: true });
    await writeFile(join(root, '.tmp', 'crash.part'), 'x');
    await age(join(root, '.tmp', 'crash.part'), 5 * DAY_MS);
    await writeFile(join(root, 'Not A Key.PDF'), 'x'); // a name the storage never makes
    await age(join(root, 'Not A Key.PDF'), 5 * DAY_MS);

    const listed = await storage.listFiles({ olderThanMs: DAY_MS, limit: 100 });
    expect(listed.keys).toEqual([oldDoc, oldUpload]); // "documents/..." sorts before "uploads/..."
    expect(listed.unknown).toBe(1);
    expect((await storage.listFiles({ olderThanMs: DAY_MS, limit: 1 })).keys).toEqual([oldDoc]);
  });

  test('listFiles on a storage folder that does not exist yet finds nothing', async () => {
    const empty = createFileStorage({ root: join(root, 'not-made-yet') });
    expect(await empty.listFiles({ olderThanMs: DAY_MS, limit: 10 })).toEqual({ keys: [], unknown: 0, done: true });
  });

  test('listFiles goes on after a given key, in the order of the walk', async () => {
    const docs = [await stored('docs', 2 * DAY_MS), await stored('docs', 2 * DAY_MS)].sort();
    const old = await stored('docs-old', 2 * DAY_MS);
    // As plain text "docs-old/..." sorts before "docs/...", but the walk visits the folder "docs" first.
    expect(old < docs[0]).toBe(true);

    const all = await storage.listFiles({ olderThanMs: DAY_MS, limit: 100 });
    expect(all).toEqual({ keys: [...docs, old], unknown: 0, done: true });
    expect(await storage.listFiles({ olderThanMs: DAY_MS, limit: 1 })).toEqual({ keys: [docs[0]], unknown: 0, done: false });
    expect((await storage.listFiles({ olderThanMs: DAY_MS, limit: 100, after: docs[0] })).keys).toEqual([docs[1], old]);
    expect(await storage.listFiles({ olderThanMs: DAY_MS, limit: 100, after: docs[1] })).toEqual({ keys: [old], unknown: 0, done: true });
    expect(await storage.listFiles({ olderThanMs: DAY_MS, limit: 100, after: old })).toEqual({ keys: [], unknown: 0, done: true });
  });

  test('more old files than one run looks at cannot hide an orphan', async () => {
    // Before the fix every run looked at the same first files, so an orphan further down was never removed.
    const documents = [];
    for (let i = 0; i < 5; i += 1) documents.push(await stored('documents', 2 * DAY_MS));
    const orphan = await stored('uploads', 2 * DAY_MS); // "uploads/..." comes after "documents/..."
    const lookups = [];
    const service = createOrphanFileService({
      db: { withConnection: (work) => work({}), withTransaction: (work) => work({}) },
      storage,
      repository: {
        async findReferencedKeys(_connection, keys) {
          lookups.push(keys);
          return new Set(documents);
        },
      },
      auditRepository: { addEvent: async () => {} },
      clock: createFixedClock('2026-12-07T03:00:00.000Z'),
      graceHours: 24,
    });

    expect(await service.sweep({ limit: 3 })).toEqual({ checked: 3, removed: [], unknown: 0 });
    expect(await service.sweep({ limit: 3 })).toEqual({ checked: 3, removed: [orphan], unknown: 0 });
    expect(await storage.head(orphan)).toBeNull();
    // The second run reached the end, so the third starts again from the beginning.
    await service.sweep({ limit: 3 });
    expect(lookups).toEqual([documents.sort().slice(0, 3), [...documents.slice(3), orphan], documents.slice(0, 3)]);
  });

  test('sweep removes only old files that no row points to, and audits the run', async () => {
    const kept = await stored('documents', 2 * DAY_MS); // a row points to it
    const orphan = await stored('documents', 2 * DAY_MS);
    const young = await stored('uploads', 0); // its transaction may still be running

    const lookups = [];
    const audits = [];
    const db = { withConnection: (work) => work({}), withTransaction: (work) => work({}) };
    const repository = {
      async findReferencedKeys(_connection, keys) {
        lookups.push(keys);
        return new Set([kept]);
      },
    };
    const auditRepository = { addEvent: async (_connection, event) => audits.push(event) };
    const service = createOrphanFileService({
      db,
      storage,
      repository,
      auditRepository,
      clock: createFixedClock('2026-12-07T03:00:00.000Z'),
      graceHours: 24,
    });

    const result = await service.sweep();
    expect(result).toEqual({ checked: 2, removed: [orphan], unknown: 0 });
    expect(lookups).toEqual([[kept, orphan].sort()]);
    expect(await storage.head(orphan)).toBeNull();
    expect(await storage.head(kept)).not.toBeNull();
    expect(await storage.head(young)).not.toBeNull();
    expect(audits).toEqual([
      expect.objectContaining({
        actorUserId: null,
        action: 'ORPHAN_FILES_REMOVED',
        resourceType: 'file_storage',
        occurredAt: '2026-12-07T03:00:00.000Z',
        metadata: { removed: 1, graceHours: 24, keys: [orphan], moreKeys: 0 },
      }),
    ]);

    // Nothing left to remove: no second audit record.
    expect((await service.sweep()).removed).toEqual([]);
    expect(audits).toHaveLength(1);
  });

  test('the job runs at once, then waits ORPHAN_SWEEP_EVERY_MINUTES; 0 turns it off', async () => {
    const clock = createFixedClock('2026-12-07T00:00:00.000Z');
    let runs = 0;
    const service = { sweep: async () => ((runs += 1), { checked: 3, removed: ['a'], unknown: 0 }) };

    const job = createOrphanFileJob({ service, clock, everyMinutes: 60 });
    expect(job.name).toBe('orphan_files');
    expect(await job.run()).toEqual({ orphanFilesChecked: 3, orphanFilesRemoved: 1 });
    expect(await job.run()).toEqual({});
    clock.advance(60 * 60 * 1000);
    await job.run();
    expect(runs).toBe(2);

    const off = createOrphanFileJob({ service, clock, everyMinutes: 0 });
    expect(await off.run()).toEqual({});
    expect(runs).toBe(2);
  });
});
