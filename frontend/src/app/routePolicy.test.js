import { describe, expect, it } from 'vitest';
import {
  DEFAULT_REDIRECT,
  REDIRECT_ALLOWLIST,
  canAccess,
  isAllowedPath,
  returnPathOf,
  safeRedirectTarget,
  signedInDestination,
  staffRolesLoaded,
} from './routePolicy.js';

describe('safeRedirectTarget: what is accepted', () => {
  it.each([
    ['/app', '/app'],
    ['/app/', '/app'],
    ['/app/market', '/app/market'],
    ['/app/orders/42', '/app/orders/42'],
    ['/app/community/posts/7', '/app/community/posts/7'],
    ['/app/community/profiles/nadia_p?page=2', '/app/community/profiles/nadia_p?page=2'],
    ['/app/profile', '/app/profile'],
    ['/staff/moderasi', '/staff/moderasi'],
    ['/app/orders?status=WORKING&page=2', '/app/orders?status=WORKING&page=2'],
    ['/app/orders#fragment', '/app/orders'],
  ])('%s -> %s', (raw, expected) => {
    expect(safeRedirectTarget(raw)).toBe(expected);
  });

  it('keeps harmless parameters and drops sensitive-looking ones, odd names and long values', () => {
    expect(safeRedirectTarget('/app/orders?status=WORKING&token=abc&otp=123456&password=x&sessionId=1&code=9&api_key=k')).toBe('/app/orders?status=WORKING');
    expect(safeRedirectTarget('/app/orders?1bad=x&ok=1&has%20space=2')).toBe('/app/orders?ok=1');
    expect(safeRedirectTarget(`/app/orders?q=${'x'.repeat(121)}`)).toBe('/app/orders');
  });
});

describe('safeRedirectTarget: what is refused (the fallback is returned)', () => {
  it.each([
    ['an external URL', 'https://evil.example/app'],
    ['http', 'http://evil.example'],
    ['a protocol-relative address', '//evil.example/app'],
    ['three slashes', '///evil.example'],
    ['javascript:', 'javascript:alert(1)'],
    ['JAVASCRIPT: in capitals', 'JAVASCRIPT:alert(1)'],
    ['data:', 'data:text/html,<script>1</script>'],
    ['a backslash trick', '/\\evil.example'],
    ['a backslash path', '\\\\evil.example'],
    ['a tab (browsers drop it, turning "/\\t/x" into "//x")', '/\t/evil.example'],
    ['a newline', '/app\n/evil'],
    ['a space', '/app /market'],
    ['a carriage return', '/app\r'],
    ['a NUL character', '/app\u0000'],
    ['an encoded slash', '/app%2fmarket'],
    ['an encoded backslash', '/app%5cmarket'],
    ['dot segments out of the allowlist', '/app/../login'],
    ['encoded dot segments', '/app/%2e%2e/login'],
    ['a path outside the allowlist', '/admin'],
    ['the sign-in page itself', '/login'],
    ['the registration page', '/register'],
    ['onboarding', '/onboarding'],
    ['the landing page', '/'],
    ['a private-looking path that does not exist', '/app/secret'],
    ['an invalid ID', '/app/orders/abc'],
    ['a zero ID', '/app/orders/0'],
    ['a negative ID', '/app/orders/-1'],
    ['a fractional ID', '/app/orders/1.5'],
    ['an ID with a leading zero', '/app/orders/007'],
    ['an unsafe (too large) ID', '/app/orders/9007199254740993'],
    ['an extra segment', '/app/orders/1/extra'],
    ['an empty string', ''],
    ['no leading slash', 'app/market'],
    ['a relative path', './app'],
    ['a very long address', `/app/orders?x=${'a'.repeat(3000)}`],
  ])('%s', (_label, raw) => {
    expect(safeRedirectTarget(raw)).toBe(DEFAULT_REDIRECT);
  });

  it.each([[null], [undefined], [42], [{}], [['/app']], [true]])('refuses a non-string: %j', (raw) => {
    expect(safeRedirectTarget(raw)).toBe(DEFAULT_REDIRECT);
  });

  it('uses the fallback that was given (including null)', () => {
    expect(safeRedirectTarget('//evil', '/app/market')).toBe('/app/market');
    expect(safeRedirectTarget('//evil', null)).toBeNull();
  });

  it('the result is always an internal path that starts with exactly one slash', () => {
    const attempts = ['/app/orders?next=https://evil.example', '/app/market?redirect=//evil', '/staff?url=javascript:1'];
    for (const raw of attempts) {
      const result = safeRedirectTarget(raw);
      expect(result).toMatch(/^\/(?!\/)/);
      expect(isAllowedPath(new URL(result, 'http://x.invalid').pathname)).toBe(true);
    }
  });
});

describe('the allowlist', () => {
  it('lists only /app and /staff routes of FE guide §6, never a public or sign-in page', () => {
    for (const pattern of REDIRECT_ALLOWLIST) expect(pattern).toMatch(/^\/(app|staff)(\/|$)/);
    for (const forbidden of ['/', '/login', '/register', '/verify-device', '/onboarding']) expect(REDIRECT_ALLOWLIST).not.toContain(forbidden);
  });

  it('every pattern accepts a valid ID and rejects an invalid one', () => {
    for (const pattern of REDIRECT_ALLOWLIST) {
      expect(isAllowedPath(pattern.replace(/:[A-Za-z]+/g, '1')), pattern).toBe(true);
      if (pattern.includes(':')) expect(isAllowedPath(pattern.replace(/:[A-Za-z]+/g, pattern.includes(':handle') ? 'Bukan-Handle' : 'abc')), pattern).toBe(false);
    }
  });

  it('is frozen', () => {
    expect(Object.isFrozen(REDIRECT_ALLOWLIST)).toBe(true);
  });
});

describe('the page to return to', () => {
  it('is the page itself when it is allowlisted, else nothing', () => {
    expect(returnPathOf({ pathname: '/app/orders/5', search: '?status=WORKING' })).toBe('/app/orders/5?status=WORKING');
    expect(returnPathOf({ pathname: '/staff/riset/12' })).toBe('/staff/riset/12');
    expect(returnPathOf({ pathname: '/app/secret' })).toBeNull();
    expect(returnPathOf({ pathname: '/app/orders/abc' })).toBeNull();
  });

  it('never carries sensitive parameters or an old next parameter along', () => {
    expect(returnPathOf({ pathname: '/app/orders', search: '?token=abc&NEXT=https%3A%2F%2Fevil.example&status=OPEN' })).toBe('/app/orders?status=OPEN');
  });
});

describe('canAccess (contract roles)', () => {
  const NOW = Date.parse('2026-12-14T08:00:00Z');
  const role = (code, expiresAt = null) => ({ code, expiresAt });
  const customer = { role: 'CUSTOMER', status: 'ACTIVE', staffRoles: [] };
  const staff = { role: 'STAFF', status: 'ACTIVE', staffRoles: [role('SUPPORT')] };

  it('customers open the customer area only', () => {
    expect(canAccess('customer', customer, [], NOW)).toBe(true);
    expect(canAccess('staff', customer, [], NOW)).toBe(false);
  });

  it('staff open the staff area only, not the customer area', () => {
    expect(canAccess('staff', staff, [], NOW)).toBe(true);
    expect(canAccess('customer', staff, [], NOW)).toBe(false);
  });

  it('SYSTEM opens neither area', () => {
    const system = { role: 'SYSTEM', status: 'ACTIVE', staffRoles: [] };
    expect(canAccess('customer', system, [], NOW)).toBe(false);
    expect(canAccess('staff', system, [], NOW)).toBe(false);
    expect(canAccess('staff', { ...system, staffRoles: [role('ADMIN')] }, [], NOW)).toBe(false);
  });

  it('a specific page can require specific ACTIVE staff role codes', () => {
    const user = { ...staff, staffRoles: [role('SUPPORT')] };
    expect(canAccess('staff', user, ['SUPPORT', 'ADMIN'], NOW)).toBe(true);
    expect(canAccess('staff', user, ['ADMIN'], NOW)).toBe(false);
  });

  it('a role that has expired is not active: not for the area, not for a specific page', () => {
    const expired = { ...staff, staffRoles: [role('SUPPORT', '2026-12-14T07:59:59Z')] };
    expect(canAccess('staff', expired, [], NOW)).toBe(false);
    expect(canAccess('staff', expired, ['SUPPORT'], NOW)).toBe(false);
  });

  it('a role that ends exactly now is already over; one that ends later is active', () => {
    expect(canAccess('staff', { ...staff, staffRoles: [role('SUPPORT', '2026-12-14T08:00:00Z')] }, [], NOW)).toBe(false);
    expect(canAccess('staff', { ...staff, staffRoles: [role('SUPPORT', '2026-12-14T08:00:01Z')] }, [], NOW)).toBe(true);
  });

  it('with an expired and an active role, only the active one counts', () => {
    const user = { ...staff, staffRoles: [role('SUPPORT', '2020-01-01T00:00:00Z'), role('MODERATOR', '2999-01-01T00:00:00Z')] };
    expect(canAccess('staff', user, ['SUPPORT'], NOW)).toBe(false);
    expect(canAccess('staff', user, ['MODERATOR'], NOW)).toBe(true);
  });

  it('staff roles that are not loaded yet (null) grant nothing', () => {
    expect(canAccess('staff', { ...staff, staffRoles: null }, [], NOW)).toBe(false);
    expect(staffRolesLoaded({ ...staff, staffRoles: null })).toBe(false);
    expect(staffRolesLoaded(staff)).toBe(true);
    expect(staffRolesLoaded(null)).toBe(false);
  });

  it('a user that is not ACTIVE opens nothing; an unknown status is left to the server', () => {
    expect(canAccess('customer', { ...customer, status: 'SUSPENDED' }, [], NOW)).toBe(false);
    expect(canAccess('staff', { ...staff, status: 'CLOSED' }, [], NOW)).toBe(false);
    expect(canAccess('customer', { ...customer, status: null }, [], NOW)).toBe(true);
  });

  it.each([[null], [undefined], [{}], ['CUSTOMER'], [{ role: 'customer' }], [{ role: 'CUSTOMER ' }], [{ role: 'GUEST' }]])('no user or a malformed user opens nothing: %j', (user) => {
    expect(canAccess('customer', user, [], NOW)).toBe(false);
    expect(canAccess('staff', user, [], NOW)).toBe(false);
  });

  it.each([
    [{ role: 'STAFF', staffRoles: 'ADMIN' }],
    [{ role: 'STAFF', staffRoles: ['ADMIN'] }],
    [{ role: 'STAFF', staffRoles: [{ code: 5 }] }],
    [{ role: 'STAFF', staffRoles: [{ code: 'ADMIN', expiresAt: 'tomorrow' }] }],
    [{ role: 'STAFF', staffRoles: [null] }],
  ])('malformed staffRoles grant nothing: %j', (user) => {
    expect(canAccess('staff', user, [], NOW)).toBe(false);
  });

  it('an unknown area opens nothing', () => {
    expect(canAccess('unknown-area', customer, [], NOW)).toBe(false);
  });
});


describe('signedInDestination (Batch 8e-3)', () => {
  const customer = { role: 'CUSTOMER', status: 'ACTIVE', staffRoles: [] };
  const staff = { role: 'STAFF', status: 'ACTIVE', staffRoles: [{ code: 'SUPPORT', expiresAt: null }] };
  it.each([
    [customer, undefined, '/app'],
    [customer, 42, '/app'],
    [customer, '/app/orders', '/app/orders'],
    [customer, '/app/orders?q=1', '/app/orders?q=1'],
    [customer, '/staff', '/app'],
    [customer, '//evil.example', '/app'],
    [customer, 'https://evil.example', '/app'],
    [customer, '/login', '/app'],
    [customer, '/verify-device', '/app'],
    [customer, '/app/orders?token=x', '/app/orders'],
    [staff, null, '/staff'],
    [staff, '/staff/moderasi', '/staff/moderasi'],
    [staff, '/app/orders', '/staff'],
    [staff, '/app', '/staff'],
  ])('%j returning to %j goes to %s', (user, next, expected) => {
    expect(signedInDestination(user, next)).toBe(expected);
  });

  it.each([
    ['SYSTEM', { role: 'SYSTEM', status: 'ACTIVE', staffRoles: [] }],
    ['a suspended customer', { ...customer, status: 'SUSPENDED' }],
    ['staff without roles', { ...staff, staffRoles: [] }],
    ['staff whose roles are not loaded', { ...staff, staffRoles: null }],
    ['staff with an ended role', { ...staff, staffRoles: [{ code: 'SUPPORT', expiresAt: '2020-01-01T00:00:00Z' }] }],
    ['nobody', null],
  ])('%s has no area: null (never a redirect, so no loop)', (_name, user) => {
    expect(signedInDestination(user, '/app')).toBeNull();
  });

  it('uses the clock given (an ended role is not active)', () => {
    const until = { ...staff, staffRoles: [{ code: 'SUPPORT', expiresAt: '2026-12-16T00:00:00Z' }] };
    expect(signedInDestination(until, null, Date.parse('2026-12-15T00:00:00Z'))).toBe('/staff');
    expect(signedInDestination(until, null, Date.parse('2026-12-16T00:00:00Z'))).toBeNull();
  });
});
