/**
 * Private file storage on the local disk (developer guide 15.1).
 *
 * Generated documents (PDF confirmations and statements) are kept here. The interface is small on
 * purpose, so a hosted object store can replace this file later without changing its callers:
 *
 *   newKey(folder, extension)   a fresh, server-made key such as "documents/2026/12/3f2a….pdf"
 *   put(key, data)              write a whole file; returns { size, sha256 }
 *   putStream(key, source, { maxBytes })
 *                               write a stream (an upload) with a size limit; returns
 *                               { size, sha256, head } where head is the first bytes, to check the type
 *   openReadStream(key)         read a file as a stream (for downloads)
 *   openVerifiedStream(key, sha256)   a stream for a download, after the whole file was hashed
 *                               (also streamed) and matched; throws code HASH_MISMATCH otherwise
 *   read(key)                   read a whole file into a Buffer (small files, tests)
 *   head(key)                   { size } or null when the file does not exist
 *   delete(key)                 remove a file; removing a missing file is not an error
 *   removeOldTemp(maxAgeMs)     remove temporary files left by a crash; returns how many
 *   listFiles({ olderThanMs, limit, after })
 *                               keys of stored files not changed for olderThanMs, in name order,
 *                               starting after the key `after` (for the orphaned-file cleanup);
 *                               other names are only counted. `done` is true when the list
 *                               reached the end of the storage folder.
 *
 * Safety rules:
 * - Keys are always made by the server (`newKey`), never taken from a request. Every key is still
 *   checked against a strict pattern, and the resolved path must stay inside the storage root, so
 *   "..", absolute paths and backslashes can never reach another folder.
 * - Symbolic links are refused: a link inside the root could point outside it.
 * - `put` writes to a temporary file first and links it into place when the write is complete,
 *   so a reader never sees half a file, an existing file is never replaced, and a crash leaves
 *   only a temporary file behind.
 * - The storage folder is never served by `express.static`. Downloads go through a route that
 *   checks ownership first (see the documents module).
 * - Authorization is the caller's job and happens before the storage is touched.
 */
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { link, lstat, mkdir, readdir, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

// Lowercase folders and one file name with an extension: "documents/2026/12/<uuid>.pdf".
const KEY_PATTERN = /^[a-z0-9][a-z0-9_-]*(\/[a-z0-9][a-z0-9_-]*)*\.[a-z0-9]{1,8}$/;
const MAX_KEY_LENGTH = 400; // bns_generated_document.storage_key is VARCHAR2(500)
const TEMP_FOLDER = '.tmp';
const HEAD_BYTES = 16; // enough for every file signature we check (see files.rules.js)

/** Error for a stream that is longer than allowed. The caller turns it into HTTP 413. */
function tooLarge(maxBytes) {
  const error = new Error(`File is larger than ${maxBytes} bytes`);
  error.code = 'FILE_TOO_LARGE';
  return error;
}

/** Error for a key that is not allowed. It means a bug in the caller, never a user mistake. */
function badKey(key) {
  const error = new Error(`Storage key is not allowed: ${JSON.stringify(String(key).slice(0, 80))}`);
  error.code = 'STORAGE_KEY_INVALID';
  return error;
}

/**
 * Creates the storage for one root folder.
 * @param {{ root: string }} options `root` is created when missing
 */
export function createFileStorage({ root }) {
  const rootPath = resolve(root);

  /** Checks a key and returns its absolute path inside the root. */
  function pathOf(key) {
    if (typeof key !== 'string' || key.length > MAX_KEY_LENGTH || !KEY_PATTERN.test(key)) throw badKey(key);
    const full = resolve(rootPath, ...key.split('/'));
    if (!full.startsWith(rootPath + sep)) throw badKey(key);
    return full;
  }

  /** Refuses a path when it, or a folder on the way to it, is a symbolic link. */
  async function refuseLinks(full) {
    let current = full;
    while (current.startsWith(rootPath + sep)) {
      try {
        if ((await lstat(current)).isSymbolicLink()) {
          const error = new Error('Storage path contains a symbolic link');
          error.code = 'STORAGE_LINK_REFUSED';
          throw error;
        }
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      current = dirname(current);
    }
  }

  return {
    root: rootPath,

    newKey(folder, extension) {
      const now = new Date();
      const month = String(now.getUTCMonth() + 1).padStart(2, '0');
      const key = `${folder}/${now.getUTCFullYear()}/${month}/${randomUUID()}.${extension}`;
      pathOf(key); // the folder and extension must make a valid key
      return key;
    },

    async put(key, data) {
      const full = pathOf(key);
      await refuseLinks(full);
      const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
      const tempFolder = join(rootPath, TEMP_FOLDER);
      await mkdir(tempFolder, { recursive: true });
      await mkdir(dirname(full), { recursive: true });
      const temp = join(tempFolder, `${randomUUID()}.part`);
      try {
        await writeFile(temp, buffer, { flag: 'wx' });
        // A hard link makes the complete file appear under its key in one step, and, unlike a
        // rename, fails with EEXIST instead of replacing a file: a key is used for one file only.
        await link(temp, full);
      } finally {
        await rm(temp, { force: true });
      }
      return { size: buffer.length, sha256: createHash('sha256').update(buffer).digest('hex') };
    },

    async putStream(key, source, { maxBytes }) {
      const full = pathOf(key);
      await refuseLinks(full);
      const tempFolder = join(rootPath, TEMP_FOLDER);
      await mkdir(tempFolder, { recursive: true });
      await mkdir(dirname(full), { recursive: true });
      const temp = join(tempFolder, `${randomUUID()}.part`);
      const hash = createHash('sha256');
      let size = 0;
      let head = Buffer.alloc(0);
      // Counts, hashes and keeps the first bytes while the data passes; stops at maxBytes.
      const inspect = new Transform({
        transform(chunk, _encoding, done) {
          size += chunk.length;
          if (size > maxBytes) return done(tooLarge(maxBytes));
          hash.update(chunk);
          if (head.length < HEAD_BYTES) head = Buffer.concat([head, chunk.subarray(0, HEAD_BYTES - head.length)]);
          return done(null, chunk);
        },
      });
      try {
        // pipeline handles back-pressure, and destroys every stream when one fails or the
        // client disconnects, so no file handle is left open.
        await pipeline(source, inspect, createWriteStream(temp, { flags: 'wx' }));
        await link(temp, full);
      } finally {
        await rm(temp, { force: true });
      }
      return { size, sha256: hash.digest('hex'), head };
    },

    async openReadStream(key) {
      const full = pathOf(key);
      await refuseLinks(full);
      await lstat(full); // throws ENOENT before the response has started
      return createReadStream(full);
    },

    /**
     * Two passes, both streamed, so memory stays small however big the file is: first the file is
     * hashed and compared, then a fresh stream is opened for the response. The check comes first so
     * a damaged file is refused with a proper error before any byte is sent. Stored files are
     * written once and never changed in place, so the two reads see the same bytes.
     * @returns {Promise<{ stream: import('node:stream').Readable, size: number }>}
     */
    async openVerifiedStream(key, sha256) {
      const full = pathOf(key);
      await refuseLinks(full);
      const { size } = await lstat(full);
      const hash = createHash('sha256');
      await pipeline(createReadStream(full), hash);
      if (hash.digest('hex') !== sha256) throw Object.assign(new Error('Stored file does not match its SHA-256'), { code: 'HASH_MISMATCH' });
      return { stream: createReadStream(full), size };
    },

    async read(key) {
      const full = pathOf(key);
      await refuseLinks(full);
      return readFile(full);
    },

    async head(key) {
      const full = pathOf(key);
      await refuseLinks(full);
      try {
        const info = await lstat(full);
        return info.isFile() ? { size: info.size } : null;
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
    },

    async delete(key) {
      const full = pathOf(key);
      await refuseLinks(full);
      try {
        await unlink(full);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    },

    async removeOldTemp(maxAgeMs) {
      const tempFolder = join(rootPath, TEMP_FOLDER);
      let names;
      try {
        names = await readdir(tempFolder);
      } catch (error) {
        if (error.code === 'ENOENT') return 0;
        throw error;
      }
      let removed = 0;
      for (const name of names) {
        if (!name.endsWith('.part')) continue;
        const full = join(tempFolder, name);
        const info = await lstat(full).catch(() => null);
        if (info?.isFile() && Date.now() - info.mtimeMs > maxAgeMs) {
          await rm(full, { force: true });
          removed += 1;
        }
      }
      return removed;
    },

    async listFiles({ olderThanMs, limit, after = null }) {
      const cutoffMs = Date.now() - olderThanMs;
      const keys = [];
      let unknown = 0; // names this storage never makes: links, odd names, other file types
      let stopped = false; // true when the limit was reached before the end of the folder
      // Where a name is against `after` in the walk's order: -1 before, 0 the same or a folder on
      // the way to it, 1 after. The walk sorts each folder by name, so keys are compared part by
      // part: as plain text "docs-old/x.pdf" would sort before "docs/y.pdf", but the walk visits
      // the folder "docs" first.
      const afterParts = after === null ? null : after.split('/');
      const comparedToAfter = (key) => {
        if (afterParts === null) return 1;
        const parts = key.split('/');
        for (let i = 0; i < Math.min(parts.length, afterParts.length); i += 1) {
          if (parts[i] !== afterParts[i]) return parts[i] < afterParts[i] ? -1 : 1;
        }
        return 0;
      };
      async function walk(folder, prefix) {
        let entries;
        try {
          entries = await readdir(folder, { withFileTypes: true });
        } catch (error) {
          if (error.code === 'ENOENT') return;
          throw error;
        }
        entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
        for (const entry of entries) {
          if (keys.length >= limit) {
            stopped = true;
            return;
          }
          if (!prefix && entry.name === TEMP_FOLDER) continue; // removeOldTemp handles these
          const key = prefix ? `${prefix}/${entry.name}` : entry.name;
          const position = comparedToAfter(key);
          if (position < 0) continue; // an earlier run looked at it
          const full = join(folder, entry.name);
          if (entry.isSymbolicLink()) {
            if (position > 0) unknown += 1;
          } else if (entry.isDirectory()) await walk(full, key);
          else if (position === 0) continue; // the key `after` itself
          else if (!entry.isFile() || key.length > MAX_KEY_LENGTH || !KEY_PATTERN.test(key)) unknown += 1;
          else {
            const info = await lstat(full).catch(() => null);
            if (info?.isFile() && info.mtimeMs < cutoffMs) keys.push(key);
          }
        }
      }
      await walk(rootPath, '');
      return { keys, unknown, done: !stopped };
    },
  };
}
