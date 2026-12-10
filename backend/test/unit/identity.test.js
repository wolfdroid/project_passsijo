import jwt from 'jsonwebtoken';
import { createPasswordService } from '../../src/modules/identity/passwords.js';
import { createTokenService } from '../../src/modules/identity/tokens.js';
import { readCookie } from '../../src/modules/identity/refreshCookie.js';
import { createFixedClock } from '../../src/shared/clock.js';
import { redact } from '../../src/shared/logger.js';

describe('password service', () => {
  const passwords = createPasswordService({ cost: 4, minLength: 15 });

  test('hashes with bcrypt and verifies', async () => {
    const hash = await passwords.hash('a-long-enough-passphrase');
    expect(hash).toMatch(/^\$2b\$04\$.{53}$/);
    expect(await passwords.verify('a-long-enough-passphrase', hash)).toBe(true);
    expect(await passwords.verify('a-different-passphrase', hash)).toBe(false);
  });

  test('without a stored hash it still runs bcrypt and returns false', async () => {
    expect(await passwords.verify('anything-at-all-here', null)).toBe(false);
  });

  test('policy: minimum length and the 72-byte bcrypt limit', () => {
    expect(() => passwords.checkPolicy('short')).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED' }));
    expect(() => passwords.checkPolicy('é'.repeat(40))).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED' })); // 80 bytes
    expect(() => passwords.checkPolicy('x'.repeat(72))).not.toThrow();
  });
});

describe('token service', () => {
  const secret = Buffer.alloc(32, 7);
  const clock = createFixedClock('2026-12-02T03:00:00.000Z');
  const tokens = createTokenService({ secret, issuer: 'bions-api', audience: 'bions-app', accessTtlSeconds: 900, clock });

  test('signs and verifies an access token', () => {
    const { token, expiresAt } = tokens.signAccessToken({ userId: 42, sessionId: 7, role: 'CUSTOMER' });
    expect(expiresAt.toISOString()).toBe('2026-12-02T03:15:00.000Z');
    expect(tokens.verifyAccessToken(token)).toEqual({ userId: 42, sessionId: 7, role: 'CUSTOMER', tokenId: expect.any(String) });
  });

  test('key change: a token signed with the previous key stays valid while that key is set', () => {
    const oldKey = Buffer.alloc(32, 1);
    const before = createTokenService({ secret: oldKey, issuer: 'bions-api', audience: 'bions-app', accessTtlSeconds: 900, clock });
    const { token } = before.signAccessToken({ userId: 5, sessionId: 9, role: 'STAFF' });
    expect(jwt.decode(token, { complete: true }).header.kid).toBe(before.currentKeyId);

    const during = createTokenService({ secret, previousSecret: oldKey, issuer: 'bions-api', audience: 'bions-app', accessTtlSeconds: 900, clock });
    expect(during.verifyAccessToken(token)).toMatchObject({ userId: 5, sessionId: 9 });
    expect(jwt.decode(during.signAccessToken({ userId: 5, sessionId: 9, role: 'STAFF' }).token, { complete: true }).header.kid).toBe(tokens.currentKeyId);

    // After the change is finished (previous key removed), the old token is refused.
    expect(() => tokens.verifyAccessToken(token)).toThrow(expect.objectContaining({ code: 'TOKEN_INVALID' }));
    // A forged kid gets nowhere either.
    const forged = jwt.sign({ sid: 1, role: 'CUSTOMER' }, Buffer.alloc(32, 9), { algorithm: 'HS256', issuer: 'bions-api', audience: 'bions-app', subject: '1', jwtid: 'x', keyid: tokens.currentKeyId });
    expect(() => tokens.verifyAccessToken(forged)).toThrow(expect.objectContaining({ code: 'TOKEN_INVALID' }));
  });

  test('expired token -> TOKEN_EXPIRED', () => {
    const local = createFixedClock('2026-12-02T03:00:00.000Z');
    const t = createTokenService({ secret, issuer: 'bions-api', audience: 'bions-app', accessTtlSeconds: 900, clock: local });
    const { token } = t.signAccessToken({ userId: 1, sessionId: 1, role: 'CUSTOMER' });
    local.advance(16 * 60 * 1000);
    expect(() => t.verifyAccessToken(token)).toThrow(expect.objectContaining({ code: 'TOKEN_EXPIRED' }));
  });

  test.each([
    ['wrong audience', () => jwt.sign({ sid: 1, role: 'CUSTOMER' }, secret, { algorithm: 'HS256', issuer: 'bions-api', audience: 'other', subject: '1', jwtid: 'x' })],
    ['wrong issuer', () => jwt.sign({ sid: 1, role: 'CUSTOMER' }, secret, { algorithm: 'HS256', issuer: 'evil', audience: 'bions-app', subject: '1', jwtid: 'x' })],
    ['wrong secret', () => jwt.sign({ sid: 1, role: 'CUSTOMER' }, Buffer.alloc(32, 9), { algorithm: 'HS256', issuer: 'bions-api', audience: 'bions-app', subject: '1', jwtid: 'x' })],
    ['other algorithm', () => jwt.sign({ sid: 1, role: 'CUSTOMER' }, secret, { algorithm: 'HS512', issuer: 'bions-api', audience: 'bions-app', subject: '1', jwtid: 'x' })],
    ['unsigned (alg none)', () => `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from('{"sub":"1","sid":1,"role":"CUSTOMER"}').toString('base64url')}.`],
    ['bad claim types', () => jwt.sign({ sid: '1', role: 'ROOT' }, secret, { algorithm: 'HS256', issuer: 'bions-api', audience: 'bions-app', subject: '1', jwtid: 'x', expiresIn: 60 })],
  ])('%s -> TOKEN_INVALID', (_name, makeToken) => {
    expect(() => tokens.verifyAccessToken(makeToken())).toThrow(expect.objectContaining({ code: 'TOKEN_INVALID' }));
  });

  test('refresh tokens are random and stored as SHA-256', () => {
    const a = tokens.newRefreshToken();
    const b = tokens.newRefreshToken();
    expect(a.token).not.toBe(b.token);
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(tokens.hashRefreshToken(a.token)).toBe(a.hash);
  });
});

describe('helpers', () => {
  test('readCookie', () => {
    const req = { headers: { cookie: 'a=1; bions_refresh=abc%2Bdef; b=2' } };
    expect(readCookie(req, 'bions_refresh')).toBe('abc+def');
    expect(readCookie({ headers: {} }, 'bions_refresh')).toBeNull();
  });

  test('logger hides secret fields at any depth', () => {
    expect(redact({ user: 'budi', password: 'x', nested: { refreshToken: 'y', ok: 1 }, list: [{ Authorization: 'z' }] })).toEqual({
      user: 'budi',
      password: '[REDACTED]',
      nested: { refreshToken: '[REDACTED]', ok: 1 },
      list: [{ Authorization: '[REDACTED]' }],
    });
  });
});
