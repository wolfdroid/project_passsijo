import { MOCK_NOW } from './data/anchor.js';
import { instruments } from './data/instruments.js';
import { RESEARCH_GRANTS } from './data/researchDocuments.js';
import { madeUpPdf, onResearchReset, pdfBytes, pdfSha256, registerUploadedPdf, researchForStaff, setResearchGrantResolver } from './researchState.js';
import { maskUsername } from '../utils/credentialMask.js';
import { cleanMessageText } from '../utils/staffSupportContract.js';

/**
 * The STAFF RESEARCH state of the mock (Batch 21f; OpenAPI Staff Research and backend/src/modules/research, files, read only). It holds NO second set of documents: the documents are the ones of researchState.js (the customer's), which that file
 * only opens through the seams `researchForStaff`, `onResearchReset`, `setResearchGrantResolver` and `registerUploadedPdf`. What the publisher adds, and only that, is kept here: the uploads, the versions in every state (the customer's list of a
 * document keeps only the PUBLISHED and SUPERSEDED ones, rebuilt after every change), the authors, the workflow events, the access grants with their dates, and a few synthetic documents that make every state testable.
 *
 * THE RULES are the backend's: research.rules.js `planTransition` (submit from DRAFT or CHANGES_REQUESTED; requestChanges and approve only from IN_REVIEW and NOT by the person who submitted: 403 SECOND_PERSON_REQUIRED; publish from APPROVED,
 * 409 NOT_YET_DUE before a scheduled time; withdraw from PUBLISHED; submit, approve and publish need a CLEAN file: 409 FILE_NOT_CLEAN), one version in preparation per document (409 VERSION_IN_PROGRESS), authors checked (each once, exactly one LEAD,
 * all ACTIVE), a file used by one version only (409 FILE_ALREADY_USED), a grant only for an ENTITLED document (409 NOT_ENTITLED_DOCUMENT) and once per user (409 GRANT_EXISTS), a document is APPROVED while a version is published, WITHDRAWN when none is any more.
 *
 * ASUMSI (the mock, not the backend): the scan. A new PDF is PENDING and becomes CLEAN two seconds later on the clock of the mock (this is NOT an antivirus: it only looks for a marker in the text: "BIONS-MOCK-BLOCKED" makes it BLOCKED,
 * "BIONS-MOCK-SCAN-FAILED" makes it FAILED, "BIONS-MOCK-HOLD" keeps it PENDING for good, like a scanner that is not running); stocks are the mock's (BNSA to PNGN); a scheduled publication is NOT done by a worker (the publisher publishes
 * when it is due); nothing is audited; the mock is serial (the backend locks the document row). Everything starts again with the research mock. All fixtures are made up.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
export const SCAN_DELAY_MS = 2000;
export const UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
const UPLOADS_PER_HOUR = 20;
const KNOWN_SYMBOLS = instruments.map((instrument) => instrument.symbol);
const PUBLISHER_A = 902; // penerbit_hadi
const PUBLISHER_B = 903; // penerbit_rina

const directory = { nowMs: () => Date.parse(MOCK_NOW), userOf: () => null };
/** The handler gives the clock of the mock and the way to find a person of the sign-in mock. */
export function setResearchStaffDirectory({ nowMs, userOf }) {
  directory.nowMs = nowMs;
  directory.userOf = userOf;
}
const toIso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const nowIso = () => toIso(directory.nowMs());
const usernameOf = (userId) => directory.userOf(userId)?.username ?? `pengguna_${userId}`;

let meta = new Map(); // documentId -> { createdAt, versions: StaffVersion[] }
let files = new Map(); // fileId -> file
let authors = [];
let grants = [];
let nextId = { file: 8001, author: 10, grant: 10 };
let uploadsDisabled = false;
let uploadLimit = UPLOAD_MAX_BYTES;
let fault = null;
let committedWrites = 0;

const error = (status, code, message, details = []) => ({ error: { status, code, message, details } });

// ---------------------------------------------------------------- tests

/** One of 'lost' | 'error500' | 'garbage' | 'slow' | null: the answer of the NEXT committed write is lost, fails or is unreadable. Tests only. */
export const setStaffResearchFaultForTests = (kind) => {
  fault = kind;
};
export function takeStaffResearchFault() {
  const taken = fault;
  fault = null;
  return taken;
}
/** How many staff research writes were COMMITTED since the last reset (a write whose answer was lost counts). Tests only. */
export const staffResearchWritesForTests = () => committedWrites;
/** Tests only: uploads answer 503 UPLOADS_DISABLED (no scanner), and the size limit of an upload. */
export const setUploadsDisabledForTests = (value) => {
  uploadsDisabled = value;
};
export const setUploadLimitForTests = (bytes) => {
  uploadLimit = bytes;
};
export const researchStaffForTests = () => ({ files: structuredClone([...files.values()].map((file) => ({ ...file, bytes: undefined }))), grants: structuredClone(grants), meta: structuredClone([...meta.entries()]) });

// ---------------------------------------------------------------- text

/** The backend's plainText: cleaned, then at most `max` characters and `maxBytes` bytes. @returns {{ value: string | null } | { issue: true }} */
export function plain(value, { max, maxBytes = 4000, required = false }) {
  if (value === undefined || value === null) return required ? { issue: true } : { value: null };
  if (typeof value !== 'string' || value.length > max * 4) return { issue: true };
  const cleaned = cleanMessageText(value);
  if ([...cleaned].length > max || new TextEncoder().encode(cleaned).length > maxBytes) return { issue: true };
  if (required && cleaned.length === 0) return { issue: true };
  return { value: cleaned.length === 0 ? null : cleaned };
}

// ---------------------------------------------------------------- files

function scanOutcomeOf(bytes) {
  const head = new TextDecoder().decode(bytes.subarray(0, 200_000));
  if (head.includes('BIONS-MOCK-BLOCKED')) return { outcome: 'BLOCKED', scanResult: 'Mock-Test-Signature' };
  if (head.includes('BIONS-MOCK-SCAN-FAILED')) return { outcome: 'FAILED', scanResult: 'SCANNER_ERROR' };
  if (head.includes('BIONS-MOCK-HOLD')) return { outcome: 'HOLD', scanResult: null };
  return { outcome: 'CLEAN', scanResult: null };
}
export function fileStatus(file) {
  if (file.outcome === 'HOLD') return 'PENDING';
  return directory.nowMs() >= Date.parse(file.uploadedAt) + SCAN_DELAY_MS ? file.outcome : 'PENDING';
}
const fileView = (file) => {
  const status = fileStatus(file);
  return { fileId: file.fileId, purpose: 'RESEARCH_VERSION', status, usable: status === 'CLEAN', type: 'application/pdf', sizeBytes: file.sizeBytes, sha256: file.sha256, uploadedAt: file.uploadedAt, scan: { scanner: 'MOCK-SCAN (bukan antivirus)', result: status === 'PENDING' ? null : file.scanResult } };
};
const hex = async (bytes) => [...new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
const fileSha = async (file) => file.sha256 ?? (file.sha256 = file.bytes ? await hex(file.bytes) : await pdfSha256(file.usedBy.documentId, file.usedBy.versionNo));

/** POST /staff/research/uploads. @returns {Promise<{ error: object } | { result: object }>} */
export async function receiveUpload({ userId, contentType, contentLength, bytes }) {
  if (uploadsDisabled) return error(503, 'UPLOADS_DISABLED', 'Uploads are switched off on this server.');
  const type = String(contentType ?? '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/pdf') return error(415, 'UNSUPPORTED_FILE_TYPE', 'Allowed types for this upload: application/pdf.');
  if (contentLength !== null && contentLength > uploadLimit) return error(413, 'FILE_TOO_LARGE', `The file is larger than ${uploadLimit} bytes.`, { maxBytes: uploadLimit });
  const recent = [...files.values()].filter((file) => file.ownerUserId === userId && directory.nowMs() - Date.parse(file.uploadedAt) < 3600_000).length;
  if (recent >= UPLOADS_PER_HOUR) return error(429, 'TOO_MANY_UPLOADS', `At most ${UPLOADS_PER_HOUR} uploads per hour.`);
  if (bytes.length > uploadLimit) return error(413, 'FILE_TOO_LARGE', `The file is larger than ${uploadLimit} bytes.`, { maxBytes: uploadLimit });
  if (bytes.length === 0) return error(400, 'EMPTY_FILE', 'The file is empty.');
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') return error(415, 'FILE_TYPE_MISMATCH', 'The content of the file does not match its type.');
  const { outcome, scanResult } = scanOutcomeOf(bytes);
  const file = { fileId: nextId.file++, ownerUserId: userId, bytes, sizeBytes: bytes.length, sha256: await hex(bytes), uploadedAt: nowIso(), outcome, scanResult, usedBy: null };
  files.set(file.fileId, file);
  committedWrites += 1;
  return { result: fileView(file) };
}

/** GET /uploads/{fileId}: only the uploader's own file; another person's is "not found". */
export function readUpload(userId, fileId) {
  const file = files.get(fileId);
  if (!file || file.ownerUserId !== userId) return error(404, 'FILE_NOT_FOUND', 'File not found.');
  return { result: fileView(file) };
}

// ---------------------------------------------------------------- versions and documents

const versionIdOf = (documentId, versionNo) => documentId * 1000 + versionNo;
const documentOf = (documentId) => researchForStaff().documents.find((item) => item.documentId === documentId) ?? null;
const authorById = (authorId) => authors.find((item) => item.authorId === authorId) ?? null;
const readableAuthor = (entry) => {
  const author = authorById(entry.authorId);
  return { authorId: entry.authorId, displayName: author?.displayName ?? '', organization: author?.organization ?? null, authorType: author?.authorType ?? 'EDITORIAL', role: entry.role, conflictDisclosure: entry.conflictDisclosure };
};
const lastSubmitter = (version) => [...version.events].reverse().find((event) => event.eventType === 'SUBMITTED')?.actorUserId ?? null;
const OPEN_STATES = ['DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED'];
const EDITABLE_STATES = ['DRAFT', 'CHANGES_REQUESTED'];

/** What the customer's research mock holds for a document: only the PUBLISHED and SUPERSEDED versions, newest first, and whether the document is readable at all. */
function syncCustomer(documentId) {
  const document = documentOf(documentId);
  const record = meta.get(documentId);
  if (!document || !record) return;
  const readable = record.versions.filter((version) => ['PUBLISHED', 'SUPERSEDED'].includes(version.status));
  document.versions = readable
    .map((version) => {
      const file = files.get(version.fileId);
      return { versionNo: version.versionNo, status: version.status, publishedAt: version.publishedAt, reportingPeriod: version.reportingPeriod, file: { available: file ? fileStatus(file) === 'CLEAN' : false, sizeBytes: file ? file.sizeBytes : null }, authors: version.authors.map(readableAuthor) };
    })
    .sort((a, b) => b.versionNo - a.versionNo);
  for (const version of readable) {
    const file = files.get(version.fileId);
    if (file?.owned) registerUploadedPdf(documentId, version.versionNo, file.bytes);
  }
}

function documentStatus(documentId) {
  const versions = meta.get(documentId).versions;
  if (versions.some((version) => version.status === 'PUBLISHED')) return 'APPROVED';
  return versions.some((version) => version.status === 'WITHDRAWN') ? 'WITHDRAWN' : 'DRAFT';
}
function refresh(documentId) {
  const document = documentOf(documentId);
  document.staffStatus = documentStatus(documentId);
  syncCustomer(documentId);
}

async function versionView(documentId, version) {
  const file = files.get(version.fileId) ?? null;
  const sha256 = file ? await fileSha(file) : null;
  return {
    versionNo: version.versionNo,
    status: version.status,
    reportingPeriod: version.reportingPeriod,
    publishedAt: version.publishedAt,
    scheduledPublishAt: version.scheduledPublishAt,
    approvedByUserId: version.approvedByUserId,
    sha256,
    file: file ? { fileId: file.fileId, status: fileStatus(file), sizeBytes: file.sizeBytes } : null,
    createdAt: version.createdAt,
    authors: version.authors.map(readableAuthor),
    tradingIdeas: structuredClone(version.tradingIdeas),
    lessons: structuredClone(version.lessons),
    events: version.events.map((event) => ({ eventType: event.eventType, actorUserId: event.actorUserId, actorUsername: usernameOf(event.actorUserId), occurredAt: event.occurredAt, reason: event.reason ?? null, supersedesVersionId: event.supersedesVersionId ?? null })),
  };
}

const documentFields = (document) => ({ documentId: document.documentId, title: document.title, publisher: document.publisher, documentType: document.documentType, accessClass: document.accessClass, canonicalUrl: document.canonicalUrl ?? null, licenseReference: document.licenseReference, symbols: [...document.symbols] });

/** GET /staff/research/documents/{id}: null when there is none. */
export async function documentView(documentId) {
  const document = documentOf(documentId);
  const record = meta.get(documentId);
  if (!document || !record) return null;
  return { ...documentFields(document), status: document.staffStatus, createdAt: record.createdAt, versions: await Promise.all(record.versions.map((version) => versionView(documentId, version))) };
}

/** GET /staff/research/documents?status&page&pageSize */
export function listDocuments({ status, page, pageSize }) {
  const rows = researchForStaff().documents.filter((document) => meta.has(document.documentId) && (status === null || document.staffStatus === status)).sort((a, b) => b.documentId - a.documentId);
  const start = (page - 1) * pageSize;
  const data = rows.slice(start, start + pageSize).map((document) => {
    const versions = meta.get(document.documentId).versions;
    const latest = versions.length === 0 ? null : versions.reduce((best, version) => (version.versionNo > best.versionNo ? version : best));
    return { ...documentFields(document), status: document.staffStatus, latestVersion: latest ? { versionNo: latest.versionNo, status: latest.status } : null, createdAt: meta.get(document.documentId).createdAt };
  });
  return { data, page, pageSize, total: rows.length };
}

function symbolProblem(symbols) {
  const unknown = symbols.filter((symbol) => !KNOWN_SYMBOLS.includes(symbol));
  return unknown.length > 0 ? error(400, 'UNKNOWN_SYMBOL', `Unknown stock: ${unknown.join(', ')}.`, { symbols: unknown }) : null;
}

/** POST /staff/research/documents. @returns {Promise<{ error: object } | { result: object }>} */
export async function createDocument(fields) {
  const unknown = symbolProblem(fields.symbols);
  if (unknown) return unknown;
  const documentId = Math.max(0, ...researchForStaff().documents.map((item) => item.documentId)) + 1;
  researchForStaff().documents.push({ documentId, title: fields.title, publisher: fields.publisher, documentType: fields.documentType, accessClass: fields.accessClass, canonicalUrl: fields.canonicalUrl, licenseReference: fields.licenseReference, symbols: [...fields.symbols], versions: [], staffStatus: 'DRAFT' });
  meta.set(documentId, { createdAt: nowIso(), versions: [] });
  committedWrites += 1;
  return { result: await documentView(documentId) };
}

/** PATCH /staff/research/documents/{id}: fields left out stay; an access class change applies to every version at once (there is one class per document). */
export async function updateDocument(documentId, changes) {
  const document = documentOf(documentId);
  if (!document || !meta.has(documentId)) return error(404, 'RESEARCH_NOT_FOUND', 'Research document not found.');
  if (changes.symbols) {
    const unknown = symbolProblem(changes.symbols);
    if (unknown) return unknown;
  }
  const moved = SOURCE_FIELDS.some((field) => changes[field] !== undefined && (changes[field] ?? null) !== (document[field] ?? null));
  if (moved && meta.get(documentId).versions.some((version) => ['IN_REVIEW', 'APPROVED', 'PUBLISHED'].includes(version.status) && version.lessons.length > 0)) return error(409, 'SOURCE_LOCKED', "The assistant's lessons were reviewed with this source. Withdraw the version first.");
  for (const [key, value] of Object.entries(changes)) if (value !== undefined) document[key] = key === 'symbols' ? [...value] : value;
  committedWrites += 1;
  return { result: await documentView(documentId) };
}

/** The official sites the backend accepts as the source of a lesson (education.rules.js), with their subdomains, over https. */
export const TRUSTED_HOSTS = ['ojk.go.id', 'idx.co.id', 'ksei.co.id', 'idclear.co.id', 'bi.go.id', 'kemenkeu.go.id', 'lps.go.id'];
function isTrustedSource(link) {
  const url = URL.canParse(link) ? new URL(link) : null;
  return url?.protocol === 'https:' && TRUSTED_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
}
const SOURCE_FIELDS = ['title', 'publisher', 'canonicalUrl', 'documentType'];

/** What the assistant may use: the lessons of a PUBLISHED version of an EDUCATION document that every customer may read. */
export const publishedLessons = () => researchForStaff().documents
  .filter((document) => document.documentType === 'EDUCATION' && document.accessClass === 'PUBLIC')
  .flatMap((document) => (meta.get(document.documentId)?.versions ?? []).filter((version) => version.status === 'PUBLISHED').flatMap((version) => version.lessons.map((lesson) => ({
    sectionTitle: lesson.title, body: lesson.body, documentId: document.documentId, documentTitle: document.title, publisher: document.publisher, sourceUrl: document.canonicalUrl, versionNo: version.versionNo, publishedAt: version.publishedAt,
  }))));

function contentProblem({ authors: list, tradingIdeas, lessons }, document) {
  if (lessons?.length && document.documentType !== 'EDUCATION') return error(400, 'LESSONS_NOT_ALLOWED', 'Only an EDUCATION document can have lessons for the assistant.');
  if (list) {
    const bad = (message) => error(400, 'INVALID_AUTHORS', message);
    if (list.length === 0) return bad('A version needs at least one author.');
    if (new Set(list.map((entry) => entry.authorId)).size !== list.length) return bad('Each author can be listed once.');
    if (list.filter((entry) => entry.role === 'LEAD').length !== 1) return bad('A version needs exactly one LEAD author.');
    const wrong = list.filter((entry) => authorById(entry.authorId)?.status !== 'ACTIVE').map((entry) => entry.authorId);
    if (wrong.length > 0) return error(400, 'INVALID_AUTHORS', `Unknown or inactive author: ${wrong.join(', ')}.`, { authorIds: wrong });
  }
  if (tradingIdeas && new Set(tradingIdeas.map((idea) => idea.symbol)).size !== tradingIdeas.length) return error(400, 'INVALID_IDEAS', 'One trading idea per stock.');
  return null;
}

/** The file is the publisher's own, was uploaded for a research version, is usable and used by no version. */
function lockFile(userId, fileId) {
  const file = files.get(fileId);
  if (!file || file.ownerUserId !== userId) return { error: error(404, 'FILE_NOT_FOUND', `File ${fileId} not found.`) };
  if (['BLOCKED', 'FAILED'].includes(fileStatus(file))) return { error: error(409, 'FILE_NOT_USABLE', `File ${fileId} cannot be used.`, { fileId, status: fileStatus(file) }) };
  if (file.usedBy !== null) return { error: error(409, 'FILE_ALREADY_USED', `File ${fileId} already belongs to a version.`) };
  return { file };
}

/** POST /staff/research/documents/{id}/versions */
export async function createVersion({ staffUserId, documentId, fileId, reportingPeriod = null, authors: list, tradingIdeas = [], lessons = [] }) {
  const record = meta.get(documentId);
  if (!record || !documentOf(documentId)) return error(404, 'RESEARCH_NOT_FOUND', 'Research document not found.');
  const open = record.versions.find((version) => OPEN_STATES.includes(version.status));
  if (open) return error(409, 'VERSION_IN_PROGRESS', `Version ${open.versionNo} is still ${open.status}; finish it first.`, { versionNo: open.versionNo, status: open.status });
  const problem = contentProblem({ authors: list, tradingIdeas, lessons }, documentOf(documentId));
  if (problem) return problem;
  const locked = lockFile(staffUserId, fileId);
  if (locked.error) return locked.error;
  const versionNo = Math.max(0, ...record.versions.map((version) => version.versionNo)) + 1;
  record.versions.push({ versionNo, status: 'DRAFT', reportingPeriod, publishedAt: null, scheduledPublishAt: null, approvedByUserId: null, fileId, authors: structuredClone(list), tradingIdeas: structuredClone(tradingIdeas), lessons: structuredClone(lessons), createdAt: nowIso(), events: [{ eventType: 'DRAFT_CREATED', actorUserId: staffUserId, occurredAt: nowIso(), reason: null }] });
  locked.file.usedBy = { documentId, versionNo };
  locked.file.owned = true;
  refresh(documentId);
  committedWrites += 1;
  return { result: await documentView(documentId) };
}

const findVersion = (documentId, versionNo) => meta.get(documentId)?.versions.find((version) => version.versionNo === versionNo) ?? null;
function missing(documentId, versionNo) {
  if (!meta.has(documentId) || !documentOf(documentId)) return error(404, 'RESEARCH_NOT_FOUND', 'Research document not found.');
  return findVersion(documentId, versionNo) ? null : error(404, 'VERSION_NOT_FOUND', 'Version not found.');
}

/** PATCH /staff/research/documents/{id}/versions/{versionNo}: a DRAFT or CHANGES_REQUESTED version; a list sent replaces the old one. */
export async function updateVersion({ staffUserId, documentId, versionNo, ...changes }) {
  const absent = missing(documentId, versionNo);
  if (absent) return absent;
  const version = findVersion(documentId, versionNo);
  if (!EDITABLE_STATES.includes(version.status)) return error(409, 'INVALID_WORKFLOW_STATE', `Only a version in ${EDITABLE_STATES.join(' or ')} can be changed; it is ${version.status}.`);
  const problem = contentProblem(changes, documentOf(documentId));
  if (problem) return problem;
  let locked = null;
  if (changes.fileId !== undefined && changes.fileId !== version.fileId) {
    locked = lockFile(staffUserId, changes.fileId);
    if (locked.error) return locked.error;
  }
  if (changes.reportingPeriod !== undefined) version.reportingPeriod = changes.reportingPeriod;
  if (changes.authors) version.authors = structuredClone(changes.authors);
  if (changes.tradingIdeas) version.tradingIdeas = structuredClone(changes.tradingIdeas);
  if (changes.lessons) version.lessons = structuredClone(changes.lessons);
  if (locked) {
    const old = files.get(version.fileId);
    if (old) old.usedBy = null; // the old file is free again (the backend only counts versions that point to it)
    version.fileId = changes.fileId;
    locked.file.usedBy = { documentId, versionNo };
    locked.file.owned = true;
  }
  refresh(documentId);
  committedWrites += 1;
  return { result: await documentView(documentId) };
}

/** POST .../workflow: the plan of research.rules.js `planTransition`. */
export async function transition({ staffUserId, documentId, versionNo, action, reason = null, scheduledPublishAt = null }) {
  const absent = missing(documentId, versionNo);
  if (absent) return absent;
  const record = meta.get(documentId);
  const version = findVersion(documentId, versionNo);
  const file = files.get(version.fileId) ?? null;
  const fileClean = file !== null && fileStatus(file) === 'CLEAN';
  const submittedBy = lastSubmitter(version);
  const wrongState = (allowed) => error(409, 'INVALID_WORKFLOW_STATE', `This step needs a version in ${allowed.join(' or ')}; it is ${version.status}.`);
  const notClean = error(409, 'FILE_NOT_CLEAN', 'The PDF of this version has not passed the virus scan.');
  const document = documentOf(documentId);
  const noSource = version.lessons.length > 0 && !(document.documentType === 'EDUCATION' && isTrustedSource(document.canonicalUrl)) ? error(409, 'SOURCE_NOT_TRUSTED', 'Lessons for the assistant need an EDUCATION document with a link to an official source.') : null;
  const second = error(403, 'SECOND_PERSON_REQUIRED', 'Another research publisher must review a version you submitted.');
  const now = directory.nowMs();
  let next;
  let eventType;
  switch (action) {
    case 'submit':
      if (!EDITABLE_STATES.includes(version.status)) return wrongState(EDITABLE_STATES);
      if (!fileClean) return notClean;
      if (noSource) return noSource;
      next = 'IN_REVIEW';
      eventType = 'SUBMITTED';
      break;
    case 'requestChanges':
      if (version.status !== 'IN_REVIEW') return wrongState(['IN_REVIEW']);
      if (submittedBy === staffUserId) return second;
      next = 'CHANGES_REQUESTED';
      eventType = 'CHANGES_REQUESTED';
      break;
    case 'approve':
      if (version.status !== 'IN_REVIEW') return wrongState(['IN_REVIEW']);
      if (submittedBy === staffUserId) return second;
      if (!fileClean) return notClean;
      if (noSource) return noSource;
      next = 'APPROVED';
      eventType = 'APPROVED';
      break;
    case 'publish':
      if (version.status !== 'APPROVED') return wrongState(['APPROVED']);
      if (!fileClean) return notClean;
      if (noSource) return noSource;
      if (version.scheduledPublishAt && Date.parse(version.scheduledPublishAt) > now) return error(409, 'NOT_YET_DUE', `This version is scheduled for ${version.scheduledPublishAt}.`);
      next = 'PUBLISHED';
      eventType = 'PUBLISHED';
      break;
    default:
      if (version.status !== 'PUBLISHED') return wrongState(['PUBLISHED']);
      next = 'WITHDRAWN';
      eventType = 'WITHDRAWN';
  }
  if (action === 'approve' && scheduledPublishAt && Date.parse(scheduledPublishAt) <= now) return error(400, 'SCHEDULE_IN_PAST', 'scheduledPublishAt must be in the future.');
  const occurredAt = nowIso();
  if (action === 'publish') {
    const previous = record.versions.find((item) => item.status === 'PUBLISHED');
    if (previous) {
      previous.status = 'SUPERSEDED';
      previous.events.push({ eventType: 'SUPERSEDED', actorUserId: staffUserId, occurredAt, reason: null, supersedesVersionId: null });
    }
    version.status = 'PUBLISHED';
    version.publishedAt = occurredAt;
    version.events.push({ eventType: 'PUBLISHED', actorUserId: staffUserId, occurredAt, reason: null, supersedesVersionId: previous ? versionIdOf(documentId, previous.versionNo) : null });
  } else {
    version.status = next;
    if (action === 'approve') {
      version.approvedByUserId = staffUserId;
      version.scheduledPublishAt = scheduledPublishAt;
    }
    version.events.push({ eventType, actorUserId: staffUserId, occurredAt, reason, supersedesVersionId: null });
  }
  refresh(documentId);
  committedWrites += 1;
  return { result: await documentView(documentId) };
}

/** GET .../versions/{versionNo}/download: a CLEAN file of any version, for review. */
export async function reviewDownload(documentId, versionNo) {
  const absent = missing(documentId, versionNo);
  if (absent) return absent;
  const version = findVersion(documentId, versionNo);
  const file = files.get(version.fileId);
  if (!file) return error(409, 'FILE_NOT_AVAILABLE', 'This version has no downloadable file.');
  if (fileStatus(file) !== 'CLEAN') return error(409, 'FILE_NOT_AVAILABLE', 'This file is not available.', { status: fileStatus(file) });
  return { bytes: file.bytes ?? await pdfBytes(documentId, versionNo), sha256: await fileSha(file), fileName: `research-${documentId}-v${versionNo}.pdf` };
}

// ---------------------------------------------------------------- authors

export const listAuthors = () => ({ data: structuredClone(authors) });

export function createAuthor({ userId = null, displayName, organization = null, authorType, credentialReference = null }) {
  if (userId !== null) {
    const user = directory.userOf(userId);
    if (!user || user.role !== 'STAFF') return error(400, 'INVALID_AUTHOR_USER', 'An author account must be a staff user.');
  }
  const author = { authorId: nextId.author++, userId, displayName, organization, authorType, credentialReference, credentialVerifiedAt: null, status: 'ACTIVE' };
  authors.push(author);
  committedWrites += 1;
  return { result: structuredClone(author) };
}

// ---------------------------------------------------------------- grants

const grantActive = (grant, now) => Date.parse(grant.validFrom) <= now && (grant.validUntil === null || now < Date.parse(grant.validUntil)) && (grant.revokedAt === null || now < Date.parse(grant.revokedAt));
const grantView = (grant) => ({ ...structuredClone(grant), username: maskUsername(grant.username), active: grantActive(grant, directory.nowMs()) });

/** The customer's reads ask this: true or false when the staff state holds a grant record of THIS person for the document, else null (the plain set of researchState.js decides). */
function resolveGrant(userId, documentId) {
  const mine = grants.filter((grant) => grant.documentId === documentId && grant.userId === userId);
  if (mine.length === 0) return null; // this person has no grant record: the plain set decides (the dataset's own, and the test hook)
  return mine.some((grant) => grantActive(grant, directory.nowMs())); // a revoked, ended or not yet valid grant is a NO, whatever the plain set says
}
setResearchGrantResolver(resolveGrant);

export function listGrants(documentId) {
  if (!meta.has(documentId) || !documentOf(documentId)) return error(404, 'RESEARCH_NOT_FOUND', 'Research document not found.');
  return { result: { data: grants.filter((grant) => grant.documentId === documentId).map(grantView) } };
}

export function grantAccess({ documentId, userId, validFrom = null, validUntil = null }) {
  const from = validFrom ?? nowIso();
  if (validUntil && Date.parse(validUntil) <= Date.parse(from)) return error(400, 'INVALID_PERIOD', 'validUntil must be after validFrom.');
  const document = documentOf(documentId);
  if (!document || !meta.has(documentId)) return error(404, 'RESEARCH_NOT_FOUND', 'Research document not found.');
  if (document.accessClass !== 'ENTITLED') return error(409, 'NOT_ENTITLED_DOCUMENT', `Access grants are only for ENTITLED documents; this one is ${document.accessClass}.`);
  const user = directory.userOf(userId);
  if (!user || user.status !== 'ACTIVE') return error(404, 'USER_NOT_FOUND', 'No active user with this id.');
  const now = directory.nowMs();
  const current = grants.find((grant) => grant.documentId === documentId && grant.userId === userId && grant.revokedAt === null && (grant.validUntil === null || Date.parse(grant.validUntil) > now));
  if (current) return error(409, 'GRANT_EXISTS', 'This user already has a current or future grant for this document.', { grantId: current.grantId });
  const grant = { grantId: nextId.grant++, userId, username: user.username, documentId, validFrom: from, validUntil, revokedAt: null, createdAt: nowIso() };
  grants.push(grant);
  committedWrites += 1;
  return { result: grantView(grant) };
}

export function revokeGrant({ documentId, grantId }) {
  const grant = grants.find((item) => item.grantId === grantId);
  if (!grant || grant.documentId !== documentId) return error(404, 'GRANT_NOT_FOUND', 'Access grant not found.');
  if (grant.revokedAt !== null) return error(409, 'GRANT_ALREADY_REVOKED', 'This grant was revoked already.');
  grant.revokedAt = nowIso();
  committedWrites += 1;
  return { result: { ...grantView(grant), active: false } };
}

// ---------------------------------------------------------------- fixtures

const AUTHOR = (authorId, displayName, authorType, organization, status = 'ACTIVE', userId = null) => ({ authorId, userId, displayName, organization, authorType, credentialReference: authorType === 'EXTERNAL_ANALYST' ? 'SERT-SINTETIS-3' : null, credentialVerifiedAt: null, status });
const LEAD = (authorId) => ({ authorId, role: 'LEAD', conflictDisclosure: 'Tidak ada kepentingan yang perlu diungkapkan.' });
const ev = (eventType, actorUserId, occurredAt, reason = null) => ({ eventType, actorUserId, occurredAt, reason });
/** `bytes` null: a file of the dataset, read from researchState.js only when somebody opens it. */
const fixtureFile = (fileId, bytes, sizeBytes, outcome, scanResult = null) => ({ fileId, ownerUserId: PUBLISHER_A, bytes, sizeBytes, sha256: null, uploadedAt: '2026-11-01T01:00:00Z', outcome, scanResult, usedBy: null });

function seedFixtures() {
  meta = new Map();
  files = new Map();
  grants = [];
  nextId = { file: 8001, author: 10, grant: 10 };
  uploadsDisabled = false;
  uploadLimit = UPLOAD_MAX_BYTES;
  fault = null;
  committedWrites = 0;
  authors = [AUTHOR(1, 'Tim Riset BIONS', 'EDITORIAL', 'BIONS'), AUTHOR(2, 'Rina Pratama', 'INTERNAL_ANALYST', 'BIONS'), AUTHOR(3, 'Bima Santoso', 'EXTERNAL_ANALYST', 'Mitra Riset Sintetis'), AUTHOR(4, 'Penulis nonaktif', 'EXTERNAL_ANALYST', null, 'INACTIVE')];
  const documents = researchForStaff().documents;
  let fileId = 7001;
  for (const document of documents) {
    // the customer's own documents (105 and below): every readable version gets a CLEAN file and a history by the two publishers
    const versions = [...document.versions].sort((a, b) => a.versionNo - b.versionNo).map((version) => {
      const file = fixtureFile(fileId++, null, version.file.sizeBytes, version.file.available ? 'CLEAN' : 'HOLD');
      files.set(file.fileId, file);
      file.usedBy = { documentId: document.documentId, versionNo: version.versionNo };
      const at = version.publishedAt;
      return {
        versionNo: version.versionNo,
        status: version.status,
        reportingPeriod: version.reportingPeriod,
        publishedAt: version.publishedAt,
        scheduledPublishAt: null,
        approvedByUserId: PUBLISHER_B,
        fileId: file.fileId,
        authors: version.authors.map((author) => ({ authorId: author.authorId, role: author.role, conflictDisclosure: author.conflictDisclosure })),
        tradingIdeas: [],
        lessons: [],
        createdAt: at,
        events: [ev('DRAFT_CREATED', PUBLISHER_A, at), ev('SUBMITTED', PUBLISHER_A, at), ev('APPROVED', PUBLISHER_B, at), ev('PUBLISHED', PUBLISHER_B, at), ...(version.status === 'SUPERSEDED' ? [ev('SUPERSEDED', PUBLISHER_B, at)] : [])],
      };
    });
    document.staffStatus = 'APPROVED';
    document.canonicalUrl = null;
    meta.set(document.documentId, { createdAt: versions[0]?.createdAt ?? MOCK_NOW, versions });
  }
  const at = '2026-12-05T03:00:00Z';
  const synthetic = (documentId, title, versionStatus, { accessClass = 'ENTITLED', file = 'CLEAN', events = [], approvedBy = null, noVersion = false, withdrawnAt = false } = {}) => {
    documents.push({ documentId, title, publisher: 'BIONS Riset', documentType: 'COMPANY', accessClass, canonicalUrl: null, licenseReference: `LISENSI-SINTETIS-${documentId}`, symbols: ['BNSA'], versions: [], staffStatus: versionStatus === 'WITHDRAWN' ? 'WITHDRAWN' : 'DRAFT' });
    const versions = [];
    if (!noVersion) {
      const bytes = madeUpPdf(documentId, 1);
      const stored = fixtureFile(fileId++, bytes, bytes.length, file === 'PENDING' ? 'HOLD' : file, file === 'BLOCKED' ? 'Mock-Test-Signature' : file === 'FAILED' ? 'SCANNER_ERROR' : null);
      stored.usedBy = { documentId, versionNo: 1 };
      stored.owned = true;
      files.set(stored.fileId, stored);
      versions.push({ versionNo: 1, status: versionStatus, reportingPeriod: 'Kuartal IV 2026', publishedAt: withdrawnAt ? at : null, scheduledPublishAt: null, approvedByUserId: approvedBy, fileId: stored.fileId, authors: [LEAD(2)], tradingIdeas: [], lessons: [], createdAt: at, events: [ev('DRAFT_CREATED', PUBLISHER_A, at), ...events] });
    }
    meta.set(documentId, { createdAt: at, versions });
  };
  synthetic(106, 'Dokumen tanpa versi', 'DRAFT', { noVersion: true });
  synthetic(107, 'Draf siap diajukan (file CLEAN)', 'DRAFT');
  synthetic(108, 'Menunggu tinjauan orang kedua', 'IN_REVIEW', { events: [ev('SUBMITTED', PUBLISHER_A, at)] });
  synthetic(109, 'Perubahan diminta', 'CHANGES_REQUESTED', { events: [ev('SUBMITTED', PUBLISHER_A, at), ev('CHANGES_REQUESTED', PUBLISHER_B, at, 'Perjelas bagian risiko.')] });
  synthetic(110, 'Disetujui, siap terbit', 'APPROVED', { events: [ev('SUBMITTED', PUBLISHER_A, at), ev('APPROVED', PUBLISHER_B, at)], approvedBy: PUBLISHER_B });
  synthetic(111, 'Terbitan yang sudah ditarik', 'WITHDRAWN', { events: [ev('SUBMITTED', PUBLISHER_A, at), ev('APPROVED', PUBLISHER_B, at), ev('PUBLISHED', PUBLISHER_B, at), ev('WITHDRAWN', PUBLISHER_B, at, 'Data sumber dikoreksi.')], approvedBy: PUBLISHER_B, withdrawnAt: true });
  synthetic(112, 'Draf dengan file diblokir', 'DRAFT', { file: 'BLOCKED' });
  synthetic(113, 'Draf dengan file menunggu pemindaian', 'DRAFT', { file: 'PENDING' });
  for (const documentId of [...meta.keys()].filter((id) => id > 105)) syncCustomer(documentId); // the customer's own documents (105 and below) are left exactly as the dataset has them until a publisher changes one
  // the grant of the dataset (the demo customer holds one for 103) is a grant record like any other
  for (const [documentId, users] of Object.entries(RESEARCH_GRANTS)) {
    for (const userId of users) grants.push({ grantId: nextId.grant++, userId, username: directory.userOf(userId)?.username ?? `pengguna_${userId}`, documentId: Number(documentId), validFrom: '2026-11-01T00:00:00Z', validUntil: null, revokedAt: null, createdAt: '2026-11-01T00:00:00Z' });
  }
  void DAY_MS;
}
onResearchReset(seedFixtures);
seedFixtures();
