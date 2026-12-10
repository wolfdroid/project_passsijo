/**
 * Small content fixes from the fourth check (developer guide 13 and 15.3): switches per channel,
 * the restriction notice and screening that sees through invisible characters.
 */
import { screenText } from '../../src/modules/moderation/moderation.rules.js';
import { preferenceChangeProblem, preferenceMatrix, renderNotification, shouldDeliver } from '../../src/modules/notification/notification.rules.js';
import { cleanText } from '../../src/shared/text.js';

// The seeded COMMUNITY types (02a-reference.sql): one optional, one required.
const reply = { code: 'COMMUNITY_REPLY', category: 'COMMUNITY', deliveryRequirement: 'OPTIONAL', requiredConsentPurpose: null, allowedChannels: ['IN_APP', 'PUSH'] };
const moderated = { code: 'CONTENT_MODERATED', category: 'COMMUNITY', deliveryRequirement: 'REQUIRED_SERVICE', requiredConsentPurpose: null, allowedChannels: ['IN_APP', 'EMAIL'] };
const orderFilled = { code: 'ORDER_FILLED', category: 'ORDER', deliveryRequirement: 'REQUIRED_SERVICE', requiredConsentPurpose: null, allowedChannels: ['IN_APP', 'PUSH'] };

describe('community switches', () => {
  const matrix = preferenceMatrix([reply, moderated, orderFilled], new Map(), new Map());
  const row = (category, channel) => matrix.find((r) => r.category === category && r.channel === channel);

  test('reply notices can be switched off in the app; moderation notices still arrive', () => {
    expect(row('COMMUNITY', 'IN_APP')).toMatchObject({ locked: false, enabled: true });
    expect(preferenceChangeProblem(matrix, { category: 'COMMUNITY', channel: 'IN_APP', enabled: false })).toBeNull();
    expect(shouldDeliver(reply, false, true, 'IN_APP')).toBe(false);
    expect(shouldDeliver(moderated, false, true, 'IN_APP')).toBe(true);
  });

  test('a category with only required types stays locked', () => {
    expect(row('ORDER', 'IN_APP')).toMatchObject({ locked: true });
    expect(preferenceChangeProblem(matrix, { category: 'ORDER', channel: 'IN_APP', enabled: false })).toBe('NOTIFICATION_REQUIRED');
  });
});

describe('restriction notice', () => {
  test('names the end in Jakarta time, or says it lasts until lifted', () => {
    const until = renderNotification('CONTENT_MODERATED', { outcome: 'RESTRICTED', restrictionEndsAt: '2026-12-17T03:00:00.000Z' }, 'en');
    expect(until.body).toContain('until 2026-12-17 10:00 WIB');
    const open = renderNotification('CONTENT_MODERATED', { outcome: 'RESTRICTED', restrictionEndsAt: null }, 'id');
    expect(open.body).toContain('sampai pembatasan ini dicabut');
    expect(open.body).not.toContain('sementara');
  });
});

describe('invisible characters', () => {
  test('a soft hyphen, zero-width non-joiner or word joiner does not hide a phrase from screening', () => {
    for (const hidden of ['bo\u00ADcoran', 'bo\u200Ccoran', 'bo\u2060coran']) {
      expect(screenText({ body: `Ada ${hidden} soal BNSA.` }).map((h) => h.detectorCode)).toContain('SIM-INSIDER');
    }
  });

  test('cleanText removes them, but keeps the joiner emoji need', () => {
    expect(cleanText('bo\u00ADco\u200Cr\u2060an')).toBe('bocoran');
    const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
    expect(cleanText(family)).toBe(family);
  });
});
