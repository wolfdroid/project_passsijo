/**
 * Moderation rules (developer guide 12.1). Pure functions, no database.
 *
 * Automated screening
 *   Every new revision of a post or reply is screened by a few simple phrase detectors. Each hit
 *   becomes an automated flag (evidence only: the detector, its version, the reason, a score and
 *   the PHRASE FROM OUR LIST that matched, never the user's own text). A revision is HELD for a
 *   moderator when one score reaches HOLD_SCORE or two different detectors hit. The hold is a
 *   SYSTEM moderation action under policy MODERATION_POLICY_VERSION.
 *
 * Decisions by a moderator (always about one exact revision)
 *   KEEP      the content may stay. Reports of that revision: DISMISSED. A held or hidden post
 *             becomes PUBLISHED again, so then only the CURRENT revision may be kept (that would
 *             publish the current text, which a moderator cannot approve unseen). Keeping an older
 *             revision of a published post only dismisses that revision's reports; the post and its
 *             current text stay as they are. Without this, old reports could only be closed by
 *             punishing someone (WARN, RESTRICT, HIDE or REMOVE).
 *   HIDE      the post leaves the feed (HIDDEN). Reports: RESOLVED.
 *   REMOVE    the post is removed for good (REMOVED). Reports: RESOLVED.
 *   WARN      the post stays as it is; the author is warned. Reports: RESOLVED.
 *   RESTRICT  the author may not post or reply for a while (a restriction event). Reports: RESOLVED.
 *   A REMOVED post takes no further decisions (appeals come with a later slice).
 *
 * Restrictions
 *   A GRANT is active from starts_at until ends_at (none = until revoked), unless a REVOKE for it
 *   has started. This is worked out at the moment of the action, from the events themselves, so an
 *   expired restriction never needs a cleanup job to stop.
 */

export const MODERATION_POLICY_VERSION = 'SIM-MOD-1.0';
export const DETECTOR_VERSION = 'D1-2026.12';
export const HOLD_SCORE = 0.9;

export const REPORT_REASONS = Object.freeze(['MISLEADING', 'SPAM', 'GUARANTEED_PROFIT', 'MANIPULATION', 'SUSPECTED_INSIDER_INFORMATION', 'ABUSE', 'IMPERSONATION', 'OTHER']);
export const MODERATION_ACTIONS = Object.freeze(['KEEP', 'HIDE', 'REMOVE', 'WARN', 'RESTRICT']);
/** Scopes staff may grant in this slice. ACCOUNT_ACCESS (signing in) is not enforced yet, so it is not offered. */
export const GRANTABLE_SCOPES = Object.freeze(['POSTING', 'COMMENTING']);
export const MAX_RESTRICTION_DAYS = 365;

const DETECTORS = [
  {
    code: 'SIM-GUARANTEE',
    reasonCode: 'GUARANTEED_PROFIT',
    score: 0.95,
    phrases: ['pasti naik', 'pasti untung', 'pasti cuan', 'dijamin untung', 'dijamin naik', 'dijamin cuan', 'untung pasti', 'profit pasti',
      'tanpa risiko', 'bebas risiko', '100 untung', 'guaranteed profit', 'guaranteed return', 'risk free', 'cannot lose'],
  },
  {
    code: 'SIM-VIP-GROUP',
    reasonCode: 'MANIPULATION',
    score: 0.75,
    phrases: ['grup vip', 'group vip', 'vip group', 'gabung grup', 'join grup', 'ayo serbu', 'serbu bareng', 'goreng saham', 'saham gorengan', 'kita goreng', 'pump'],
  },
  {
    code: 'SIM-INSIDER',
    reasonCode: 'SUSPECTED_INSIDER_INFORMATION',
    score: 0.8,
    phrases: ['info orang dalam', 'orang dalam', 'bocoran', 'insider', 'inside information', 'sebelum diumumkan', 'belum diumumkan'],
  },
];

// Links to chat groups and link shorteners: a common way to pull readers into "VIP" groups.
const CONTACT_LINK = { code: 'SIM-CONTACT-LINK', reasonCode: 'SPAM', score: 0.7, pattern: /\b(wa\.me|t\.me|chat\.whatsapp\.com|bit\.ly|s\.id|tinyurl\.com)\//i };

/** Lower case, no accents, only letters and digits separated by single spaces, padded with spaces. */
function normalizeForMatching(text) {
  const words = text
    .normalize('NFKD')
    .replace(/\p{Cf}/gu, '') // invisible format characters: soft hyphen, zero-width (non-)joiner, word joiner
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  return ` ${words} `;
}

/**
 * Screens the text fields of one revision.
 * @param {Record<string, string|null|undefined>} fields for example { title, body, thesis }
 * @returns {{ detectorCode: string, reasonCode: string, score: number, evidence: object }[]} at most one hit per detector
 */
export function screenText(fields) {
  const hits = [];
  const entries = Object.entries(fields).filter(([, value]) => typeof value === 'string' && value.length > 0);
  for (const detector of DETECTORS) {
    for (const [field, value] of entries) {
      const text = normalizeForMatching(value);
      const phrase = detector.phrases.find((p) => text.includes(` ${p} `));
      if (phrase) {
        hits.push({ detectorCode: detector.code, reasonCode: detector.reasonCode, score: detector.score, evidence: { field, phrase } });
        break;
      }
    }
  }
  const linkField = entries.find(([, value]) => CONTACT_LINK.pattern.test(value));
  if (linkField) {
    const host = linkField[1].match(CONTACT_LINK.pattern)[1].toLowerCase();
    hits.push({ detectorCode: CONTACT_LINK.code, reasonCode: CONTACT_LINK.reasonCode, score: CONTACT_LINK.score, evidence: { field: linkField[0], linkHost: host } });
  }
  return hits;
}

/** Should these hits hold the revision for a moderator? */
export const shouldHold = (hits) => hits.some((h) => h.score >= HOLD_SCORE) || new Set(hits.map((h) => h.detectorCode)).size >= 2;

/** The hit that explains a hold best (highest score). */
export const strongestHit = (hits) => hits.reduce((best, h) => (best && best.score >= h.score ? best : h), null);

/**
 * The restriction grants active at `now`.
 * @param {{ eventId: number, action: 'GRANT'|'REVOKE', scope: string, startsAt: string, endsAt: string|null, revokesEventId: number|null }[]} events
 * @param {Date} now
 */
export function activeRestrictions(events, now) {
  const revokedAt = new Map(events.filter((e) => e.action === 'REVOKE').map((e) => [e.revokesEventId, new Date(e.startsAt)]));
  return events.filter(
    (e) =>
      e.action === 'GRANT' &&
      new Date(e.startsAt) <= now &&
      (e.endsAt === null || new Date(e.endsAt) > now) &&
      !(revokedAt.has(e.eventId) && revokedAt.get(e.eventId) <= now),
  );
}

/** Which scopes stop an action: a top-level post needs POSTING, a reply needs COMMENTING. ACCOUNT_ACCESS stops both. */
export const blockingScopes = (kind) => (kind === 'REPLY' ? ['COMMENTING', 'ACCOUNT_ACCESS'] : ['POSTING', 'ACCOUNT_ACCESS']);

/**
 * What a moderator's decision does.
 * @param {{ action: string, postStatus: string, isCurrentRevision: boolean }} input
 * @returns {{ problem: string|null, newStatus: string|null, reportStatus: 'RESOLVED'|'DISMISSED', outcome: string|null }}
 *   problem     a reason the decision is refused (POST_REMOVED, REVISION_NOT_CURRENT), else null
 *   newStatus   the post's new status, or null when it does not change
 *   outcome     what the author is told: RESTORED, HIDDEN, REMOVED, WARNED, RESTRICTED, or null (nothing)
 */
export function planDecision({ action, postStatus, isCurrentRevision }) {
  const refuse = (problem) => ({ problem, newStatus: null, reportStatus: 'RESOLVED', outcome: null });
  if (postStatus === 'REMOVED') return refuse('POST_REMOVED');
  switch (action) {
    case 'KEEP': {
      const restore = postStatus === 'HELD_FOR_REVIEW' || postStatus === 'HIDDEN';
      if (restore && !isCurrentRevision) return refuse('REVISION_NOT_CURRENT');
      return { problem: null, newStatus: restore ? 'PUBLISHED' : null, reportStatus: 'DISMISSED', outcome: restore ? 'RESTORED' : null };
    }
    case 'HIDE':
      return { problem: null, newStatus: postStatus === 'HIDDEN' ? null : 'HIDDEN', reportStatus: 'RESOLVED', outcome: 'HIDDEN' };
    case 'REMOVE':
      return { problem: null, newStatus: 'REMOVED', reportStatus: 'RESOLVED', outcome: 'REMOVED' };
    case 'WARN':
      return { problem: null, newStatus: null, reportStatus: 'RESOLVED', outcome: 'WARNED' };
    case 'RESTRICT':
      return { problem: null, newStatus: null, reportStatus: 'RESOLVED', outcome: 'RESTRICTED' };
    default:
      throw new Error(`Unknown moderation action ${action}`);
  }
}
