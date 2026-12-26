import { translate, wordsIn } from '../i18n/translate.js';
import { STAFF_CONTRACT_MESSAGES } from './staffContractMessages.js';
import { isValidId } from './identifiers.js';
import { ACCESS_CLASSES, AUTHOR_ROLES, AUTHOR_TYPES, DOCUMENT_TYPES } from './researchContract.js';
import { isResearchSymbol } from './researchFilters.js';
import { cleanMessageText } from './staffSupportContract.js';

/**
 * The Staff Research contract (Batch 21f): the fourteen operations of backend/docs/openapi.yaml (Staff, Research) and the scan state of an upload (GET /uploads/{fileId}, outside /staff; read only). Pure functions, no React, no store, no network.
 * Strict where the OpenAPI is strict: an id that is not a positive whole number, a status or type that is not in its list, a time that is not a UTC time or a body that is not an object refuses the whole answer (a TypeError that the service
 * turns into INVALID_RESPONSE). THREE KINDS OF FIELD are kept apart:
 *
 *   GUARANTEED by the OpenAPI  StaffResearchDocument (its versions, authors, ideas, events), StoredFile, AccessGrant, Author: read strictly.
 *   BACKEND-OBSERVED           the items of the document LIST are only `type: object` in the OpenAPI. Their fields are the ones research.service.js `staffList` writes today (the document, `status`, `latestVersion { versionNo, status }`, `createdAt`).
 *                              They are read strictly too (a list item without them is not shown), but they are not promised by the contract (STF-BE-16).
 *   NOT GUARANTEED             `file.status` of a version is a plain string in the OpenAPI (not an enum): a value that is not PENDING, CLEAN, BLOCKED or FAILED is kept as it is and counts as NOT CLEAN, never as clean.
 *
 *   POST  /staff/research/uploads                           the RAW PDF (Content-Type application/pdf)               -> 202 StoredFile (PENDING)
 *   GET   /uploads/{fileId}                                 the scan state of MY upload                               -> StoredFile
 *   GET   /staff/research/documents?status&page&pageSize    status: DRAFT | APPROVED | WITHDRAWN (the DOCUMENT's, not a version's) -> { data, page, pageSize, total }
 *   POST  /staff/research/documents                         ResearchDocumentRequest                                    -> 201 StaffResearchDocument
 *   GET   /staff/research/documents/{id}                                                                               -> StaffResearchDocument
 *   PATCH /staff/research/documents/{id}                    at least one field                                         -> StaffResearchDocument
 *   POST  /staff/research/documents/{id}/versions           { fileId, authors, reportingPeriod?, tradingIdeas? }       -> 201 StaffResearchDocument
 *   PATCH /staff/research/documents/{id}/versions/{no}      DRAFT or CHANGES_REQUESTED only                            -> StaffResearchDocument
 *   POST  /staff/research/documents/{id}/versions/{no}/workflow  { action, reason?, scheduledPublishAt? }              -> StaffResearchDocument
 *   GET   /staff/research/documents/{id}/versions/{no}/download  the review PDF (CLEAN files only)                     -> application/pdf
 *   GET, POST /staff/research/documents/{id}/grants         POST { userId, validFrom?, validUntil? }                   -> AccessGrant
 *   POST  /staff/research/documents/{id}/grants/{grantId}/revoke  { reason }                                           -> AccessGrant
 *   GET, POST /staff/research/authors                       POST { displayName, authorType, ... }                      -> Author
 */
export { ACCESS_CLASSES, AUTHOR_ROLES, AUTHOR_TYPES, DOCUMENT_TYPES };
export const DOCUMENT_STATUSES = Object.freeze(['DRAFT', 'APPROVED', 'WITHDRAWN']);
export const VERSION_STATUSES = Object.freeze(['DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED', 'PUBLISHED', 'SUPERSEDED', 'WITHDRAWN']);
export const OPEN_STATES = Object.freeze(['DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED']);
export const EDITABLE_STATES = Object.freeze(['DRAFT', 'CHANGES_REQUESTED']);
export const WORKFLOW_ACTIONS = Object.freeze(['submit', 'requestChanges', 'approve', 'publish', 'withdraw']);
export const EVENT_TYPES = Object.freeze(['DRAFT_CREATED', 'SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED', 'PUBLISHED', 'WITHDRAWN', 'SUPERSEDED']);
export const FILE_STATUSES = Object.freeze(['PENDING', 'CLEAN', 'BLOCKED', 'FAILED']);
export const AUTHOR_STATUSES = Object.freeze(['ACTIVE', 'INACTIVE']);
export const MAX_SYMBOLS = 10;
export const MAX_AUTHORS = 10;
export const MAX_LESSONS = 20;
export const MAX_LESSON_CHARS = 800;
/** The usual limit of a PDF upload (10 MiB). The server's own limit (UPLOAD_PDF_MAX_BYTES) decides: its 413 is handled. */
export const UPLOAD_ADVISORY_MAX_BYTES = 10 * 1024 * 1024;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const UTC_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;
const isInstant = (value) => typeof value === 'string' && value.length <= 40 && UTC_INSTANT.test(value) && !Number.isNaN(Date.parse(value));
const HEX64 = /^[0-9a-f]{64}$/;
const fail = (message) => {
  throw new TypeError(`Invalid staff research data: ${message}`);
};
const id = (value, name) => {
  if (!isValidId(value)) fail(name);
  return value;
};
const idOrNull = (value, name) => (value === null || value === undefined ? null : id(value, name));
const instant = (value, name) => {
  if (!isInstant(value)) fail(name);
  return value;
};
const instantOrNull = (value, name) => (value === null || value === undefined ? null : instant(value, name));
const text = (value, name, max) => {
  if (typeof value !== 'string' || value.length > max) fail(name);
  return value;
};
const textOrNull = (value, name, max) => (value === null || value === undefined ? null : text(value, name, max));
const oneOf = (value, list, name) => {
  if (!list.includes(value)) fail(name);
  return value;
};

// ---------------------------------------------------------------- what the server answers

/** StoredFile: an upload as its uploader sees it. `usable` is true only for a CLEAN file; an answer that says otherwise is refused. */
export function normalizeStoredFile(body, fileId) {
  if (!isObject(body)) fail('a file must be an object');
  const status = oneOf(body.status, FILE_STATUSES, 'file status');
  if (typeof body.usable !== 'boolean' || (body.usable && status !== 'CLEAN')) fail('usable');
  if (typeof body.sha256 !== 'string' || !HEX64.test(body.sha256)) fail('sha256');
  const scan = isObject(body.scan) ? { scanner: textOrNull(body.scan.scanner, 'scanner', 200), result: textOrNull(body.scan.result, 'scan result', 200) } : { scanner: null, result: null };
  const file = { fileId: id(body.fileId, 'fileId'), purpose: oneOf(body.purpose, ['POST_ATTACHMENT', 'RESEARCH_VERSION'], 'purpose'), status, usable: body.usable, type: oneOf(body.type, ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'], 'type'), sizeBytes: id(body.sizeBytes, 'sizeBytes'), sha256: body.sha256, uploadedAt: instant(body.uploadedAt, 'uploadedAt'), scan };
  if (fileId !== undefined && file.fileId !== fileId) fail('the answer is about another file');
  return file;
}

export function normalizeAuthor(item) {
  if (!isObject(item)) fail('an author must be an object');
  return { authorId: id(item.authorId, 'authorId'), userId: idOrNull(item.userId, 'userId'), displayName: text(item.displayName, 'displayName', 400), organization: textOrNull(item.organization, 'organization', 400), authorType: oneOf(item.authorType, AUTHOR_TYPES, 'authorType'), credentialReference: textOrNull(item.credentialReference, 'credentialReference', 400), credentialVerifiedAt: instantOrNull(item.credentialVerifiedAt, 'credentialVerifiedAt'), status: oneOf(item.status, AUTHOR_STATUSES, 'author status') };
}

export function normalizeAuthorList(body) {
  if (!isObject(body) || !Array.isArray(body.data) || body.data.length > 1000) fail('the answer must have a data list');
  const data = body.data.map(normalizeAuthor);
  if (new Set(data.map((author) => author.authorId)).size !== data.length) fail('an author appears twice');
  return { data };
}

export function normalizeGrant(item) {
  if (!isObject(item)) fail('a grant must be an object');
  if (typeof item.active !== 'boolean') fail('active');
  const grant = { grantId: id(item.grantId, 'grantId'), userId: id(item.userId, 'userId'), username: text(item.username, 'username', 200), documentId: id(item.documentId, 'documentId'), validFrom: instant(item.validFrom, 'validFrom'), validUntil: instantOrNull(item.validUntil, 'validUntil'), revokedAt: instantOrNull(item.revokedAt, 'revokedAt'), createdAt: instant(item.createdAt, 'createdAt'), active: item.active };
  return grant;
}

export function normalizeGrantList(body, documentId) {
  if (!isObject(body) || !Array.isArray(body.data) || body.data.length > 5000) fail('the answer must have a data list');
  const data = body.data.map(normalizeGrant);
  if (data.some((grant) => grant.documentId !== documentId)) fail('a grant of another document');
  if (new Set(data.map((grant) => grant.grantId)).size !== data.length) fail('a grant appears twice');
  return { data };
}

const readIdea = (idea) => {
  if (!isObject(idea)) fail('a trading idea must be an object');
  const money = (value, name) => (value === null || value === undefined ? null : text(value, name, 40));
  return { symbol: text(idea.symbol, 'idea symbol', 12), direction: oneOf(idea.direction, ['BUY', 'SELL'], 'direction'), currency: idea.currency === undefined ? null : oneOf(idea.currency, ['IDR'], 'currency'), entryLow: money(idea.entryLow, 'entryLow'), entryHigh: money(idea.entryHigh, 'entryHigh'), targetPrice: money(idea.targetPrice, 'targetPrice'), stopPrice: money(idea.stopPrice, 'stopPrice'), validFrom: instant(idea.validFrom, 'validFrom'), validUntil: instant(idea.validUntil, 'validUntil'), investmentHorizon: text(idea.investmentHorizon, 'investmentHorizon', 400), riskStatement: text(idea.riskStatement, 'riskStatement', 4000) };
};
const readVersionAuthor = (author) => {
  if (!isObject(author)) fail('a version author must be an object');
  return { authorId: id(author.authorId, 'authorId'), displayName: text(author.displayName, 'displayName', 400), organization: textOrNull(author.organization, 'organization', 400), authorType: oneOf(author.authorType, AUTHOR_TYPES, 'authorType'), role: oneOf(author.role, AUTHOR_ROLES, 'role'), conflictDisclosure: text(author.conflictDisclosure, 'conflictDisclosure', 4000) };
};
const readLesson = (lesson) => {
  if (!isObject(lesson)) fail('a lesson must be an object');
  return { title: text(lesson.title, 'lesson title', 500), body: text(lesson.body, 'lesson body', 4000) };
};
const readEvent = (event) => {
  if (!isObject(event)) fail('an event must be an object');
  return { eventType: oneOf(event.eventType, EVENT_TYPES, 'eventType'), actorUserId: id(event.actorUserId, 'actorUserId'), actorUsername: text(event.actorUsername, 'actorUsername', 200), occurredAt: instant(event.occurredAt, 'occurredAt'), reason: textOrNull(event.reason, 'reason', 4000), supersedesVersionId: idOrNull(event.supersedesVersionId, 'supersedesVersionId') };
};

export function normalizeStaffVersion(item) {
  if (!isObject(item)) fail('a version must be an object');
  if (!Array.isArray(item.authors) || item.authors.length > 20 || !Array.isArray(item.tradingIdeas) || item.tradingIdeas.length > 20 || !Array.isArray(item.events) || item.events.length > 200) fail('authors, ideas or events');
  const file = item.file === null || item.file === undefined ? null : (isObject(item.file) ? { fileId: id(item.file.fileId, 'file.fileId'), status: text(item.file.status, 'file.status', 40), sizeBytes: item.file.sizeBytes === null || item.file.sizeBytes === undefined ? null : id(item.file.sizeBytes, 'file.sizeBytes') } : fail('file'));
  const sha256 = item.sha256 === null || item.sha256 === undefined ? null : (HEX64.test(item.sha256) ? item.sha256 : fail('sha256'));
  const events = item.events.map(readEvent);
  const submitter = [...events].reverse().find((event) => event.eventType === 'SUBMITTED');
  return {
    versionNo: id(item.versionNo, 'versionNo'),
    status: oneOf(item.status, VERSION_STATUSES, 'version status'),
    reportingPeriod: textOrNull(item.reportingPeriod, 'reportingPeriod', 200),
    publishedAt: instantOrNull(item.publishedAt, 'publishedAt'),
    scheduledPublishAt: instantOrNull(item.scheduledPublishAt, 'scheduledPublishAt'),
    approvedByUserId: idOrNull(item.approvedByUserId, 'approvedByUserId'),
    sha256,
    file,
    fileIsClean: file !== null && file.status === 'CLEAN',
    createdAt: instant(item.createdAt, 'createdAt'),
    authors: item.authors.map(readVersionAuthor),
    tradingIdeas: item.tradingIdeas.map(readIdea),
    lessons: (item.lessons ?? []).map(readLesson),
    events,
    submittedByUserId: submitter ? submitter.actorUserId : null,
  };
}

function readDocumentFields(item) {
  if (!isObject(item)) fail('a document must be an object');
  if (!Array.isArray(item.symbols) || item.symbols.length > MAX_SYMBOLS) fail('symbols');
  return { documentId: id(item.documentId, 'documentId'), title: text(item.title, 'title', 800), publisher: text(item.publisher, 'publisher', 800), documentType: oneOf(item.documentType, DOCUMENT_TYPES, 'documentType'), accessClass: oneOf(item.accessClass, ACCESS_CLASSES, 'accessClass'), canonicalUrl: textOrNull(item.canonicalUrl, 'canonicalUrl', 600), licenseReference: text(item.licenseReference, 'licenseReference', 2000), symbols: item.symbols.map((symbol) => text(symbol, 'symbol', 12)), status: oneOf(item.status, DOCUMENT_STATUSES, 'document status'), createdAt: instant(item.createdAt, 'createdAt') };
}

/** StaffResearchDocument with every version. `documentId`: the one that was asked (a mismatch refuses the answer). */
export function normalizeStaffDocument(body, documentId) {
  const fields = readDocumentFields(body);
  if (documentId !== undefined && fields.documentId !== documentId) fail('the answer is about another document');
  if (!Array.isArray(body.versions) || body.versions.length > 500) fail('versions');
  const versions = body.versions.map(normalizeStaffVersion);
  if (new Set(versions.map((version) => version.versionNo)).size !== versions.length) fail('a version appears twice');
  if (versions.filter((version) => OPEN_STATES.includes(version.status)).length > 1) fail('more than one version in preparation');
  if (versions.filter((version) => version.status === 'PUBLISHED').length > 1) fail('more than one published version');
  return { ...fields, versions };
}

/** What the assistant knows: every lesson, and why it does not use some of them (`withheld`). */
export function normalizeKnowledge(body) {
  if (!isObject(body) || !Array.isArray(body.lessons) || !Array.isArray(body.trustedHosts)) fail('the answer must have lessons and trustedHosts');
  if (!Number.isSafeInteger(body.usedChars) || body.usedChars < 0) fail('usedChars');
  return {
    usedChars: body.usedChars,
    maxChars: id(body.maxChars, 'maxChars'),
    trustedHosts: body.trustedHosts.map((host) => text(host, 'trusted host', 200)),
    lessons: body.lessons.map((item) => {
      if (!isObject(item)) fail('a lesson must be an object');
      return { sectionTitle: text(item.sectionTitle, 'sectionTitle', 500), documentTitle: text(item.documentTitle, 'documentTitle', 800), documentId: idOrNull(item.documentId, 'documentId'), publisher: textOrNull(item.publisher, 'publisher', 800), sourceUrl: textOrNull(item.sourceUrl, 'sourceUrl', 600), versionNo: id(item.versionNo, 'versionNo'), publishedAt: instantOrNull(item.publishedAt, 'publishedAt'), withheld: item.withheld === null ? null : oneOf(item.withheld, ['NO_TRUSTED_SOURCE', 'LIMIT_REACHED'], 'withheld') };
    }),
  };
}

/** One page of the staff list (backend-observed items). */
export function normalizeStaffDocumentPage(body, asked) {
  if (!isObject(body) || !Array.isArray(body.data) || body.data.length > 100) fail('the answer must have a data list');
  if (!Number.isSafeInteger(body.page) || body.page < 1 || !Number.isSafeInteger(body.pageSize) || body.pageSize < 1 || !Number.isSafeInteger(body.total) || body.total < 0) fail('page, pageSize and total');
  if (body.page !== asked.page || body.pageSize !== asked.pageSize) fail('the answer is about another page');
  const items = body.data.map((item) => {
    const fields = readDocumentFields(item);
    if (asked.status !== null && fields.status !== asked.status) fail('the list holds a document of another status');
    const latest = item.latestVersion === null || item.latestVersion === undefined ? null : (isObject(item.latestVersion) ? { versionNo: id(item.latestVersion.versionNo, 'latestVersion.versionNo'), status: oneOf(item.latestVersion.status, VERSION_STATUSES, 'latestVersion.status') } : fail('latestVersion'));
    return { ...fields, latestVersion: latest };
  });
  if (new Set(items.map((item) => item.documentId)).size !== items.length) fail('a document appears twice');
  return { items, page: body.page, pageSize: body.pageSize, total: body.total };
}

// ---------------------------------------------------------------- what a person may type

const utf8Bytes = (value) => new TextEncoder().encode(value).length;

/** The backend's plainText: the text is CLEANED (NFC, \n line ends, no control characters, trimmed), then at most `max` characters and `maxBytes` bytes. @returns {{ ok: boolean, value: string | null, problem: string | null }} */
export function checkPlain(raw, { max, maxBytes = 4000, required = false, label: labelKey = 'label.field' }, language = 'id') {
  const say = wordsIn(STAFF_CONTRACT_MESSAGES, language);
  const label = say(labelKey);
  if (raw === undefined || raw === null || (typeof raw === 'string' && cleanMessageText(raw) === '')) return required ? { ok: false, value: null, problem: say('required', { label }) } : { ok: true, value: null, problem: null };
  if (typeof raw !== 'string' || raw.length > max * 4) return { ok: false, value: null, problem: say('max', { label, max }) };
  const value = cleanMessageText(raw);
  if ([...value].length > max) return { ok: false, value: null, problem: say('max', { label, max }) };
  if (utf8Bytes(value) > maxBytes) return { ok: false, value: null, problem: say('bytes', { label, max: maxBytes }) };
  return { ok: true, value, problem: null };
}

/** Stock codes typed as text ("BNSA, BMDK"): split on commas and spaces, each once. @returns {{ ok: boolean, value: string[], problem: string | null }} */
export function checkSymbols(raw, language = 'id') {
  const say = wordsIn(STAFF_CONTRACT_MESSAGES, language);
  const parts = String(raw ?? '').split(/[\s,]+/).filter(Boolean);
  if (parts.length > MAX_SYMBOLS) return { ok: false, value: [], problem: say('symbols.max', { max: MAX_SYMBOLS }) };
  if (new Set(parts).size !== parts.length) return { ok: false, value: [], problem: say('symbols.once') };
  if (!parts.every((part) => isResearchSymbol(part))) return { ok: false, value: [], problem: say('symbols.format') };
  return { ok: true, value: parts, problem: null };
}

const HTTPS = (value) => {
  try {
    return value.length <= 500 && new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
};

/**
 * The fields of a document from a form (text as typed): a body that is exactly what the server reads, or the problems field by field. `creating`: every required field is needed; otherwise only the ones named in `changed` are sent
 * (a change sends at least one).
 * @param {{ title: string, publisher: string, accessClass: string | null, licenseReference: string, documentType: string | null, canonicalUrl: string, symbols: string }} draft
 * @param {{ creating: boolean, changed?: string[] }} options
 */
export function checkDocumentInput(draft, { creating, changed = [] }, language = 'id') {
  const say = wordsIn(STAFF_CONTRACT_MESSAGES, language);
  const problems = {};
  const body = {};
  const wants = (field) => creating || changed.includes(field);
  for (const [field, max] of [['title', 200], ['publisher', 200], ['licenseReference', 500]]) {
    if (!wants(field)) continue;
    const read = checkPlain(draft[field], { max, maxBytes: max, required: true, label: `label.${field}` }, language);
    if (read.ok) body[field] = read.value;
    else problems[field] = read.problem;
  }
  if (wants('accessClass')) {
    if (ACCESS_CLASSES.includes(draft.accessClass)) body.accessClass = draft.accessClass;
    else problems.accessClass = say('accessClass');
  }
  if (wants('documentType')) {
    if (DOCUMENT_TYPES.includes(draft.documentType)) body.documentType = draft.documentType;
    else problems.documentType = say('documentType');
  }
  if (wants('canonicalUrl')) {
    const url = String(draft.canonicalUrl ?? '').trim();
    if (url === '') {
      if (!creating) body.canonicalUrl = null;
    } else if (HTTPS(url)) body.canonicalUrl = url;
    else problems.canonicalUrl = say('url');
  }
  if (wants('symbols')) {
    const read = checkSymbols(draft.symbols, language);
    if (read.ok) body.symbols = read.value;
    else problems.symbols = read.problem;
  }
  if (!creating && Object.keys(body).length === 0 && Object.keys(problems).length === 0) problems.form = say('unchanged');
  return { ok: Object.keys(problems).length === 0, body, problems };
}

/** The authors of a version: 1 to 10, each once, exactly one LEAD, only ACTIVE ones that the server listed, a disclosure for each. @param {{ authorId: number, role: string, conflictDisclosure: string }[]} rows @param {{ authorId: number, status: string }[]} known */
export function checkVersionAuthors(rows, known, language = 'id') {
  const say = wordsIn(STAFF_CONTRACT_MESSAGES, language);
  const problems = [];
  if (rows.length < 1) problems.push(say('authors.min'));
  if (rows.length > MAX_AUTHORS) problems.push(say('authors.max', { max: MAX_AUTHORS }));
  if (new Set(rows.map((row) => row.authorId)).size !== rows.length) problems.push(say('authors.once'));
  if (rows.filter((row) => row.role === 'LEAD').length !== 1) problems.push(say('authors.lead'));
  const value = [];
  for (const row of rows) {
    const author = known.find((item) => item.authorId === row.authorId);
    if (!author || author.status !== 'ACTIVE') problems.push(say('authors.unknown', { id: row.authorId }));
    if (!AUTHOR_ROLES.includes(row.role)) problems.push(say('authors.role'));
    const disclosure = checkPlain(row.conflictDisclosure, { max: 1000, maxBytes: 4000, required: true, label: 'label.disclosure' }, language);
    if (!disclosure.ok) problems.push(disclosure.problem);
    else value.push({ authorId: row.authorId, role: row.role, conflictDisclosure: disclosure.value });
  }
  return { ok: problems.length === 0, value, problems: [...new Set(problems)] };
}

/** The lessons of a version, for the assistant: at most 20, each with a title and a text. @param {{ title: string, body: string }[]} rows */
export function checkLessons(rows, language = 'id') {
  const problems = [];
  const value = rows.map((row) => {
    const title = checkPlain(row.title, { max: 200, maxBytes: 500, required: true, label: 'label.lessonTitle' }, language);
    const body = checkPlain(row.body, { max: MAX_LESSON_CHARS, required: true, label: 'label.lessonBody' }, language);
    problems.push(...[title.problem, body.problem].filter(Boolean));
    return { title: title.value, body: body.value };
  });
  return { ok: problems.length === 0 && rows.length <= MAX_LESSONS, value, problems: [...new Set(problems)] };
}

export function checkReportingPeriod(raw, language = 'id') {
  return checkPlain(raw, { max: 48, maxBytes: 48, label: 'label.period' }, language);
}

/** The reason of a workflow step: required (10 to 400 characters, 400 bytes) for requestChanges and withdraw, optional (and then sent only if given) otherwise. */
export function checkWorkflowReason(action, raw, language = 'id') {
  const needed = action === 'requestChanges' || action === 'withdraw';
  const read = checkPlain(raw, { max: 400, maxBytes: 400, required: needed, label: 'label.reason' }, language);
  if (!read.ok) return read;
  if (needed && [...read.value].length < 10) return { ok: false, value: null, problem: translate(STAFF_CONTRACT_MESSAGES, language, 'min', { label: translate(STAFF_CONTRACT_MESSAGES, language, 'label.reason'), min: 10 }) };
  return read;
}

/** A schedule typed as a local date and time ("2026-12-30T09:00"): a UTC time that is in the future, or null when empty. @returns {{ ok: boolean, value: string | null, problem: string | null }} */
export function checkSchedule(raw, now = Date.now(), language = 'id') {
  const say = wordsIn(STAFF_CONTRACT_MESSAGES, language);
  const text = String(raw ?? '').trim();
  if (text === '') return { ok: true, value: null, problem: null };
  const at = new Date(text);
  if (Number.isNaN(at.getTime())) return { ok: false, value: null, problem: say('publish.invalid') };
  if (at.getTime() <= now) return { ok: false, value: null, problem: say('publish.past') };
  return { ok: true, value: at.toISOString().replace(/\.\d{3}Z$/, 'Z'), problem: null };
}

export function checkAuthorInput(draft, language = 'id') {
  const problems = {};
  const body = {};
  const name = checkPlain(draft.displayName, { max: 200, maxBytes: 200, required: true, label: 'label.name' }, language);
  if (name.ok) body.displayName = name.value;
  else problems.displayName = name.problem;
  if (AUTHOR_TYPES.includes(draft.authorType)) body.authorType = draft.authorType;
  else problems.authorType = translate(STAFF_CONTRACT_MESSAGES, language, 'authorType');
  for (const field of ['organization', 'credentialReference']) {
    const read = checkPlain(draft[field], { max: 200, maxBytes: 200, label: `label.${field}` }, language);
    if (!read.ok) problems[field] = read.problem;
    else if (read.value !== null) body[field] = read.value;
  }
  return { ok: Object.keys(problems).length === 0, body, problems };
}

/** A grant from a form: an EXACT user id (a positive whole number, as plain digits) and an optional period. */
export function checkGrantInput(draft, now = Date.now(), language = 'id') {
  const say = wordsIn(STAFF_CONTRACT_MESSAGES, language);
  const problems = {};
  const body = {};
  const text = String(draft.userId ?? '').trim();
  if (/^[1-9]\d{0,14}$/.test(text)) body.userId = Number(text);
  else problems.userId = say('userId');
  const from = checkSchedule(draft.validFrom, -Infinity);
  const until = checkSchedule(draft.validUntil, now, language);
  if (!from.ok) problems.validFrom = say('start.invalid');
  else if (from.value) body.validFrom = from.value;
  if (!until.ok) problems.validUntil = until.problem;
  else if (until.value) body.validUntil = until.value;
  if (body.validFrom && body.validUntil && Date.parse(body.validUntil) <= Date.parse(body.validFrom)) problems.validUntil = say('expiry.order');
  return { ok: Object.keys(problems).length === 0, body, problems };
}

/** A PDF chosen for upload: it must be there, named like a PDF, of the PDF type, not empty and within the advisory size. The first bytes are checked by `checkPdfSignature`. */
export function checkPdfFile(file, maxBytes = UPLOAD_ADVISORY_MAX_BYTES, language = 'id') {
  const say = wordsIn(STAFF_CONTRACT_MESSAGES, language);
  if (!file || typeof file.size !== 'number') return { ok: false, problem: say('file.none') };
  if (file.type !== 'application/pdf' || !/\.pdf$/i.test(file.name ?? '')) return { ok: false, problem: say('file.type') };
  if (file.size === 0) return { ok: false, problem: say('file.empty') };
  if (file.size > maxBytes) return { ok: false, problem: say('file.large', { max: Math.round(maxBytes / 1024 / 1024) }) };
  return { ok: true, problem: null };
}

/** The first bytes of a PDF are "%PDF-". @param {Blob} file @returns {Promise<boolean | null>} null when this browser can not read the file */
export async function checkPdfSignature(file) {
  try {
    const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
    return new TextDecoder().decode(head) === '%PDF-';
  } catch {
    return null;
  }
}
