import { describe, expect, it } from 'vitest';
import { DOCUMENT_TABS, historyOf, stageGuideOf, tabKeyOf } from './staffResearchModel.js';
import { workflowStepsFor } from '../../utils/staffResearchPermissions.js';

/** The guide of a version is drawn from what the server sent and from the same rule the buttons use. Pure; it sends nothing. */
const version = (patch = {}) => ({ versionNo: 2, status: 'DRAFT', fileIsClean: true, file: { fileId: 9, status: 'CLEAN' }, submittedByUserId: null, scheduledPublishAt: null, events: [], ...patch });
const guide = (patch, userId = 11) => {
  const v = version(patch);
  const user = { userId };
  return stageGuideOf(v, user, { steps: workflowStepsFor(v, user, Date.parse('2026-12-10T00:00:00Z')), submitter: 'staf_hadi' });
};
const states = (g) => g.stages.map((stage) => stage.state);

describe('the stages of a version', () => {
  it('a draft: the draft is NOW, the file check is done only when the file is CLEAN, review and approval and publication have not happened', () => {
    expect(states(guide({}))).toEqual(['now', 'done', 'next', 'next', 'next']);
    expect(states(guide({ fileIsClean: false, file: { fileId: 9, status: 'PENDING' } }))).toEqual(['now', 'wait', 'next', 'next', 'next']);
    expect(states(guide({ fileIsClean: false, file: { fileId: 9, status: 'BLOCKED' } }))).toEqual(['now', 'blocked', 'next', 'next', 'next']);
    expect(states(guide({ fileIsClean: false, file: null }))).toEqual(['now', 'next', 'next', 'next', 'next']);
  });

  it('submitting is review, not approval: IN_REVIEW has approval and publication still ahead', () => {
    const g = guide({ status: 'IN_REVIEW', submittedByUserId: 5 });
    expect(states(g)).toEqual(['done', 'done', 'now', 'next', 'next']);
    expect(g.after).toMatch(/belum terlihat nasabah/);
    expect(g.after).toMatch(/langkah terpisah/);
  });

  it('approving is not publishing: APPROVED has publication as the stage NOW and says the app does not publish by itself', () => {
    const g = guide({ status: 'APPROVED' });
    expect(states(g)).toEqual(['done', 'done', 'done', 'done', 'now']);
    expect(g.who).toMatch(/tidak menerbitkan sendiri/);
  });

  it('a scheduled version that is not yet due says the Publish button waits; a PUBLISHED one has every stage done', () => {
    expect(guide({ status: 'APPROVED', scheduledPublishAt: '2026-12-20T00:00:00Z' }).next).toMatch(/Menunggu waktu terbit terjadwal/);
    expect(states(guide({ status: 'PUBLISHED' }))).toEqual(['done', 'done', 'done', 'done', 'done']);
  });

  it('FOUR EYES in words: the submitter is told another publisher must answer, someone else is told they may; the rule itself stays in workflowStepsFor', () => {
    expect(guide({ status: 'IN_REVIEW', submittedByUserId: 11 }, 11).who).toMatch(/Anda yang mengajukan/);
    expect(guide({ status: 'IN_REVIEW', submittedByUserId: 5 }, 11).who).toMatch(/bukan yang mengajukan/);
    const mine = version({ status: 'IN_REVIEW', submittedByUserId: 11 });
    expect(workflowStepsFor(mine, { userId: 11 }).filter((step) => step.available)).toEqual([]);
  });

  it('a state with no way on (withdrawn, superseded, unknown) has no guide', () => {
    for (const status of ['WITHDRAWN', 'SUPERSEDED', 'WHATEVER']) expect(guide({ status })).toBeNull();
  });
});

describe('the history and the tabs', () => {
  it('the history is every event of every version, newest first, and does not invent the creation of the document', () => {
    const event = (eventType, occurredAt) => ({ eventType, occurredAt, actorUsername: 'a', actorUserId: 1, reason: null });
    const document = { versions: [{ versionNo: 1, events: [event('DRAFT_CREATED', '2026-12-01T00:00:00Z'), event('PUBLISHED', '2026-12-03T00:00:00Z')] }, { versionNo: 2, events: [event('DRAFT_CREATED', '2026-12-05T00:00:00Z')] }] };
    expect(historyOf(document).map((item) => `${item.versionNo}:${item.eventType}`)).toEqual(['2:DRAFT_CREATED', '1:PUBLISHED', '1:DRAFT_CREATED']);
  });

  it('only the four known tab keys are tabs; anything else is the first', () => {
    expect(DOCUMENT_TABS.map((item) => item.key)).toEqual(['ringkasan', 'versi', 'akses', 'riwayat']);
    for (const bad of [null, '', 'admin', '__proto__', 'VERSI', 'versi,akses']) expect(tabKeyOf(bad)).toBe('ringkasan');
    expect(tabKeyOf('akses')).toBe('akses');
  });
});

describe('what a scan state means (the words of a version card)', async () => {
  const { fileMeaning, fileUsableWord } = await import('./staffResearchModel.js');
  it('only CLEAN is usable; pending is "not yet", blocked and failed are "no", and a state nobody knows is never safe', () => {
    expect(['CLEAN', 'PENDING', 'BLOCKED', 'FAILED', 'WHATEVER'].map(fileUsableWord)).toEqual(['Ya', 'Belum', 'Tidak', 'Tidak', 'Tidak']);
    expect(fileMeaning('CLEAN')).toMatch(/lolos pemindaian/);
    expect(fileMeaning('PENDING')).toMatch(/belum dinyatakan aman/);
    expect(fileMeaning('WHATEVER')).toMatch(/dianggap belum aman/);
  });
});
