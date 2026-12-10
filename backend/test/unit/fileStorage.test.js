/**
 * Private file storage (developer guide 15.1, FILE-01 for generated files): keys are checked,
 * paths never leave the root, links are refused, and a file appears only when it is complete.
 */
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFileStorage } from '../../src/shared/fileStorage.js';

let root;
let outside;
let storage;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'bions-storage-'));
  outside = await mkdtemp(join(tmpdir(), 'bions-outside-'));
  storage = createFileStorage({ root });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

test('put, head, read, stream and delete one file', async () => {
  const key = storage.newKey('documents', 'pdf');
  expect(key).toMatch(/^documents\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.pdf$/);

  const content = Buffer.from('%PDF-1.4 simulated');
  const saved = await storage.put(key, content);
  expect(saved).toEqual({ size: content.length, sha256: createHash('sha256').update(content).digest('hex') });
  expect(await storage.head(key)).toEqual({ size: content.length });
  expect((await storage.read(key)).equals(content)).toBe(true);

  const chunks = [];
  for await (const chunk of await storage.openReadStream(key)) chunks.push(chunk);
  expect(Buffer.concat(chunks).equals(content)).toBe(true);

  await storage.delete(key);
  expect(await storage.head(key)).toBeNull();
  await storage.delete(key); // deleting again is fine
  await expect(storage.openReadStream(key)).rejects.toMatchObject({ code: 'ENOENT' });
});

test('a key is used once: put never overwrites, and leaves no temporary file behind', async () => {
  const key = storage.newKey('documents', 'pdf');
  await storage.put(key, 'first');
  await expect(storage.put(key, 'second')).rejects.toBeTruthy();
  expect((await storage.read(key)).toString()).toBe('first');
  expect(await readdir(join(root, '.tmp'))).toEqual([]);
});

test.each([
  '../escape.pdf',
  'documents/../../escape.pdf',
  '/etc/passwd.pdf',
  'C:/Windows/win.pdf',
  'documents\\..\\escape.pdf',
  'Documents/Upper.pdf',
  '.tmp/hidden.pdf',
  'documents/no-extension',
  'documents//double.pdf',
  '',
  null,
])('the key %p is refused before the disk is touched', async (key) => {
  await expect(storage.put(key, 'x')).rejects.toMatchObject({ code: 'STORAGE_KEY_INVALID' });
  await expect(storage.head(key)).rejects.toMatchObject({ code: 'STORAGE_KEY_INVALID' });
  await expect(storage.delete(key)).rejects.toMatchObject({ code: 'STORAGE_KEY_INVALID' });
});

test('a folder link inside the root that points outside is refused', async () => {
  await writeFile(join(outside, 'secret.pdf'), 'outside');
  try {
    // A junction works on Windows without admin rights; elsewhere it is a normal symlink.
    await symlink(outside, join(root, 'linked'), 'junction');
  } catch {
    return; // links not allowed on this machine: nothing to test
  }
  await expect(storage.read('linked/secret.pdf')).rejects.toMatchObject({ code: 'STORAGE_LINK_REFUSED' });
  await expect(storage.put('linked/new.pdf', 'x')).rejects.toMatchObject({ code: 'STORAGE_LINK_REFUSED' });
  expect(await readdir(outside)).toEqual(['secret.pdf']); // nothing was written outside the root
});

test('openVerifiedStream hashes the file first and refuses a damaged one before sending anything', async () => {

  const content = Buffer.from('%PDF-1.7 streamed');
  const key = 'sim/streams/a.pdf';
  await storage.put(key, content);
  const sha256 = createHash('sha256').update(content).digest('hex');
  const opened = await storage.openVerifiedStream(key, sha256);
  expect(opened.size).toBe(content.length);
  expect(Buffer.concat(await opened.stream.toArray()).equals(content)).toBe(true);
  await expect(storage.openVerifiedStream(key, '0'.repeat(64))).rejects.toMatchObject({ code: 'HASH_MISMATCH' });
  await expect(storage.openVerifiedStream('sim/streams/missing.pdf', sha256)).rejects.toMatchObject({ code: 'ENOENT' });
});
