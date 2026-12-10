/**
 * Community and moderation rules (slice D1): text cleaning, handles, visibility, automated
 * screening, restriction timing and what each moderator decision does. Pure functions only; the
 * SQL and the transactions are covered by test/integration/community.test.js.
 */
import { authorCanEdit, canView, handleProblem, revisionIsPublic } from '../../src/modules/community/community.rules.js';
import { cleanText, utf8Bytes } from '../../src/shared/text.js';
import {
  activeRestrictions,
  blockingScopes,
  planDecision,
  screenText,
  shouldHold,
  strongestHit,
} from '../../src/modules/moderation/moderation.rules.js';
import { renderNotification } from '../../src/modules/notification/notification.rules.js';

describe('text', () => {
  test('HTML stays as plain text; invisible and control characters go; line breaks are tidied', () => {
    expect(cleanText('  <script>alert(1)</script>  ')).toBe('<script>alert(1)</script>');
    const bidi = String.fromCharCode(0x202e);
    const zeroWidth = String.fromCharCode(0x200b);
    const nul = String.fromCharCode(0);
    expect(cleanText(`evil${bidi}exe.live${zeroWidth}${nul}`)).toBe('evilexe.live');
    expect(cleanText('a  \r\nb\r\n\r\n\r\n\r\nc')).toBe('a\nb\n\nc');
    // the zero-width joiner of emoji sequences and plain tabs stay
    const family = '\u{1F468}‍\u{1F469}';
    expect(cleanText(`x\t${family}`)).toBe(`x\t${family}`);
    // one Unicode form: "é" typed as e + accent equals the single character
    expect(cleanText('café')).toBe('café');
  });

  test('length in bytes, as the Oracle columns count it', () => {
    expect(utf8Bytes('abc')).toBe(3);
    expect(utf8Bytes('\u{1F680}')).toBe(4);
  });

  test('handles: format, and no names that look official', () => {
    expect(handleProblem('budi_trader')).toBeNull();
    expect(handleProblem('Budi')).toBe('HANDLE_FORMAT');
    expect(handleProblem('ab')).toBe('HANDLE_FORMAT');
    expect(handleProblem('bions_resmi')).toBe('HANDLE_RESERVED');
    expect(handleProblem('admin123')).toBe('HANDLE_RESERVED');
  });

  test('a post that is not published is only visible to its author', () => {
    expect(canView({ status: 'PUBLISHED', authorProfileId: 1 }, null)).toBe(true);
    expect(canView({ status: 'HELD_FOR_REVIEW', authorProfileId: 1 }, 2)).toBe(false);
    expect(canView({ status: 'HIDDEN', authorProfileId: 1 }, 1)).toBe(true);
    expect(canView({ status: 'REMOVED', authorProfileId: 1 }, null)).toBe(false);
    expect(['PUBLISHED', 'HELD_FOR_REVIEW', 'HIDDEN', 'REMOVED'].filter(authorCanEdit)).toEqual(['PUBLISHED', 'HELD_FOR_REVIEW']);
  });

  test('other readers never see an older revision that was hidden and not approved again', () => {
    // A held revision must not become public once a later, clean revision is approved.
    expect(revisionIsPublic({ lastDecision: 'HIDE', isCurrent: false })).toBe(false);
    expect(revisionIsPublic({ lastDecision: 'REMOVE', isCurrent: false })).toBe(false);
    expect(revisionIsPublic({ lastDecision: 'KEEP', isCurrent: false })).toBe(true);
    expect(revisionIsPublic({ lastDecision: null, isCurrent: false })).toBe(true);
    // The current revision is what the post shows, so the history shows it too.
    expect(revisionIsPublic({ lastDecision: 'HIDE', isCurrent: true })).toBe(true);
  });
});

describe('screening', () => {
  test('a guaranteed-profit promise is held; the evidence is our phrase, not the user text', () => {
    const hits = screenText({ title: 'BNSA', body: 'BNSA PASTI NAIK minggu depan!!' });
    expect(hits).toEqual([{ detectorCode: 'SIM-GUARANTEE', reasonCode: 'GUARANTEED_PROFIT', score: 0.95, evidence: { field: 'body', phrase: 'pasti naik' } }]);
    expect(shouldHold(hits)).toBe(true);
  });

  test('one weaker hit is only a flag; two different detectors hold', () => {
    const vip = screenText({ body: 'Gabung grup VIP kami.' });
    expect(vip.map((h) => h.reasonCode)).toEqual(['MANIPULATION']);
    expect(shouldHold(vip)).toBe(false);
    const both = screenText({ body: 'Ada bocoran, gabung grup VIP: https://t.me/xyz' });
    expect(both.map((h) => h.detectorCode)).toEqual(['SIM-VIP-GROUP', 'SIM-INSIDER', 'SIM-CONTACT-LINK']);
    expect(both.find((h) => h.detectorCode === 'SIM-CONTACT-LINK').evidence).toEqual({ field: 'body', linkHost: 't.me' });
    expect(shouldHold(both)).toBe(true);
    expect(strongestHit(both).reasonCode).toBe('SUSPECTED_INSIDER_INFORMATION');
  });

  test('whole words only, accents ignored; ordinary analysis passes', () => {
    expect(screenText({ body: 'Laba naik 11%, risiko suku bunga tetap ada.' })).toEqual([]);
    expect(screenText({ body: 'pumpkin spice' })).toEqual([]); // "pump" only as a whole word
    expect(screenText({ body: 'Bocorán laporan' }).map((h) => h.detectorCode)).toEqual(['SIM-INSIDER']);
    expect(screenText({ body: 'Lihat kompas.id/berita' })).toEqual([]);
  });
});

describe('restrictions', () => {
  const grant = (eventId, startsAt, endsAt = null) => ({ eventId, action: 'GRANT', scope: 'POSTING', startsAt, endsAt, revokesEventId: null });
  const revoke = (eventId, revokesEventId, startsAt) => ({ eventId, action: 'REVOKE', scope: 'POSTING', startsAt, endsAt: null, revokesEventId });

  test('active between start and end, without a cleanup job', () => {
    const events = [grant(1, '2026-12-01T00:00:00.000Z', '2026-12-08T00:00:00.000Z')];
    expect(activeRestrictions(events, new Date('2026-11-30T23:59:59Z'))).toEqual([]);
    expect(activeRestrictions(events, new Date('2026-12-03T00:00:00Z')).map((e) => e.eventId)).toEqual([1]);
    expect(activeRestrictions(events, new Date('2026-12-08T00:00:00Z'))).toEqual([]);
  });

  test('a revoke ends it from the moment it starts; a grant without an end lasts until revoked', () => {
    const events = [grant(1, '2026-12-01T00:00:00.000Z'), revoke(2, 1, '2026-12-05T00:00:00.000Z')];
    expect(activeRestrictions(events, new Date('2026-12-04T00:00:00Z')).map((e) => e.eventId)).toEqual([1]);
    expect(activeRestrictions(events, new Date('2026-12-05T00:00:00Z'))).toEqual([]);
  });

  test('posts need POSTING, replies need COMMENTING; ACCOUNT_ACCESS stops both', () => {
    expect(blockingScopes('POST')).toEqual(['POSTING', 'ACCOUNT_ACCESS']);
    expect(blockingScopes('REPLY')).toEqual(['COMMENTING', 'ACCOUNT_ACCESS']);
  });
});

describe('moderator decisions', () => {
  const plan = (action, postStatus, isCurrentRevision = true) => planDecision({ action, postStatus, isCurrentRevision });

  test('KEEP restores a held or hidden post, only for the revision the author shows now', () => {
    expect(plan('KEEP', 'HELD_FOR_REVIEW')).toEqual({ problem: null, newStatus: 'PUBLISHED', reportStatus: 'DISMISSED', outcome: 'RESTORED' });
    expect(plan('KEEP', 'PUBLISHED')).toEqual({ problem: null, newStatus: null, reportStatus: 'DISMISSED', outcome: null });
    expect(plan('KEEP', 'HELD_FOR_REVIEW', false).problem).toBe('REVISION_NOT_CURRENT');
    expect(plan('KEEP', 'HIDDEN', false).problem).toBe('REVISION_NOT_CURRENT');
  });

  test('KEEP on an older revision of a published post only dismisses its reports', () => {
    // Otherwise reports on text the author has since replaced could only be closed by punishing someone.
    expect(plan('KEEP', 'PUBLISHED', false)).toEqual({ problem: null, newStatus: null, reportStatus: 'DISMISSED', outcome: null });
  });

  test('HIDE, REMOVE, WARN and RESTRICT resolve the reports, also for an older revision', () => {
    expect(plan('HIDE', 'PUBLISHED', false)).toEqual({ problem: null, newStatus: 'HIDDEN', reportStatus: 'RESOLVED', outcome: 'HIDDEN' });
    expect(plan('REMOVE', 'HIDDEN').newStatus).toBe('REMOVED');
    expect(plan('WARN', 'PUBLISHED')).toEqual({ problem: null, newStatus: null, reportStatus: 'RESOLVED', outcome: 'WARNED' });
    expect(plan('RESTRICT', 'PUBLISHED').outcome).toBe('RESTRICTED');
  });

  test('a removed post takes no further decisions', () => {
    for (const action of ['KEEP', 'HIDE', 'REMOVE', 'WARN', 'RESTRICT']) expect(plan(action, 'REMOVED').problem).toBe('POST_REMOVED');
  });
});

describe('notifications', () => {
  test('a reply notice names who replied, never the reply text', () => {
    expect(renderNotification('COMMUNITY_REPLY', { replierHandle: 'sari_sim' }, 'id')).toEqual({
      title: 'Balasan baru di postingan Anda',
      body: '@sari_sim membalas postingan Anda. Buka aplikasi untuk membacanya.',
    });
  });

  test('a moderation notice says what happened to a post or a reply, never the reason', () => {
    expect(renderNotification('CONTENT_MODERATED', { outcome: 'HIDDEN', isReply: false }, 'id').title).toBe('Postingan Anda disembunyikan');
    expect(renderNotification('CONTENT_MODERATED', { outcome: 'HELD', isReply: true }, 'en').title).toBe('Your reply is being reviewed');
    for (const outcome of ['HELD', 'RESTORED', 'HIDDEN', 'REMOVED', 'WARNED', 'RESTRICTED']) {
      expect(renderNotification('CONTENT_MODERATED', { outcome, isReply: false }, 'id').body).toEqual(expect.any(String));
    }
  });
});
