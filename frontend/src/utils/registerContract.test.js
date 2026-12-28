// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  PASSWORD_MAX_BYTES, byteLength, emailProblem, isRegistrationBody, normalizeRegisteredUser, passwordProblem, registrationProblems, tidyUsername, usernameProblem,
} from './registerContract.js';

const valid = { username: 'budi.sim_01', email: 'budi.sim@example.test', password: 'a-long-synthetic-test-phrase' };
const user = { userId: 9, username: 'budi.sim_01', role: 'CUSTOMER', status: 'ACTIVE', email: 'budi.sim@example.test', emailVerified: false };

describe('username (pattern ^[a-z0-9._]{3,50}$, nothing is changed by the check)', () => {
  it.each(['abc', 'a.b_c', 'budi.sim_01', 'x'.repeat(50), '0.0', '___'])('accepts %s', (name) => expect(usernameProblem(name)).toBeNull());
  it.each(['', 'ab', 'x'.repeat(51), 'Budi', 'budi sim', ' budi', 'budi ', 'budi-sim', 'budi@sim', 'bùdi', '../x'])('refuses %j', (name) => expect(usernameProblem(name)).not.toBeNull());
  it('does not trim or lower-case: an upper-case name stays an error', () => {
    expect(usernameProblem('Budi01')).toBe('pattern');
    expect(usernameProblem(' budi01')).toBe('pattern');
    expect(tidyUsername(' Budi01 ')).toBe('budi01'); // the form does it while typing, as the server would
  });
  it('treats a non-text as missing', () => {
    for (const value of [undefined, null, 12, {}]) expect(usernameProblem(value)).toBe('required');
  });
});

describe('email', () => {
  it.each(['a@b.co', 'nama@contoh.id', 'a.b+c@sub.example.test'])('accepts %s', (mail) => expect(emailProblem(mail)).toBeNull());
  it.each(['a', 'a@b', '@b.co', 'a@.co', 'a b@c.co', ' a@b.co', 'a@b.co ', 'a@@b.co'])('refuses %j', (mail) => expect(emailProblem(mail)).toBe('format'));
  it('refuses an empty and a too long address', () => {
    expect(emailProblem('')).toBe('required');
    expect(emailProblem(`${'a'.repeat(400)}@b.co`)).toBe('tooLong');
  });
});

describe('password (no minimum here: it is the server rule, decision D-02)', () => {
  it('accepts a short password: the server answers TOO_SHORT, not this client', () => {
    expect(passwordProblem('x')).toBeNull();
    expect(passwordProblem('a-long-synthetic-test-phrase')).toBeNull();
  });
  it('refuses an empty one and more than 72 bytes (not characters)', () => {
    expect(passwordProblem('')).toBe('required');
    expect(passwordProblem('a'.repeat(PASSWORD_MAX_BYTES))).toBeNull();
    expect(passwordProblem('a'.repeat(PASSWORD_MAX_BYTES + 1))).toBe('tooLong');
    expect(passwordProblem('é'.repeat(37))).toBe('tooLong'); // 37 characters, 74 bytes
    expect(byteLength('é')).toBe(2);
  });
  it('does not trim: spaces are part of a password', () => {
    expect(passwordProblem('   ')).toBeNull();
  });
});

describe('the whole registration', () => {
  it('has nothing to say about a valid one, and names each field that is wrong', () => {
    expect(registrationProblems(valid)).toEqual({});
    expect(registrationProblems({ username: 'A', email: 'x', password: '' })).toEqual({ username: 'pattern', email: 'format', password: 'required' });
    expect(registrationProblems(null)).toEqual({ username: 'required', email: 'required', password: 'required' });
  });
  it('a body is exactly username, email and password, each valid', () => {
    expect(isRegistrationBody(valid)).toBe(true);
    expect(isRegistrationBody({ ...valid, role: 'STAFF' })).toBe(false);
    expect(isRegistrationBody({ username: valid.username, email: valid.email })).toBe(false);
    expect(isRegistrationBody({ ...valid, username: 'No' })).toBe(false);
    expect(isRegistrationBody([valid])).toBe(false);
    expect(isRegistrationBody(null)).toBe(false);
  });
});

describe('the 201 answer', () => {
  it('is read as a small checked user', () => {
    expect(normalizeRegisteredUser(user, valid)).toEqual({ userId: 9, username: 'budi.sim_01', email: 'budi.sim@example.test', status: 'ACTIVE', emailVerified: false });
  });
  it('compares the address without case (the server lower-cases it)', () => {
    expect(() => normalizeRegisteredUser(user, { ...valid, email: 'Budi.SIM@Example.test' })).not.toThrow();
  });
  it.each([
    ['a STAFF', { ...user, role: 'STAFF' }],
    ['a SYSTEM user', { ...user, role: 'SYSTEM' }],
    ['another username', { ...user, username: 'someone_else' }],
    ['another address', { ...user, email: 'other@example.test' }],
    ['no address', { ...user, email: null }],
    ['no id', { ...user, userId: 0 }],
    ['not an object', 'ok'],
  ])('refuses %s', (_name, data) => expect(() => normalizeRegisteredUser(data, valid)).toThrow(TypeError));
  it('carries no token: whatever else the answer holds is dropped', () => {
    const answer = normalizeRegisteredUser({ ...user, accessToken: 'x', refreshToken: 'y' }, valid);
    expect(Object.keys(answer).sort()).toEqual(['email', 'emailVerified', 'status', 'userId', 'username']);
  });
});
