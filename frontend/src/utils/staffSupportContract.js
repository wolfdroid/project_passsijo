import { wordsIn } from '../i18n/translate.js';
import { STAFF_CONTRACT_MESSAGES } from './staffContractMessages.js';
import { isValidId } from './identifiers.js';

/**
 * The Staff Support contract (Batch 21d): the five operations of backend/docs/openapi.yaml (Staff, Support; read only). Pure functions, no React, no store, no network. Strict: an answer that is not what the contract promises is refused as a
 * whole (a TypeError that the service turns into INVALID_RESPONSE). CONFIDENTIALITY: a message's `visibility` must be exactly CUSTOMER or INTERNAL; any other value (or none) refuses the answer, so a message of an unknown visibility is
 * never shown as if the customer could read it.
 *
 *   GET  /staff/support/cases?scope&page&pageSize   -> { data: StaffSupportCase[] (no messages), page, pageSize, total, scope }
 *   GET  /staff/support/cases/{id}                  -> StaffSupportCase with messages (INTERNAL notes included)
 *   POST .../assign                                 -> StaffSupportCase (200)
 *   POST .../messages   { body, visibility }        -> StaffSupportCase (201)
 *   POST .../resolve    { note }                    -> StaffSupportCase (200)
 */
export const CASE_STATUSES = Object.freeze(['OPEN', 'ASSIGNED', 'RESOLVED', 'CLOSED']);
export const CASE_CATEGORIES = Object.freeze(['ACCOUNT', 'TRADING', 'FUNDING', 'TECHNICAL', 'AI', 'COMMUNITY', 'APPEAL', 'OTHER']);
export const CASE_PRIORITIES = Object.freeze(['LOW', 'NORMAL', 'HIGH', 'URGENT']);
export const VISIBILITIES = Object.freeze(['CUSTOMER', 'INTERNAL']);
export const AUTHOR_TYPES = Object.freeze(['CUSTOMER', 'STAFF']);
export const SCOPES = Object.freeze(['queue', 'mine', 'all']);
export const MESSAGE_MAX = 4000;
export const NOTE_MIN = 10;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const UTC_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;
const isInstant = (value) => typeof value === 'string' && value.length <= 40 && UTC_INSTANT.test(value) && !Number.isNaN(Date.parse(value));
const fail = (message) => {
  throw new TypeError(`Invalid staff support data: ${message}`);
};
const instantOrNull = (value, name) => {
  if (value === null || value === undefined) return null;
  if (!isInstant(value)) fail(name);
  return value;
};
const text = (value, name, max) => {
  if (typeof value !== 'string' || value.length > max) fail(name);
  return value;
};
const person = (value, name) => {
  if (!isObject(value) || !isValidId(value.userId) || typeof value.username !== 'string' || value.username.length === 0 || value.username.length > 100) fail(name);
  return { userId: value.userId, username: value.username };
};

export function normalizeStaffMessage(item) {
  if (!isObject(item)) fail('a message must be an object');
  if (!isValidId(item.messageId)) fail('messageId');
  if (!AUTHOR_TYPES.includes(item.authorType)) fail('authorType');
  if (!VISIBILITIES.includes(item.visibility)) fail('visibility'); // unknown or missing: the whole answer is refused, never read as customer-visible
  if (typeof item.authorUsername !== 'string' || item.authorUsername.length === 0 || item.authorUsername.length > 100) fail('authorUsername');
  if (!isInstant(item.createdAt)) fail('createdAt');
  return { messageId: item.messageId, authorType: item.authorType, authorUsername: item.authorUsername, visibility: item.visibility, body: text(item.body, 'body', 20000), createdAt: item.createdAt };
}

/** One case as staff see it. `withMessages`: the answer must hold the messages (a single case); without: it must hold none (a list). */
export function normalizeStaffCase(item, { withMessages }) {
  if (!isObject(item)) fail('a case must be an object');
  if (!isValidId(item.caseId)) fail('caseId');
  if (!CASE_STATUSES.includes(item.status)) fail('status');
  if (!CASE_CATEGORIES.includes(item.category)) fail('category');
  if (!CASE_PRIORITIES.includes(item.priority)) fail('priority');
  if (!isInstant(item.openedAt)) fail('openedAt');
  const orderId = item.orderId ?? null;
  const paperTransferId = item.paperTransferId ?? null;
  if ((orderId !== null && !isValidId(orderId)) || (paperTransferId !== null && !isValidId(paperTransferId))) fail('orderId/paperTransferId');
  const assignedTo = item.assignedTo === null || item.assignedTo === undefined ? null : person(item.assignedTo, 'assignedTo');
  const out = {
    caseId: item.caseId,
    caseNumber: text(item.caseNumber, 'caseNumber', 40),
    subject: text(item.subject, 'subject', 1000),
    category: item.category,
    priority: item.priority,
    status: item.status,
    orderId,
    paperTransferId,
    openedAt: item.openedAt,
    firstResponseDueAt: instantOrNull(item.firstResponseDueAt, 'firstResponseDueAt'),
    firstRespondedAt: instantOrNull(item.firstRespondedAt, 'firstRespondedAt'),
    resolvedAt: instantOrNull(item.resolvedAt, 'resolvedAt'),
    resolutionDueAt: instantOrNull(item.resolutionDueAt, 'resolutionDueAt'),
    slaPolicyVersion: item.slaPolicyVersion === null || item.slaPolicyVersion === undefined ? null : text(item.slaPolicyVersion, 'slaPolicyVersion', 40),
    customer: person(item.customer, 'customer'),
    assignedTo,
  };
  if (!/^SUP-\d{8}-[A-Z0-9]{6}$/.test(out.caseNumber)) fail('caseNumber');
  // an ASSIGNED case has an agent, and an OPEN case has none (the lifecycle of support.rules.js)
  if (out.status === 'ASSIGNED' && assignedTo === null) fail('an ASSIGNED case has an agent');
  if (out.status === 'OPEN' && assignedTo !== null) fail('an OPEN case has no agent');
  if (withMessages) {
    if (!Array.isArray(item.messages) || item.messages.length > 1000) fail('messages');
    out.messages = item.messages.map(normalizeStaffMessage);
    const ids = new Set(out.messages.map((message) => message.messageId));
    if (ids.size !== out.messages.length) fail('a message appears twice');
  } else if (item.messages !== undefined) fail('a list holds no messages');
  return out;
}

export function normalizeStaffCaseList(body, asked) {
  if (!isObject(body) || !Array.isArray(body.data) || body.data.length > 100) fail('the answer must have a data list');
  if (!Number.isSafeInteger(body.page) || body.page < 1 || !Number.isSafeInteger(body.pageSize) || body.pageSize < 1 || !Number.isSafeInteger(body.total) || body.total < 0) fail('page, pageSize and total');
  if (body.scope !== asked.scope) fail('the answer is about another scope');
  if (body.page !== asked.page || body.pageSize !== asked.pageSize) fail('the answer is about another page');
  const items = body.data.map((item) => normalizeStaffCase(item, { withMessages: false }));
  if (new Set(items.map((item) => item.caseId)).size !== items.length) fail('a case appears twice');
  return { items, page: body.page, pageSize: body.pageSize, total: body.total, scope: body.scope };
}

export function normalizeStaffCaseDetail(body, caseId) {
  const found = normalizeStaffCase(body, { withMessages: true });
  if (found.caseId !== caseId) fail('the answer is about another case');
  return found;
}

const utf8Bytes = (value) => new TextEncoder().encode(value).length;
/** The backend's cleanText (NFC, \n line ends, no control characters, no space before a line end, at most one empty line, trimmed). */
const withoutControlCharacters = (value) => [...value].filter((char) => { const code = char.codePointAt(0); return !(code <= 8 || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127); }).join('');
export const cleanMessageText = (value) => withoutControlCharacters(String(value).normalize('NFC').replace(/\r\n?/g, '\n')).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

function checkText(raw, { min, label, language }) {
  const say = wordsIn(STAFF_CONTRACT_MESSAGES, language);
  const name = { label: say(label) };
  if (typeof raw !== 'string') return { ok: false, value: '', problem: say('required', name) };
  const value = cleanMessageText(raw);
  const length = [...value].length;
  if (length < min) return { ok: false, value, problem: min === 1 ? say('required', name) : say('min', { ...name, min }) };
  if (length > MESSAGE_MAX || utf8Bytes(value) > MESSAGE_MAX) return { ok: false, value, problem: say('max', { ...name, max: MESSAGE_MAX }) };
  return { ok: true, value, problem: null };
}
/** The text of a message as the server reads it (cleaned, 1 to 4000 characters and at most 4000 bytes). */
export const checkMessageText = (raw, language = 'id') => checkText(raw, { min: 1, label: 'label.message', language });
/** The resolution note as the server reads it (cleaned, 10 to 4000). */
export const checkResolutionNote = (raw, language = 'id') => checkText(raw, { min: NOTE_MIN, label: 'label.note', language });
export const isCaseId = (value) => isValidId(value);
