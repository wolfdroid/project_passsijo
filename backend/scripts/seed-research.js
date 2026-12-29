/**
 * `npm run seed:research` (DEV or TEST) — puts the BIONS research notes of research-notes/files/ in the database.
 *
 * The notes and their PDFs are made by `npm run research:render`; notes.json lists them. For each note:
 * - a document that is not there yet is added, published on the date the note carries, with its
 *   authors, stocks, versions and workflow events (written by sim.analis, approved by sim.editor);
 * - a document that is there (the five of the database template, or an earlier run) only gets the
 *   new PDF for versions whose file differs. The old file is left to the clean-up job.
 *
 * A note quotes closing prices. When this database has other prices for those days, the note is
 * skipped and named: render the notes again from this database first.
 *
 * Every file starts as a PENDING upload, like a real one: the worker scans it with ClamAV, and only a
 * CLEAN file can be downloaded. Run it after `seed:dev` and `seed:market`. Safe to run again.
 */
import { readFileSync } from 'node:fs';
import { loadConfig } from '../src/config.js';
import { createDatabase } from '../src/db/oracle.js';
import { filesRepository } from '../src/modules/files/files.repository.js';
import { researchRepository } from '../src/modules/research/research.repository.js';
import { createFileStorage } from '../src/shared/fileStorage.js';
import { toId } from '../src/shared/ids.js';
import { createSilentLogger } from '../src/shared/logger.js';
import { toDbTimestamp } from '../src/shared/time.js';

const FOLDER = new URL('./research-notes/files/', import.meta.url);
const HOUR = 3_600_000;

async function one(connection, sql, binds) {
  return (await connection.execute(sql, binds)).rows[0] ?? null;
}

async function userId(connection, username) {
  const row = await one(connection, 'SELECT user_id FROM bns_app_users WHERE username = :username', { username });
  if (!row) throw new Error(`${username} is missing; rebuild the database first.`);
  return toId(row.USER_ID);
}

/** The first price of the note that this database does not have, or null. */
async function otherPrice(connection, datasetId, prices) {
  for (const { symbol, date, close } of prices) {
    const row = await one(
      connection,
      `SELECT b.close_price FROM bns_market_daily_bar b JOIN bns_trading_session s ON s.session_id = b.session_id JOIN bns_instrument i ON i.instrument_id = b.instrument_id
        WHERE b.dataset_id = :datasetId AND i.symbol = :symbol AND s.session_date = TO_DATE(:sessionDate, 'YYYY-MM-DD')`,
      { datasetId, symbol, sessionDate: date },
    );
    if (Number(row?.CLOSE_PRICE) !== close) return { symbol, date, close, found: row?.CLOSE_PRICE ?? null };
  }
  return null;
}

/** Stores the PDF of one version as a PENDING upload of the analyst. */
async function storeFile(connection, storage, { analyst, version, createdAt }) {
  const content = readFileSync(new URL(version.file, FOLDER));
  const storageKey = storage.newKey('uploads', 'pdf');
  await storage.put(storageKey, content);
  const type = 'application/pdf';
  const fileId = await filesRepository.insertFile(connection, { purpose: 'RESEARCH_VERSION', userId: analyst, storageKey, declaredType: type, detectedType: type, sizeBytes: content.length, sha256: version.sha256, createdAt });
  return { fileId, storageKey, sha256: version.sha256 };
}

async function authorIds(connection, authors, createdAt) {
  const known = await researchRepository.listAuthors(connection);
  const ids = [];
  for (const [index, { displayName, organization, authorType, conflictDisclosure }] of authors.entries()) {
    const authorId =
      known.find((author) => author.displayName === displayName)?.authorId ??
      (await researchRepository.insertAuthor(connection, { userId: null, displayName, organization, authorType, credentialReference: null, createdAt }));
    ids.push({ authorId, role: index === 0 ? 'LEAD' : 'CO_AUTHOR', conflictDisclosure });
  }
  return ids;
}

async function addNote(connection, storage, note, { analyst, editor, createdAt }) {
  const versions = [...note.versions].sort((a, b) => a.versionNo - b.versionNo);
  const drafted = (version) => toDbTimestamp(new Date(Date.parse(version.publishedAt) - 3 * HOUR));
  const documentId = await researchRepository.insertDocument(connection, {
    title: note.title, publisher: 'Tim Riset BIONS (SIM)', canonicalUrl: null, accessClass: 'PUBLIC', licenseReference: 'Konten internal simulasi', documentType: note.documentType, createdAt: drafted(versions[0]),
  });
  const instruments = await researchRepository.findInstruments(connection, note.symbols);
  await researchRepository.replaceInstruments(connection, { documentId, instrumentIds: instruments.map(({ instrumentId }) => instrumentId), createdAt: drafted(versions[0]) });
  let previous = null;
  for (const version of versions) {
    const at = toDbTimestamp(new Date(version.publishedAt));
    const file = await storeFile(connection, storage, { analyst, version, createdAt });
    const versionId = await researchRepository.insertVersion(connection, { documentId, versionNo: version.versionNo, reportingPeriod: version.reportingPeriod, ...file, createdAt: drafted(version) });
    await researchRepository.replaceVersionAuthors(connection, { versionId, authors: await authorIds(connection, version.authors, drafted(version)), createdAt: drafted(version) });
    const event = (eventType, actorUserId, occurredAt, supersedesVersionId = null) => researchRepository.insertEvent(connection, { versionId, actorUserId, eventType, occurredAt, supersedesVersionId });
    await event('DRAFT_CREATED', analyst, drafted(version));
    await event('SUBMITTED', analyst, toDbTimestamp(new Date(Date.parse(version.publishedAt) - 2 * HOUR)));
    await event('APPROVED', editor, toDbTimestamp(new Date(Date.parse(version.publishedAt) - HOUR / 4)));
    if (previous !== null) {
      await researchRepository.setVersionStatus(connection, { versionId: previous, status: 'SUPERSEDED' });
      await researchRepository.insertEvent(connection, { versionId: previous, actorUserId: editor, eventType: 'SUPERSEDED', occurredAt: at });
    }
    await researchRepository.setVersionStatus(connection, { versionId, status: 'PUBLISHED', publishedAt: at, approvedByUserId: editor });
    await event('PUBLISHED', editor, at, previous);
    previous = versionId;
  }
  await researchRepository.setDocumentStatus(connection, { documentId, status: 'APPROVED' });
}

/** Gives the versions of a document that is already there the PDF of the note. Returns how many changed. */
async function renewFiles(connection, storage, note, documentId, { analyst, createdAt }) {
  let changed = 0;
  for (const version of note.versions) {
    const stored = await one(
      connection,
      `SELECT v.document_version_id, v.reporting_period, v.sha256, f.uploaded_by_user_id
         FROM bns_document_version v LEFT JOIN bns_stored_file f ON f.stored_file_id = v.stored_file_id
        WHERE v.document_id = :documentId AND v.version_no = :versionNo FOR UPDATE OF v.stored_file_id`,
      { documentId, versionNo: version.versionNo },
    );
    if (!stored || stored.SHA256 === version.sha256) continue;
    if (stored.UPLOADED_BY_USER_ID !== null && toId(stored.UPLOADED_BY_USER_ID) !== analyst) continue; // somebody else's file
    const file = await storeFile(connection, storage, { analyst, version, createdAt });
    await researchRepository.updateVersionContent(connection, { versionId: toId(stored.DOCUMENT_VERSION_ID), reportingPeriod: stored.REPORTING_PERIOD, ...file });
    changed += 1;
  }
  return changed;
}

async function main() {
  const config = loadConfig(process.env);
  if (!['DEV', 'TEST'].includes(config.bionsEnv) || config.isProduction) throw new Error('seed:research only runs with BIONS_ENV=DEV or TEST and a non-production NODE_ENV.');
  const notes = JSON.parse(readFileSync(new URL('notes.json', FOLDER), 'utf8'));
  const storage = createFileStorage({ root: config.storage.root });
  const db = await createDatabase(config.db, createSilentLogger());
  const count = { added: 0, files: 0 };
  try {
    await db.withTransaction(async (connection) => {
      const people = { analyst: await userId(connection, 'sim.analis'), editor: await userId(connection, 'sim.editor'), createdAt: toDbTimestamp(new Date()) };
      for (const note of notes) {
        const other = await otherPrice(connection, config.market.datasetId, note.prices);
        if (other) {
          console.log(`Skipped "${note.title}": it says ${other.symbol} closed at ${other.close} on ${other.date}, this database says ${other.found ?? 'nothing'}.`);
          continue;
        }
        const document = await one(connection, 'SELECT document_id FROM bns_research_document WHERE title = :title', { title: note.title });
        if (document) count.files += await renewFiles(connection, storage, note, toId(document.DOCUMENT_ID), people);
        else if (note.template) console.log(`Skipped "${note.title}": the database template did not make this document.`);
        else {
          await addNote(connection, storage, note, people);
          count.added += 1;
        }
      }
    });
    console.log(`Research notes added: ${count.added}. PDFs renewed: ${count.files}. The worker scans the new files (needs CLAMAV_HOST).`);
  } finally {
    await db.close(0);
  }
}

main().catch((error) => {
  console.error(`seed:research failed: ${error.message}`);
  process.exitCode = 1;
});
