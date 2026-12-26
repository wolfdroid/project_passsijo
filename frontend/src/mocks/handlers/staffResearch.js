import { delay, http, HttpResponse } from 'msw';
import { authClock, findMockUserById } from '../auth/index.js';
import { apiPath, errorResponse, fieldIssue, jsonResponse, nextRequestId, parseId, readPagination, validationError } from '../http.js';
import { createAuthor, createDocument, createVersion, documentView, grantAccess, listAuthors, listDocuments, listGrants, plain, readUpload, receiveUpload, reviewDownload, revokeGrant, setResearchStaffDirectory, takeStaffResearchFault, transition, updateDocument, updateVersion } from '../researchStaffState.js';
import { authenticateBearer } from './bearer.js';
import { authenticateStaff } from './staffGate.js';

/**
 * The Staff Research routes of the mock (Batch 21f; OpenAPI Staff Research and backend/src/modules/research and files, read only). EVERY staff route goes through the staff gate FIRST (Bearer, STAFF, the e-mailed code step, an ACTIVE
 * RESEARCH_PUBLISHER grant: ADMIN, SUPPORT and MODERATOR are not enough), then validates the path, the query and the body (400), then looks at the document, version, file or grant (404, 409), in the order of the backend:
 *
 *   POST  /staff/research/uploads                                                       the RAW PDF as the body (Content-Type application/pdf, no multipart); 202 PENDING; 413, 415, 400, 429, 503
 *   GET   /uploads/{fileId}                                                             the scan state of MY upload (any signed-in user; another person's file is 404): the only route outside /staff
 *   GET   /staff/research/documents?status=DRAFT|APPROVED|WITHDRAWN&page&pageSize      newest document first
 *   POST  /staff/research/documents                                                     201 the new document (DRAFT, no version)
 *   GET   /staff/research/documents/{id}                                                every version with authors, ideas and workflow events
 *   PATCH /staff/research/documents/{id}                                                fields left out stay; an access class change applies to every version
 *   POST  /staff/research/documents/{id}/versions                                       201; 409 VERSION_IN_PROGRESS, FILE_WRONG_PURPOSE, FILE_NOT_USABLE, FILE_ALREADY_USED
 *   PATCH /staff/research/documents/{id}/versions/{no}                                  DRAFT or CHANGES_REQUESTED only
 *   POST  /staff/research/documents/{id}/versions/{no}/workflow                         { action, reason?, scheduledPublishAt? }; 403 SECOND_PERSON_REQUIRED (four eyes), 409 INVALID_WORKFLOW_STATE, FILE_NOT_CLEAN, NOT_YET_DUE
 *   GET   /staff/research/documents/{id}/versions/{no}/download                         the PDF of any version with a CLEAN file, as a download
 *   GET, POST /staff/research/documents/{id}/grants     POST /.../grants/{grantId}/revoke
 *   GET, POST /staff/research/authors
 *
 * The documents are the SAME as the customer's (researchState.js through researchStaffState.js): what a publisher publishes, withdraws, grants or revokes is what the customer's own routes then answer. A write is applied ONCE per request.
 * No Idempotency-Key. A test can make the answer of a COMMITTED write get lost, fail with a 500 or arrive unreadable (`setStaffResearchFaultForTests`).
 */
const GRANTS = ['RESEARCH_PUBLISHER'];
const DOCUMENT_TYPES = ['TRADING_IDEA', 'MARKET_BRIEF', 'COMPANY', 'SECTOR', 'DISCLOSURE', 'EDUCATION'];
const ACCESS_CLASSES = ['PUBLIC', 'ENTITLED', 'INTERNAL'];
const AUTHOR_TYPES = ['INTERNAL_ANALYST', 'EXTERNAL_ANALYST', 'EDITORIAL'];
const ROLES = ['LEAD', 'CO_AUTHOR', 'REVIEWER'];
const ACTIONS = ['submit', 'requestChanges', 'approve', 'publish', 'withdraw'];
const SYMBOL = /^[A-Z0-9-]{1,12}$/; // the contract's pattern has no hyphen; the mock's stocks ("BNSA") do (as in the customer's Research)
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isSafeId = (value) => Number.isSafeInteger(value) && value >= 1;
const issue = (field, kind, message) => fieldIssue('body', field, kind, message);

setResearchStaffDirectory({ nowMs: () => authClock.now(), userOf: (userId) => findMockUserById(userId) });

async function readBody(request) {
  try {
    return { body: await request.json() };
  } catch {
    return { problem: validationError([fieldIssue('body', null, 'INVALID_JSON', 'The body must be JSON.')]) };
  }
}
const unknownKeys = (body, keys) => Object.keys(body).filter((key) => !keys.includes(key)).map((key) => issue(key, 'UNRECOGNIZED_KEY', 'Unknown field.'));
const asTime = (value) => (typeof value === 'string' && TIME.test(value) && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString().replace(/\.\d{3}Z$/, 'Z') : null);

/** Reads one text field with the backend's plainText; pushes an issue and returns undefined when it is wrong. */
function text(body, field, rules, issues, { optional = false } = {}) {
  if (optional && body[field] === undefined) return undefined;
  const read = plain(body[field], rules);
  if (read.issue) {
    issues.push(issue(field, 'INVALID_VALUE', 'Text expected, within its limits.'));
    return undefined;
  }
  return read.value;
}

/** The fields of a document (all of them for a creation, any of them for a change). */
function readDocument(body, { creating }) {
  if (!isObject(body)) return { response: validationError([issue(null, 'INVALID_TYPE', 'The body must be an object.')]) };
  const issues = unknownKeys(body, ['title', 'publisher', 'canonicalUrl', 'accessClass', 'licenseReference', 'documentType', 'symbols']);
  const value = {};
  const optional = !creating;
  value.title = text(body, 'title', { max: 200, maxBytes: 200, required: true }, issues, { optional });
  value.publisher = text(body, 'publisher', { max: 200, maxBytes: 200, required: true }, issues, { optional });
  value.licenseReference = text(body, 'licenseReference', { max: 500, maxBytes: 500, required: true }, issues, { optional });
  for (const [field, list] of [['accessClass', ACCESS_CLASSES], ['documentType', DOCUMENT_TYPES]]) {
    if (body[field] === undefined && optional) continue;
    if (!list.includes(body[field])) issues.push(issue(field, 'INVALID_ENUM', `Use ${list.join(', ')}.`));
    else value[field] = body[field];
  }
  if (body.canonicalUrl !== undefined && body.canonicalUrl !== null) {
    let ok;
    try {
      ok = typeof body.canonicalUrl === 'string' && body.canonicalUrl.length <= 500 && new URL(body.canonicalUrl).protocol === 'https:';
    } catch {
      ok = false;
    }
    if (!ok) issues.push(issue('canonicalUrl', 'INVALID_FORMAT', 'An https address.'));
    else value.canonicalUrl = body.canonicalUrl;
  } else if (body.canonicalUrl === null) value.canonicalUrl = null;
  else if (creating) value.canonicalUrl = null;
  if (body.symbols !== undefined || creating) {
    const symbols = body.symbols ?? [];
    if (!Array.isArray(symbols) || symbols.length > 10 || new Set(symbols).size !== symbols.length || !symbols.every((symbol) => typeof symbol === 'string' && SYMBOL.test(symbol))) issues.push(issue('symbols', 'INVALID_VALUE', 'At most 10 stock codes, each once.'));
    else value.symbols = symbols;
  }
  if (!creating && Object.values(value).every((item) => item === undefined) && issues.length === 0) issues.push(issue(null, 'TOO_SMALL', 'Send at least one field to change.'));
  const clean = Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined));
  return issues.length > 0 ? { response: validationError(issues) } : { value: clean };
}

function readAuthors(list, issues) {
  if (!Array.isArray(list) || list.length < 1 || list.length > 10) {
    issues.push(issue('authors', 'INVALID_VALUE', 'From 1 to 10 authors.'));
    return undefined;
  }
  const out = [];
  for (const entry of list) {
    const found = [];
    if (!isObject(entry)) {
      issues.push(issue('authors', 'INVALID_TYPE', 'An author is an object.'));
      return undefined;
    }
    found.push(...unknownKeys(entry, ['authorId', 'role', 'conflictDisclosure']).map((item) => ({ ...item, field: 'authors' })));
    if (!isSafeId(entry.authorId)) found.push(issue('authors', 'INVALID_VALUE', 'authorId must be a positive whole number.'));
    if (!ROLES.includes(entry.role)) found.push(issue('authors', 'INVALID_ENUM', 'Use LEAD, CO_AUTHOR or REVIEWER.'));
    const disclosure = plain(entry.conflictDisclosure, { max: 1000, maxBytes: 4000, required: true });
    if (disclosure.issue) found.push(issue('authors', 'INVALID_VALUE', 'conflictDisclosure is required (at most 1000 characters).'));
    if (found.length > 0) {
      issues.push(...found);
      return undefined;
    }
    out.push({ authorId: entry.authorId, role: entry.role, conflictDisclosure: disclosure.value });
  }
  return out;
}

function readIdeas(list, issues) {
  if (!Array.isArray(list) || list.length > 10) {
    issues.push(issue('tradingIdeas', 'INVALID_VALUE', 'At most 10 trading ideas.'));
    return undefined;
  }
  const out = [];
  for (const idea of list) {
    const ok = isObject(idea) && typeof idea.symbol === 'string' && SYMBOL.test(idea.symbol) && ['BUY', 'SELL'].includes(idea.direction) && asTime(idea.validFrom) && asTime(idea.validUntil) && typeof idea.investmentHorizon === 'string' && typeof idea.riskStatement === 'string' && Object.keys(idea).every((key) => ['symbol', 'direction', 'entryLow', 'entryHigh', 'targetPrice', 'stopPrice', 'validFrom', 'validUntil', 'investmentHorizon', 'riskStatement'].includes(key));
    if (!ok) {
      issues.push(issue('tradingIdeas', 'INVALID_VALUE', 'Not a trading idea of the contract.'));
      return undefined;
    }
    out.push({ ...idea, validFrom: asTime(idea.validFrom), validUntil: asTime(idea.validUntil) });
  }
  return out;
}

/** At most 20 lessons for the assistant, each with a title and a text. */
function readLessons(list, issues) {
  const lessons = Array.isArray(list) && list.length <= 20 ? list.map((lesson) => (isObject(lesson) && Object.keys(lesson).every((key) => ['title', 'body'].includes(key)) ? { title: plain(lesson.title, { max: 200, maxBytes: 500, required: true }).value, body: plain(lesson.body, { max: 800, required: true }).value } : {})) : [{}];
  if (lessons.every((lesson) => lesson.title && lesson.body)) return lessons;
  issues.push(issue('lessons', 'INVALID_VALUE', 'At most 20 lessons, each with a title (200 characters) and a text (800 characters).'));
  return undefined;
}

function readVersion(body, { creating }) {
  if (!isObject(body)) return { response: validationError([issue(null, 'INVALID_TYPE', 'The body must be an object.')]) };
  const issues = unknownKeys(body, ['fileId', 'reportingPeriod', 'authors', 'tradingIdeas', 'lessons']);
  const value = {};
  if (body.fileId !== undefined || creating) {
    if (!isSafeId(body.fileId)) issues.push(issue('fileId', 'INVALID_VALUE', 'fileId must be a positive whole number.'));
    else value.fileId = body.fileId;
  }
  if (body.reportingPeriod !== undefined) {
    const read = plain(body.reportingPeriod, { max: 48, maxBytes: 48 });
    if (read.issue) issues.push(issue('reportingPeriod', 'INVALID_VALUE', 'At most 48 characters.'));
    else value.reportingPeriod = read.value;
  }
  if (body.authors !== undefined || creating) value.authors = readAuthors(body.authors, issues);
  if (body.tradingIdeas !== undefined) value.tradingIdeas = readIdeas(body.tradingIdeas, issues);
  else if (creating) value.tradingIdeas = [];
  if (body.lessons !== undefined) value.lessons = readLessons(body.lessons, issues);
  if (!creating && Object.keys(body).length === 0) issues.push(issue(null, 'TOO_SMALL', 'Send at least one field to change.'));
  return issues.length > 0 ? { response: validationError(issues) } : { value };
}

function readWorkflow(body) {
  if (!isObject(body)) return { response: validationError([issue(null, 'INVALID_TYPE', 'The body must be an object.')]) };
  const issues = unknownKeys(body, ['action', 'reason', 'scheduledPublishAt']);
  if (!ACTIONS.includes(body.action)) issues.push(issue('action', 'INVALID_ENUM', `Use ${ACTIONS.join(', ')}.`));
  const reason = plain(body.reason, { max: 400, maxBytes: 400 });
  if (reason.issue) issues.push(issue('reason', 'INVALID_VALUE', 'At most 400 characters.'));
  else if (['requestChanges', 'withdraw'].includes(body.action) && (!reason.value || [...reason.value].length < 10)) issues.push(issue('reason', 'TOO_SMALL', 'Explain this step in at least 10 characters.'));
  let scheduledPublishAt = null;
  if (body.scheduledPublishAt !== undefined) {
    scheduledPublishAt = asTime(body.scheduledPublishAt);
    if (scheduledPublishAt === null) issues.push(issue('scheduledPublishAt', 'INVALID_FORMAT', 'A time with a zone.'));
    else if (body.action !== 'approve') issues.push(issue('scheduledPublishAt', 'INVALID_VALUE', 'Only approve takes a scheduled publication time.'));
  }
  return issues.length > 0 ? { response: validationError(issues) } : { value: { action: body.action, reason: reason.value ?? null, scheduledPublishAt } };
}

function readGrant(body) {
  if (!isObject(body)) return { response: validationError([issue(null, 'INVALID_TYPE', 'The body must be an object.')]) };
  const issues = unknownKeys(body, ['userId', 'validFrom', 'validUntil']);
  if (!isSafeId(body.userId)) issues.push(issue('userId', 'INVALID_VALUE', 'userId must be a positive whole number.'));
  const value = { userId: body.userId };
  for (const field of ['validFrom', 'validUntil']) {
    if (body[field] === undefined) continue;
    const time = asTime(body[field]);
    if (time === null) issues.push(issue(field, 'INVALID_FORMAT', 'A time with a zone.'));
    else value[field] = time;
  }
  return issues.length > 0 ? { response: validationError(issues) } : { value };
}

function readReason(body) {
  if (!isObject(body)) return { response: validationError([issue(null, 'INVALID_TYPE', 'The body must be an object.')]) };
  const issues = unknownKeys(body, ['reason']);
  const reason = plain(body.reason, { max: 400, maxBytes: 400, required: true });
  if (reason.issue) issues.push(issue('reason', 'INVALID_VALUE', 'A reason, at most 400 characters.'));
  return issues.length > 0 ? { response: validationError(issues) } : { value: { reason: reason.value } };
}

function readAuthor(body) {
  if (!isObject(body)) return { response: validationError([issue(null, 'INVALID_TYPE', 'The body must be an object.')]) };
  const issues = unknownKeys(body, ['userId', 'displayName', 'organization', 'authorType', 'credentialReference']);
  const value = {};
  if (body.userId !== undefined) {
    if (!isSafeId(body.userId)) issues.push(issue('userId', 'INVALID_VALUE', 'userId must be a positive whole number.'));
    else value.userId = body.userId;
  }
  value.displayName = text(body, 'displayName', { max: 200, maxBytes: 200, required: true }, issues);
  value.organization = text(body, 'organization', { max: 200, maxBytes: 200 }, issues);
  value.credentialReference = text(body, 'credentialReference', { max: 200, maxBytes: 200 }, issues);
  if (!AUTHOR_TYPES.includes(body.authorType)) issues.push(issue('authorType', 'INVALID_ENUM', `Use ${AUTHOR_TYPES.join(', ')}.`));
  else value.authorType = body.authorType;
  return issues.length > 0 ? { response: validationError(issues) } : { value };
}

async function faultAfterCommit() {
  const fault = takeStaffResearchFault();
  if (fault === 'lost') return HttpResponse.error();
  if (fault === 'error500') return errorResponse({ status: 500, code: 'INTERNAL_ERROR', message: 'ORA-00001: secret internal detail' });
  if (fault === 'garbage') return jsonResponse({ unexpected: true });
  if (fault === 'slow') await delay(150);
  return null;
}

const asResponse = ({ error: { status, code, message, details } }) => errorResponse({ status, code, message, details });
const idIssue = (name) => validationError([fieldIssue('params', name, 'INVALID_ID', `${name} must be a positive whole number.`)]);
const ids = (params, names) => {
  const found = {};
  for (const name of names) {
    found[name] = parseId(params[name]);
    if (found[name] === null) return { response: idIssue(name) };
  }
  return { found };
};
/** The staff gate, then the ids of the path, then the body (as the backend's `authenticate`, `requireStaffRole`, `validate`). */
async function guarded(request, params, names, readBodyOf, run) {
  const gate = authenticateStaff(request, GRANTS);
  if (gate.response) return gate.response;
  const path = ids(params, names);
  const read = readBodyOf ? await readBody(request) : {};
  if (path.response) return path.response;
  if (read.problem) return read.problem;
  const body = readBodyOf ? readBodyOf(read.body) : { value: null };
  if (body.response) return body.response;
  return run({ ...path.found, staffUserId: gate.userId, body: body.value });
}
const written = async (done, status) => {
  if (done.error) return asResponse(done);
  return (await faultAfterCommit()) ?? jsonResponse(done.result, { status });
};
const noQuery = (request) => {
  const keys = [...new URL(request.url).searchParams.keys()];
  return keys.length > 0 ? validationError(keys.map((key) => fieldIssue('query', key, 'UNRECOGNIZED_KEY', 'Unknown query.'))) : null;
};

export const staffResearchHandlers = [
  http.post(apiPath('/staff/research/uploads'), async ({ request }) => {
    const gate = authenticateStaff(request, GRANTS);
    if (gate.response) return gate.response;
    const bad = noQuery(request);
    if (bad) return bad;
    const length = request.headers.get('content-length');
    const bytes = new Uint8Array(await request.arrayBuffer());
    const done = await receiveUpload({ userId: gate.userId, contentType: request.headers.get('content-type'), contentLength: length === null ? null : Number(length), bytes });
    if (done.error) return asResponse(done);
    const after = await faultAfterCommit();
    return after ?? jsonResponse(done.result, { status: 202, headers: { Location: `/api/v1/uploads/${done.result.fileId}` } });
  }),

  http.get(apiPath('/uploads/:fileId'), ({ request, params }) => {
    const auth = authenticateBearer(request); // the backend: `authenticate` only, and the file must be the caller's own
    if (auth.response) return auth.response;
    const path = ids(params, ['fileId']);
    if (path.response) return path.response;
    const done = readUpload(auth.userId, path.found.fileId);
    return done.error ? asResponse(done) : jsonResponse(done.result);
  }),

  http.get(apiPath('/staff/research/documents'), ({ request }) => {
    const gate = authenticateStaff(request, GRANTS);
    if (gate.response) return gate.response;
    const query = new URL(request.url).searchParams;
    const pagination = readPagination(query);
    const problems = [...(pagination.details ?? [])];
    for (const key of query.keys()) if (!['page', 'pageSize', 'status'].includes(key)) problems.push(fieldIssue('query', key, 'UNRECOGNIZED_KEY', 'Unknown query.'));
    const status = query.get('status');
    if (status !== null && !['DRAFT', 'APPROVED', 'WITHDRAWN'].includes(status)) problems.push(fieldIssue('query', 'status', 'INVALID_ENUM', 'Use DRAFT, APPROVED or WITHDRAWN.'));
    if (problems.length > 0) return validationError(problems);
    return jsonResponse(listDocuments({ status, page: pagination.page, pageSize: pagination.pageSize }));
  }),

  http.post(apiPath('/staff/research/documents'), ({ request, params }) => guarded(request, params, [], (body) => readDocument(body, { creating: true }), async ({ body }) => written(await createDocument(body), 201))),

  http.get(apiPath('/staff/research/documents/:documentId'), async ({ request, params }) => {
    const gate = authenticateStaff(request, GRANTS);
    if (gate.response) return gate.response;
    const path = ids(params, ['documentId']);
    if (path.response) return path.response;
    const view = await documentView(path.found.documentId);
    return view ? jsonResponse(view) : errorResponse({ status: 404, code: 'RESEARCH_NOT_FOUND', message: 'Research document not found.' });
  }),

  http.patch(apiPath('/staff/research/documents/:documentId'), ({ request, params }) => guarded(request, params, ['documentId'], (body) => readDocument(body, { creating: false }), async ({ documentId, body }) => written(await updateDocument(documentId, body), 200))),

  http.post(apiPath('/staff/research/documents/:documentId/versions'), ({ request, params }) => guarded(request, params, ['documentId'], (body) => readVersion(body, { creating: true }), async ({ documentId, staffUserId, body }) => written(await createVersion({ staffUserId, documentId, ...body }), 201))),

  http.patch(apiPath('/staff/research/documents/:documentId/versions/:versionNo'), ({ request, params }) => guarded(request, params, ['documentId', 'versionNo'], (body) => readVersion(body, { creating: false }), async ({ documentId, versionNo, staffUserId, body }) => written(await updateVersion({ staffUserId, documentId, versionNo, ...body }), 200))),

  http.post(apiPath('/staff/research/documents/:documentId/versions/:versionNo/workflow'), ({ request, params }) => guarded(request, params, ['documentId', 'versionNo'], readWorkflow, async ({ documentId, versionNo, staffUserId, body }) => written(await transition({ staffUserId, documentId, versionNo, ...body }), 200))),

  http.get(apiPath('/staff/research/documents/:documentId/versions/:versionNo/download'), async ({ request, params }) => {
    const gate = authenticateStaff(request, GRANTS);
    if (gate.response) return gate.response;
    const path = ids(params, ['documentId', 'versionNo']);
    if (path.response) return path.response;
    const done = await reviewDownload(path.found.documentId, path.found.versionNo);
    if (done.error) return asResponse(done);
    return new HttpResponse(done.bytes, {
      status: 200,
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${done.fileName}"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Document-SHA256': done.sha256, 'X-Request-Id': nextRequestId() },
    });
  }),

  http.get(apiPath('/staff/research/documents/:documentId/grants'), ({ request, params }) => {
    const gate = authenticateStaff(request, GRANTS);
    if (gate.response) return gate.response;
    const path = ids(params, ['documentId']);
    if (path.response) return path.response;
    const done = listGrants(path.found.documentId);
    return done.error ? asResponse(done) : jsonResponse(done.result);
  }),

  http.post(apiPath('/staff/research/documents/:documentId/grants'), ({ request, params }) => guarded(request, params, ['documentId'], readGrant, async ({ documentId, body }) => written(grantAccess({ documentId, ...body }), 201))),

  http.post(apiPath('/staff/research/documents/:documentId/grants/:grantId/revoke'), ({ request, params }) => guarded(request, params, ['documentId', 'grantId'], readReason, async ({ documentId, grantId }) => written(revokeGrant({ documentId, grantId }), 200))),

  http.get(apiPath('/staff/research/authors'), ({ request }) => {
    const gate = authenticateStaff(request, GRANTS);
    if (gate.response) return gate.response;
    return jsonResponse(listAuthors());
  }),

  http.post(apiPath('/staff/research/authors'), ({ request, params }) => guarded(request, params, [], readAuthor, async ({ body }) => written(createAuthor(body), 201))),
];
