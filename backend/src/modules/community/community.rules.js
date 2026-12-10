/**
 * Community rules (developer guide 12 and 12.1). Pure functions, no database.
 *
 * - Text is PLAIN TEXT. It is cleaned before it is saved (cleanText in shared/text.js) and returned exactly as
 *   saved, with `textFormat: "PLAIN"`. Clients must show it as text, never as HTML.
 * - A public profile shows a handle, a display name, a bio and a badge. It never shows the user
 *   id, accounts, holdings, consents or support cases.
 * - A post or reply is visible to everyone only while it is PUBLISHED. Its author also sees it
 *   while it is held, hidden or removed, so they know what happened to it.
 * - An edit adds a new revision; older revisions are kept (reports point at an exact revision).
 */

/** At most this many posts and replies per profile in one hour (spam brake). */
export const MAX_POSTS_PER_HOUR = 10;
export const MAX_TOPICS_PER_POST = 3;
export const MAX_SYMBOLS_PER_POST = 5;
/** Slice D2: uploaded files and research links per post. */
export const MAX_ATTACHMENTS_PER_POST = 4;
export const MAX_RESEARCH_LINKS_PER_POST = 3;
export const REACTION_TYPES = Object.freeze(['LIKE', 'USEFUL']);

/** Handles: 3-30 characters, lower-case letters, digits and "_". */
export const HANDLE_PATTERN = /^[a-z0-9_]{3,30}$/;

// Names that could make a customer look like BIONS staff or an official account (IMPERSONATION).
const RESERVED_HANDLE_PARTS = ['bions', 'bni', 'admin', 'official', 'resmi', 'moderator', 'support', 'staff', 'system', 'sistem'];

/** Null when the handle may be used, otherwise a short reason code. */
export function handleProblem(handle) {
  if (!HANDLE_PATTERN.test(handle)) return 'HANDLE_FORMAT';
  if (RESERVED_HANDLE_PARTS.some((part) => handle.includes(part))) return 'HANDLE_RESERVED';
  return null;
}

/**
 * Can this viewer see the post? PUBLISHED: everyone. Other states: only the author.
 * @param {{ status: string, authorProfileId: number }} post
 * @param {number|null} viewerProfileId
 */
export const canView = (post, viewerProfileId) => post.status === 'PUBLISHED' || (viewerProfileId !== null && post.authorProfileId === viewerProfileId);

/**
 * May a reader other than the author see this revision in the post's history? Not when the last
 * decision on it (by the screening or by a moderator) was HIDE or REMOVE. Otherwise text the
 * screening held would become public as soon as a later, clean revision is approved, although no
 * moderator ever approved it. A KEEP on that revision makes it readable again. The current
 * revision of a post the reader can see is always shown: the post itself shows it.
 * @param {{ lastDecision: 'KEEP'|'HIDE'|'REMOVE'|null, isCurrent: boolean }} revision
 */
export const revisionIsPublic = ({ lastDecision, isCurrent }) => isCurrent || (lastDecision !== 'HIDE' && lastDecision !== 'REMOVE');

/** The author may edit while the post is PUBLISHED or HELD_FOR_REVIEW (a moderator still decides). */
export const authorCanEdit = (status) => status === 'PUBLISHED' || status === 'HELD_FOR_REVIEW';
