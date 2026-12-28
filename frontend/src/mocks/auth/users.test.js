import { describe, expect, it } from 'vitest';
import { normalizeProfile, normalizeUser } from '../../utils/authContract.js';
import { user as businessUser } from '../data/index.js';
import { DEVICE_STATUSES } from './constants.js';
import { MOCK_USERS, findMockUserById, findMockUserByUsername, toProfileResponse, toUserResponse } from './users.js';

const byName = (name) => findMockUserByUsername(name);

describe('the mock users', () => {
  it('are exactly the approved eight, with the approved roles', () => {
    expect(MOCK_USERS.map((u) => [u.username, u.role])).toEqual([
      ['raka_demo', 'CUSTOMER'],
      ['pengguna_baru', 'CUSTOMER'],
      ['sinta_ops', 'STAFF'],
      ['staf_kedaluwarsa', 'STAFF'],
      ['perangkat_dihapus', 'CUSTOMER'],
      ['tanpa_email', 'CUSTOMER'],
      ['akun_tersuspensi', 'CUSTOMER'],
      ['sistem_internal', 'SYSTEM'],
    ]);
  });

  it('have unique positive ids and unique names that the contract accepts for a username', () => {
    expect(new Set(MOCK_USERS.map((u) => u.userId)).size).toBe(MOCK_USERS.length);
    expect(new Set(MOCK_USERS.map((u) => u.username)).size).toBe(MOCK_USERS.length);
    for (const u of MOCK_USERS) {
      expect(Number.isSafeInteger(u.userId) && u.userId > 0).toBe(true);
      expect(u.username).toMatch(/^[a-z0-9._]{3,50}$/);
    }
  });

  it('use only the reserved ".test" domain for e-mail (or have none)', () => {
    for (const u of MOCK_USERS) {
      if (u.email !== null) expect(u.email, u.username).toMatch(/@example\.test$/);
    }
  });

  it('hold no credential of any kind', () => {
    for (const u of MOCK_USERS) {
      expect(Object.keys(u).join(' '), u.username).not.toMatch(/password|passwd|secret|token|credential|hash|otp|pin\b/i);
    }
  });

  it('are frozen', () => {
    expect(Object.isFrozen(MOCK_USERS)).toBe(true);
    expect(MOCK_USERS.every((u) => Object.isFrozen(u))).toBe(true);
    expect(() => {
      MOCK_USERS[0].role = 'STAFF';
    }).toThrow(TypeError);
  });

  it('raka_demo is the same person as the business dataset (Batch 5), which is not changed', () => {
    expect(byName('raka_demo')).toMatchObject({ userId: businessUser.userId, username: businessUser.username, email: businessUser.email, role: 'CUSTOMER' });
    expect(Object.isFrozen(businessUser)).toBe(true);
    expect(businessUser).not.toHaveProperty('device');
  });

  it('each user stands for the case it was made for', () => {
    expect(byName('raka_demo')).toMatchObject({ status: 'ACTIVE', device: 'TRUSTED', staffRoles: [] });
    expect(byName('pengguna_baru')).toMatchObject({ status: 'ACTIVE', device: 'NEW', emailVerified: false });
    expect(byName('sinta_ops')).toMatchObject({ role: 'STAFF', staffRoles: [{ code: 'SUPPORT', expiresAt: null }] });
    expect(byName('staf_kedaluwarsa').staffRoles).toEqual([{ code: 'SUPPORT', expiresAt: '2026-11-01T00:00:00Z' }]);
    expect(byName('perangkat_dihapus').device).toBe('REVOKED');
    expect(byName('tanpa_email')).toMatchObject({ email: null, device: 'NEW' });
    expect(byName('akun_tersuspensi').status).toBe('SUSPENDED');
    expect(byName('sistem_internal')).toMatchObject({ role: 'SYSTEM', staffRoles: [] });
  });

  it('every device state is one the mock knows', () => {
    for (const u of MOCK_USERS) expect(DEVICE_STATUSES).toContain(u.device);
  });

  it('only staff carry staff roles, and a role is an object { code, expiresAt } as in the contract', () => {
    for (const u of MOCK_USERS) {
      if (u.role !== 'STAFF') expect(u.staffRoles, u.username).toEqual([]);
      for (const role of u.staffRoles) expect(Object.keys(role).sort()).toEqual(['code', 'expiresAt']);
    }
  });
});

describe('lookups', () => {
  it('find by id', () => {
    expect(findMockUserById(3).username).toBe('sinta_ops');
    expect(findMockUserById(99)).toBeNull();
    expect(findMockUserById('3')).toBeNull();
  });

  it('find by username the way the backend does: trimmed and in lower case', () => {
    expect(findMockUserByUsername('  Raka_Demo ').userId).toBe(1);
    expect(findMockUserByUsername('raka.demo@example.test')).toBeNull(); // an e-mail address is not a username
    expect(findMockUserByUsername('nobody')).toBeNull();
  });

  it.each([[null], [undefined], [5], [{}], [['raka_demo']]])('a username that is not text finds nobody: %j', (name) => {
    expect(findMockUserByUsername(name)).toBeNull();
  });
});

describe('answers in the shape of the contract', () => {
  it('toUserResponse is schema User and passes the Batch 8a normalizer', () => {
    for (const u of MOCK_USERS) {
      const response = toUserResponse(u);
      expect(Object.keys(response).sort()).toEqual(['email', 'emailVerified', 'role', 'status', 'userId', 'username']);
      expect(normalizeUser(response)).toMatchObject({ userId: u.userId, role: u.role });
    }
  });

  it('toProfileResponse is schema Profile and passes the Batch 8a normalizer, staff roles as objects', () => {
    for (const u of MOCK_USERS) {
      const profile = normalizeProfile(toProfileResponse(u));
      expect(profile.staffRoles).toEqual(u.staffRoles);
    }
  });

  it('answers are copies: changing one changes nothing', () => {
    const profile = toProfileResponse(byName('sinta_ops'));
    profile.staffRoles.push({ code: 'ADMIN', expiresAt: null });
    expect(byName('sinta_ops').staffRoles).toHaveLength(1);
  });

  it('a non-staff profile never has staff roles', () => {
    expect(toProfileResponse({ ...byName('raka_demo'), staffRoles: [{ code: 'ADMIN', expiresAt: null }] }).staffRoles).toEqual([]);
  });
});
