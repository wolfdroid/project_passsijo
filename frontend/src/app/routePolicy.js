import { activeStaffRoleCodes } from '../utils/authContract.js';
import { parseRouteId } from '../utils/identifiers.js';
import { isProfileHandle } from '../utils/profileContract.js';

/**
 * Route policy: where a user may be sent back to after signing in, and who may open which area.
 * Pure functions, no React, no router, no store: the guards (guards.jsx) and the future login page (Batch 8) use them.
 *
 * Browser routes follow FE guide §6. They are browser paths, not API paths.
 */

export const REDIRECT_PARAM = 'next';
export const DEFAULT_REDIRECT = '/app';

/**
 * The ONLY internal paths a redirect may point to ("allowlisted internal route", FE guide §6).
 * `:handle` is a community handle; any other `:name` is a route ID and must be a positive whole number. Public and sign-in pages are not listed (returning
 * to /login after signing in makes no sense), nor is /onboarding (the server decides when it applies).
 */
export const REDIRECT_ALLOWLIST = Object.freeze([
  '/app',
  '/app/market',
  '/app/market/:instrumentId',
  '/app/watchlists',
  '/app/orders',
  '/app/orders/:orderId',
  '/app/portfolio',
  '/app/funding',
  '/app/documents',
  '/app/research',
  '/app/research/:researchId',
  '/app/education',
  '/app/community',
  '/app/community/posts/:postId',
  '/app/community/profiles/:handle',
  '/app/profile',
  '/app/notifications',
  '/app/support',
  '/app/support/:caseId',
  '/app/settings',
  '/app/simulasi-dan-akun-asli',
  '/staff',
  '/staff/moderasi',
  '/staff/dukungan',
  '/staff/riset',
  '/staff/kontrol-simulasi',
  '/staff/status-layanan',
  '/staff/log-audit',
  '/staff/peran-akses',
  '/staff/panduan',
  '/staff/pengaturan',
]);

const ORIGIN = 'http://app.invalid'; // a name that never resolves: only used to parse relative addresses
const MAX_LENGTH = 2000;
/** True for control characters, spaces and backslashes (a browser would ignore or rewrite some of them). */
function hasUnsafeCharacter(text) {
  return [...text].some((character) => {
    const code = character.codePointAt(0);
    return code <= 0x20 || (code >= 0x7f && code <= 0x9f) || character === '\\';
  });
}
const SENSITIVE_PARAM = /token|code|otp|pass|secret|key|auth|session|pin/i;
const SAFE_PARAM_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;

/** Is this text a possible value of the `:name` part? */
const fitsParameter = (part, text) => (part === ':handle' ? isProfileHandle(text) : parseRouteId(text) !== null);

function matchesPattern(pattern, pathname) {
  const wanted = pattern.split('/');
  const actual = pathname.split('/');
  if (wanted.length !== actual.length) return false;
  return wanted.every((part, index) => (part.startsWith(':') ? fitsParameter(part, actual[index]) : part === actual[index]));
}

/** @param {string} pathname normalized path without query */
export function isAllowedPath(pathname) {
  return REDIRECT_ALLOWLIST.some((pattern) => matchesPattern(pattern, pathname));
}

function safeSearch(searchParams) {
  const kept = new URLSearchParams();
  for (const [name, value] of searchParams) {
    if (!SAFE_PARAM_NAME.test(name) || SENSITIVE_PARAM.test(name) || name.toLowerCase() === REDIRECT_PARAM) continue;
    if (value.length > 120 || hasUnsafeCharacter(value)) continue;
    kept.append(name, value);
  }
  const text = kept.toString();
  return text ? `?${text}` : '';
}

/**
 * Turn an untrusted redirect target into a safe internal address, or the fallback.
 * Accepted: a path that starts with a single "/", whose path is in REDIRECT_ALLOWLIST. Its harmless query
 * parameters are kept; sensitive-looking ones, the hash and everything else are dropped.
 * Rejected: external URLs, anything with a protocol ("https:", "javascript:", "data:"), "//host", backslashes,
 * control characters or spaces (a browser would ignore some of them and read "//evil"), encoded slashes, and
 * paths that are not in the allowlist.
 *
 * @param {unknown} raw
 * @param {string} [fallback=DEFAULT_REDIRECT]
 * @returns {string}
 */
export function safeRedirectTarget(raw, fallback = DEFAULT_REDIRECT) {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_LENGTH) return fallback;
  if (hasUnsafeCharacter(raw)) return fallback;
  if (!raw.startsWith('/') || raw.startsWith('//')) return fallback;
  let url;
  try {
    url = new URL(raw, ORIGIN);
  } catch {
    return fallback;
  }
  if (url.origin !== ORIGIN) return fallback;
  if (/%2f|%5c/i.test(url.pathname)) return fallback;
  const pathname = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;
  if (!isAllowedPath(pathname)) return fallback;
  return `${pathname}${safeSearch(url.searchParams)}`;
}

/** The value of `?next=` in a query string, made safe. */
export function readRedirectParam(search, fallback = DEFAULT_REDIRECT) {
  return safeRedirectTarget(new URLSearchParams(search ?? '').get(REDIRECT_PARAM), fallback);
}

/**
 * Where to send an anonymous visitor of a private page: /login, remembering the page only when it is allowlisted.
 * @param {{ pathname: string, search?: string }} location
 */
export function loginPathFor(location) {
  const target = safeRedirectTarget(`${location.pathname}${location.search ?? ''}`, null);
  return target ? `/login?${REDIRECT_PARAM}=${encodeURIComponent(target)}` : '/login';
}

/**
 * Who may open an area (FE guide §9.5). The server still decides; this only shapes the interface.
 *
 * Contract (openapi.yaml, backend identity module):
 * - `user.role` is the app the user signs in to, exactly one of CUSTOMER, STAFF, SYSTEM. There is no user who is both.
 *   CUSTOMER opens the customer area only, STAFF the staff area only, SYSTEM neither.
 * - A staff member needs at least one ACTIVE staff role. `staffRoles` are objects { code, expiresAt }; a role whose
 *   `expiresAt` is now or in the past is not active. Staff roles that are not loaded yet (`null`) grant nothing.
 * - A user whose status is not ACTIVE (SUSPENDED, CLOSED) opens nothing. An unknown status (null) is left to the server.
 * - The e-mail verification step of staff sign-in is not visible in the profile; the server answers 403 MFA_REQUIRED.
 *
 * @param {'customer' | 'staff'} area
 * @param {{ role?: string, status?: string | null, staffRoles?: Array<{ code: string, expiresAt: string | null }> | null } | null | undefined} user
 * @param {string[]} [requiredStaffRoles] staff pages: at least one of these ACTIVE role codes is needed (none: any active role)
 * @param {number} [now] milliseconds (replace in tests)
 */
export function canAccess(area, user, requiredStaffRoles = [], now = Date.now()) {
  if (!user || typeof user !== 'object') return false;
  if (user.status !== null && user.status !== undefined && user.status !== 'ACTIVE') return false;
  if (area === 'customer') return user.role === 'CUSTOMER';
  if (area === 'staff') {
    if (user.role !== 'STAFF') return false;
    const active = activeStaffRoleCodes(user, now);
    if (active.length === 0) return false;
    return requiredStaffRoles.length === 0 || requiredStaffRoles.some((code) => active.includes(code));
  }
  return false;
}

/** True once the staff roles of the profile are known (they come with GET /me, not with the sign-in answer). */
export const staffRolesLoaded = (user) => Array.isArray(user?.staffRoles);

/**
 * Where a user who already has a session goes from a sign-in page (/login, /verify-device): the allowlisted `?next=` when it
 * belongs to the user's own area, else that area's home. `null` when the user has no area (SYSTEM, suspended, staff without an
 * active role): such a user is never redirected, so there is no loop.
 * @param {{ role?: string, status?: string | null, staffRoles?: Array<{ code: string, expiresAt: string | null }> | null } | null | undefined} user
 * @param {string} [search] the query string of the sign-in page
 * @param {number} [now] milliseconds (replace in tests)
 * @returns {string | null}
 */
export function signedInDestination(user, search, now = Date.now()) {
  let prefix;
  if (canAccess('customer', user, [], now)) prefix = '/app';
  else if (canAccess('staff', user, [], now)) prefix = '/staff';
  else return null;
  const next = readRedirectParam(search, prefix);
  const ownArea = next === prefix || next.startsWith(`${prefix}/`) || next.startsWith(`${prefix}?`);
  return ownArea ? next : prefix;
}

/** The code screen's address, keeping a valid `?next=` of the sign-in page so the redirect after the code can use it. */
export function verifyDevicePathFor(search) {
  const next = readRedirectParam(search, null);
  return next ? `/verify-device?${REDIRECT_PARAM}=${encodeURIComponent(next)}` : '/verify-device';
}
