import { translate } from '../i18n/translate.js';
import { activeStaffRoleCodes } from './authContract.js';
import { GRANT_MESSAGES } from './staffPermissionsMessages.js';

/**
 * The Staff PERMISSION MODEL (Batch 21b), pure functions, no React, no store, no network.
 *
 * What the backend decides (backend/src/middleware/requireStaffRole.js and the route files, read only): a person who signs in on the STAFF surface (`role: 'STAFF'`, with the e-mailed code) holds ZERO OR MORE independent GRANTS
 * (`staffRoles`: { code, expiresAt }), and every route names the grants it accepts. There is no hierarchy. In particular ADMIN is NOT a superuser: the moderation routes accept only MODERATOR and the research routes only
 * RESEARCH_PUBLISHER, so an ADMIN without those grants gets 403 ROLE_REQUIRED there. The backend reads the grants on every request and stays authoritative: this module only shapes the interface (which menu items to show, which
 * page to open), and a 403 from the server is still handled by every screen.
 *
 * A grant code this module does not know (for example COMPLIANCE, which the guide lists but no route accepts) grants NOTHING here: it is shown as information and never read as ADMIN or as any other grant.
 */

export const STAFF_GRANTS = Object.freeze(['SUPPORT', 'MODERATOR', 'RESEARCH_PUBLISHER', 'TRADING_OPS', 'AI_OPS', 'SECURITY_OPS', 'ADMIN']);

/**
 * The staff pages and the grants each one needs: AT LEAST ONE of `grants` (null: any active grant, for the pages that show no operational data). The lists follow the routes of the backend that the page will read:
 * support (SUPPORT, ADMIN), moderation (MODERATOR), research (RESEARCH_PUBLISHER), ops status (TRADING_OPS, SECURITY_OPS, ADMIN), service controls (TRADING_OPS, AI_OPS, SECURITY_OPS, ADMIN).
 */
export const STAFF_PAGES = Object.freeze({
  dashboard: Object.freeze({ path: '/staff', grants: null }),
  moderation: Object.freeze({ path: '/staff/moderasi', grants: Object.freeze(['MODERATOR']) }),
  support: Object.freeze({ path: '/staff/dukungan', grants: Object.freeze(['SUPPORT', 'ADMIN']) }),
  research: Object.freeze({ path: '/staff/riset', grants: Object.freeze(['RESEARCH_PUBLISHER']) }),
  serviceControls: Object.freeze({ path: '/staff/kontrol-simulasi', grants: Object.freeze(['TRADING_OPS', 'AI_OPS', 'SECURITY_OPS', 'ADMIN']) }),
  serviceStatus: Object.freeze({ path: '/staff/status-layanan', grants: Object.freeze(['TRADING_OPS', 'SECURITY_OPS', 'ADMIN']) }),
  auditLog: Object.freeze({ path: '/staff/log-audit', grants: null }),
  access: Object.freeze({ path: '/staff/peran-akses', grants: null }),
  guide: Object.freeze({ path: '/staff/panduan', grants: null }),
  settings: Object.freeze({ path: '/staff/pengaturan', grants: null }),
});

/** The domain pages that have a card on the landing page, in the order of FigCraft s59. */
export const STAFF_DOMAIN_PAGES = Object.freeze(['support', 'moderation', 'research', 'serviceStatus', 'serviceControls']);

/**
 * The ACTIVE grants of a user (not revoked by the profile, not expired), as exact upper-case codes, each once. Malformed entries are skipped (never read as a grant). `known` are the ones this module understands; `unknown` grant nothing.
 * @param {unknown} user the profile of the session (role and staffRoles of GET /me)
 * @param {number} [now] milliseconds (replace in tests)
 * @returns {{ active: string[], known: string[], unknown: string[] }}
 */
export function readStaffGrants(user, now = Date.now()) {
  if (user === null || typeof user !== 'object' || user.role !== 'STAFF') return { active: [], known: [], unknown: [] };
  const active = [...new Set(activeStaffRoleCodes(user, now).filter((code) => typeof code === 'string' && code.length > 0 && code.length <= 64))];
  return { active, known: STAFF_GRANTS.filter((code) => active.includes(code)), unknown: active.filter((code) => !STAFF_GRANTS.includes(code)) };
}

/** True when this user may open the page (at least one needed grant is ACTIVE). An unknown page, a customer, a user whose grants are not loaded and a staff member with no active grant: false. */
export function canUseStaffPage(user, pageKey, now = Date.now()) {
  if (!Object.hasOwn(STAFF_PAGES, pageKey)) return false;
  if (user?.status !== undefined && user?.status !== null && user.status !== 'ACTIVE') return false;
  const { active, known } = readStaffGrants(user, now);
  if (active.length === 0) return false;
  const { grants } = STAFF_PAGES[pageKey];
  return grants === null || grants.some((code) => known.includes(code));
}

/**
 * The sidebar groups this user may use: items whose `page` the user may open, groups left empty are dropped. An item with no known `page` is hidden (fail closed). Menu filtering is UX, not security.
 * @param {ReadonlyArray<{ title: string, items: ReadonlyArray<{ page: string }> }>} groups
 */
export function visibleStaffNav(groups, user, now = Date.now()) {
  return groups
    .map((group) => ({ ...group, items: group.items.filter((item) => canUseStaffPage(user, item.page, now)) }))
    .filter((group) => group.items.length > 0);
}

/** The domain pages the landing page offers this user (always in the order of STAFF_DOMAIN_PAGES). */
export const staffDomainPagesFor = (user, now = Date.now()) => STAFF_DOMAIN_PAGES.filter((page) => canUseStaffPage(user, page, now));

/** The words of one grant for a person: a known one in words, any other as "peran lain" (its code is shown beside it as plain text). */
export const describeGrant = (code, language = 'id') => translate(GRANT_MESSAGES, language, STAFF_GRANTS.includes(code) ? code : 'other');
