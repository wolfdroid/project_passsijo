import { wordsIn } from '../../i18n/translate.js';
import { formatInstant } from '../../utils/dates.js';
import { checkDuration, checkReason, GRANTABLE_SCOPES, MODERATION_ACTIONS } from '../../utils/staffModerationContract.js';
import { consequenceOf } from '../../utils/staffModerationPermissions.js';
import { describeStaffRefusal } from '../staff/staffModel.js';
import { MODERATION_MESSAGES } from './messages.js';

/** What Staff Moderation shows for a code, as data and words. A code this file does not know is shown as the code in plain text, never as a guess. */

const STATUS_TONES = Object.freeze({ PUBLISHED: 'aktif', HELD_FOR_REVIEW: 'menunggu', HIDDEN: 'netral', REMOVED: 'turun' });
export const statusTone = (status) => STATUS_TONES[status] ?? 'netral';

/** The words of a code in one group ("status", "reason", "report"), or the code itself in a sentence when it is a new one. */
const codeWord = (group) => (code, language) => {
  const say = wordsIn(MODERATION_MESSAGES, language);
  return Object.hasOwn(MODERATION_MESSAGES.id, `${group}.${code}`) ? say(`${group}.${code}`) : say(`${group}.other`, { code });
};
export const statusWord = codeWord('status');
export const reasonWord = codeWord('reason');
export const reportStatusWord = codeWord('report');
export const scopeWord = (scope, language) => (Object.hasOwn(MODERATION_MESSAGES.id, `scope.${scope}`) ? wordsIn(MODERATION_MESSAGES, language)(`scope.${scope}`) : scope);

export const ACTION_ICONS = Object.freeze({ KEEP: 'check-circle', HIDE: 'visibility-off', REMOVE: 'delete', WARN: 'warning', RESTRICT: 'block' });
export const DESTRUCTIVE_ACTIONS = Object.freeze(['HIDE', 'REMOVE', 'RESTRICT']);

export function flagEvidence(evidence, language) {
  const say = wordsIn(MODERATION_MESSAGES, language);
  const parts = [];
  if (evidence.field) parts.push(say('ev.field', { value: evidence.field }));
  if (evidence.phrase) parts.push(say('ev.phrase', { value: evidence.phrase }));
  if (evidence.linkHost) parts.push(say('ev.link', { value: evidence.linkHost }));
  return parts.length > 0 ? parts.join(', ') : say('ev.noEvidence');
}

export function durationWords(restriction, language) {
  const say = wordsIn(MODERATION_MESSAGES, language);
  return restriction.endsAt === null ? say('period.open') : say('period.until', { at: formatInstant(restriction.endsAt, { language }) });
}
/** 'revoked' | 'active' | 'ended', the end of a `state.…` key. */
export const restrictionState = (restriction) => (restriction.revokedAt !== null ? 'revoked' : restriction.active ? 'active' : 'ended');

const CONFLICTS = Object.freeze({ POST_REMOVED: 'removed', NOT_A_CUSTOMER: 'notCustomer', ALREADY_REVOKED: 'alreadyRevoked', RESTRICTION_NOT_ACTIVE: 'ended' });

/**
 * What a REFUSED write says to a person (status and code, and only the numbers the contract names, never the server's text). `refreshHelps`: reading again explains it.
 * @param {unknown} error
 * @param {'decide' | 'grant' | 'revoke'} kind
 * @param {'id' | 'en'} [language]
 */
export function describeModerationRefusal(error, kind, language) {
  const say = wordsIn(MODERATION_MESSAGES, language);
  if (error?.status === 400 && error.code === 'REPORT_NOT_ON_REVISION') return { message: say('refused.report'), refreshHelps: true };
  if (error?.status === 404) return { message: say(`refused.${kind}`), refreshHelps: kind !== 'grant' };
  if (error?.status === 409 && error.code === 'REVISION_NOT_CURRENT') {
    const current = error.details?.values?.currentRevisionNo;
    return { message: Number.isSafeInteger(current) ? say('refused.editedNow', { current }) : say('refused.edited'), refreshHelps: true };
  }
  if (error?.status === 409) return { message: say(`refused.${CONFLICTS[error.code] ?? 'changed'}`), refreshHelps: error.code !== 'NOT_A_CUSTOMER' };
  return describeStaffRefusal(error, language);
}

/** What a failed attachment download says; `reload`: the list of files changed. */
export function describeDownloadError(error, language) {
  const key = [401, 403, 404, 409].includes(error?.status) ? error.status : error?.code === 'INVALID_RESPONSE' ? 'invalid' : 'other';
  return { text: wordsIn(MODERATION_MESSAGES, language)(`fileError.${key}`), reload: key === 404 || key === 409 };
}

/** How many invisible direction or zero-width characters a text holds (U+200B to U+200F, U+202A to U+202E, U+2060 to U+2064, U+2066 to U+2069, U+FEFF). */
export function countInvisibleCharacters(text) {
  let count = 0;
  for (const char of text) {
    const code = char.codePointAt(0);
    if ((code >= 0x200b && code <= 0x200f) || (code >= 0x202a && code <= 0x202e) || (code >= 0x2060 && code <= 0x2064) || (code >= 0x2066 && code <= 0x2069) || code === 0xfeff) count += 1;
  }
  return count;
}

/** The draft of a decision as the screen holds it (in memory only). */
export const EMPTY_DRAFT = Object.freeze({ action: null, reportId: '', scope: null, days: '', reason: '' });

/** What is wrong with the scope, the length and the reason of a restriction, field by field. */
export function checkRestrictionDraft(draft, language) {
  const found = {};
  if (!GRANTABLE_SCOPES.includes(draft.scope)) found.scope = wordsIn(MODERATION_MESSAGES, language)('choose.scope');
  const reason = checkReason(draft.reason, language);
  if (!reason.ok) found.reason = reason.problem;
  const days = checkDuration(draft.days, language);
  if (!days.ok) found.durationDays = days.problem;
  return found;
}

/** What is wrong with a decision draft, field by field (the same checks the write makes before it sends anything). @returns {Record<string, string>} empty when it is fine */
export function checkDecisionDraft(draft, language) {
  if (draft.action === 'RESTRICT') return checkRestrictionDraft(draft, language);
  const found = {};
  if (!MODERATION_ACTIONS.includes(draft.action)) found.action = wordsIn(MODERATION_MESSAGES, language)('choose.action');
  const reason = checkReason(draft.reason, language);
  if (!reason.ok) found.reason = reason.problem;
  return found;
}

/**
 * What a decision does to the post of THIS revision NOW (from its present status: the same plan that the confirmation shows). KEEP is never worded as "no action": on a held or hidden post (and only on its latest revision, which the list
 * already enforces) it brings the post back to "Tampil".
 */
export function describeDecisionEffect(action, revision, language) {
  const plan = consequenceOf(action, revision);
  if (plan.postAfter === null) return wordsIn(MODERATION_MESSAGES, language)('effect.same');
  return wordsIn(MODERATION_MESSAGES, language)('effect.change', { from: statusWord(revision.post.status, language), to: statusWord(plan.postAfter, language) });
}

/** The lines of a confirmation: what the decision does to the post, to the reports and to the author, in words. */
export function describeConsequences(draft, revision, language) {
  const say = wordsIn(MODERATION_MESSAGES, language);
  const plan = consequenceOf(draft.action, revision);
  const lines = [describeDecisionEffect(draft.action, revision, language), say(plan.closes === 'post' ? 'effect.allReports' : 'effect.theseReports', { status: reportStatusWord(plan.reports, language) }), say(plan.authorTold ? 'effect.told' : 'effect.notTold')];
  if (plan.restricts) {
    const days = checkDuration(draft.days).value;
    lines.push(say('effect.restrict', { scope: scopeWord(draft.scope, language), period: days === null ? say('period.open') : say('period.days', { days }) }));
  }
  return lines;
}

/** A short text that changes when what the moderator looked at changes (status, the current revision, the reports and the decisions): a confirmation that was opened on another stamp is not allowed to send. */
export const revisionStamp = (revision) => JSON.stringify([revision.postRevisionId, revision.post.status, revision.post.currentRevisionNo, revision.reports.map((report) => [report.reportId, report.status]), revision.actions.map((action) => action.actionId), revision.authorRestrictions.map((item) => [item.restrictionId, item.active])]);
