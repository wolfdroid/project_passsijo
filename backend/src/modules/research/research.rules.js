/**
 * Research rules (developer guide 10.4, 11.4, 14.2 and 15.1). Pure functions, no database.
 *
 * A research document has versions. Each version is one uploaded PDF and goes through:
 *
 *   DRAFT ──submit──> IN_REVIEW ──approve──> APPROVED ──publish──> PUBLISHED ──withdraw──> WITHDRAWN
 *     ^                  │                                            │
 *     └─ CHANGES_REQUESTED <──requestChanges                          └─ SUPERSEDED (when a newer
 *                                                                        version is published)
 *
 * - Four eyes: the person who approves (or asks for changes) must not be the one who submitted.
 * - A version can only be submitted, approved and published while its file is CLEAN (scanned).
 * - A version may carry lessons: short texts the AI assistant answers from once the version is
 *   published. Those need an EDUCATION document with a link to an official source.
 * - Customers see PUBLISHED and SUPERSEDED versions of documents they may read; never drafts or
 *   withdrawn versions.
 */
import { moneyToMinor } from '../../shared/money.js';

export const DOCUMENT_TYPES = ['TRADING_IDEA', 'MARKET_BRIEF', 'COMPANY', 'SECTOR', 'DISCLOSURE', 'EDUCATION'];
export const ACCESS_CLASSES = ['PUBLIC', 'ENTITLED', 'INTERNAL'];
export const AUTHOR_TYPES = ['INTERNAL_ANALYST', 'EXTERNAL_ANALYST', 'EDITORIAL'];
export const CONTRIBUTION_ROLES = ['LEAD', 'CO_AUTHOR', 'REVIEWER'];
export const LINK_RELATIONSHIPS = ['SUPPORTS', 'DISCUSSES', 'DISPUTES'];
export const WORKFLOW_ACTIONS = ['submit', 'requestChanges', 'approve', 'publish', 'withdraw'];

/** A version in one of these states is still being prepared; a document has at most one. */
export const OPEN_STATES = ['DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED'];
/** States a version can still be edited in. */
export const EDITABLE_STATES = ['DRAFT', 'CHANGES_REQUESTED'];
/** States a customer may read. */
export const READABLE_STATES = ['PUBLISHED', 'SUPERSEDED'];

export const MAX_SYMBOLS = 10;
export const MAX_AUTHORS = 10;
export const MAX_IDEAS = 10;
export const MAX_LESSONS = 20;
/** As long as the excerpt a customer sees under an answer, so the whole lesson can be checked there. */
export const MAX_LESSON_CHARS = 800;

/** Is an access grant active at `now`? (valid_from <= now < valid_until, not revoked) */
export function grantActive(grant, now) {
  const at = now.getTime();
  return (
    Date.parse(grant.validFrom) <= at &&
    (grant.validUntil === null || at < Date.parse(grant.validUntil)) &&
    (grant.revokedAt === null || at < Date.parse(grant.revokedAt))
  );
}

/**
 * May this reader see the document at all? Customers: PUBLIC, or ENTITLED with an active grant.
 * Staff: PUBLIC and INTERNAL, and ENTITLED only with a grant like everyone else.
 */
export function mayRead({ accessClass, role, hasGrant }) {
  if (accessClass === 'PUBLIC') return true;
  if (accessClass === 'ENTITLED') return hasGrant;
  return role === 'STAFF'; // INTERNAL
}

/**
 * The next state for a workflow action, or the reason it is not allowed.
 * @param {string} action one of WORKFLOW_ACTIONS
 * @param {{ status: string, actorUserId: number, submittedBy: number | null, fileStatus: string | null,
 *           scheduledPublishAt: string | null, now: Date, lessonsWithoutSource?: boolean }} state
 * @returns {{ problem: { status: number, code: string, message: string } } | { newStatus: string, eventType: string }}
 */
export function planTransition(action, { status, actorUserId, submittedBy, fileStatus, scheduledPublishAt, now, lessonsWithoutSource = false }) {
  const notAllowed = (allowed) => ({
    problem: { status: 409, code: 'INVALID_WORKFLOW_STATE', message: `This step needs a version in ${allowed.join(' or ')}; it is ${status}.` },
  });
  const fileNotClean = {
    problem: { status: 409, code: 'FILE_NOT_CLEAN', message: 'The PDF of this version has not passed the virus scan.' },
  };
  const noSource = {
    problem: { status: 409, code: 'SOURCE_NOT_TRUSTED', message: 'Lessons for the assistant need an EDUCATION document with a link to an official source.' },
  };
  const secondPerson = {
    problem: { status: 403, code: 'SECOND_PERSON_REQUIRED', message: 'Another research publisher must review a version you submitted.' },
  };

  switch (action) {
    case 'submit':
      if (!EDITABLE_STATES.includes(status)) return notAllowed(EDITABLE_STATES);
      if (fileStatus !== 'CLEAN') return fileNotClean;
      if (lessonsWithoutSource) return noSource;
      return { newStatus: 'IN_REVIEW', eventType: 'SUBMITTED' };
    case 'requestChanges':
      if (status !== 'IN_REVIEW') return notAllowed(['IN_REVIEW']);
      if (submittedBy === actorUserId) return secondPerson;
      return { newStatus: 'CHANGES_REQUESTED', eventType: 'CHANGES_REQUESTED' };
    case 'approve':
      if (status !== 'IN_REVIEW') return notAllowed(['IN_REVIEW']);
      if (submittedBy === actorUserId) return secondPerson;
      if (fileStatus !== 'CLEAN') return fileNotClean;
      if (lessonsWithoutSource) return noSource;
      return { newStatus: 'APPROVED', eventType: 'APPROVED' };
    case 'publish':
      if (status !== 'APPROVED') return notAllowed(['APPROVED']);
      if (fileStatus !== 'CLEAN') return fileNotClean;
      if (lessonsWithoutSource) return noSource;
      if (scheduledPublishAt && Date.parse(scheduledPublishAt) > now.getTime()) {
        return { problem: { status: 409, code: 'NOT_YET_DUE', message: `This version is scheduled for ${scheduledPublishAt}.` } };
      }
      return { newStatus: 'PUBLISHED', eventType: 'PUBLISHED' };
    case 'withdraw':
      if (status !== 'PUBLISHED') return notAllowed(['PUBLISHED']);
      return { newStatus: 'WITHDRAWN', eventType: 'WITHDRAWN' };
    default:
      throw new Error(`Unknown workflow action ${action}`);
  }
}

/**
 * Checks the author list of a version: 1-10 authors, each once, exactly one LEAD.
 * @returns {string | null} a problem message, or null when fine
 */
export function authorsProblem(authors) {
  if (authors.length === 0) return 'A version needs at least one author.';
  if (new Set(authors.map((a) => a.authorId)).size !== authors.length) return 'Each author can be listed once.';
  if (authors.filter((a) => a.role === 'LEAD').length !== 1) return 'A version needs exactly one LEAD author.';
  return null;
}

/**
 * Checks the prices of a trading idea the same way the database does (ck_bns_trading_idea_*),
 * so the customer gets a clear 400 instead of a constraint error. Prices are money strings.
 * @returns {string | null} a problem message, or null when fine
 */
export function ideaProblem({ direction, entryLow, entryHigh, targetPrice, stopPrice, validFrom, validUntil }) {
  const minor = (value) => (value === null || value === undefined ? null : moneyToMinor(value));
  const [low, high, target, stop] = [minor(entryLow), minor(entryHigh), minor(targetPrice), minor(stopPrice)];
  if (Date.parse(validUntil) <= Date.parse(validFrom)) return 'validUntil must be after validFrom.';
  if (low !== null && high !== null && low > high) return 'entryLow must not be above entryHigh.';
  if (direction === 'BUY') {
    if (stop !== null && low !== null && !(stop < low)) return 'For BUY, stopPrice must be below entryLow.';
    if (target !== null && high !== null && !(target > high)) return 'For BUY, targetPrice must be above entryHigh.';
  } else {
    if (stop !== null && high !== null && !(stop > high)) return 'For SELL, stopPrice must be above entryHigh.';
    if (target !== null && low !== null && !(target < low)) return 'For SELL, targetPrice must be below entryLow.';
  }
  return null;
}
