import { describe, expect, it } from 'vitest';
import { SHELL_MESSAGES } from '../app/layouts/messages.js';
import { STAFF_NAV_GROUPS } from '../app/navigation.js';
import { translate } from '../i18n/translate.js';
import { canUseStaffPage, describeGrant, readStaffGrants, STAFF_DOMAIN_PAGES, STAFF_GRANTS, STAFF_PAGES, staffDomainPagesFor, visibleStaffNav } from './staffPermissions.js';

/** Batch 21b: the staff permission model. The grants are independent; ADMIN is not a superuser; an unknown code grants nothing; a bad profile grants nothing. */
const NOW = Date.parse('2026-12-13T03:00:00Z');
const staff = (...codes) => ({ role: 'STAFF', status: 'ACTIVE', staffRoles: codes.map((code) => ({ code, expiresAt: null })) });
const PAGES = ['dashboard', 'moderation', 'support', 'research', 'serviceControls', 'serviceStatus', 'auditLog', 'access', 'guide', 'settings'];
const allowed = (user) => PAGES.filter((page) => canUseStaffPage(user, page, NOW));

describe('the grants of a profile', () => {
  it('reads the ACTIVE grants once each, as exact codes, and tells the known from the unknown', () => {
    const grants = readStaffGrants(staff('SUPPORT', 'ADMIN', 'SUPPORT', 'COMPLIANCE'), NOW);
    expect(grants).toEqual({ active: ['SUPPORT', 'ADMIN', 'COMPLIANCE'], known: ['SUPPORT', 'ADMIN'], unknown: ['COMPLIANCE'] });
  });

  it('a grant that ended is not active; one that ends in the future is; null never ends', () => {
    const user = { role: 'STAFF', staffRoles: [{ code: 'SUPPORT', expiresAt: '2026-12-13T02:59:59Z' }, { code: 'MODERATOR', expiresAt: '2026-12-13T03:00:01Z' }, { code: 'ADMIN', expiresAt: null }] };
    expect(readStaffGrants(user, NOW).known).toEqual(['MODERATOR', 'ADMIN']);
  });

  it('a customer, a missing profile and profiles that are not what the contract says have NO grants (never an error, never a grant)', () => {
    for (const user of [null, undefined, 5, 'STAFF', [], { role: 'CUSTOMER', staffRoles: [{ code: 'ADMIN', expiresAt: null }] }, { role: 'SYSTEM', staffRoles: [{ code: 'ADMIN', expiresAt: null }] }, { role: 'STAFF' }, { role: 'STAFF', staffRoles: null }, { role: 'STAFF', staffRoles: 'ADMIN' }, { role: 'STAFF', staffRoles: [null, 5, 'ADMIN', { code: 5 }, { code: '', expiresAt: null }, { code: 'ADMIN', expiresAt: 'not a time' }, { code: 'ADMIN', expiresAt: 12 }] }]) {
      expect(readStaffGrants(user, NOW).active, JSON.stringify(user)).toEqual([]);
    }
  });

  it('codes are exact: a lower-case or padded code is not a grant, and nothing is read as ADMIN', () => {
    expect(readStaffGrants(staff('admin', ' ADMIN', 'Admin', 'SUPER_ADMIN', 'ROOT'), NOW).known).toEqual([]);
  });
});

describe('the pages each grant opens (ADMIN is NOT a superuser)', () => {
  it.each([
    ['SUPPORT', ['dashboard', 'support', 'auditLog', 'access', 'guide', 'settings']],
    ['MODERATOR', ['dashboard', 'moderation', 'auditLog', 'access', 'guide', 'settings']],
    ['RESEARCH_PUBLISHER', ['dashboard', 'research', 'auditLog', 'access', 'guide', 'settings']],
    ['TRADING_OPS', ['dashboard', 'serviceControls', 'serviceStatus', 'auditLog', 'access', 'guide', 'settings']],
    ['AI_OPS', ['dashboard', 'serviceControls', 'auditLog', 'access', 'guide', 'settings']],
    ['SECURITY_OPS', ['dashboard', 'serviceControls', 'serviceStatus', 'auditLog', 'access', 'guide', 'settings']],
    ['ADMIN', ['dashboard', 'support', 'serviceControls', 'serviceStatus', 'auditLog', 'access', 'guide', 'settings']],
  ])('%s', (code, pages) => {
    expect(allowed(staff(code))).toEqual(PAGES.filter((page) => pages.includes(page)));
  });

  it('ADMIN does not reach moderation or research, and holding both of those does not give ADMIN\'s pages', () => {
    expect(canUseStaffPage(staff('ADMIN'), 'moderation', NOW)).toBe(false);
    expect(canUseStaffPage(staff('ADMIN'), 'research', NOW)).toBe(false);
    expect(canUseStaffPage(staff('MODERATOR', 'RESEARCH_PUBLISHER'), 'serviceStatus', NOW)).toBe(false);
    expect(canUseStaffPage(staff('MODERATOR', 'RESEARCH_PUBLISHER'), 'support', NOW)).toBe(false);
  });

  it('several grants open the UNION of their pages', () => {
    expect(allowed(staff('SUPPORT', 'MODERATOR'))).toEqual(['dashboard', 'moderation', 'support', 'auditLog', 'access', 'guide', 'settings']);
    expect(allowed(staff(...STAFF_GRANTS))).toEqual(PAGES);
  });

  it('a grant this app does not know (COMPLIANCE) opens the pages that need no particular grant and nothing operational', () => {
    expect(allowed(staff('COMPLIANCE'))).toEqual(['dashboard', 'auditLog', 'access', 'guide', 'settings']);
  });

  it('no active grant, an expired one, a suspended user, a customer or an unknown page: nothing opens', () => {
    expect(allowed(staff())).toEqual([]);
    expect(allowed({ role: 'STAFF', staffRoles: [{ code: 'ADMIN', expiresAt: '2026-01-01T00:00:00Z' }] })).toEqual([]);
    expect(allowed({ ...staff('ADMIN'), status: 'SUSPENDED' })).toEqual([]);
    expect(allowed({ role: 'CUSTOMER', staffRoles: [] })).toEqual([]);
    for (const page of ['unknown', '', undefined, null, '__proto__', 'constructor', 'toString']) expect(canUseStaffPage(staff(...STAFF_GRANTS), page, NOW)).toBe(false);
  });

  it('the table is closed and frozen, and every needed grant is one the model knows', () => {
    expect(Object.isFrozen(STAFF_PAGES)).toBe(true);
    for (const { grants } of Object.values(STAFF_PAGES)) {
      expect(grants === null || (Object.isFrozen(grants) && grants.every((code) => STAFF_GRANTS.includes(code)))).toBe(true);
    }
  });
});

describe('the menu and the landing cards', () => {
  const labels = (user) => visibleStaffNav(STAFF_NAV_GROUPS, user, NOW).flatMap((group) => group.items.map((item) => translate(SHELL_MESSAGES, 'id', item.labelKey)));

  it('shows each person only what their grants open, and drops a group that is left empty', () => {
    expect(labels(staff('SUPPORT'))).toEqual(['Ringkasan Operasional', 'Dukungan Nasabah', 'Peran dan Akses', 'Log Audit']);
    expect(labels(staff('MODERATOR'))).toEqual(['Ringkasan Operasional', 'Moderasi Komunitas', 'Peran dan Akses', 'Log Audit']);
    expect(labels(staff('ADMIN'))).toEqual(['Ringkasan Operasional', 'Dukungan Nasabah', 'Status Layanan', 'Kontrol Simulasi', 'Peran dan Akses', 'Log Audit']);
    expect(labels(staff(...STAFF_GRANTS))).toEqual(['Ringkasan Operasional', 'Dukungan Nasabah', 'Moderasi Komunitas', 'Penerbitan Riset', 'Status Layanan', 'Kontrol Simulasi', 'Peran dan Akses', 'Log Audit']);
    expect(visibleStaffNav([{ title: 'Kosong', items: [{ label: 'Moderasi', page: 'moderation' }] }], staff('SUPPORT'), NOW)).toEqual([]);
    expect(labels(staff())).toEqual([]);
    expect(labels(null)).toEqual([]);
  });

  it('an item without a known page is hidden (fail closed), and the data it was given is not changed', () => {
    const groups = Object.freeze([Object.freeze({ title: 'X', items: Object.freeze([Object.freeze({ label: 'A' }), Object.freeze({ label: 'B', page: 'nope' })]) })]);
    expect(visibleStaffNav(groups, staff(...STAFF_GRANTS), NOW)).toEqual([]);
  });

  it('every item of the menu names a real page, and its path is the path of that page', () => {
    for (const group of STAFF_NAV_GROUPS) for (const item of group.items) expect(STAFF_PAGES[item.page]?.path, item.label).toBe(item.to);
  });

  it('the landing offers the domain pages of the grants, in the order of the design, never the pages without a grant', () => {
    expect(staffDomainPagesFor(staff('SUPPORT', 'MODERATOR'), NOW)).toEqual(['support', 'moderation']);
    expect(staffDomainPagesFor(staff(...STAFF_GRANTS), NOW)).toEqual([...STAFF_DOMAIN_PAGES]);
    expect(staffDomainPagesFor(staff('COMPLIANCE'), NOW)).toEqual([]);
  });

  it('a grant is described in words; an unknown one is only "Peran lain"', () => {
    expect(describeGrant('MODERATOR')).toBe('Moderator');
    expect(describeGrant('COMPLIANCE')).toBe('Peran lain');
    expect(describeGrant('constructor')).toBe('Peran lain');
  });
});
