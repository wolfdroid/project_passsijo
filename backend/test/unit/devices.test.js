/**
 * Slice E1 rules without a database: device keys, sign-in codes, the code e-mail, deep links and
 * the "new device" notification text.
 */
import {
  afterWrongCode,
  cleanLabel,
  codeMatches,
  codePurpose,
  hashCode,
  isDeviceKey,
  maskEmail,
  MAX_CODE_ATTEMPTS,
  newChallenge,
  newDeviceKey,
} from '../../src/modules/identity/device.rules.js';
import { renderSignInCodeEmail } from '../../src/modules/identity/signInCode.js';
import { renderNotification } from '../../src/modules/notification/notification.rules.js';
import { DEEP_LINK_ROUTES, deepLink, parseDeepLink } from '../../src/shared/deepLinks.js';

describe('device keys', () => {
  test('a new key is 43 base64url characters and passes the check', () => {
    const key = newDeviceKey();
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(isDeviceKey(key)).toBe(true);
    expect(newDeviceKey()).not.toBe(key);
  });

  test('anything else is not a device key', () => {
    for (const value of [undefined, null, 42, '', 'short', `${'a'.repeat(42)}=`, 'a'.repeat(44)]) expect(isDeviceKey(value)).toBe(false);
  });
});

describe('when a code is needed', () => {
  test('staff always; customers only on a device that is not trusted', () => {
    expect(codePurpose({ role: 'STAFF' }, { status: 'TRUSTED' })).toBe('STAFF_SIGN_IN');
    expect(codePurpose({ role: 'CUSTOMER' }, { status: 'PENDING' })).toBe('NEW_DEVICE_SIGN_IN');
    expect(codePurpose({ role: 'CUSTOMER' }, { status: 'TRUSTED' })).toBeNull();
  });
});

describe('sign-in codes', () => {
  test('a challenge has a 6-digit code; only hashes are meant for the database', () => {
    const challenge = newChallenge();
    expect(challenge.code).toMatch(/^[0-9]{6}$/);
    expect(challenge.reference).toMatch(/^[0-9a-f]{64}$/);
    expect(challenge.codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(challenge.codeHash).not.toContain(challenge.code);
    expect(codeMatches(challenge.challengeId, challenge.code, challenge.codeHash)).toBe(true);
  });

  test('the same code in another challenge has another hash, and does not match', () => {
    const a = newChallenge();
    const b = newChallenge();
    expect(hashCode(a.challengeId, '123456')).not.toBe(hashCode(b.challengeId, '123456'));
    expect(codeMatches(b.challengeId, a.code, a.codeHash)).toBe(false);
    expect(codeMatches(a.challengeId, a.code === '000000' ? '000001' : '000000', a.codeHash)).toBe(false);
  });

  test('five wrong codes end the challenge', () => {
    expect(afterWrongCode(0)).toEqual({ attemptCount: 1, attemptsLeft: 4, failed: false });
    expect(afterWrongCode(3)).toEqual({ attemptCount: 4, attemptsLeft: 1, failed: false });
    expect(afterWrongCode(MAX_CODE_ATTEMPTS - 1)).toEqual({ attemptCount: 5, attemptsLeft: 0, failed: true });
  });

  test('the answer shows only a masked e-mail address', () => {
    expect(maskEmail('budi.sim@example.com')).toBe('b***@e***.com');
    expect(maskEmail('ab@mail.bni.co.id')).toBe('a***@m***.bni.co.id');
    expect(maskEmail('no-at-sign')).toBe('***');
  });

  test('device labels lose control and invisible characters', () => {
    const zeroWidth = String.fromCharCode(0x200b);
    const rightToLeft = String.fromCharCode(0x202e);
    expect(cleanLabel(`  Pixel${zeroWidth} 8\n `)).toBe('Pixel 8');
    expect(cleanLabel(`${rightToLeft}gpj.exe`)).toBe('gpj.exe');
    expect(cleanLabel('x'.repeat(80))).toHaveLength(60);
    expect(cleanLabel(`${zeroWidth} `)).toBeNull();
    expect(cleanLabel(undefined)).toBeNull();
  });

  test('the e-mail has the code in the body only, never in the subject', () => {
    const mail = renderSignInCodeEmail({ code: '004211', purpose: 'NEW_DEVICE_SIGN_IN', ttlSeconds: 600, username: 'budi' });
    expect(mail.subject).not.toMatch(/[0-9]{6}/);
    expect(mail.text).toContain('004211');
    expect(mail.text).toContain('10 menit');
    expect(mail.text).toContain('Halo budi,');
    const staff = renderSignInCodeEmail({ code: '123456', purpose: 'STAFF_SIGN_IN', ttlSeconds: 300, username: 'ops.ani' });
    expect(staff.text).toMatch(/staf/);
  });
});

describe('deep links', () => {
  test('known paths parse into a route and numeric ids', () => {
    expect(parseDeepLink('/orders/42')).toEqual({ route: 'order', params: { orderId: 42 } });
    expect(parseDeepLink('/support/cases/7')).toEqual({ route: 'supportCase', params: { caseId: 7 } });
    expect(parseDeepLink('/settings/devices')).toEqual({ route: 'devices', params: {} });
    expect(parseDeepLink('/home')).toEqual({ route: 'home', params: {} });
  });

  test('everything else is refused', () => {
    const refused = [
      'https://evil.example/orders/1',
      '//evil.example/home',
      '/orders/1?next=https://evil.example',
      '/orders/1#x',
      '/orders/../admin',
      '/orders/0',
      '/orders/01',
      '/orders/-1',
      '/orders/1.5',
      '/orders/1/',
      '/Orders/1',
      '/staff/ops/status',
      '/orders/1/cancel',
      'orders/1',
      `/orders/${'9'.repeat(16)}`,
      '',
      null,
      42,
    ];
    for (const link of refused) expect(parseDeepLink(link)).toBeNull();
  });

  test('deepLink() builds only allowed links', () => {
    expect(deepLink('order', { orderId: 42 })).toBe('/orders/42');
    expect(deepLink('devices')).toBe('/settings/devices');
    expect(() => deepLink('order', { orderId: 'x' })).toThrow(/not allowed/);
    expect(() => deepLink('admin')).toThrow(/Unknown/);
  });

  test('every route on the list builds and parses back', () => {
    for (const route of Object.keys(DEEP_LINK_ROUTES)) {
      const link = deepLink(route, { orderId: 1, accountId: 2, documentId: 3, caseId: 4, postId: 5 });
      expect(parseDeepLink(link).route).toBe(route);
    }
  });
});

describe('NEW_DEVICE_SIGN_IN notification', () => {
  test('says what kind of device, in Indonesian and English', () => {
    const id = renderNotification('NEW_DEVICE_SIGN_IN', { clientType: 'MOBILE', label: 'Pixel 8' }, 'id');
    expect(id.title).toBe('Perangkat baru masuk ke akun Anda');
    expect(id.body).toContain('aplikasi di "Pixel 8"');
    const en = renderNotification('NEW_DEVICE_SIGN_IN', { clientType: 'WEB', label: null }, 'en');
    expect(en.body).toContain('from a browser.');
    expect(en.body).toContain('Settings > Devices');
  });
});
