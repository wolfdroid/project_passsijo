import { wordsIn } from '../i18n/translate.js';
import { STAFF_CONTRACT_MESSAGES } from './staffContractMessages.js';
import { isValidId } from './identifiers.js';

/**
 * The Staff Moderation contract (Batch 21e): the seven operations of backend/docs/openapi.yaml (Staff, Moderation; read only). Pure functions, no React, no store, no network. Strict where the OpenAPI is strict: an answer that is not
 * what it promises (an id that is not a positive whole number, a restriction scope or decision that is not in its list, a time that is not a UTC time, a post that is not an object) is refused as a whole (a TypeError that the service turns
 * into INVALID_RESPONSE). THREE KINDS OF FIELD are kept apart:
 *
 *   GUARANTEED by the OpenAPI  the queue items, the revision (post, author, content, revisions, authorRestrictions, attachments), the restriction and the decision answer: read strictly.
 *   BACKEND-OBSERVED           `reports`, `flags`, `actions` and `researchLinks` are only `type: object` in the OpenAPI. Their fields are the ones backend/src/modules/moderation/moderation.repository.js writes today (reportId, reporter, reasonCode, detail,
 *                              status, createdAt; flagId, detectorCode, reasonCode, score, evidence, detectedAt; actionId, action, reason, actorType, moderatorUsername, createdAt). They are read one by one: an item that is not readable (no id, or a
 *                              field of the wrong type) is LEFT OUT and COUNTED (`unreadable`), so the screen says that something could not be shown instead of showing a half-read record. Nothing else of them is kept.
 *   NOT READ                   the two flags `sponsored` and `sponsorName` that the backend adds to `content` (PostContent does not list them) are not read, and neither is any other field.
 *
 * Text of a post is PLAIN text: kept exactly as it came, never turned into markup.
 *
 *   GET  /staff/moderation/queue?page&pageSize                              -> { data: QueueItem[], page, pageSize, total }
 *   GET  /staff/moderation/revisions/{postRevisionId}                       -> the revision
 *   GET  /staff/moderation/revisions/{postRevisionId}/attachments/{id}      -> a file (a download)
 *   POST /staff/moderation/revisions/{postRevisionId}/actions               { action, reason, reportId?, restriction? }  -> the decision
 *   GET  /staff/moderation/users/{userId}/restrictions                      -> { userId, username, activeScopes, data: Restriction[] }
 *   POST /staff/moderation/users/{userId}/restrictions                      { scope, reason, durationDays? }  -> Restriction
 *   POST /staff/moderation/restrictions/{restrictionId}/revoke              { reason }  -> Restriction
 */
export const MODERATION_ACTIONS = Object.freeze(['KEEP', 'HIDE', 'REMOVE', 'WARN', 'RESTRICT']);
/** The scopes a moderator may grant (the backend does not offer ACCOUNT_ACCESS yet). */
export const GRANTABLE_SCOPES = Object.freeze(['POSTING', 'COMMENTING']);
/** The scopes a restriction can have in an ANSWER (a customer's restriction can be older than what is grantable now). */
export const RESTRICTION_SCOPES = Object.freeze(['POSTING', 'COMMENTING', 'ACCOUNT_ACCESS']);
export const DECIDERS = Object.freeze(['HUMAN', 'SYSTEM']);
export const REASON_MIN = 10;
export const REASON_MAX = 400;
export const DURATION_MIN = 1;
export const DURATION_MAX = 365;
export const ATTACHMENT_TYPES = Object.freeze(['image/png', 'image/jpeg', 'image/webp', 'application/pdf']);

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const UTC_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;
const isInstant = (value) => typeof value === 'string' && value.length <= 40 && UTC_INSTANT.test(value) && !Number.isNaN(Date.parse(value));
const fail = (message) => {
  throw new TypeError(`Invalid staff moderation data: ${message}`);
};
const word = (value, name, max = 60) => {
  if (typeof value !== 'string' || value.length === 0 || value.length > max) fail(name);
  return value;
};
const instant = (value, name) => {
  if (!isInstant(value)) fail(name);
  return value;
};
const instantOrNull = (value, name) => (value === null || value === undefined ? null : instant(value, name));
const count = (value, name) => {
  if (!Number.isSafeInteger(value) || value < 0) fail(name);
  return value;
};
const id = (value, name) => {
  if (!isValidId(value)) fail(name);
  return value;
};
const idOrNull = (value, name) => (value === null || value === undefined ? null : id(value, name));
const plainText = (value, name, max) => {
  if (typeof value !== 'string' || value.length > max) fail(name);
  return value;
};
const textOrNull = (value, name, max) => (value === null || value === undefined ? null : plainText(value, name, max));

export const isModerationId = (value) => isValidId(value);

// ---------------------------------------------------------------- the queue

export function normalizeQueueItem(item) {
  if (!isObject(item)) fail('a queue item must be an object');
  if (typeof item.isCurrentRevision !== 'boolean') fail('isCurrentRevision');
  if (!Array.isArray(item.reportReasons) || item.reportReasons.length > 20 || !Array.isArray(item.flags) || item.flags.length > 50) fail('reportReasons or flags');
  return {
    postRevisionId: id(item.postRevisionId, 'postRevisionId'),
    postId: id(item.postId, 'postId'),
    parentPostId: idOrNull(item.parentPostId, 'parentPostId'),
    revisionNo: id(item.revisionNo, 'revisionNo'),
    isCurrentRevision: item.isCurrentRevision,
    postStatus: word(item.postStatus, 'postStatus', 40),
    authorHandle: word(item.authorHandle, 'authorHandle', 100),
    openReports: count(item.openReports, 'openReports'),
    reportReasons: item.reportReasons.map((reason) => word(reason, 'reportReasons', 60)),
    flags: item.flags.map((flag) => {
      if (!isObject(flag)) fail('a flag must be an object');
      return { reasonCode: word(flag.reasonCode, 'flag.reasonCode'), detectorCode: word(flag.detectorCode, 'flag.detectorCode') };
    }),
    waitingSince: instant(item.waitingSince, 'waitingSince'),
  };
}

export function normalizeQueue(body, asked) {
  if (!isObject(body) || !Array.isArray(body.data) || body.data.length > 100) fail('the answer must have a data list');
  if (!Number.isSafeInteger(body.page) || body.page < 1 || !Number.isSafeInteger(body.pageSize) || body.pageSize < 1) fail('page and pageSize');
  count(body.total, 'total');
  if (body.page !== asked.page || body.pageSize !== asked.pageSize) fail('the answer is about another page');
  const items = body.data.map(normalizeQueueItem);
  if (new Set(items.map((item) => item.postRevisionId)).size !== items.length) fail('a revision appears twice');
  return { items, page: body.page, pageSize: body.pageSize, total: body.total };
}

// ---------------------------------------------------------------- restrictions

export function normalizeRestriction(item) {
  if (!isObject(item)) fail('a restriction must be an object');
  if (!RESTRICTION_SCOPES.includes(item.scope)) fail('scope');
  if (!DECIDERS.includes(item.decidedBy)) fail('decidedBy');
  if (typeof item.active !== 'boolean') fail('active');
  const revokedAt = instantOrNull(item.revokedAt, 'revokedAt');
  if (revokedAt !== null && item.active) fail('a revoked restriction is not active');
  return {
    restrictionId: id(item.restrictionId, 'restrictionId'),
    scope: item.scope,
    startsAt: instant(item.startsAt, 'startsAt'),
    endsAt: instantOrNull(item.endsAt, 'endsAt'),
    reason: plainText(item.reason, 'reason', 2000),
    decidedBy: item.decidedBy,
    sourceActionId: idOrNull(item.sourceActionId, 'sourceActionId'),
    active: item.active,
    revokedAt,
    revokeReason: textOrNull(item.revokeReason, 'revokeReason', 2000),
  };
}

export function normalizeRestrictionList(body, userId) {
  if (!isObject(body) || !Array.isArray(body.data) || body.data.length > 500 || !Array.isArray(body.activeScopes)) fail('the answer must have a data list');
  if (id(body.userId, 'userId') !== userId) fail('the answer is about another user');
  const data = body.data.map(normalizeRestriction);
  if (new Set(data.map((item) => item.restrictionId)).size !== data.length) fail('a restriction appears twice');
  return { userId, username: word(body.username, 'username', 100), activeScopes: body.activeScopes.map((scope) => (RESTRICTION_SCOPES.includes(scope) ? scope : fail('activeScopes'))), data };
}

// ---------------------------------------------------------------- the revision

const readList = (list, readItem, max) => {
  if (list === undefined || list === null) return { items: [], unreadable: 0 };
  if (!Array.isArray(list) || list.length > max) fail('a list that is not a list');
  const items = [];
  let unreadable = 0;
  for (const raw of list) {
    try {
      items.push(readItem(raw));
    } catch {
      unreadable += 1;
    }
  }
  return { items, unreadable };
};

const readReport = (raw) => {
  if (!isObject(raw)) fail('report');
  const reporter = isObject(raw.reporter) && isValidId(raw.reporter.userId) && typeof raw.reporter.username === 'string' && raw.reporter.username.length <= 100 ? { userId: raw.reporter.userId, username: raw.reporter.username } : null;
  return { reportId: id(raw.reportId, 'reportId'), reporter, reasonCode: word(raw.reasonCode, 'reasonCode'), detail: textOrNull(raw.detail, 'detail', 2000), status: word(raw.status, 'status', 40), createdAt: instant(raw.createdAt, 'createdAt') };
};
const readFlag = (raw) => {
  if (!isObject(raw)) fail('flag');
  const evidence = isObject(raw.evidence) ? Object.fromEntries(['field', 'phrase', 'linkHost'].filter((key) => typeof raw.evidence[key] === 'string' && raw.evidence[key].length <= 200).map((key) => [key, raw.evidence[key]])) : {};
  const score = raw.score === null || raw.score === undefined ? null : (Number.isFinite(raw.score) && raw.score >= 0 && raw.score <= 1 ? raw.score : fail('score'));
  return { flagId: id(raw.flagId, 'flagId'), detectorCode: word(raw.detectorCode, 'detectorCode'), reasonCode: word(raw.reasonCode, 'reasonCode'), score, evidence, detectedAt: instant(raw.detectedAt, 'detectedAt') };
};
const readAction = (raw) => {
  if (!isObject(raw)) fail('action');
  if (!MODERATION_ACTIONS.includes(raw.action) || !DECIDERS.includes(raw.actorType)) fail('action or actorType');
  return { actionId: id(raw.actionId, 'actionId'), action: raw.action, reason: plainText(raw.reason, 'reason', 2000), actorType: raw.actorType, moderatorUsername: textOrNull(raw.moderatorUsername, 'moderatorUsername', 100), reportId: idOrNull(raw.reportId, 'reportId'), createdAt: instant(raw.createdAt, 'createdAt') };
};

const readAttachment = (raw, postRevisionId) => {
  if (!isObject(raw)) fail('attachment');
  const attachmentId = id(raw.attachmentId, 'attachmentId');
  // the download url is the one of the contract; the app builds its own path from the ids and never uses a url it was given
  if (raw.url !== `/api/v1/staff/moderation/revisions/${postRevisionId}/attachments/${attachmentId}`) fail('attachment url');
  return { attachmentId, fileId: idOrNull(raw.fileId, 'fileId'), type: word(raw.type, 'type', 100), status: word(raw.status, 'status', 40), sizeBytes: raw.sizeBytes === null || raw.sizeBytes === undefined ? null : count(raw.sizeBytes, 'sizeBytes') };
};

const readContent = (content) => {
  if (!isObject(content)) fail('content');
  return {
    title: textOrNull(content.title, 'title', 2000),
    body: plainText(content.body, 'body', 50000),
    thesis: textOrNull(content.thesis, 'thesis', 20000),
    riskStatement: textOrNull(content.riskStatement, 'riskStatement', 20000),
    evidenceText: textOrNull(content.evidenceText, 'evidenceText', 20000),
    investmentHorizon: textOrNull(content.investmentHorizon, 'investmentHorizon', 2000),
    conflictDisclosure: textOrNull(content.conflictDisclosure, 'conflictDisclosure', 20000),
  };
};

export function normalizeRevision(body, postRevisionId) {
  if (!isObject(body)) fail('the revision must be an object');
  if (id(body.postRevisionId, 'postRevisionId') !== postRevisionId) fail('the answer is about another revision');
  if (body.textFormat !== 'PLAIN') fail('textFormat'); // the text is shown as text; any other format is not understood
  if (typeof body.isCurrentRevision !== 'boolean') fail('isCurrentRevision');
  if (!isObject(body.post) || !isObject(body.author)) fail('post and author');
  const post = { postId: id(body.post.postId, 'post.postId'), status: word(body.post.status, 'post.status', 40), currentRevisionNo: id(body.post.currentRevisionNo, 'post.currentRevisionNo'), parentPostId: idOrNull(body.post.parentPostId, 'post.parentPostId') };
  const revisionNo = id(body.revisionNo, 'revisionNo');
  if (id(body.postId, 'postId') !== post.postId) fail('postId');
  if (body.isCurrentRevision !== (revisionNo === post.currentRevisionNo)) fail('isCurrentRevision does not match the revision numbers');
  if (!Array.isArray(body.revisions) || body.revisions.length > 1000 || !Array.isArray(body.authorRestrictions) || body.authorRestrictions.length > 500 || !Array.isArray(body.attachments) || body.attachments.length > 100) fail('revisions, authorRestrictions or attachments');
  const revisions = body.revisions.map((revision) => {
    if (!isObject(revision)) fail('a revision entry must be an object');
    return { postRevisionId: id(revision.postRevisionId, 'revisions.postRevisionId'), revisionNo: id(revision.revisionNo, 'revisions.revisionNo'), createdAt: instant(revision.createdAt, 'revisions.createdAt') };
  });
  if (!revisions.some((revision) => revision.postRevisionId === postRevisionId && revision.revisionNo === revisionNo)) fail('the revision is not in its own list');
  const reports = readList(body.reports, readReport, 1000);
  const flags = readList(body.flags, readFlag, 200);
  const actions = readList(body.actions, readAction, 1000);
  return {
    postRevisionId,
    postId: post.postId,
    revisionNo,
    isCurrentRevision: body.isCurrentRevision,
    post,
    author: { userId: id(body.author.userId, 'author.userId'), username: word(body.author.username, 'author.username', 100), handle: word(body.author.handle, 'author.handle', 100), displayName: word(body.author.displayName, 'author.displayName', 200) },
    content: readContent(body.content),
    createdAt: revisions.find((revision) => revision.postRevisionId === postRevisionId).createdAt,
    revisions,
    reports: reports.items,
    unreadableReports: reports.unreadable,
    flags: flags.items,
    unreadableFlags: flags.unreadable,
    actions: actions.items,
    unreadableActions: actions.unreadable,
    authorRestrictions: body.authorRestrictions.map(normalizeRestriction),
    attachments: body.attachments.map((attachment) => readAttachment(attachment, postRevisionId)),
  };
}

// ---------------------------------------------------------------- the decision

export function normalizeDecision(body) {
  if (!isObject(body)) fail('the decision must be an object');
  if (!MODERATION_ACTIONS.includes(body.action)) fail('action');
  if (!Array.isArray(body.closedReportIds) || body.closedReportIds.length > 5000) fail('closedReportIds');
  return {
    actionId: id(body.actionId, 'actionId'),
    action: body.action,
    reason: plainText(body.reason, 'reason', 2000),
    postId: id(body.postId, 'postId'),
    postRevisionId: id(body.postRevisionId, 'postRevisionId'),
    revisionNo: id(body.revisionNo, 'revisionNo'),
    postStatus: word(body.postStatus, 'postStatus', 40),
    reportId: idOrNull(body.reportId, 'reportId'),
    closedReportIds: body.closedReportIds.map((reportId) => id(reportId, 'closedReportIds')),
    restriction: body.restriction === null || body.restriction === undefined ? null : normalizeRestriction(body.restriction),
    createdAt: instant(body.createdAt, 'createdAt'),
  };
}

// ---------------------------------------------------------------- what a person may type

const utf8Bytes = (value) => new TextEncoder().encode(value).length;

/** The reason of a decision, a restriction or a revoke, as the backend reads it: trimmed, 10..400 characters AND at most 400 bytes (an emoji is 4). Nothing else is changed: the text is sent as it is. */
export function checkReason(raw, language = 'id') {
  const say = wordsIn(STAFF_CONTRACT_MESSAGES, language);
  const label = say('label.reason');
  if (typeof raw !== 'string') return { ok: false, value: '', problem: say('required', { label }) };
  const value = raw.trim();
  const length = [...value].length;
  if (length < REASON_MIN) return { ok: false, value, problem: say('min', { label, min: REASON_MIN }) };
  if (length > REASON_MAX) return { ok: false, value, problem: say('max', { label, max: REASON_MAX }) };
  if (utf8Bytes(value) > REASON_MAX) return { ok: false, value, problem: say('bytes', { label, max: REASON_MAX }) };
  return { ok: true, value, problem: null };
}

/** The length of a restriction in days: empty = until it is revoked (null), otherwise a whole number from 1 to 365. @returns {{ ok: boolean, value: number | null, problem: string | null }} */
export function checkDuration(raw, language = 'id') {
  const problem = wordsIn(STAFF_CONTRACT_MESSAGES, language)('duration', { min: DURATION_MIN, max: DURATION_MAX });
  if (raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '')) return { ok: true, value: null, problem: null };
  const text = typeof raw === 'number' ? String(raw) : String(raw).trim();
  if (!/^[1-9]\d{0,3}$/.test(text)) return { ok: false, value: null, problem };
  const days = Number(text);
  if (days < DURATION_MIN || days > DURATION_MAX) return { ok: false, value: null, problem };
  return { ok: true, value: days, problem: null };
}

/** An exact user id typed by a moderator. @returns {number | null} */
export function parseUserIdInput(raw) {
  const text = typeof raw === 'string' ? raw.trim() : '';
  return /^[1-9]\d{0,14}$/.test(text) ? Number(text) : null;
}
