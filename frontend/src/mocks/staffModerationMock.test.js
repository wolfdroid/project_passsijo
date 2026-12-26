// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { createHttpClient } from '../services/httpClient.js';
import { setupMockServer } from '../test/mockServer.js';
import { authClock, createRegisteredUser, createSession, findMockUserByUsername, issueAccessToken, resetAuthMock, revokeSession, setStaffGrantsForTests } from './auth/index.js';
import { moderationEventsForTests, setStaffModerationFaultForTests, staffModerationWritesForTests } from './moderationState.js';

/**
 * Batch 21e: the Staff Moderation routes of the MOCK (handlers/staffModeration.js) for every identity, on the SAME community as the customer's (communityState.js), through a real HTTP client. It documents the behaviour of the MOCK, which
 * follows the order of the backend (authenticate, requireStaffRole('MODERATOR'), validate, then the revision; backend/src/modules/moderation, read only). What a customer's own API answers is read from the real payload, never from the screen.
 * The revision ids are the mock's: postId * 1000 + revisionNo (202001 is revision 1 of post 202).
 */
setupMockServer();
const client = createHttpClient({ baseUrl: 'http://localhost/api/v1' });
afterEach(() => resetAuthMock());

const as = (token) => (token === null ? {} : { headers: { Authorization: `Bearer ${token}` } });
const outcome = (promise) => promise.then((answer) => ({ status: answer.status, data: answer.data, headers: answer.headers }), (error) => ({ status: error.status ?? 'network', code: error.code, details: error.details }));
const tokenOf = (userId, { mfaVerified = true } = {}) => issueAccessToken(createSession({ userId, mfaVerified }).sessionId).token;
const signIn = (username, options) => {
  const user = findMockUserByUsername(username);
  return { token: tokenOf(user.userId, options), userId: user.userId };
};
const newCustomer = (username) => {
  const made = createRegisteredUser({ username, email: `${username}@example.test`, password: 'synthetic-test-password-one' });
  return { token: tokenOf(made.userId), userId: made.userId };
};
const dina = () => signIn('moderator_dina').token;

const queue = (token, query = {}) => outcome(client.get('/staff/moderation/queue', { ...as(token), query }));
const revision = (token, id) => outcome(client.get(`/staff/moderation/revisions/${id}`, as(token)));
const attachment = (token, id, attachmentId) => outcome(client.get(`/staff/moderation/revisions/${id}/attachments/${attachmentId}`, { ...as(token), parseAs: 'blob' }));
const decide = (token, id, body) => outcome(client.post(`/staff/moderation/revisions/${id}/actions`, body, as(token)));
const restrictions = (token, userId) => outcome(client.get(`/staff/moderation/users/${userId}/restrictions`, as(token)));
const restrict = (token, userId, body) => outcome(client.post(`/staff/moderation/users/${userId}/restrictions`, body, as(token)));
const revoke = (token, id, body) => outcome(client.post(`/staff/moderation/restrictions/${id}/revoke`, body, as(token)));
const REASON = 'Alasan keputusan yang cukup panjang.';
const SECRET = 'RAHASIA-PELAPOR-5521';

describe('the gate comes first, on all seven operations', () => {
  const all = (token) => [
    () => queue(token),
    () => revision(token, 202001),
    () => attachment(token, 212001, 5001),
    () => decide(token, 202001, { action: 'WARN', reason: REASON }),
    () => restrictions(token, 102),
    () => restrict(token, 102, { scope: 'POSTING', reason: REASON }),
    () => revoke(token, 7001, { reason: REASON }),
  ];

  it('anonymous 401; a token the mock never issued (the sentinel included) 401; an ended session 401; an expired token 401 TOKEN_EXPIRED', async () => {
    for (const call of all(null)) expect(await call()).toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
    for (const call of all('test-only-token')) expect(await call()).toMatchObject({ status: 401, code: 'TOKEN_INVALID' });
    const moderator = signIn('moderator_dina');
    revokeSession(Number(moderator.token.split('.')[1]));
    for (const call of all(moderator.token)) expect(await call()).toMatchObject({ status: 401 });
    const old = signIn('moderator_dina');
    authClock.advance(2 * 60 * 60 * 1000);
    for (const call of all(old.token)) expect(await call()).toMatchObject({ status: 401, code: 'TOKEN_EXPIRED' });
    expect(staffModerationWritesForTests()).toBe(0);
  });

  it('a customer is 403 STAFF_ONLY on every operation and nothing changes', async () => {
    for (const call of all(signIn('raka_demo').token)) expect(await call()).toMatchObject({ status: 403, code: 'STAFF_ONLY' });
    for (const call of all(newCustomer('pelanggan_a').token)) expect(await call()).toMatchObject({ status: 403, code: 'STAFF_ONLY' });
    expect(staffModerationWritesForTests()).toBe(0);
  });

  it('a MODERATOR session without the code step is 403 MFA_REQUIRED', async () => {
    for (const call of all(signIn('moderator_dina', { mfaVerified: false }).token)) expect(await call()).toMatchObject({ status: 403, code: 'MFA_REQUIRED' });
  });

  it('SUPPORT, ADMIN WITHOUT MODERATOR, RESEARCH_PUBLISHER, the ops grants and a member with no grant are 403 ROLE_REQUIRED: ADMIN is not a superuser', async () => {
    for (const username of ['sinta_ops', 'admin_bayu', 'penerbit_hadi', 'ops_trading_aji', 'ops_keamanan_tio', 'staf_lain']) for (const call of all(signIn(username).token)) expect(await call(), username).toMatchObject({ status: 403, code: 'ROLE_REQUIRED' });
    const bare = signIn('moderator_dina');
    setStaffGrantsForTests(bare.userId, []);
    for (const call of all(bare.token)) expect(await call()).toMatchObject({ status: 403, code: 'ROLE_REQUIRED' });
    expect(staffModerationWritesForTests()).toBe(0);
  });

  it('a multi-grant member with MODERATOR is in; a grant revoked between two requests blocks the second', async () => {
    expect((await queue(signIn('staf_multi_sari').token)).status).toBe(200);
    expect((await queue(signIn('staf_semua_peran').token)).status).toBe(200);
    const moderator = signIn('moderator_dina');
    expect((await queue(moderator.token)).status).toBe(200);
    setStaffGrantsForTests(moderator.userId, [{ code: 'ADMIN', expiresAt: null }]);
    expect(await queue(moderator.token)).toMatchObject({ status: 403, code: 'ROLE_REQUIRED' });
  });

  it('the gate is before the validation: a bad body from a customer or a support agent is 403, not 400', async () => {
    expect((await decide(signIn('raka_demo').token, 202001, { nonsense: 1 })).status).toBe(403);
    expect((await decide(signIn('sinta_ops').token, 'abc', {})).status).toBe(403);
  });
});

describe('the queue and the revision', () => {
  it('lists the held post first, then the longest waiting, with the contract fields only', async () => {
    const answer = await queue(dina());
    expect(answer.status).toBe(200);
    expect(answer.data.data.map((item) => item.postRevisionId)).toEqual([212002, 203001, 202001]);
    expect(answer.data).toMatchObject({ page: 1, pageSize: 20, total: 3 });
    expect(answer.data.data[0]).toEqual({ postRevisionId: 212002, postId: 212, parentPostId: null, revisionNo: 2, isCurrentRevision: true, postStatus: 'HELD_FOR_REVIEW', authorHandle: 'arif_s', openReports: 0, reportReasons: [], flags: [{ reasonCode: 'GUARANTEED_PROFIT', detectorCode: 'SIM-GUARANTEE' }], waitingSince: '2026-12-11T03:00:00Z' });
    expect(answer.data.data[1]).toMatchObject({ postRevisionId: 203001, isCurrentRevision: false, openReports: 1, reportReasons: ['OTHER'] });
    expect(answer.data.data[2]).toMatchObject({ postRevisionId: 202001, openReports: 2, reportReasons: ['MISLEADING', 'SPAM'] });
  });

  it('pages, and refuses a query it does not know or a bad page', async () => {
    expect((await queue(dina(), { page: 2, pageSize: 2 })).data.data.map((item) => item.postRevisionId)).toEqual([202001]);
    expect(await queue(dina(), { scope: 'all' })).toMatchObject({ status: 400 });
    expect(await queue(dina(), { page: 0 })).toMatchObject({ status: 400 });
    expect(await queue(dina(), { pageSize: 101 })).toMatchObject({ status: 400 });
  });

  it('shows a revision with its reports, reporters, flags, decisions, author restrictions and attachments', async () => {
    const reported = await revision(dina(), 202001);
    expect(reported.status).toBe(200);
    expect(reported.data).toMatchObject({ postRevisionId: 202001, postId: 202, revisionNo: 1, isCurrentRevision: true, textFormat: 'PLAIN', author: { userId: 102, handle: 'arif_s' } });
    expect(reported.data.reports.map((report) => [report.reportId, report.reporter.userId, report.reasonCode, report.status])).toEqual([[9001, 811, 'SPAM', 'OPEN'], [9002, 812, 'MISLEADING', 'OPEN']]);
    expect(reported.data.authorRestrictions.map((item) => [item.scope, item.active])).toEqual([['POSTING', true], ['COMMENTING', false]]);
    const held = await revision(dina(), 212002);
    expect(held.data.flags).toEqual([expect.objectContaining({ detectorCode: 'SIM-GUARANTEE', reasonCode: 'GUARANTEED_PROFIT', evidence: { field: 'body', phrase: 'pasti untung' } })]);
    expect(held.data.actions).toEqual([expect.objectContaining({ action: 'HIDE', actorType: 'SYSTEM', moderatorUsername: null })]);
    expect(held.data.revisions.map((item) => item.postRevisionId)).toEqual([212001, 212002]);
    const first = await revision(dina(), 212001);
    expect(first.data).toMatchObject({ isCurrentRevision: false, post: { status: 'HELD_FOR_REVIEW', currentRevisionNo: 2 } });
    expect(first.data.attachments.map((item) => [item.attachmentId, item.status, item.url])).toEqual([[5001, 'CLEAN', '/api/v1/staff/moderation/revisions/212001/attachments/5001'], [5002, 'PENDING', '/api/v1/staff/moderation/revisions/212001/attachments/5002'], [5003, 'BLOCKED', '/api/v1/staff/moderation/revisions/212001/attachments/5003']]);
  });

  it('404 for a revision that does not exist, 400 for an id that is not one', async () => {
    expect(await revision(dina(), 999001)).toMatchObject({ status: 404, code: 'REVISION_NOT_FOUND' });
    expect(await revision(dina(), 202005)).toMatchObject({ status: 404, code: 'REVISION_NOT_FOUND' });
    for (const bad of ['abc', '0', '-1', '1.5']) expect(await revision(dina(), bad), bad).toMatchObject({ status: 400 });
  });

  it('gives a CLEAN attachment as a download only, refuses one that is not CLEAN, and never invents one', async () => {
    const file = await attachment(dina(), 212001, 5001);
    expect(file.status).toBe(200);
    expect(file.headers.get('Content-Type')).toBe('image/png');
    expect(file.headers.get('Content-Disposition')).toBe('attachment');
    expect(file.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(file.headers.get('Content-Security-Policy')).toContain("sandbox");
    expect(file.headers.get('X-Document-SHA256')).toMatch(/^[0-9a-f]{64}$/);
    expect(await attachment(dina(), 212001, 5002)).toMatchObject({ status: 409, code: 'FILE_NOT_AVAILABLE' });
    expect(await attachment(dina(), 212001, 5003)).toMatchObject({ status: 404, code: 'ATTACHMENT_NOT_FOUND' });
    expect(await attachment(dina(), 212001, 9)).toMatchObject({ status: 404, code: 'ATTACHMENT_NOT_FOUND' });
    expect(await attachment(dina(), 202001, 5001)).toMatchObject({ status: 404, code: 'ATTACHMENT_NOT_FOUND' });
  });
});

describe('decisions change the SAME community that the customer reads', () => {
  const feedIds = async (token) => (await outcome(client.get('/feed', { ...as(token), query: { pageSize: 50 } }))).data.data.map((post) => post.postId);

  it('KEEP on the current revision of a held post publishes it: it enters the customer feed; KEEP on an older revision of a held post is refused with the current revision number', async () => {
    const raka = signIn('raka_demo').token;
    expect(await feedIds(raka)).not.toContain(212);
    expect(await decide(dina(), 212001, { action: 'KEEP', reason: REASON })).toMatchObject({ status: 409, code: 'REVISION_NOT_CURRENT', details: { values: { currentRevisionNo: 2 } } });
    expect(staffModerationWritesForTests()).toBe(0);
    const kept = await decide(dina(), 212002, { action: 'KEEP', reason: REASON });
    expect(kept.status).toBe(201);
    expect(kept.data).toMatchObject({ action: 'KEEP', postId: 212, postStatus: 'PUBLISHED', revisionNo: 2, restriction: null });
    expect(await feedIds(raka)).toContain(212);
    expect((await queue(dina())).data.data.map((item) => item.postRevisionId)).not.toContain(212002);
  });

  it('HIDE takes a published post out of the feed and closes the reports of the whole post (also the old revision); REMOVE after it is allowed, a decision after REMOVE is POST_REMOVED', async () => {
    const raka = signIn('raka_demo').token;
    expect(await feedIds(raka)).toContain(203);
    const hidden = await decide(dina(), 202001, { action: 'HIDE', reason: REASON, reportId: 9002 });
    expect(hidden.data).toMatchObject({ postStatus: 'HIDDEN', reportId: 9002, closedReportIds: [9001, 9002] });
    expect(await feedIds(raka)).not.toContain(202);
    expect((await revision(dina(), 202001)).data.reports.map((report) => report.status)).toEqual(['RESOLVED', 'RESOLVED']);
    expect((await decide(dina(), 203001, { action: 'HIDE', reason: REASON })).data).toMatchObject({ postStatus: 'HIDDEN', closedReportIds: [9003] });
    expect((await decide(dina(), 202001, { action: 'HIDE', reason: REASON })).data).toMatchObject({ postStatus: 'HIDDEN', closedReportIds: [] });
    expect((await decide(dina(), 202001, { action: 'REMOVE', reason: REASON })).data.postStatus).toBe('REMOVED');
    expect(await decide(dina(), 202001, { action: 'KEEP', reason: REASON })).toMatchObject({ status: 409, code: 'POST_REMOVED' });
    expect(await decide(dina(), 213001, { action: 'WARN', reason: REASON })).toMatchObject({ status: 409, code: 'POST_REMOVED' });
    expect(staffModerationWritesForTests()).toBe(4);
  });

  it('KEEP on an old revision of a PUBLISHED post only dismisses that revision\'s reports; WARN resolves them and the post stays', async () => {
    expect((await decide(dina(), 203001, { action: 'KEEP', reason: REASON })).data).toMatchObject({ postStatus: 'PUBLISHED', closedReportIds: [9003] });
    expect((await decide(dina(), 202001, { action: 'WARN', reason: REASON })).data).toMatchObject({ postStatus: 'PUBLISHED', reportId: 9001, closedReportIds: [9001, 9002] });
    expect((await revision(dina(), 203001)).data.reports[0].status).toBe('DISMISSED');
    expect((await revision(dina(), 202001)).data.actions.map((item) => item.action)).toEqual(['WARN']);
  });

  it('RESTRICT grants a restriction as the decision\'s own, and the customer is then stopped by the customer\'s own route; revoking it gives the access back', async () => {
    const raka = signIn('raka_demo');
    const decided = await decide(dina(), 204001, { action: 'RESTRICT', reason: REASON, restriction: { scope: 'POSTING', durationDays: 7 } });
    expect(decided.status).toBe(201);
    expect(decided.data.restriction).toMatchObject({ scope: 'POSTING', active: true, decidedBy: 'HUMAN', sourceActionId: decided.data.actionId, reason: REASON });
    expect(Date.parse(decided.data.restriction.endsAt) - Date.parse(decided.data.restriction.startsAt)).toBe(7 * 24 * 60 * 60 * 1000);
    const post = { body: 'Tulisan baru saya.', conflictDisclosure: 'Tidak ada.' };
    expect(await outcome(client.post('/posts', post, as(raka.token)))).toMatchObject({ status: 403, code: 'COMMUNITY_RESTRICTED', details: { values: { scope: 'POSTING' } } });
    expect((await outcome(client.post('/posts/201/replies', { body: 'Setuju.', conflictDisclosure: 'Tidak ada.' }, as(raka.token)))).status).toBe(201); // POSTING does not stop replies
    expect(await revoke(dina(), decided.data.restriction.restrictionId, { reason: REASON })).toMatchObject({ status: 201, data: { active: false, revokeReason: REASON } });
    expect((await outcome(client.post('/posts', post, as(raka.token)))).status).toBe(201);
  });

  it('refuses what the contract refuses, with nothing written', async () => {
    const tooLong = 'é'.repeat(201); // 201 characters, 402 bytes
    const bad = [
      { action: 'WARN' },
      { action: 'WARN', reason: 'pendek' },
      { action: 'WARN', reason: `${'a'.repeat(401)}` },
      { action: 'WARN', reason: tooLong },
      { action: 'DELETE', reason: REASON },
      { action: 'WARN', reason: REASON, extra: 1 },
      { action: 'WARN', reason: REASON, reportId: 'x' },
      { action: 'WARN', reason: REASON, restriction: { scope: 'POSTING' } },
      { action: 'RESTRICT', reason: REASON },
      { action: 'RESTRICT', reason: REASON, restriction: { scope: 'ACCOUNT_ACCESS' } },
      { action: 'RESTRICT', reason: REASON, restriction: { scope: 'POSTING', durationDays: 366 } },
      { action: 'RESTRICT', reason: REASON, restriction: { scope: 'POSTING', durationDays: 0 } },
      { action: 'RESTRICT', reason: REASON, restriction: { scope: 'POSTING', note: 1 } },
      [],
    ];
    for (const body of bad) expect(await decide(dina(), 202001, body), JSON.stringify(body).slice(0, 60)).toMatchObject({ status: 400 });
    expect(await decide(dina(), 202001, { action: 'WARN', reason: REASON, reportId: 9003 })).toMatchObject({ status: 400, code: 'REPORT_NOT_ON_REVISION' });
    expect(await decide(dina(), 999001, { action: 'WARN', reason: REASON })).toMatchObject({ status: 404, code: 'REVISION_NOT_FOUND' });
    expect(staffModerationWritesForTests()).toBe(0);
    expect(moderationEventsForTests().actions.filter((action) => action.actorType === 'HUMAN' && action.actionId > 1)).toEqual([]);
  });

  it('two moderators deciding one after the other: the second sees the state the first left (the mock is serial; the backend locks the post row)', async () => {
    const sari = signIn('staf_multi_sari').token;
    expect((await decide(dina(), 212002, { action: 'KEEP', reason: REASON })).status).toBe(201);
    expect((await decide(sari, 212002, { action: 'HIDE', reason: REASON })).data.postStatus).toBe('HIDDEN');
    expect((await revision(dina(), 212002)).data.actions.map((item) => [item.action, item.actorType])).toEqual([['HIDE', 'SYSTEM'], ['KEEP', 'HUMAN'], ['HIDE', 'HUMAN']]);
  });
});

describe('restrictions of a user', () => {
  it('lists them with which are active now, and refuses an unknown user', async () => {
    const answer = await restrictions(dina(), 102);
    expect(answer.data).toMatchObject({ userId: 102, username: 'ar***s', activeScopes: ['POSTING'] });
    expect(answer.data.data.map((item) => [item.scope, item.active, item.revokedAt !== null])).toEqual([['POSTING', true, false], ['COMMENTING', false, true]]);
    expect((await restrictions(dina(), 101)).data.activeScopes).toEqual([]);
    expect(await restrictions(dina(), 424242)).toMatchObject({ status: 404, code: 'USER_NOT_FOUND' });
    expect(await restrictions(dina(), 'x')).toMatchObject({ status: 400 });
  });

  it('grants one (until revoked, or for some days), refuses a staff member as the target, and bad bodies', async () => {
    const forever = await restrict(dina(), 1, { scope: 'COMMENTING', reason: REASON });
    expect(forever).toMatchObject({ status: 201, data: { scope: 'COMMENTING', endsAt: null, active: true, decidedBy: 'HUMAN', sourceActionId: null } });
    expect((await restrictions(dina(), 1)).data.activeScopes).toEqual(['COMMENTING']);
    expect((await restrict(dina(), 101, { scope: 'POSTING', reason: REASON, durationDays: 2 })).data.endsAt).not.toBeNull();
    expect(await restrict(dina(), 901, { scope: 'POSTING', reason: REASON })).toMatchObject({ status: 409, code: 'NOT_A_CUSTOMER' });
    expect(await restrict(dina(), 424242, { scope: 'POSTING', reason: REASON })).toMatchObject({ status: 404, code: 'USER_NOT_FOUND' });
    for (const body of [{ scope: 'ACCOUNT_ACCESS', reason: REASON }, { scope: 'POSTING' }, { scope: 'POSTING', reason: REASON, durationDays: 400 }, { scope: 'POSTING', reason: REASON, userId: 2 }]) expect(await restrict(dina(), 1, body)).toMatchObject({ status: 400 });
    expect(staffModerationWritesForTests()).toBe(2);
  });

  it('revokes only the restriction named: an active one once, then ALREADY_REVOKED; an ended one is RESTRICTION_NOT_ACTIVE; an unknown one is 404', async () => {
    const before = (await restrictions(dina(), 102)).data.data;
    const active = before.find((item) => item.active);
    const done = await revoke(dina(), active.restrictionId, { reason: REASON });
    expect(done).toMatchObject({ status: 201, data: { restrictionId: active.restrictionId, active: false, revokeReason: REASON } });
    expect((await restrictions(dina(), 102)).data.data.find((item) => item.scope === 'COMMENTING')).toEqual(before.find((item) => item.scope === 'COMMENTING'));
    expect(await revoke(dina(), active.restrictionId, { reason: REASON })).toMatchObject({ status: 409, code: 'ALREADY_REVOKED' });
    const ended = (await restrictions(dina(), 101)).data.data[0];
    expect(await revoke(dina(), ended.restrictionId, { reason: REASON })).toMatchObject({ status: 409, code: 'RESTRICTION_NOT_ACTIVE' });
    expect(await revoke(dina(), 424242, { reason: REASON })).toMatchObject({ status: 404, code: 'RESTRICTION_NOT_FOUND' });
    expect(await revoke(dina(), active.restrictionId, { reason: 'x' })).toMatchObject({ status: 400 });
    expect(await revoke(dina(), active.restrictionId, { reason: REASON, scope: 'POSTING' })).toMatchObject({ status: 400 });
    expect(staffModerationWritesForTests()).toBe(1);
  });
});

describe('what the customer can and cannot read after all this', () => {
  it('never an internal field: no reporter, no report text, no flag, no moderator, in any customer answer', async () => {
    const raka = signIn('raka_demo');
    const reporter = newCustomer('pelapor_a');
    expect((await outcome(client.post('/posts/204/reports', { revisionNo: 1, reasonCode: 'SPAM', detail: SECRET }, as(reporter.token)))).status).toBe(201);
    const item = (await queue(dina())).data.data.find((entry) => entry.postId === 204);
    expect(item).toMatchObject({ postRevisionId: 204001, openReports: 1 });
    const seen = (await revision(dina(), 204001)).data.reports[0];
    expect(seen).toMatchObject({ detail: SECRET, reporter: { userId: reporter.userId, username: 'pe***a' } });
    const decided = await decide(dina(), 204001, { action: 'HIDE', reason: `Alasan untuk penulis ${SECRET}` });
    expect(decided.status).toBe(201);
    const customerSide = [
      await outcome(client.get('/posts/204', as(raka.token))),
      await outcome(client.get('/feed', { ...as(raka.token), query: { pageSize: 50 } })),
      await outcome(client.get('/posts/204', as(reporter.token))),
      await outcome(client.get('/posts/204/replies', as(raka.token))),
      await outcome(client.get('/me/profile', as(raka.token))),
      await outcome(client.get('/notifications', as(raka.token))),
    ];
    const text = JSON.stringify(customerSide.map((answer) => [answer.status, answer.data]));
    for (const forbidden of ['reporter', 'reportId', 'pelapor_a', 'detectorCode', 'moderatorUsername', 'moderator_dina', 'moderatorUserId', 'reportReasons', 'authorRestrictions']) expect(text, forbidden).not.toContain(forbidden);
    expect(customerSide[0].data.moderation).toMatchObject({ action: 'HIDE', decidedBy: 'HUMAN' }); // the author is shown the decision and its reason, as the contract says
    expect(customerSide[2]).toMatchObject({ status: 404 }); // another customer does not see a hidden post
  });

  it('the author is notified at once (the demo customer): the text names the outcome, never the reason; a KEEP that changes nothing tells nothing; a restriction and a warning too', async () => {
    const raka = signIn('raka_demo').token;
    const read = async () => (await outcome(client.get('/notifications', as(raka)))).data.data;
    const before = (await read()).length;
    await decide(dina(), 204001, { action: 'KEEP', reason: REASON });
    expect(await read()).toHaveLength(before);
    await decide(dina(), 204001, { action: 'WARN', reason: `Peringatan ${SECRET}` });
    await decide(dina(), 204001, { action: 'HIDE', reason: `Disembunyikan ${SECRET}` });
    const added = (await read()).filter((item) => item.type === 'CONTENT_MODERATED');
    expect(added.map((item) => item.title).sort()).toEqual(['Peringatan dari moderator', 'Postingan Anda disembunyikan']);
    for (const item of added) expect(item).toMatchObject({ category: 'COMMUNITY', deepLink: '/posts/204', readAt: null });
    expect(JSON.stringify(added)).not.toContain(SECRET);
    const another = (await decide(dina(), 202001, { action: 'WARN', reason: REASON })).status;
    expect(another).toBe(201);
    expect((await read()).filter((item) => item.type === 'CONTENT_MODERATED')).toHaveLength(2); // the mock's notifications belong to the demo customer alone
  });

  it('a refused decision makes no notification and no change', async () => {
    const raka = signIn('raka_demo').token;
    await decide(dina(), 204001, { action: 'REMOVE', reason: REASON });
    const count = (await outcome(client.get('/notifications', as(raka)))).data.data.length;
    expect(await decide(dina(), 204001, { action: 'HIDE', reason: REASON })).toMatchObject({ status: 409 });
    expect((await outcome(client.get('/notifications', as(raka)))).data.data).toHaveLength(count);
  });
});

describe('a write whose answer is lost still happened exactly once', () => {
  it('lost: the decision is committed, the client sees a network failure; one decision exists; a read shows it', async () => {
    setStaffModerationFaultForTests('lost');
    expect(await decide(dina(), 202001, { action: 'WARN', reason: REASON })).toMatchObject({ status: 'network' });
    expect(staffModerationWritesForTests()).toBe(1);
    expect((await revision(dina(), 202001)).data.actions).toHaveLength(1);
  });

  it('error500 and garbage: committed too; the answer carries no internal text', async () => {
    setStaffModerationFaultForTests('error500');
    const failed = await restrict(dina(), 1, { scope: 'POSTING', reason: REASON });
    expect(failed.status).toBe(500);
    setStaffModerationFaultForTests('garbage');
    expect((await restrict(dina(), 1, { scope: 'COMMENTING', reason: REASON })).data).toEqual({ unexpected: true });
    expect(staffModerationWritesForTests()).toBe(2);
    expect((await restrictions(dina(), 1)).data.activeScopes.sort()).toEqual(['COMMENTING', 'POSTING']);
  });
});
