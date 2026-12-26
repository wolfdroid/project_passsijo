import { isValidId } from '../utils/identifiers.js';
import {
  ACCESS_CLASSES, AUTHOR_ROLES, AUTHOR_TYPES, DOCUMENT_TYPES, MAX_AUTHORS, MAX_SYMBOLS, WORKFLOW_ACTIONS,
  checkLessons, checkPlain, checkReportingPeriod, checkWorkflowReason, normalizeAuthor, normalizeGrant, normalizeStaffDocument, normalizeStoredFile,
} from '../utils/staffResearchContract.js';
import { isResearchSymbol } from '../utils/researchFilters.js';

/**
 * The method and path ALLOWLIST of the Staff Research write transport (Batch 21f). The list is closed and has NINE entries (OpenAPI Staff Research, backend/docs/openapi.yaml, read only):
 *
 *   uploadPdf         POST  /staff/research/uploads                                              the RAW PDF (a Blob of type application/pdf, no multipart, no JSON)            202 StoredFile (PENDING)
 *   createDocument    POST  /staff/research/documents                                            ResearchDocumentRequest                                                         201 the document (DRAFT)
 *   updateDocument    PATCH /staff/research/documents/{documentId}                               at least one of title, publisher, canonicalUrl, accessClass, licenseReference, documentType, symbols   200 the document
 *   createVersion     POST  /staff/research/documents/{documentId}/versions                      { fileId, authors, reportingPeriod?, lessons? }                                           201 the document
 *   updateVersion     PATCH /staff/research/documents/{documentId}/versions/{versionNo}          at least one of fileId, reportingPeriod, authors, lessons                                200 the document
 *   workflow          POST  /staff/research/documents/{documentId}/versions/{versionNo}/workflow { action, reason?, scheduledPublishAt? }                                         200 the document
 *   createGrant       POST  /staff/research/documents/{documentId}/grants                        { userId, validFrom?, validUntil? }                                             201 AccessGrant
 *   revokeGrant       POST  /staff/research/documents/{documentId}/grants/{grantId}/revoke      { reason }                                                                      200 AccessGrant
 *   createAuthor      POST  /staff/research/authors                                              { displayName, authorType, organization?, credentialReference? }                201 Author
 *
 * NO Idempotency-Key: the contract has none for any of them, and none is invented. A write is sent ONCE and never replayed. `rejectionStatuses` are the statuses the contract documents: ONLY those mean "the server refused, nothing was done";
 * any other status (a 5xx, a 429) is an answer the contract does not promise, so the outcome is UNCERTAIN, never "failed". `parse(answer, { ids, body })` checks that the answer is about what was asked (the document, the version and its state,
 * the file, the user, the reason); it throws a TypeError when it is not (the transport turns that into an INVALID_RESPONSE with an uncertain outcome). The trading ideas are not written by this app: it never sends `tradingIdeas`, so the ones
 * a version has stay as they are. Text must already be what the server reads (cleaned); the screen checks it with the checks of utils/staffResearchContract.js. Nothing of the other write policies is widened and nothing allowed there is reachable here.
 * No React, no store, no network.
 */
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const hasOnly = (value, keys) => Object.keys(value).every((key) => keys.includes(key));
const isBlob = (value) => typeof Blob !== 'undefined' && value instanceof Blob;
const cleaned = (raw, rules) => {
  const checked = checkPlain(raw, rules);
  return checked.ok && checked.value === raw;
};
const isTime = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value) && !Number.isNaN(Date.parse(value));
const isHttps = (value) => {
  try {
    return value.length <= 500 && new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
};

const DOCUMENT_KEYS = ['title', 'publisher', 'canonicalUrl', 'accessClass', 'licenseReference', 'documentType', 'symbols'];
function documentFieldsOk(body, { creating }) {
  if (!isObject(body) || !hasOnly(body, DOCUMENT_KEYS)) return false;
  const required = ['title', 'publisher', 'accessClass', 'licenseReference', 'documentType'];
  if (creating ? !required.every((key) => body[key] !== undefined) : Object.keys(body).length === 0) return false;
  if (body.title !== undefined && !cleaned(body.title, { max: 200, maxBytes: 200, required: true })) return false;
  if (body.publisher !== undefined && !cleaned(body.publisher, { max: 200, maxBytes: 200, required: true })) return false;
  if (body.licenseReference !== undefined && !cleaned(body.licenseReference, { max: 500, maxBytes: 500, required: true })) return false;
  if (body.accessClass !== undefined && !ACCESS_CLASSES.includes(body.accessClass)) return false;
  if (body.documentType !== undefined && !DOCUMENT_TYPES.includes(body.documentType)) return false;
  if (body.canonicalUrl !== undefined && body.canonicalUrl !== null && !isHttps(body.canonicalUrl)) return false;
  if (body.symbols !== undefined && !(Array.isArray(body.symbols) && body.symbols.length <= MAX_SYMBOLS && new Set(body.symbols).size === body.symbols.length && body.symbols.every((symbol) => isResearchSymbol(symbol)))) return false;
  return true;
}

function authorsOk(list) {
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_AUTHORS) return false;
  if (new Set(list.map((entry) => entry?.authorId)).size !== list.length || list.filter((entry) => entry?.role === 'LEAD').length !== 1) return false;
  return list.every((entry) => isObject(entry) && hasOnly(entry, ['authorId', 'role', 'conflictDisclosure']) && Object.keys(entry).length === 3 && isValidId(entry.authorId) && AUTHOR_ROLES.includes(entry.role) && cleaned(entry.conflictDisclosure, { max: 1000, maxBytes: 4000, required: true }));
}
const lessonsOk = (list) => list === undefined || (Array.isArray(list) && list.every((entry) => isObject(entry) && hasOnly(entry, ['title', 'body'])) && checkLessons(list).ok && JSON.stringify(checkLessons(list).value) === JSON.stringify(list));
const reportingOk = (value) => value === undefined || (typeof value === 'string' && checkReportingPeriod(value).ok && checkReportingPeriod(value).value === value);

export const isUploadBody = (body) => isBlob(body) && body.type === 'application/pdf' && body.size > 0;
export const isCreateDocumentBody = (body) => documentFieldsOk(body, { creating: true });
export const isUpdateDocumentBody = (body) => documentFieldsOk(body, { creating: false });
export const isCreateVersionBody = (body) => isObject(body) && hasOnly(body, ['fileId', 'reportingPeriod', 'authors', 'lessons']) && isValidId(body.fileId) && authorsOk(body.authors) && reportingOk(body.reportingPeriod) && lessonsOk(body.lessons);
export const isUpdateVersionBody = (body) => isObject(body) && hasOnly(body, ['fileId', 'reportingPeriod', 'authors', 'lessons']) && Object.keys(body).length > 0 && (body.fileId === undefined || isValidId(body.fileId)) && (body.authors === undefined || authorsOk(body.authors)) && reportingOk(body.reportingPeriod) && lessonsOk(body.lessons);
export const isWorkflowBody = (body) => {
  if (!isObject(body) || !hasOnly(body, ['action', 'reason', 'scheduledPublishAt']) || !WORKFLOW_ACTIONS.includes(body.action)) return false;
  if (body.reason !== undefined) {
    const checked = checkWorkflowReason(body.action, body.reason);
    if (!checked.ok || checked.value !== body.reason) return false;
  } else if (body.action === 'requestChanges' || body.action === 'withdraw') return false;
  return body.scheduledPublishAt === undefined || (body.action === 'approve' && isTime(body.scheduledPublishAt));
};
export const isCreateGrantBody = (body) => isObject(body) && hasOnly(body, ['userId', 'validFrom', 'validUntil']) && isValidId(body.userId) && (body.validFrom === undefined || isTime(body.validFrom)) && (body.validUntil === undefined || isTime(body.validUntil)) && (body.validFrom === undefined || body.validUntil === undefined || Date.parse(body.validUntil) > Date.parse(body.validFrom));
export const isRevokeGrantBody = (body) => isObject(body) && Object.keys(body).length === 1 && cleaned(body.reason, { max: 400, maxBytes: 400, required: true });
export const isCreateAuthorBody = (body) => isObject(body) && hasOnly(body, ['displayName', 'authorType', 'organization', 'credentialReference']) && cleaned(body.displayName, { max: 200, maxBytes: 200, required: true }) && AUTHOR_TYPES.includes(body.authorType)
  && (body.organization === undefined || (typeof body.organization === 'string' && cleaned(body.organization, { max: 200, maxBytes: 200 }) && body.organization !== '')) && (body.credentialReference === undefined || (typeof body.credentialReference === 'string' && cleaned(body.credentialReference, { max: 200, maxBytes: 200 }) && body.credentialReference !== ''));

const step = { submit: 'IN_REVIEW', requestChanges: 'CHANGES_REQUESTED', approve: 'APPROVED', publish: 'PUBLISHED', withdraw: 'WITHDRAWN' };
const stepEvent = { submit: 'SUBMITTED', requestChanges: 'CHANGES_REQUESTED', approve: 'APPROVED', publish: 'PUBLISHED', withdraw: 'WITHDRAWN' };
const sameAuthors = (version, asked) => version.authors.length === asked.length && asked.every((entry) => version.authors.some((author) => author.authorId === entry.authorId && author.role === entry.role && author.conflictDisclosure === entry.conflictDisclosure));
const sameLessons = (version, asked) => JSON.stringify(version.lessons) === JSON.stringify(asked);
const documentOf = (answer, ids) => normalizeStaffDocument(answer?.data, ids.documentId);
const versionOf = (document, versionNo) => document.versions.find((version) => version.versionNo === versionNo) ?? null;

export const STAFF_RESEARCH_WRITE_OPERATIONS = Object.freeze([
  Object.freeze({
    name: 'uploadPdf', method: 'POST', kind: 'pdf', validBody: isUploadBody, statuses: Object.freeze([202]), rejectionStatuses: Object.freeze([400, 401, 403, 413, 415, 429, 503]),
    parse: (answer, { body }) => {
      const file = normalizeStoredFile(answer?.data);
      if (file.purpose !== 'RESEARCH_VERSION' || file.type !== 'application/pdf' || file.sizeBytes !== body.size || file.status === 'CLEAN' && file.usable === false) throw new TypeError('The stored file is not the one that was uploaded.');
      return file;
    },
  }),
  Object.freeze({
    name: 'createDocument', method: 'POST', kind: 'json', validBody: isCreateDocumentBody, statuses: Object.freeze([201]), rejectionStatuses: Object.freeze([400, 401, 403]),
    parse: (answer, { body }) => {
      const document = normalizeStaffDocument(answer?.data);
      const same = DOCUMENT_KEYS.every((key) => key === 'canonicalUrl' || key === 'symbols' || document[key] === body[key]) && (document.canonicalUrl ?? null) === (body.canonicalUrl ?? null) && JSON.stringify(document.symbols) === JSON.stringify(body.symbols ?? []);
      if (!same || document.status !== 'DRAFT' || document.versions.length !== 0) throw new TypeError('The document is not the one that was asked for.');
      return document;
    },
  }),
  Object.freeze({
    name: 'updateDocument', method: 'PATCH', kind: 'json', validBody: isUpdateDocumentBody, statuses: Object.freeze([200]), rejectionStatuses: Object.freeze([400, 401, 403, 404, 409]),
    parse: (answer, { ids, body }) => {
      const document = documentOf(answer, ids);
      for (const [key, value] of Object.entries(body)) {
        if (key === 'symbols' ? JSON.stringify(document.symbols) !== JSON.stringify(value) : (document[key] ?? null) !== value) throw new TypeError('The document was not changed as asked.');
      }
      return document;
    },
  }),
  Object.freeze({
    name: 'createVersion', method: 'POST', kind: 'json', validBody: isCreateVersionBody, statuses: Object.freeze([201]), rejectionStatuses: Object.freeze([400, 401, 403, 404, 409]),
    parse: (answer, { ids, body }) => {
      const document = documentOf(answer, ids);
      const newest = document.versions.reduce((best, version) => (best === null || version.versionNo > best.versionNo ? version : best), null);
      if (!newest || newest.status !== 'DRAFT' || newest.file?.fileId !== body.fileId || !sameAuthors(newest, body.authors) || (newest.reportingPeriod ?? null) !== (body.reportingPeriod ?? null) || !sameLessons(newest, body.lessons ?? [])) throw new TypeError('The new version is not the one that was asked for.');
      return document;
    },
  }),
  Object.freeze({
    name: 'updateVersion', method: 'PATCH', kind: 'json', validBody: isUpdateVersionBody, statuses: Object.freeze([200]), rejectionStatuses: Object.freeze([400, 401, 403, 404, 409]),
    parse: (answer, { ids, body }) => {
      const document = documentOf(answer, ids);
      const version = versionOf(document, ids.versionNo);
      if (!version || (body.fileId !== undefined && version.file?.fileId !== body.fileId) || (body.authors !== undefined && !sameAuthors(version, body.authors)) || (body.reportingPeriod !== undefined && (version.reportingPeriod ?? null) !== body.reportingPeriod) || (body.lessons !== undefined && !sameLessons(version, body.lessons))) throw new TypeError('The version was not changed as asked.');
      return document;
    },
  }),
  Object.freeze({
    name: 'workflow', method: 'POST', kind: 'json', validBody: isWorkflowBody, statuses: Object.freeze([200]), rejectionStatuses: Object.freeze([400, 401, 403, 404, 409]),
    parse: (answer, { ids, body }) => {
      const document = documentOf(answer, ids);
      const version = versionOf(document, ids.versionNo);
      const last = version?.events.at(-1);
      if (!version || version.status !== step[body.action] || !last || last.eventType !== stepEvent[body.action]) throw new TypeError('The version is not in the state this step leaves it in.');
      if ((body.action === 'requestChanges' || body.action === 'withdraw') && last.reason !== body.reason) throw new TypeError('The reason is not the one that was given.');
      if (body.action === 'approve' && body.scheduledPublishAt !== undefined && version.scheduledPublishAt !== body.scheduledPublishAt) throw new TypeError('The schedule is not the one that was asked for.');
      return document;
    },
  }),
  Object.freeze({
    name: 'createGrant', method: 'POST', kind: 'json', validBody: isCreateGrantBody, statuses: Object.freeze([201]), rejectionStatuses: Object.freeze([400, 401, 403, 404, 409]),
    parse: (answer, { ids, body }) => {
      const grant = normalizeGrant(answer?.data);
      if (grant.documentId !== ids.documentId || grant.userId !== body.userId || grant.revokedAt !== null || (body.validUntil !== undefined && grant.validUntil !== body.validUntil) || (body.validFrom !== undefined && grant.validFrom !== body.validFrom)) throw new TypeError('The grant is not the one that was asked for.');
      return grant;
    },
  }),
  Object.freeze({
    name: 'revokeGrant', method: 'POST', kind: 'json', validBody: isRevokeGrantBody, statuses: Object.freeze([200]), rejectionStatuses: Object.freeze([400, 401, 403, 404, 409]),
    parse: (answer, { ids }) => {
      const grant = normalizeGrant(answer?.data);
      if (grant.documentId !== ids.documentId || grant.grantId !== ids.grantId || grant.revokedAt === null || grant.active) throw new TypeError('The grant that was revoked is not the one that was named.');
      return grant;
    },
  }),
  Object.freeze({
    name: 'createAuthor', method: 'POST', kind: 'json', validBody: isCreateAuthorBody, statuses: Object.freeze([201]), rejectionStatuses: Object.freeze([400, 401, 403]),
    parse: (answer, { body }) => {
      const author = normalizeAuthor(answer?.data);
      if (author.displayName !== body.displayName || author.authorType !== body.authorType || author.status !== 'ACTIVE' || (author.organization ?? null) !== (body.organization ?? null)) throw new TypeError('The author is not the one that was asked for.');
      return author;
    },
  }),
]);

const ID = '([1-9]\\d{0,15})';
const PATHS = Object.freeze([
  { name: 'uploadPdf', method: 'POST', pattern: /^\/staff\/research\/uploads$/, ids: [] },
  { name: 'createDocument', method: 'POST', pattern: /^\/staff\/research\/documents$/, ids: [] },
  { name: 'updateDocument', method: 'PATCH', pattern: new RegExp(`^/staff/research/documents/${ID}$`), ids: ['documentId'] },
  { name: 'createVersion', method: 'POST', pattern: new RegExp(`^/staff/research/documents/${ID}/versions$`), ids: ['documentId'] },
  { name: 'updateVersion', method: 'PATCH', pattern: new RegExp(`^/staff/research/documents/${ID}/versions/${ID}$`), ids: ['documentId', 'versionNo'] },
  { name: 'workflow', method: 'POST', pattern: new RegExp(`^/staff/research/documents/${ID}/versions/${ID}/workflow$`), ids: ['documentId', 'versionNo'] },
  { name: 'createGrant', method: 'POST', pattern: new RegExp(`^/staff/research/documents/${ID}/grants$`), ids: ['documentId'] },
  { name: 'revokeGrant', method: 'POST', pattern: new RegExp(`^/staff/research/documents/${ID}/grants/${ID}/revoke$`), ids: ['documentId', 'grantId'] },
  { name: 'createAuthor', method: 'POST', pattern: /^\/staff\/research\/authors$/, ids: [] },
]);

/** @returns {{ operation: typeof STAFF_RESEARCH_WRITE_OPERATIONS[number], ids: Record<string, number> } | null} */
export function matchStaffResearchOperation(method, path) {
  if ((method !== 'POST' && method !== 'PATCH') || typeof path !== 'string' || path.length > 140) return null;
  for (const entry of PATHS) {
    if (entry.method !== method) continue;
    const match = entry.pattern.exec(path);
    if (match === null) continue;
    const ids = Object.fromEntries(entry.ids.map((name, index) => [name, Number(match[index + 1])]));
    if (!Object.values(ids).every(isValidId)) return null;
    return { operation: STAFF_RESEARCH_WRITE_OPERATIONS.find((item) => item.name === entry.name), ids };
  }
  return null;
}
