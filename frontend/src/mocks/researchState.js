import { RESEARCH_DOCUMENTS, RESEARCH_GRANTS } from './data/researchDocuments.js';
import { RESEARCH_FILES } from './data/researchFiles.js';

/**
 * The state of the mock RESEARCH (Batch 20b): the synthetic documents, who may read which, and the PDF bytes. It follows the OpenAPI (backend/docs/openapi.yaml, read only) and the readers' views of backend/src/modules/research (read only):
 *   - a reader sees PUBLIC documents; ENTITLED ones only with a grant; INTERNAL ones only staff (`mayRead`); a document the reader may not read is simply NOT FOUND (no way to tell it from one that does not exist);
 *   - the list is newest publication first (by the current version's time, then the id), filtered by documentType and symbol, one page at a time;
 *   - a document has its versions newest first, `currentVersion` is the PUBLISHED one (with authors), a superseded version is still readable;
 *   - a version has `file.available` (the PDF passed its scan); the PDF of one that is not available is 409 FILE_NOT_AVAILABLE.
 * There is NO article text, no summary and no note per version: the contract has none. ASUMSI (not in the contract): the documents, the grants, the authors, the dates, and the PDFs (data/researchFiles/, loaded only when one is opened; a document without a file there gets a tiny valid-looking one made from its ids).
 *
 * Nothing the app does changes it: it is READ ONLY. The test hooks below (`seedResearchDocuments`, `grantResearchTo`, `withdrawResearch`, `setResearchDownloadFailure`) are imported by tests and by this layer only, never exposed on `window.bionsMock`.
 * Reset after every test (test/mockServer.js). This module imports no authentication: the handler decides who the caller is and passes the user id and role in.
 */
const clone = (value) => structuredClone(value);
let documents = clone(RESEARCH_DOCUMENTS);
let grants = new Map(Object.entries(RESEARCH_GRANTS).map(([id, users]) => [Number(id), new Set(users)]));
let withdrawn = new Set();
let downloadFailures = new Map(); // "documentId:versionNo" -> 'unavailable'
const hashes = new Map(); // memo of the SHA-256 of the made-up and the uploaded bytes
const pdfFiles = import.meta.glob('./data/researchFiles/*.pdf', { query: '?inline', import: 'default' }); // as data: addresses, decoded by hand: the demo site's CSP does not let the page fetch those
const resetListeners = new Set(); // called after every reset: the STAFF research state (researchStaffState.js) lays its documents over the dataset again (Batch 21f)
let grantResolver = null; // (userId, documentId) => true | false | null: the staff state's access grants; null = it holds none for that document, the plain set below decides
const uploadedBytes = new Map(); // "documentId:versionNo" -> the bytes a publisher uploaded (Batch 21f); a version without them has the file of the dataset, or made-up bytes

export function resetResearchMock() {
  documents = clone(RESEARCH_DOCUMENTS);
  grants = new Map(Object.entries(RESEARCH_GRANTS).map(([id, users]) => [Number(id), new Set(users)]));
  withdrawn = new Set();
  downloadFailures = new Map();
  for (const key of uploadedBytes.keys()) hashes.delete(key); // only the memo of bytes that were uploaded: the hash of the made-up bytes stays
  uploadedBytes.clear();
  resetListeners.forEach((listener) => listener());
}

/** TEST hook: replace the documents (a full list of the shape of data/researchDocuments.js), for example to have more than one page. */
export function seedResearchDocuments(list) {
  documents = clone(list);
}
/** TEST hook: give a user a grant to an ENTITLED document. */
export function grantResearchTo(userId, documentId) {
  if (!grants.has(documentId)) grants.set(documentId, new Set());
  grants.get(documentId).add(userId);
}
/** TEST hook: take a document away (the server answers "not found" for it, as for a withdrawn one). */
export function withdrawResearch(documentId) {
  withdrawn.add(documentId);
}
/** TEST hook: make the PDF of one version answer 503 FILE_UNAVAILABLE (the stored file is missing). */
export function setResearchDownloadFailure(documentId, versionNo, kind = 'unavailable') {
  downloadFailures.set(`${documentId}:${versionNo}`, kind);
}

/** @returns {boolean} the contract's `mayRead` for a reader (the role is the caller's role: STAFF or anything else) */
function mayRead(document, { userId, role }) {
  if (withdrawn.has(document.documentId)) return false;
  if (document.staffStatus === 'DRAFT' || document.staffStatus === 'WITHDRAWN') return false; // the backend: only an APPROVED document is readable (Batch 21f)
  if (document.accessClass === 'PUBLIC') return true;
  if (document.accessClass === 'ENTITLED') return (grantResolver?.(userId, document.documentId) ?? grants.get(document.documentId)?.has(userId)) === true;
  return role === 'STAFF';
}

const currentOf = (document) => document.versions.find((version) => version.status === 'PUBLISHED') ?? null;

/** The bytes of the PDF of a version: the uploaded file, the one of the dataset, or a tiny, valid-looking file made from the ids (SYNTHETIC). */
export async function pdfBytes(documentId, versionNo) {
  const uploaded = uploadedBytes.get(`${documentId}:${versionNo}`);
  if (uploaded) return uploaded;
  const load = pdfFiles[`./data/researchFiles/${documentId}-v${versionNo}.pdf`];
  if (load) return Uint8Array.from(atob((await load()).split(',')[1]), (char) => char.charCodeAt(0));
  return madeUpPdf(documentId, versionNo);
}
export function madeUpPdf(documentId, versionNo) {
  return new TextEncoder().encode(`%PDF-1.4\n% BIONS synthetic research ${documentId} version ${versionNo}\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n`);
}

/** The SHA-256 (64 hex digits) of those bytes. */
export async function pdfSha256(documentId, versionNo) {
  const key = `${documentId}:${versionNo}`;
  const file = RESEARCH_FILES[`${documentId}-v${versionNo}`];
  if (file && !uploadedBytes.has(key)) return file.sha256; // known, so a list does not load the files
  if (!hashes.has(key)) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', await pdfBytes(documentId, versionNo));
    hashes.set(key, [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join(''));
  }
  return hashes.get(key);
}

async function readerVersion(document, version) {
  return {
    versionNo: version.versionNo,
    status: version.status,
    publishedAt: version.publishedAt,
    reportingPeriod: version.reportingPeriod,
    sha256: await pdfSha256(document.documentId, version.versionNo),
    file: clone(version.file),
  };
}

const withAuthors = async (document, version) => ({ ...(await readerVersion(document, version)), authors: clone(version.authors), tradingIdeas: [] });

const listItem = async (document) => ({
  documentId: document.documentId,
  title: document.title,
  publisher: document.publisher,
  documentType: document.documentType,
  accessClass: document.accessClass,
  symbols: [...document.symbols],
  currentVersion: await readerVersion(document, currentOf(document)),
});

/** What this reader may read and posts link to, most linked first. @param {Map<number, number>} counts documentId -> posts */
export async function listMostCitedFor(reader, counts, limit) {
  const cited = documents
    .filter((document) => counts.has(document.documentId) && mayRead(document, reader) && currentOf(document) !== null)
    .sort((a, b) => counts.get(b.documentId) - counts.get(a.documentId) || b.documentId - a.documentId)
    .slice(0, limit);
  return Promise.all(cited.map(async (document) => ({ ...(await listItem(document)), citations: counts.get(document.documentId) })));
}

/** @returns {Promise<{ data: object[], total: number }>} one page of what this reader may read */
export async function listResearchFor(reader, { documentType, symbol, page, pageSize }) {
  const readable = documents
    .filter((document) => mayRead(document, reader) && currentOf(document) !== null)
    .filter((document) => documentType === null || document.documentType === documentType)
    .filter((document) => symbol === null || document.symbols.includes(symbol))
    .sort((a, b) => Date.parse(currentOf(b).publishedAt) - Date.parse(currentOf(a).publishedAt) || b.documentId - a.documentId);
  const start = (page - 1) * pageSize;
  const data = await Promise.all(readable.slice(start, start + pageSize).map(listItem));
  return { data, total: readable.length };
}

/** The document as this reader sees it, or null (not readable and not there are the same). */
export async function getResearchFor(reader, documentId) {
  const document = documents.find((item) => item.documentId === documentId);
  if (!document || !mayRead(document, reader)) return null;
  const current = currentOf(document);
  return {
    documentId: document.documentId,
    title: document.title,
    publisher: document.publisher,
    documentType: document.documentType,
    accessClass: document.accessClass,
    canonicalUrl: null,
    licenseReference: document.licenseReference,
    symbols: [...document.symbols],
    currentVersion: current ? await withAuthors(document, current) : null,
    versions: await Promise.all(document.versions.map((version) => readerVersion(document, version))),
  };
}

/** @returns {Promise<{ document: 'missing' } | { version: 'missing' } | { answer: object }>} */
export async function getResearchVersionFor(reader, documentId, versionNo) {
  const document = documents.find((item) => item.documentId === documentId);
  if (!document || !mayRead(document, reader)) return { document: 'missing' };
  const version = document.versions.find((item) => item.versionNo === versionNo);
  if (!version) return { version: 'missing' };
  return { answer: { documentId, ...(await withAuthors(document, version)) } };
}

/** @returns {Promise<{ document: 'missing' } | { version: 'missing' } | { file: 'unavailable' | 'broken' } | { bytes: Uint8Array, sha256: string, fileName: string }>} */
export async function downloadResearchFor(reader, documentId, versionNo) {
  const document = documents.find((item) => item.documentId === documentId);
  if (!document || !mayRead(document, reader)) return { document: 'missing' };
  const version = document.versions.find((item) => item.versionNo === versionNo);
  if (!version) return { version: 'missing' };
  if (!version.file.available) return { file: 'unavailable' };
  if (downloadFailures.get(`${documentId}:${versionNo}`) === 'unavailable') return { file: 'broken' };
  return { bytes: await pdfBytes(documentId, versionNo), sha256: await pdfSha256(documentId, versionNo), fileName: `research-${documentId}-v${versionNo}.pdf` };
}

/**
 * The seams of the STAFF RESEARCH state (Batch 21f, researchStaffState.js), the only ways it reaches what the customer reads. There is ONE set of documents: the publisher creates, versions, approves and publishes the very documents below, and the
 * customer reads them by the routes above. These functions change nothing by themselves.
 *   onResearchReset(listener)         called after every reset
 *   setResearchGrantResolver(fn)      who holds an access grant (the staff state keeps the grants with their dates and revocations)
 *   registerUploadedPdf(id, no, bytes) the bytes of the PDF a publisher uploaded for a version (the customer downloads those, not the made-up ones)
 *   researchForStaff()                the LIVE documents (the staff state adds and changes them in place)
 */
export const onResearchReset = (listener) => {
  resetListeners.add(listener);
};
export const setResearchGrantResolver = (resolver) => {
  grantResolver = resolver;
};
export function registerUploadedPdf(documentId, versionNo, bytes) {
  uploadedBytes.set(`${documentId}:${versionNo}`, bytes);
  hashes.delete(`${documentId}:${versionNo}`);
}
export const researchForStaff = () => ({ documents });
