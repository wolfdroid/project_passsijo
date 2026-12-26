import { wordsIn } from '../../i18n/translate.js';
import { formatInstant } from '../../utils/dates.js';
import { describeStaffRefusal } from '../staff/staffModel.js';
import { RESEARCH_MESSAGES } from './messages.js';

/** What Staff Research shows for a code, as data and words. A code this file does not know is shown as the code in plain text, never as a guess, and never as something safe. */

const known = (key) => Object.hasOwn(RESEARCH_MESSAGES.id, key);
/** The words of a code in one group, or the code itself: alone, or in the sentence of `other`. */
const codeWord = (group, other = null) => (code, language) => {
  const say = wordsIn(RESEARCH_MESSAGES, language);
  return known(`${group}.${code}`) ? say(`${group}.${code}`) : other === null ? code : say(other, { code });
};

export const DOCUMENT_STATUS_TONES = Object.freeze({ DRAFT: 'menunggu', APPROVED: 'aktif', WITHDRAWN: 'netral' });
export const VERSION_STATUS_TONES = Object.freeze({ DRAFT: 'menunggu', IN_REVIEW: 'menunggu', CHANGES_REQUESTED: 'turun', APPROVED: 'aktif', PUBLISHED: 'naik', SUPERSEDED: 'netral', WITHDRAWN: 'netral' });
export const docStatusWord = codeWord('doc', 'status.other');
export const versionStatusWord = codeWord('version', 'status.other');
export const typeWord = codeWord('type');
export const accessWord = codeWord('access');
export const accessAbout = codeWord('accessAbout', 'accessAbout.other');
export const fileStatusWord = codeWord('file', 'file.other');
export const eventWord = codeWord('event');

/** What a scan state MEANS and whether the file can be used: only CLEAN is "Ya". A pending file is "Belum", a blocked or failed one is "Tidak", and a state this app does not know counts as not safe. */
export const fileMeaning = codeWord('fileAbout', 'fileAbout.other');
export const fileUsableWord = (status, language) => wordsIn(RESEARCH_MESSAGES, language)(status === 'CLEAN' ? 'usable.yes' : status === 'PENDING' ? 'usable.notYet' : 'usable.no');

/** What the confirmation of a workflow step asks for besides the confirmation itself. */
export const STEPS = Object.freeze({ submit: {}, requestChanges: { reason: true }, approve: { schedule: true }, publish: {}, withdraw: { reason: true, destructive: true } });

export function durationOf(grant, language) {
  const say = wordsIn(RESEARCH_MESSAGES, language);
  const from = formatInstant(grant.validFrom, { language });
  return grant.validUntil === null ? say('grant.from', { from }) : say('grant.fromUntil', { from, until: formatInstant(grant.validUntil, { language }) });
}
/** 'revoked' | 'active' | 'idle', the end of a `grantState.…` key. */
export const grantState = (grant) => (grant.revokedAt !== null ? 'revoked' : grant.active ? 'active' : 'idle');

const UPLOAD_REFUSALS = Object.freeze({
  400: (code) => (code === 'EMPTY_FILE' ? 'empty' : 'broken'),
  413: () => 'large',
  415: (code) => (code === 'FILE_TYPE_MISMATCH' ? 'notPdf' : 'type'),
  429: () => 'busy',
  503: (code) => (code === 'UPLOADS_DISABLED' ? 'disabled' : 'paused'),
});
/** The refusals that a new read explains: what the page shows is not what the server has. */
const REFRESH_HELPS = Object.freeze(['GRANT_NOT_FOUND', 'VERSION_IN_PROGRESS', 'INVALID_WORKFLOW_STATE', 'FILE_NOT_CLEAN', 'NOT_YET_DUE', 'NOT_ENTITLED_DOCUMENT', 'GRANT_EXISTS', 'GRANT_ALREADY_REVOKED']);

/**
 * What a REFUSED write says to a person (status and code, never the server's text). `refreshHelps`: reading again explains it.
 * @param {unknown} error
 * @param {'upload' | 'document' | 'version' | 'workflow' | 'grant' | 'revoke' | 'author'} kind
 * @param {'id' | 'en'} [language]
 */
export function describeResearchRefusal(error, kind, language) {
  const say = wordsIn(RESEARCH_MESSAGES, language);
  const { status, code } = error ?? {};
  if (kind === 'upload' && UPLOAD_REFUSALS[status]) return { message: say(`upload.${UPLOAD_REFUSALS[status](code)}`) };
  if ([400, 403, 404, 409].includes(status) && known(`refused.${code}`)) return { message: say(`refused.${code}`), refreshHelps: REFRESH_HELPS.includes(code) };
  if (status === 404) return { message: say('refused.notFound'), refreshHelps: true };
  if (status === 409) return { message: say('refused.changed'), refreshHelps: true };
  return describeStaffRefusal(error, language);
}

/** What a failed download says; `reload`: the version or its file changed. */
export function describeDownloadError(error, language) {
  const key = known(`download.${error?.status}`) ? error.status : error?.code === 'INVALID_RESPONSE' ? 'invalid' : 'other';
  return { text: wordsIn(RESEARCH_MESSAGES, language)(`download.${key}`), reload: key === 404 || key === 409 };
}
/** What a failed read of the scan state says. */
export const describeCheckError = (error, language) => wordsIn(RESEARCH_MESSAGES, language)(known(`check.${error?.status}`) ? `check.${error.status}` : 'check.other');

export const EMPTY_DOCUMENT_DRAFT = Object.freeze({ title: '', publisher: '', accessClass: null, licenseReference: '', documentType: null, canonicalUrl: '', symbols: '' });
export const EMPTY_VERSION_DRAFT = Object.freeze({ fileId: '', reportingPeriod: '', authors: [], lessons: [] });
export const EMPTY_GRANT_DRAFT = Object.freeze({ userId: '', validFrom: '', validUntil: '' });
export const EMPTY_AUTHOR_DRAFT = Object.freeze({ displayName: '', authorType: null, organization: '', credentialReference: '' });

/** The draft of the document form from a document the server sent. */
export const draftOfDocument = (document) => ({ title: document.title, publisher: document.publisher, accessClass: document.accessClass, licenseReference: document.licenseReference, documentType: document.documentType, canonicalUrl: document.canonicalUrl ?? '', symbols: document.symbols.join(', ') });
/** Which fields of the form differ from the document (what a PATCH sends). */
export function changedFields(draft, document) {
  const was = draftOfDocument(document);
  return Object.keys(was).filter((key) => String(draft[key] ?? '').trim() !== String(was[key] ?? '').trim());
}
/** The draft of the version form from a version the server sent. */
export const draftOfVersion = (version) => ({ fileId: version.file ? String(version.file.fileId) : '', reportingPeriod: version.reportingPeriod ?? '', authors: version.authors.map((author) => ({ authorId: author.authorId, role: author.role, conflictDisclosure: author.conflictDisclosure })), lessons: version.lessons });

/** A short text that changes when what the publisher looked at changes (the statuses, the file states, the events and the grants): a confirmation opened on another stamp can not send. */
export const documentStamp = (document) => JSON.stringify([document.documentId, document.status, document.accessClass, document.versions.map((version) => [version.versionNo, version.status, version.file?.fileId ?? null, version.file?.status ?? null, version.events.length])]);

/** The tabs of a document page, in order. The key is what the address carries (`?tab=versi`); anything else is the first tab. */
export const DOCUMENT_TABS = Object.freeze([
  { key: 'ringkasan', icon: 'dashboard' },
  { key: 'versi', icon: 'description' },
  { key: 'akses', icon: 'lock' },
  { key: 'riwayat', icon: 'history' },
]);
export const tabKeyOf = (value) => (DOCUMENT_TABS.some((tab) => tab.key === value) ? value : DOCUMENT_TABS[0].key);

/** Every workflow event of every version of a document, newest first (the server's own events; the document's creation is not an event the contract carries). */
export function historyOf(document) {
  return document.versions
    .flatMap((version) => version.events.map((event, index) => ({ ...event, versionNo: version.versionNo, order: index })))
    .sort((a, b) => (Date.parse(b.occurredAt) - Date.parse(a.occurredAt)) || (b.versionNo - a.versionNo) || (b.order - a.order));
}

const STAGES = Object.freeze(['draft', 'file', 'review', 'approval', 'published']);

/**
 * Where ONE version stands on its way to the customers, in plain words, drawn only from what the server sent (the state, the file, who submitted it, the schedule) and from the same rule the buttons use (`workflowStepsFor`).
 * It is a guide, never a decision: a stage shown as "Belum" does not mean it will happen, and nothing here sends anything. Submitting is not approving, and approving is not publishing.
 * @param {object} version
 * @param {{ userId?: number } | null} user
 * @param {{ steps: { action: string, available: boolean, why: string | null }[], submitter?: string | null }} extra
 * @param {'id' | 'en'} [language]
 * @returns {{ stages: { key: string, label: string, state: string }[], now: string, next: string, who: string, needs: string, after: string } | null}
 */
export function stageGuideOf(version, user, { steps, submitter = null }, language) {
  const say = wordsIn(RESEARCH_MESSAGES, language);
  const stages = (...states) => STAGES.map((key, index) => ({ key, label: say(`stage.${key}`), state: states[index] }));
  const now = (key, more) => say(`now.${key}`, { version: version.versionNo, ...more });
  const file = version.file;
  const fileState = version.fileIsClean ? 'done' : !file ? 'next' : file.status === 'PENDING' ? 'wait' : 'blocked';
  const needsFile = version.fileIsClean ? say('needs.met') : !file ? say('needs.none') : say('needs.file', { status: fileStatusWord(file.status, language) });
  const me = typeof user?.userId === 'number' ? user.userId : null;
  const mine = version.submittedByUserId !== null && version.submittedByUserId === me;
  switch (version.status) {
    case 'DRAFT':
    case 'CHANGES_REQUESTED':
      return { stages: stages('now', fileState, 'next', 'next', 'next'), now: now(version.status), next: say(version.fileIsClean ? 'next.submit' : 'next.waitFile'), who: say('who.prepare'), needs: needsFile, after: say('after.draft') };
    case 'IN_REVIEW':
      return { stages: stages('done', fileState, 'now', 'next', 'next'), now: submitter ? now('submittedBy', { name: submitter }) : now('IN_REVIEW'), next: say('next.review'), who: say(mine ? 'who.mine' : 'who.other'), needs: needsFile, after: say('after.review') };
    case 'APPROVED': {
      const due = steps.find((step) => step.action === 'publish')?.why === 'NOT_YET_DUE';
      return { stages: stages('done', 'done', 'done', 'done', 'now'), now: now('APPROVED'), next: say(due ? 'next.due' : 'next.publish'), who: say('who.publish'), needs: needsFile, after: say('after.publish') };
    }
    case 'PUBLISHED':
      return { stages: stages('done', 'done', 'done', 'done', 'done'), now: now('PUBLISHED'), next: say('next.published'), who: say('who.publisher'), needs: say('needs.reason'), after: say('after.withdraw') };
    default:
      return null;
  }
}
