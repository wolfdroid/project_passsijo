import { MOCK_NOW, MOCK_TODAY } from './data/anchor.js';
import { DEMO_SUPPORT_CASES, DEMO_SUPPORT_OWNER_ID } from './data/support.js';
import { DEMO_ASSIGNEE, QUEUE_SEEDS } from './data/supportStaff.js';
import { maskUsername } from '../utils/credentialMask.js';

/**
 * The state of the mock Support cases (Batch 19b): the cases OF EACH USER, in memory, keyed by the user id of the mock session (handlers/support.js decides who the caller is from the Bearer token; nothing the caller sends
 * says whose cases to read). There is NO shared pool and NO fallback: the demo customer has the demo cases, and every other user (a newly registered customer, any other fixture user) starts with none. A case of
 * one user can never be read through another user's id: `findSupportCase` looks only in the caller's own cases, so another customer's case and a case that does not exist are the same answer (null).
 *
 * Batch 19c: a customer can OPEN a case and REPLY on one of their own (`openSupportCase`, `addCustomerMessage`); nothing else changes a case from the app. The test hooks (`seedSupportCasesFor`, `staffRepliesFor`, `resolveSupportCaseFor`,
 * `setSupportResponseLost`) are imported by tests and by this layer only, never exposed on `window.bionsMock`: they give a user cases, make the team answer or finish a case (a staff action the customer does not have), and make the server
 * keep a write but lose the answer. Reset after every test (test/mockServer.js).
 *
 * Batch 21d (Staff Support): the staff side works on THESE SAME cases (there is no second case store). A stored case now also holds what only staff may see: `assignedTo` and, on every message, its `visibility` (CUSTOMER or INTERNAL) and
 * `authorUsername`. CONFIDENTIALITY: everything the CUSTOMER handlers answer goes through `customerView`, which is a WHITELIST (the fields of the contract's SupportCase, and only the messages whose visibility is exactly CUSTOMER, each
 * with only messageId, authorType, body and createdAt), like the backend's `customerView`. A field or a message that is not on that list can not reach a customer, whatever else is stored. The staff functions (`staff*`) are used by
 * handlers/staffSupport.js behind the staff gate, and nowhere else. A customer-visible staff reply or a resolution also adds the customer's notification, as the backend's worker does (handlers/staffSupport.js).
 *
 * ASUMSI (19c; from the backend code, read only): at most 5 cases OPEN or ASSIGNED per customer (409 TOO_MANY_OPEN_CASES; resolved ones do not count); a new case is OPEN with priority NORMAL, a first answer due after 24 hours, and a number SUP-YYYYMMDD-XXXXXX
 * (here: a counter in letters, not random); ids are a counter shared by all users (a real server's ids are not promised to be so); the time of a new case or message is the mock clock of the authentication state (the time the "server" sees), the demo cases stay at the snapshot moment; the text is stored as it was sent (a real server cleans it).
 *
 * ASUMSI (not in the contract): the list is newest first by opening time, then by case id (the backend orders by opened_at and case_id, descending); the messages of a case are oldest first.
 * ASUMSI (21d): the staff list is ordered like the backend's (earliest first-response deadline, nulls last, then oldest, then id); only cases of users the mock holds are listed; the `writes` of the staff side only COUNT committed writes, so a test can prove one POST made one change.
 */
const clone = (value) => structuredClone(value);
const byUser = new Map();

/** A stored case with what the staff side needs: every message has a visibility and the case has an assignee (null when nobody took it). The seeds of the customer batches have neither; they are customer-visible, and an ASSIGNED or RESOLVED demo case was the demo agent's. */
function prepare(cases) {
  return cases.map((supportCase) => ({
    ...supportCase,
    assignedTo: supportCase.assignedTo ?? (supportCase.status === 'ASSIGNED' || supportCase.status === 'RESOLVED' ? clone(DEMO_ASSIGNEE) : null),
    messages: supportCase.messages.map((message) => ({ visibility: 'CUSTOMER', ...message })),
  }));
}

function casesOf(userId) {
  if (!byUser.has(userId)) {
    const seeded = userId === DEMO_SUPPORT_OWNER_ID ? DEMO_SUPPORT_CASES : (QUEUE_SEEDS[userId]?.cases ?? []);
    byUser.set(userId, prepare(clone(seeded)));
  }
  return byUser.get(userId);
}

/** WHAT A CUSTOMER MAY SEE (a whitelist, as the backend's `customerView`): the contract's SupportCase fields, and, when the case has messages, only the ones whose visibility is exactly CUSTOMER, with four fields each. No assignee, no internal note, no staff name. */
function customerView(supportCase) {
  const view = {
    caseId: supportCase.caseId,
    caseNumber: supportCase.caseNumber,
    subject: supportCase.subject,
    category: supportCase.category,
    priority: supportCase.priority,
    status: supportCase.status,
    orderId: supportCase.orderId,
    paperTransferId: supportCase.paperTransferId,
    openedAt: supportCase.openedAt,
    firstResponseDueAt: supportCase.firstResponseDueAt,
    firstRespondedAt: supportCase.firstRespondedAt,
    resolvedAt: supportCase.resolvedAt,
  };
  if (Array.isArray(supportCase.messages)) {
    view.messages = supportCase.messages
      .filter((message) => message.visibility === 'CUSTOMER')
      .map(({ messageId, authorType, body, createdAt }) => ({ messageId, authorType, body, createdAt }));
  }
  return view;
}

let nextCaseId = 3;
let nextMessageId = 8;
let responseLost = false;
let staffFault = null;
let staffWrites = [];

export function resetSupportMock() {
  byUser.clear();
  nextCaseId = 3;
  nextMessageId = 8;
  responseLost = false;
  staffFault = null;
  staffWrites = [];
}

export const MAX_OPEN_CASES_MOCK = 5;
const isOpenStatus = (status) => status === 'OPEN' || status === 'ASSIGNED';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function caseNumberFor(id) {
  let rest = id;
  let suffix = '';
  for (let index = 0; index < 6; index += 1) {
    suffix = LETTERS[rest % LETTERS.length] + suffix;
    rest = Math.floor(rest / LETTERS.length);
  }
  return `SUP-${MOCK_TODAY.replaceAll('-', '')}-${suffix}`;
}
const seededIds = (cases) => {
  for (const supportCase of cases) {
    nextCaseId = Math.max(nextCaseId, supportCase.caseId + 1);
    for (const message of supportCase.messages) nextMessageId = Math.max(nextMessageId, message.messageId + 1);
  }
};

/** The caller's cases for one page, newest first, WITHOUT messages (the list has none). @returns {{ data: object[], page: number, pageSize: number, total: number }} */
export function listSupportCases(userId, { page, pageSize }) {
  const rows = [...casesOf(userId)].sort((a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt) || b.caseId - a.caseId);
  const start = (page - 1) * pageSize;
  return { data: rows.slice(start, start + pageSize).map(({ messages, ...supportCase }) => { void messages; return customerView(supportCase); }), page, pageSize, total: rows.length };
}

/** One of the caller's own cases with its customer-visible messages, or null (it does not exist, or it is somebody else's: the same answer). */
export function findSupportCase(userId, caseId) {
  const found = casesOf(userId).find((supportCase) => supportCase.caseId === caseId);
  return found ? customerView(found) : null;
}

/** TEST hook: give a user these cases (replacing what the user had). */
export function seedSupportCasesFor(userId, cases) {
  byUser.set(userId, prepare(clone(cases)));
  seededIds(cases);
}

/** How many of the caller's cases count against the limit (OPEN or ASSIGNED). */
export const countOpenSupportCases = (userId) => casesOf(userId).filter((supportCase) => isOpenStatus(supportCase.status)).length;

/** The write of "open a case": the caller's case, OPEN, with its first message. The caller has checked the limit. @returns {object} the case as the customer sees it (with messages) */
export function openSupportCase(userId, { subject, category, message, orderId = null, paperTransferId = null }, now = MOCK_NOW) {
  const caseId = nextCaseId;
  nextCaseId += 1;
  const created = {
    caseId,
    caseNumber: caseNumberFor(caseId),
    subject,
    category,
    priority: 'NORMAL',
    status: 'OPEN',
    orderId,
    paperTransferId,
    openedAt: now,
    firstResponseDueAt: new Date(Date.parse(now) + 24 * 3600_000).toISOString().replace('.000Z', 'Z'),
    firstRespondedAt: null,
    resolvedAt: null,
    assignedTo: null,
    messages: [{ messageId: nextMessageId, authorType: 'CUSTOMER', visibility: 'CUSTOMER', body: message, createdAt: now }],
  };
  nextMessageId += 1;
  casesOf(userId).push(created);
  return customerView(created);
}

/** The write of "reply": adds the customer's message to the caller's OWN case. The caller has checked that it exists and takes replies. @returns {object} the case with its customer-visible messages */
export function addCustomerMessage(userId, caseId, body, now = MOCK_NOW) {
  const found = casesOf(userId).find((supportCase) => supportCase.caseId === caseId);
  found.messages.push({ messageId: nextMessageId, authorType: 'CUSTOMER', visibility: 'CUSTOMER', body, createdAt: now });
  nextMessageId += 1;
  return customerView(found);
}

/** TEST hook: the team answers a case of this user (STAFF message; the first answer time is set once; an OPEN case becomes ASSIGNED). */
export function staffRepliesFor(userId, caseId, body) {
  const found = casesOf(userId).find((supportCase) => supportCase.caseId === caseId);
  found.messages.push({ messageId: nextMessageId, authorType: 'STAFF', visibility: 'CUSTOMER', authorUsername: DEMO_ASSIGNEE.username, body, createdAt: MOCK_NOW });
  nextMessageId += 1;
  found.firstRespondedAt ??= MOCK_NOW;
  if (found.status === 'OPEN') {
    found.status = 'ASSIGNED';
    found.assignedTo = clone(DEMO_ASSIGNEE);
  }
}

/** TEST hook: the team finishes a case of this user (RESOLVED): it takes no more replies. */
export function resolveSupportCaseFor(userId, caseId, note) {
  staffRepliesFor(userId, caseId, note);
  const found = casesOf(userId).find((supportCase) => supportCase.caseId === caseId);
  found.status = 'RESOLVED';
  found.resolvedAt = MOCK_NOW;
}

/** TEST hook: while true, a write is KEPT by the mock server but its answer is lost (the connection fails): the case of a write whose outcome the customer can not know. */
export function setSupportResponseLost(lost) {
  responseLost = lost === true;
}
export const isSupportResponseLost = () => responseLost;

// ------------------------------------------------------------------------------------------------ the STAFF side (Batch 21d)

/** Every stored case with its owner, the demo customer's and the synthetic queue customers' included (their cases are created on first look, like everyone's). */
function everyCase() {
  casesOf(DEMO_SUPPORT_OWNER_ID);
  for (const ownerId of Object.keys(QUEUE_SEEDS)) casesOf(Number(ownerId));
  return [...byUser.entries()].flatMap(([ownerId, cases]) => cases.map((record) => ({ ownerId, record })));
}

/** The name of a customer the mock authentication does not know (the synthetic queue customers). */
export const seededCustomerName = (userId) => QUEUE_SEEDS[userId]?.username ?? null;

/** What staff see (backend `staffView`): the customer's view plus who the customer is (the username masked), who works on it, the resolution deadline and every message with its visibility and author. @param {(userId: number) => string} usernameOf */
function staffView(ownerId, record, usernameOf, withMessages) {
  const { messages, ...rest } = record;
  const view = {
    ...customerView(rest),
    customer: { userId: ownerId, username: maskUsername(usernameOf(ownerId)) },
    assignedTo: record.assignedTo === null ? null : { ...record.assignedTo },
    resolutionDueAt: new Date(Date.parse(record.openedAt) + 120 * 3600_000).toISOString().replace('.000Z', 'Z'),
    slaPolicyVersion: 'SIM-SLA-1',
  };
  if (withMessages) {
    view.messages = messages.map((message) => ({
      messageId: message.messageId,
      authorType: message.authorType,
      authorUsername: message.authorType === 'CUSTOMER' ? maskUsername(usernameOf(ownerId)) : (message.authorUsername ?? record.assignedTo?.username ?? 'tim_dukungan'),
      visibility: message.visibility,
      body: message.body,
      createdAt: message.createdAt,
    }));
  }
  return view;
}

/** What a staff member may do with a case (backend `staffAccess`): see an unassigned OPEN case, their own cases, and (ADMIN) any case; take only an unassigned OPEN case; work (reply, resolve) only on their own ASSIGNED case. */
export function staffAccess(record, { userId, roles }) {
  const unassigned = record.status === 'OPEN' && record.assignedTo === null;
  const mine = record.assignedTo !== null && record.assignedTo.userId === userId;
  return { canView: unassigned || mine || roles.includes('ADMIN'), canAssign: unassigned, canWork: mine && record.status === 'ASSIGNED' };
}

const FILTERS = {
  queue: (record) => record.status === 'OPEN' && record.assignedTo === null,
  mine: (record, staffUserId) => record.assignedTo?.userId === staffUserId && record.status === 'ASSIGNED',
};
FILTERS.all = (record, staffUserId) => FILTERS.queue(record) || FILTERS.mine(record, staffUserId);

/** The staff list: most urgent first (earliest first-response deadline, then oldest, then id), WITHOUT messages. ADMIN sees the same list as anyone: `all` is the queue plus MY cases, not every case. */
export function staffListCases({ staffUserId, scope, page, pageSize }, usernameOf) {
  const rows = everyCase()
    .filter(({ record }) => FILTERS[scope](record, staffUserId))
    .sort((a, b) => (Date.parse(a.record.firstResponseDueAt ?? '9999-12-31T00:00:00Z') - Date.parse(b.record.firstResponseDueAt ?? '9999-12-31T00:00:00Z')) || (Date.parse(a.record.openedAt) - Date.parse(b.record.openedAt)) || (a.record.caseId - b.record.caseId));
  const start = (page - 1) * pageSize;
  return { data: rows.slice(start, start + pageSize).map(({ ownerId, record }) => staffView(ownerId, record, usernameOf, false)), page, pageSize, total: rows.length, scope };
}

/** @returns {{ ownerId: number, record: object } | null} the stored case (by reference: only handlers/staffSupport.js and the functions below use it) */
export const staffLocateCase = (caseId) => everyCase().find(({ record }) => record.caseId === caseId) ?? null;

export const staffCaseView = (found, usernameOf) => staffView(found.ownerId, found.record, usernameOf, true);

const staffName = (staff) => staff.username;

/** The write of "take a case". The caller checked `canAssign`. */
export function staffAssignCase(found, staff) {
  found.record.status = 'ASSIGNED';
  found.record.assignedTo = { userId: staff.userId, username: staffName(staff) };
  staffWrites.push({ operation: 'assign', caseId: found.record.caseId, by: staff.userId });
}

/** The write of "reply" or "note". CUSTOMER sets the first answer time once. The caller checked `canWork`. @returns {number} the id of the new message */
export function staffAddMessage(found, staff, { body, visibility }, now) {
  const messageId = nextMessageId;
  nextMessageId += 1;
  found.record.messages.push({ messageId, authorType: 'STAFF', visibility, authorUsername: staffName(staff), body, createdAt: now });
  if (visibility === 'CUSTOMER') found.record.firstRespondedAt ??= now;
  staffWrites.push({ operation: 'message', caseId: found.record.caseId, by: staff.userId, visibility });
  return messageId;
}

/** The write of "resolve": the note is a CUSTOMER-visible message, the case is RESOLVED. The caller checked `canWork`. @returns {number} the id of the note's message */
export function staffResolveCase(found, staff, note, now) {
  const messageId = staffAddMessage(found, staff, { body: note, visibility: 'CUSTOMER' }, now);
  found.record.status = 'RESOLVED';
  found.record.resolvedAt = now;
  staffWrites.pop(); // the message was part of the resolution, not a write of its own
  staffWrites.push({ operation: 'resolve', caseId: found.record.caseId, by: staff.userId });
  return messageId;
}

/** TEST hook: what happens to the answer of the next staff write AFTER it was committed (one shot): 'lost', 'error500', 'garbage', 'slow'. */
export function setStaffSupportFaultForTests(kind) {
  if (kind !== null && !['lost', 'error500', 'garbage', 'slow'].includes(kind)) throw new RangeError('Unknown staff support fault.');
  staffFault = kind;
}
export function takeStaffSupportFault() {
  const taken = staffFault;
  staffFault = null;
  return taken;
}

/** TEST hook: the staff writes that were COMMITTED so far in this test. */
export const staffSupportWritesForTests = () => clone(staffWrites);
