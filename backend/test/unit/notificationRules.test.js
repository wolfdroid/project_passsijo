/**
 * Notification rules and templates (developer guide 15.3): required notices cannot be switched
 * off in the app, marketing needs consent, and messages say "simulated" without private numbers.
 */
import {
  formatDecimal,
  preferenceChangeProblem,
  preferenceMatrix,
  renderNotification,
  shouldDeliver,
} from '../../src/modules/notification/notification.rules.js';

// The seeded types (02a-reference.sql), shortened.
const types = [
  { code: 'ORDER_FILLED', category: 'ORDER', deliveryRequirement: 'REQUIRED_SERVICE', requiredConsentPurpose: null, allowedChannels: ['IN_APP', 'PUSH'] },
  { code: 'RESEARCH_PUBLISHED', category: 'RESEARCH', deliveryRequirement: 'OPTIONAL', requiredConsentPurpose: null, allowedChannels: ['IN_APP', 'PUSH'] },
  { code: 'PROMO_WEBINAR', category: 'MARKETING', deliveryRequirement: 'OPTIONAL', requiredConsentPurpose: 'MARKETING_COMMUNICATIONS', allowedChannels: ['IN_APP', 'EMAIL'] },
];
const [orderFilled, research, promo] = types;

describe('shouldDeliver', () => {
  test('a required notice always reaches the app, whatever the switch says', () => {
    expect(shouldDeliver(orderFilled, false, false, 'IN_APP')).toBe(true);
    expect(shouldDeliver(orderFilled, false, false, 'PUSH')).toBe(false);
  });

  test('an optional notice follows the switch and is on by default', () => {
    expect(shouldDeliver(research, null, false)).toBe(true);
    expect(shouldDeliver(research, false, false)).toBe(false);
  });

  test('marketing needs the consent AND the switch, and is off by default', () => {
    expect(shouldDeliver(promo, true, false)).toBe(false);
    expect(shouldDeliver(promo, null, true)).toBe(false);
    expect(shouldDeliver(promo, true, true)).toBe(true);
  });
});

describe('required security notices (guide 15.3)', () => {
  const newDevice = { code: 'NEW_DEVICE_SIGN_IN', category: 'SECURITY', deliveryRequirement: 'REQUIRED_SERVICE', requiredConsentPurpose: null, allowedChannels: ['IN_APP', 'PUSH', 'EMAIL'] };

  test('go out on every channel, even when the user switched it off', () => {
    for (const channel of ['IN_APP', 'PUSH', 'EMAIL']) expect(shouldDeliver(newDevice, false, false, channel)).toBe(true);
  });

  test('every SECURITY switch is locked on', () => {
    const matrix = preferenceMatrix([newDevice, orderFilled], new Map([['SECURITY:EMAIL', false]]), new Map(), ['IN_APP', 'EMAIL']);
    const security = matrix.filter((r) => r.category === 'SECURITY');
    expect(security.map((r) => [r.channel, r.enabled, r.locked])).toEqual([['IN_APP', true, true], ['PUSH', true, true], ['EMAIL', true, true]]);
    expect(preferenceChangeProblem(matrix, { category: 'SECURITY', channel: 'EMAIL', enabled: false })).toBe('NOTIFICATION_REQUIRED');
    // Other required categories still lock only IN_APP.
    expect(matrix.find((r) => r.category === 'ORDER' && r.channel === 'PUSH').locked).toBe(false);
  });
});

describe('preferenceMatrix', () => {
  const matrix = preferenceMatrix(types, new Map([['RESEARCH:IN_APP', false]]), new Map([['MARKETING_COMMUNICATIONS', true]]));
  const row = (category, channel) => matrix.find((r) => r.category === category && r.channel === channel);

  test('one row per offered category and channel, required IN_APP locked on', () => {
    expect(matrix.map((r) => `${r.category}:${r.channel}`)).toEqual(['ORDER:IN_APP', 'ORDER:PUSH', 'RESEARCH:IN_APP', 'RESEARCH:PUSH', 'MARKETING:IN_APP', 'MARKETING:EMAIL']);
    expect(row('ORDER', 'IN_APP')).toEqual(expect.objectContaining({ enabled: true, locked: true }));
    expect(row('RESEARCH', 'IN_APP').enabled).toBe(false);
    expect(row('MARKETING', 'EMAIL')).toEqual(expect.objectContaining({ enabled: false, requiresConsent: 'MARKETING_COMMUNICATIONS', consentGiven: true, deliveryAvailable: false }));
  });

  test('changes that are refused', () => {
    expect(preferenceChangeProblem(matrix, { category: 'ORDER', channel: 'IN_APP', enabled: false })).toBe('NOTIFICATION_REQUIRED');
    expect(preferenceChangeProblem(matrix, { category: 'ORDER', channel: 'IN_APP', enabled: true })).toBeNull();
    expect(preferenceChangeProblem(matrix, { category: 'ORDER', channel: 'EMAIL', enabled: true })).toBe('NOTIFICATION_CHANNEL_NOT_OFFERED');
    expect(preferenceChangeProblem(matrix, { category: 'SECURITY', channel: 'IN_APP', enabled: true })).toBe('NOTIFICATION_CHANNEL_NOT_OFFERED');
  });
});

describe('templates', () => {
  test('numbers are grouped the local way, on the exact text', () => {
    expect(formatDecimal('1234567.50', 'id')).toBe('1.234.567,50');
    expect(formatDecimal('1234567.50', 'en')).toBe('1,234,567.50');
    expect(formatDecimal(200, 'id')).toBe('200');
  });

  test('Indonesian by default, English on request, always marked as simulated', () => {
    const facts = { side: 'BUY', symbol: 'BNSA', quantity: 1500, price: '5025.00', complete: true };
    const id = renderNotification('ORDER_FILLED', facts);
    expect(id).toEqual({ title: 'Order terisi (SIMULASI)', body: 'Order BELI BNSA terisi penuh: 1.500 lembar, terakhir pada harga 5.025,00.' });
    const en = renderNotification('ORDER_FILLED', facts, 'en');
    expect(en.title).toBe('Order filled (SIMULATED)');
    expect(renderNotification('ORDER_FILLED', facts, 'fr')).toEqual(id);
  });

  test('a support reply never repeats the message text', () => {
    const { body } = renderNotification('SUPPORT_REPLY', { caseNumber: 'SUP-20261203-AB12CD', resolved: false });
    expect(body).toBe('Ada balasan baru untuk kasus SUP-20261203-AB12CD. Buka aplikasi untuk membacanya.');
  });

  test('an unknown type has no template', () => {
    expect(() => renderNotification('NOPE', {})).toThrow('NO_TEMPLATE:NOPE');
  });
});
