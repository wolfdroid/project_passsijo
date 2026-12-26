import { MOCK_NOW } from './data/anchor.js';
import { communityForModeration, onCommunityReset, setCommunityWriteGuard } from './communityState.js';
import { errorResponse } from './http.js';
import { maskUsername } from '../utils/credentialMask.js';

/**
 * The STAFF MODERATION state of the mock (Batch 21e; OpenAPI Staff Moderation and backend/src/modules/moderation, read only). It holds NO second community: the posts, their revisions and the customers' reports are the ones of
 * communityState.js (that file only gives this one the seams `communityForModeration`, `onCommunityReset` and `setCommunityWriteGuard`). What the moderation adds, and only that, is kept here: the automated flags, the decisions,
 * the restrictions, the attachments of a revision and a few synthetic reports and posts that make the queue worth testing. Everything starts again with the community (`onCommunityReset`).
 *
 * A revision has no id of its own in the community dataset: `postRevisionId = postId * 1000 + revisionNo` (ASUMSI, stable and reversible). The checks, their order and the codes follow the backend: the decision plan is moderation.rules.js
 * `planDecision` (POST_REMOVED, REVISION_NOT_CURRENT with details.currentRevisionNo), HIDE and REMOVE close the reports of the whole post and the others those of the revision (KEEP: DISMISSED, else RESOLVED), RESTRICT also grants a restriction
 * that the decision names as its source, a restriction is active from its start until its end unless a REVOKE for it has started, and an old restriction can not be revoked (ALREADY_REVOKED, RESTRICTION_NOT_ACTIVE). The author's notification
 * (CONTENT_MODERATED) is made at once and only for the demo customer, because the mock's notifications belong to that customer alone (the backend's worker makes it later, for any author).
 *
 * ASUMSI: the clock of the mock stands still unless the handler gives another (`setModerationDirectory`); the automated screening of a NEW post is the one phrase rule of communityState.js (the detector's own list is not here); the
 * attachments are fixtures that belong to a revision and are not the customer's (the customer mock has no upload); nothing here is audited. All fixtures are made up.
 */
const DETECTOR_VERSION = 'D1-2026.12';
const POLICY_VERSION = 'SIM-MOD-1.0';
const SURE_PROFIT = /(pasti (naik|untung|cuan)|dijamin (untung|naik|cuan)|tanpa risiko)/i;
const TEXT_FIELDS = ['title', 'body', 'thesis', 'evidenceText', 'riskStatement', 'investmentHorizon'];
const DAY_MS = 24 * 60 * 60 * 1000;
const REVISION_FACTOR = 1000;

export const MODERATION_REASON_MAX_BYTES = 400;
/** The bytes of a 1x1 PNG: the CLEAN attachment of the fixtures. */
const PNG_BYTES = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (char) => char.charCodeAt(0));
export const FIXTURE_PNG = PNG_BYTES;

const directory = { nowMs: () => Date.parse(MOCK_NOW), userOf: () => null };
/** The handler gives the clock of the mock and the way to find a person of the sign-in mock (a staff member is not a customer). */
export function setModerationDirectory({ nowMs, userOf }) {
  directory.nowMs = nowMs;
  directory.userOf = userOf;
}
const toIso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const nowIso = () => toIso(directory.nowMs());

let flags = [];
let actions = [];
let events = []; // restriction events: GRANT and REVOKE, append only
let attachments = new Map(); // postRevisionId -> [{ attachmentId, fileId, type, status, sizeBytes }]
let seededReports = [];
let nextId = { flag: 1, action: 1, event: 1 };
let fault = null;
let committedWrites = 0;

const error = (status, code, message, details = []) => ({ error: { status, code, message, details } });
export const asResponse = ({ error: { status, code, message, details } }) => errorResponse({ status, code, message, details });

// ---------------------------------------------------------------- tests

/** One of 'lost' | 'error500' | 'garbage' | 'slow' | null: the answer of the NEXT committed write is lost, fails or is unreadable. Tests only. */
export const setStaffModerationFaultForTests = (kind) => {
  fault = kind;
};
export function takeStaffModerationFault() {
  const taken = fault;
  fault = null;
  return taken;
}
/** How many moderation writes were COMMITTED since the last reset (a write whose answer was lost counts). Tests only. */
export const staffModerationWritesForTests = () => committedWrites;
export const moderationEventsForTests = () => ({ flags: structuredClone(flags), actions: structuredClone(actions), events: structuredClone(events) });

// ---------------------------------------------------------------- the revisions of the community

const revisionIdOf = (postId, revisionNo) => postId * REVISION_FACTOR + revisionNo;
const decodeRevisionId = (id) => (Number.isSafeInteger(id) && id > REVISION_FACTOR ? { postId: Math.floor(id / REVISION_FACTOR), revisionNo: id % REVISION_FACTOR } : null);

function authorOf(post) {
  const profile = communityForModeration().profileOfUser(post.authorUserId);
  return profile ? { userId: post.authorUserId, username: directory.userOf(post.authorUserId)?.username ?? profile.handle, handle: profile.handle, displayName: profile.displayName } : null;
}
const placeholder = (post) => ({ revisionNo: null, createdAt: post.publishedAt ?? post.updatedAt, content: { ...structuredClone(post.content), body: 'Versi sebelumnya (isi lama tidak tersimpan di data contoh).' } });

/** @returns {{ post: object, revisionNo: number, postRevisionId: number, content: object, createdAt: string, author: object } | null} */
function locate(postRevisionId) {
  const decoded = decodeRevisionId(postRevisionId);
  if (!decoded) return null;
  const { posts, pastRevisions } = communityForModeration();
  const post = posts.find((item) => item.postId === decoded.postId);
  const author = post ? authorOf(post) : null;
  if (!post || !author || decoded.revisionNo < 1 || decoded.revisionNo > post.revisionNo) return null;
  const past = decoded.revisionNo === post.revisionNo ? null : ((pastRevisions.get(post.postId) ?? []).find((item) => item.revisionNo === decoded.revisionNo) ?? { ...placeholder(post) });
  return {
    post,
    revisionNo: decoded.revisionNo,
    postRevisionId,
    content: structuredClone(past ? past.content : post.content),
    createdAt: past ? past.createdAt : (post.updatedAt ?? post.publishedAt),
    author,
  };
}

const allRevisions = () => {
  const { posts } = communityForModeration();
  return posts.flatMap((post) => Array.from({ length: post.revisionNo }, (_, index) => locate(revisionIdOf(post.postId, index + 1)))).filter(Boolean);
};

// ---------------------------------------------------------------- reports

/** Every report, the customers' and the made-up ones, as one list of the live objects. */
function reportList() {
  const { reports, reportMeta } = communityForModeration();
  const customers = [...reports.values()].map((report) => ({ source: report, ...report, reporterUserId: reportMeta.get(report.reportId)?.reporterUserId ?? 0, detail: reportMeta.get(report.reportId)?.detail ?? null }));
  return [...customers, ...seededReports.map((report) => ({ source: report, ...report }))];
}
const reportsOf = (revision) => reportList().filter((report) => report.postId === revision.post.postId && report.revisionNo === revision.revisionNo);
const isOpen = (report) => report.status === 'OPEN' || report.status === 'REVIEWING';
export const usernameOf = (userId) => directory.userOf(userId)?.username ?? communityForModeration().profileOfUser(userId)?.handle ?? `pengguna_${userId}`;

// ---------------------------------------------------------------- flags and the system hold

function evidenceOf(content) {
  for (const field of TEXT_FIELDS) {
    const hit = SURE_PROFIT.exec(content[field] ?? '');
    if (hit) return { field, phrase: hit[1].toLowerCase() };
  }
  return { field: 'body', phrase: 'pasti untung' };
}

/** A post the community held by its own screening has its automated flag and its SYSTEM decision, made when this is first needed (the community mock has no table for them). */
function ensureSystemHolds() {
  const { posts } = communityForModeration();
  for (const post of posts) {
    if (post.status !== 'HELD_FOR_REVIEW' || post.moderation?.decidedBy !== 'SYSTEM') continue;
    const revision = locate(revisionIdOf(post.postId, post.revisionNo));
    if (!revision || actions.some((action) => action.postRevisionId === revision.postRevisionId && action.actorType === 'SYSTEM')) continue;
    const detectedAt = post.updatedAt ?? MOCK_NOW;
    const flag = { flagId: nextId.flag++, postRevisionId: revision.postRevisionId, detectorCode: 'SIM-GUARANTEE', detectorVersion: DETECTOR_VERSION, reasonCode: 'GUARANTEED_PROFIT', score: 0.95, evidence: evidenceOf(revision.content), detectedAt };
    flags.push(flag);
    actions.push({ actionId: nextId.action++, postRevisionId: revision.postRevisionId, reportId: null, moderatorUserId: null, action: 'HIDE', reason: 'Held for review by automated screening (GUARANTEED_PROFIT).', actorType: 'SYSTEM', policyVersion: POLICY_VERSION, flagId: flag.flagId, createdAt: detectedAt });
  }
}

// ---------------------------------------------------------------- restrictions

const GRANTABLE = ['POSTING', 'COMMENTING'];

function restrictionView(userEvents, now) {
  const revokes = new Map(userEvents.filter((event) => event.action === 'REVOKE').map((event) => [event.revokesEventId, event]));
  return userEvents
    .filter((event) => event.action === 'GRANT')
    .map((event) => {
      const revoke = revokes.get(event.eventId) ?? null;
      const active = Date.parse(event.startsAt) <= now && (event.endsAt === null || Date.parse(event.endsAt) > now) && !(revoke && Date.parse(revoke.startsAt) <= now);
      return { restrictionId: event.eventId, scope: event.scope, startsAt: event.startsAt, endsAt: event.endsAt, reason: event.reason, decidedBy: event.actorType, sourceActionId: event.sourceActionId, active, revokedAt: revoke?.startsAt ?? null, revokeReason: revoke?.reason ?? null };
    });
}
const eventsOf = (userId) => events.filter((event) => event.userId === userId);

/** @returns {{ userId: number, username: string } | null} null when nobody has this id; `customer` tells whether restrictions apply */
function personOf(userId) {
  const known = directory.userOf(userId);
  if (known) return { userId, username: known.username, customer: known.role === 'CUSTOMER' };
  const profile = communityForModeration().profileOfUser(userId);
  return profile ? { userId, username: profile.handle, customer: true } : null;
}

function writeGuard(userId, kind) {
  const blocking = kind === 'REPLY' ? ['COMMENTING', 'ACCOUNT_ACCESS'] : ['POSTING', 'ACCOUNT_ACCESS'];
  const active = restrictionView(eventsOf(userId), directory.nowMs()).filter((restriction) => restriction.active && blocking.includes(restriction.scope));
  if (active.length === 0) return null;
  const until = active.some((restriction) => restriction.endsAt === null) ? null : active.map((restriction) => restriction.endsAt).sort().at(-1);
  return errorResponse({ status: 403, code: 'COMMUNITY_RESTRICTED', message: kind === 'REPLY' ? 'You cannot reply right now because of a moderation decision.' : 'You cannot post right now because of a moderation decision.', details: { scope: active[0].scope, until } });
}
setCommunityWriteGuard(writeGuard);

function addGrant({ userId, staffUserId = null, scope, durationDays, reason, sourceActionId = null, startsAt = nowIso(), endsAt }) {
  const finish = endsAt !== undefined ? endsAt : durationDays ? toIso(Date.parse(startsAt) + durationDays * DAY_MS) : null;
  const event = { eventId: nextId.event++, userId, actorUserId: staffUserId, actorType: 'HUMAN', action: 'GRANT', scope, startsAt, endsAt: finish, reason, sourceActionId, revokesEventId: null };
  events.push(event);
  return event;
}

// ---------------------------------------------------------------- fixtures

function seedFixtures() {
  flags = [];
  actions = [];
  events = [];
  attachments = new Map();
  seededReports = [];
  nextId = { flag: 1, action: 1, event: 1 };
  fault = null;
  committedWrites = 0;
  const { posts, pastRevisions } = communityForModeration();
  const base = { parentPostId: null, isMine: false, edited: true, textFormat: 'PLAIN', topics: [], symbols: [], attachments: [], researchLinks: [], replyCount: 0, reactions: { LIKE: 0, USEFUL: 0 }, myReaction: null, sponsorship: { sponsored: false, sponsorName: null } };
  const text = (body) => ({ title: null, body, thesis: null, riskStatement: null, evidenceText: null, investmentHorizon: null, conflictDisclosure: 'Tidak ada.' });
  // 212: held by the screening, edited once (revision 1 is the one a moderator may not publish); 213: removed already
  posts.push(
    { ...base, postId: 212, status: 'HELD_FOR_REVIEW', authorUserId: 102, author: { handle: 'arif_s', displayName: 'Arif S.', badge: 'NONE' }, revisionNo: 2, publishedAt: null, updatedAt: '2026-12-11T03:00:00Z', content: text('Saham DEMO-C pasti untung minggu ini. Jangan lewatkan.'), moderation: { action: 'HIDE', reason: 'Held automatically: GUARANTEED_PROFIT', decidedBy: 'SYSTEM', revisionNo: 2, decidedAt: '2026-12-11T03:00:00Z' } },
    { ...base, postId: 213, status: 'REMOVED', authorUserId: 101, author: { handle: 'nadia_p', displayName: 'Nadia P.', badge: 'NONE' }, revisionNo: 1, edited: false, publishedAt: '2026-12-02T03:00:00Z', updatedAt: '2026-12-02T03:00:00Z', content: text('Contoh tulisan yang sudah dihapus moderator.'), moderation: { action: 'REMOVE', reason: 'Melanggar aturan komunitas.', decidedBy: 'HUMAN', revisionNo: 1, decidedAt: '2026-12-03T03:00:00Z' } },
  );
  pastRevisions.set(212, [{ revisionNo: 1, createdAt: '2026-12-11T02:00:00Z', content: text('Saham DEMO-C menarik untuk dipelajari minggu ini.'), sponsorship: { sponsored: false, sponsorName: null }, hidden: false }]);
  // reports: 202 (published) has two open reports; revision 1 of 203 (edited since) has one; the removed post 213 has a closed one
  seededReports = [
    { reportId: 9001, postId: 202, revisionNo: 1, reporterUserId: 811, reasonCode: 'SPAM', detail: 'Isinya iklan.', status: 'OPEN', createdAt: '2026-12-10T01:00:00Z' },
    { reportId: 9002, postId: 202, revisionNo: 1, reporterUserId: 812, reasonCode: 'MISLEADING', detail: null, status: 'OPEN', createdAt: '2026-12-10T02:00:00Z' },
    { reportId: 9003, postId: 203, revisionNo: 1, reporterUserId: 811, reasonCode: 'OTHER', detail: 'Versi lama menyebut nomor rekening.', status: 'OPEN', createdAt: '2026-12-09T01:00:00Z' },
    { reportId: 9004, postId: 213, revisionNo: 1, reporterUserId: 812, reasonCode: 'ABUSE', detail: null, status: 'RESOLVED', createdAt: '2026-12-02T08:00:00Z' },
  ];
  // the removed post has its decision; an active, a revoked and an ended restriction
  actions.push({ actionId: nextId.action++, postRevisionId: revisionIdOf(213, 1), reportId: 9004, moderatorUserId: 901, action: 'REMOVE', reason: 'Melanggar aturan komunitas.', actorType: 'HUMAN', policyVersion: null, flagId: null, createdAt: '2026-12-03T03:00:00Z' });
  const active = addGrant({ userId: 102, staffUserId: 901, scope: 'POSTING', durationDays: null, reason: 'Klaim keuntungan pasti berulang.', startsAt: '2026-12-01T03:00:00Z' });
  const revoked = addGrant({ userId: 102, staffUserId: 901, scope: 'COMMENTING', durationDays: null, reason: 'Balasan kasar berulang.', startsAt: '2026-11-20T03:00:00Z' });
  events.push({ eventId: nextId.event++, userId: 102, actorUserId: 901, actorType: 'HUMAN', action: 'REVOKE', scope: 'COMMENTING', startsAt: '2026-11-25T03:00:00Z', endsAt: null, reason: 'Sudah meminta maaf, dicabut.', sourceActionId: null, revokesEventId: revoked.eventId });
  addGrant({ userId: 101, staffUserId: 901, scope: 'POSTING', durationDays: 3, reason: 'Pembatasan singkat yang sudah berakhir.', startsAt: '2026-11-01T03:00:00Z' });
  void active;
  // the attachments of revision 1 of post 212: one CLEAN image, one still waiting for its scan, one that could not be scanned
  attachments.set(revisionIdOf(212, 1), [
    { attachmentId: 5001, fileId: 7001, type: 'image/png', status: 'CLEAN', sizeBytes: PNG_BYTES.length },
    { attachmentId: 5002, fileId: 7002, type: 'application/pdf', status: 'PENDING', sizeBytes: 2048 },
    { attachmentId: 5003, fileId: null, type: 'image/jpeg', status: 'BLOCKED', sizeBytes: null },
  ]);
}
onCommunityReset(seedFixtures);
seedFixtures();

// ---------------------------------------------------------------- reads

/** GET /staff/moderation/queue: held posts first, then the longest waiting. */
export function queuePage({ page, pageSize }) {
  ensureSystemHolds();
  const items = allRevisions()
    .map((revision) => {
      const open = reportsOf(revision).filter(isOpen);
      const held = revision.post.status === 'HELD_FOR_REVIEW' && revision.revisionNo === revision.post.revisionNo;
      if (open.length === 0 && !held) return null;
      const own = flags.filter((flag) => flag.postRevisionId === revision.postRevisionId).sort((a, b) => b.score - a.score);
      const firstReportAt = open.map((report) => report.createdAt).sort()[0] ?? null;
      return {
        sort: [held ? 0 : 1, firstReportAt ?? revision.createdAt, revision.postRevisionId],
        item: {
          postRevisionId: revision.postRevisionId,
          postId: revision.post.postId,
          parentPostId: revision.post.parentPostId,
          revisionNo: revision.revisionNo,
          isCurrentRevision: revision.revisionNo === revision.post.revisionNo,
          postStatus: revision.post.status,
          authorHandle: revision.author.handle,
          openReports: open.length,
          reportReasons: [...new Set(open.map((report) => report.reasonCode))].sort(),
          flags: own.map((flag) => ({ reasonCode: flag.reasonCode, detectorCode: flag.detectorCode })),
          waitingSince: firstReportAt ?? revision.createdAt,
        },
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.sort[0] - b.sort[0] || (a.sort[1] < b.sort[1] ? -1 : a.sort[1] > b.sort[1] ? 1 : 0) || a.sort[2] - b.sort[2])
    .map(({ item }) => item);
  const start = (page - 1) * pageSize;
  return { data: items.slice(start, start + pageSize), page, pageSize, total: items.length };
}

/** GET /staff/moderation/revisions/{id}: null when there is no such revision. */
export function revisionView(postRevisionId) {
  ensureSystemHolds();
  const revision = locate(postRevisionId);
  if (!revision) return null;
  const { post, author } = revision;
  const userEvents = eventsOf(author.userId);
  return {
    postRevisionId,
    postId: post.postId,
    revisionNo: revision.revisionNo,
    isCurrentRevision: revision.revisionNo === post.revisionNo,
    post: { postId: post.postId, status: post.status, currentRevisionNo: post.revisionNo, parentPostId: post.parentPostId },
    author: { ...author, username: maskUsername(author.username) },
    textFormat: 'PLAIN',
    content: { ...revision.content, sponsored: false, sponsorName: null }, // the backend adds these two to the text fields; the schema of PostContent does not list them
    revisions: Array.from({ length: post.revisionNo }, (_, index) => ({ postRevisionId: revisionIdOf(post.postId, index + 1), revisionNo: index + 1, createdAt: locate(revisionIdOf(post.postId, index + 1)).createdAt })),
    reports: reportsOf(revision).sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.reportId - b.reportId)).map((report) => ({ reportId: report.reportId, reporter: { userId: report.reporterUserId, username: maskUsername(usernameOf(report.reporterUserId)) }, reasonCode: report.reasonCode, detail: report.detail, status: report.status, createdAt: report.createdAt })),
    flags: flags.filter((flag) => flag.postRevisionId === postRevisionId).map(({ postRevisionId: omitted, ...flag }) => structuredClone(flag)), // eslint-disable-line no-unused-vars
    actions: actions.filter((action) => action.postRevisionId === postRevisionId).map((action) => ({ actionId: action.actionId, action: action.action, reason: action.reason, actorType: action.actorType, policyVersion: action.policyVersion, reportId: action.reportId, flagId: action.flagId, moderatorUsername: action.moderatorUserId === null ? null : usernameOf(action.moderatorUserId), createdAt: action.createdAt })),
    authorRestrictions: restrictionView(userEvents, directory.nowMs()),
    attachments: (attachments.get(postRevisionId) ?? []).map((attachment) => ({ ...attachment, url: `/api/v1/staff/moderation/revisions/${postRevisionId}/attachments/${attachment.attachmentId}` })),
    researchLinks: [],
  };
}

/** GET /staff/moderation/revisions/{id}/attachments/{attachmentId}: { file } or { error } */
export function attachmentFile(postRevisionId, attachmentId) {
  const found = locate(postRevisionId) && (attachments.get(postRevisionId) ?? []).find((attachment) => attachment.attachmentId === attachmentId);
  if (!found || found.fileId === null) return error(404, 'ATTACHMENT_NOT_FOUND', 'Attachment not found.');
  if (found.status !== 'CLEAN') return error(409, 'FILE_NOT_AVAILABLE', 'This file is not available.');
  return { file: { type: found.type, bytes: PNG_BYTES } };
}

/** GET /staff/moderation/users/{id}/restrictions: the answer, or { error } */
export function restrictionsOf(userId) {
  const person = personOf(userId);
  if (!person) return error(404, 'USER_NOT_FOUND', 'User not found.');
  const data = restrictionView(eventsOf(userId), directory.nowMs());
  return { userId, username: maskUsername(person.username), activeScopes: [...new Set(data.filter((restriction) => restriction.active).map((restriction) => restriction.scope))], data };
}

// ---------------------------------------------------------------- the author's notification

const MODERATION_TEXT = {
  RESTORED: (what) => ({ title: `${what} Anda tampil kembali`, body: `Moderator meninjau ${what.toLowerCase()} Anda dan menampilkannya.` }),
  HIDDEN: (what) => ({ title: `${what} Anda disembunyikan`, body: `Moderator menyembunyikan ${what.toLowerCase()} Anda. Buka aplikasi untuk melihat alasannya.` }),
  REMOVED: (what) => ({ title: `${what} Anda dihapus`, body: `Moderator menghapus ${what.toLowerCase()} Anda. Buka aplikasi untuk melihat alasannya.` }),
  WARNED: (what) => ({ title: 'Peringatan dari moderator', body: `Moderator memberi peringatan tentang ${what.toLowerCase()} Anda. Buka aplikasi untuk melihat alasannya.` }),
  RESTRICTED: () => ({ title: 'Akses komunitas Anda dibatasi', body: 'Moderator membatasi akses Anda. Buka aplikasi untuk detailnya.' }),
};
/** The notification the author gets, never the moderator's reason; null when the decision changes nothing the author must know. @returns {{ title: string, body: string, deepLink: string } | null} */
function authorNotice(post, outcome) {
  if (!outcome) return null;
  return { ...MODERATION_TEXT[outcome](post.parentPostId === null ? 'Postingan' : 'Balasan'), deepLink: `/posts/${post.postId}` };
}

// ---------------------------------------------------------------- writes

function planDecision({ action, postStatus, isCurrentRevision }) {
  if (postStatus === 'REMOVED') return { problem: 'POST_REMOVED' };
  switch (action) {
    case 'KEEP': {
      const restore = postStatus === 'HELD_FOR_REVIEW' || postStatus === 'HIDDEN';
      if (restore && !isCurrentRevision) return { problem: 'REVISION_NOT_CURRENT' };
      return { newStatus: restore ? 'PUBLISHED' : null, reportStatus: 'DISMISSED', outcome: restore ? 'RESTORED' : null };
    }
    case 'HIDE':
      return { newStatus: postStatus === 'HIDDEN' ? null : 'HIDDEN', reportStatus: 'RESOLVED', outcome: 'HIDDEN' };
    case 'REMOVE':
      return { newStatus: 'REMOVED', reportStatus: 'RESOLVED', outcome: 'REMOVED' };
    case 'WARN':
      return { newStatus: null, reportStatus: 'RESOLVED', outcome: 'WARNED' };
    default:
      return { newStatus: null, reportStatus: 'RESOLVED', outcome: 'RESTRICTED' };
  }
}

/**
 * POST /staff/moderation/revisions/{id}/actions. @returns {{ error: object } | { result: object, notice: object | null, authorUserId: number }}
 */
export function decide({ staffUserId, postRevisionId, action, reason, reportId = null, restriction = null }) {
  ensureSystemHolds();
  const revision = locate(postRevisionId);
  if (!revision) return error(404, 'REVISION_NOT_FOUND', 'Revision not found.');
  const { post } = revision;
  const isCurrentRevision = revision.revisionNo === post.revisionNo;
  const plan = planDecision({ action, postStatus: post.status, isCurrentRevision });
  if (plan.problem === 'POST_REMOVED') return error(409, 'POST_REMOVED', 'This post was removed; it takes no further decisions.');
  if (plan.problem === 'REVISION_NOT_CURRENT') return error(409, 'REVISION_NOT_CURRENT', 'The author edited this post. Review the current revision before publishing it again.', { currentRevisionNo: post.revisionNo });
  if (reportId !== null && !reportsOf(revision).some((report) => report.reportId === reportId)) {
    return error(400, 'REPORT_NOT_ON_REVISION', 'The report must be about this revision.', [{ location: 'body', field: 'reportId', issue: 'NOT_ON_REVISION', message: 'Use a report on this revision.' }]);
  }
  const linked = reportId ?? reportsOf(revision).filter(isOpen).sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.reportId - b.reportId))[0]?.reportId ?? null;
  const createdAt = nowIso();
  const created = { actionId: nextId.action++, postRevisionId, reportId: linked, moderatorUserId: staffUserId, action, reason, actorType: 'HUMAN', policyVersion: null, flagId: null, createdAt };
  actions.push(created);
  if (plan.newStatus) Object.assign(post, { status: plan.newStatus, publishedAt: post.publishedAt ?? MOCK_NOW });
  const wholePost = action === 'HIDE' || action === 'REMOVE';
  const closedReportIds = [];
  for (const report of reportList()) {
    const inScope = wholePost ? report.postId === post.postId : report.postId === post.postId && report.revisionNo === revision.revisionNo;
    if (!inScope || !isOpen(report)) continue;
    report.source.status = plan.reportStatus;
    closedReportIds.push(report.reportId);
  }
  closedReportIds.sort((a, b) => a - b);
  const granted = action === 'RESTRICT' ? addGrant({ userId: revision.author.userId, staffUserId, scope: restriction.scope, durationDays: restriction.durationDays ?? null, reason, sourceActionId: created.actionId }) : null;
  const statusAfter = plan.newStatus ?? post.status;
  post.moderation = { action, reason, decidedBy: 'HUMAN', revisionNo: revision.revisionNo, decidedAt: createdAt };
  committedWrites += 1;
  const view = granted ? restrictionView(eventsOf(revision.author.userId), directory.nowMs()).find((item) => item.restrictionId === granted.eventId) : null;
  return {
    result: { actionId: created.actionId, action, reason, postId: post.postId, postRevisionId, revisionNo: revision.revisionNo, postStatus: statusAfter, reportId: linked, closedReportIds, restriction: view, createdAt },
    notice: authorNotice(post, plan.outcome),
    authorUserId: revision.author.userId,
  };
}

/** POST /staff/moderation/users/{id}/restrictions. @returns {{ error: object } | { result: object }} */
export function grantRestriction({ staffUserId, userId, scope, durationDays = null, reason }) {
  const person = personOf(userId);
  if (!person) return error(404, 'USER_NOT_FOUND', 'User not found.');
  if (!person.customer) return error(409, 'NOT_A_CUSTOMER', 'Community restrictions apply to customers only.');
  if (!GRANTABLE.includes(scope)) return error(400, 'VALIDATION_FAILED', 'The request is not valid.');
  const granted = addGrant({ userId, staffUserId, scope, durationDays, reason });
  committedWrites += 1;
  return { result: restrictionView(eventsOf(userId), directory.nowMs()).find((item) => item.restrictionId === granted.eventId) };
}

/** POST /staff/moderation/restrictions/{id}/revoke. @returns {{ error: object } | { result: object }} */
export function revokeRestriction({ staffUserId, restrictionId, reason }) {
  const target = events.find((event) => event.eventId === restrictionId && event.action === 'GRANT');
  if (!target) return error(404, 'RESTRICTION_NOT_FOUND', 'Restriction not found.');
  const mine = eventsOf(target.userId);
  if (mine.some((event) => event.action === 'REVOKE' && event.revokesEventId === restrictionId)) return error(409, 'ALREADY_REVOKED', 'This restriction was already revoked.');
  const now = directory.nowMs();
  const current = restrictionView(mine, now).find((item) => item.restrictionId === restrictionId);
  if (!current.active) return error(409, 'RESTRICTION_NOT_ACTIVE', 'This restriction has already ended.');
  events.push({ eventId: nextId.event++, userId: target.userId, actorUserId: staffUserId, actorType: 'HUMAN', action: 'REVOKE', scope: target.scope, startsAt: nowIso(), endsAt: null, reason, sourceActionId: null, revokesEventId: restrictionId });
  committedWrites += 1;
  return { result: restrictionView(eventsOf(target.userId), directory.nowMs()).find((item) => item.restrictionId === restrictionId) };
}
