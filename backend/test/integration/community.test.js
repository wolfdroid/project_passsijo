/**
 * Slice D1 on Oracle: public profiles, posts with revisions, automated screening, reports bound to
 * an exact revision, moderator decisions, time-bound restrictions, replies, blocks, reactions and
 * the community notifications. Run with `npm run test:integration` (needs PASSSIJO_TEST, see
 * oracleTestApp.js).
 *
 * The feed is shared by every test run, so the checks look for this run's own posts instead of
 * expecting an exact feed.
 */
import { randomUUID } from 'node:crypto';
import { createStaffProvisioning } from '../../src/modules/identity/staffProvisioning.js';
import { auditRepository } from '../../src/modules/ops/audit.repository.js';
import { createFixedClock } from '../../src/shared/clock.js';
import { maskUsername } from '../../src/shared/text.js';
import { addSeconds, toDbTimestamp } from '../../src/shared/time.js';
import { createNotificationHandlers } from '../../src/workerJobs.js';
import { apiClient, createOracleTestApp, describeOracle, newCustomer } from '../helpers/oracleTestApp.js';
import { signIn } from '../helpers/signIn.js';

const provisionStaffUser = createStaffProvisioning({ auditRepository });

describeOracle('Slice D1 community and moderation on Oracle', () => {
  let app;
  let db;
  let close;
  let services;
  let moderator;

  beforeAll(async () => {
    ({ app, db, close, services } = await createOracleTestApp({ envOverrides: { LOGIN_RATE_LIMIT_PER_15_MIN: '1000' } }));
    const username = `it.mod.${Date.now().toString(36)}`;
    const password = `moderator-${randomUUID()}`;
    const passwordHash = await services.passwords.hash(password);
    await db.withTransaction((c) =>
      provisionStaffUser(c, { username, email: `${username}@it.bions.test`, passwordHash, roleCodes: ['MODERATOR'], reason: 'Integration test moderator', now: toDbTimestamp(new Date()), correlationId: `it-${username}`, operator: 'jest' }),
    );
    const login = await signIn(app, { username, password });
    moderator = { userId: login.body.user.userId, api: apiClient(app, login.body.accessToken) };
  });

  afterAll(async () => {
    await close?.();
  });

  /** A new customer with a public profile (handle of digits only, so never a reserved word). */
  async function member() {
    const user = await newCustomer(app, { acceptTerms: false });
    const api = apiClient(app, user.accessToken);
    const handle = `it_${Date.now()}${Math.floor(Math.random() * 1e6)}`.slice(0, 30);
    await api.put('/api/v1/me/profile', { handle, displayName: `Tester ${handle.slice(-4)}` }).expect(201);
    return { ...user, api, handle };
  }

  const analysis = (extra = {}) => ({
    title: 'BNSA kuartal III',
    body: 'Laba BNSA naik 11% dan NPL membaik (simulasi).',
    thesis: 'Kualitas aset membaik',
    riskStatement: 'Suku bunga bisa menekan NIM',
    conflictDisclosure: 'Tidak memiliki saham BNSA',
    topics: [],
    symbols: ['BNSA'],
    ...extra,
  });

  /** Delivers this post's outbox events to the notification handlers, as the worker would. */
  async function deliverEvents(postId) {
    const events = await db.withConnection((c) =>
      c.execute(
        `SELECT event_type, dedupe_key, payload FROM bns_outbox_event
          WHERE aggregate_type = 'community_post' AND aggregate_key = :id AND status = 'PENDING' ORDER BY outbox_event_id`,
        { id: String(postId) },
      ),
    );
    const handlers = createNotificationHandlers({ db, clock: { now: () => new Date() } });
    for (const row of events.rows) await handlers[row.EVENT_TYPE]({ eventType: row.EVENT_TYPE, dedupeKey: row.DEDUPE_KEY, payload: JSON.parse(row.PAYLOAD) });
    return events.rows.map((r) => r.EVENT_TYPE);
  }

  const feedIds = async (api, query = '') => (await api.get(`/api/v1/feed?pageSize=100${query}`).expect(200)).body.data.map((p) => p.postId);

  test('profiles: one per customer, unique handles, nothing private in the public view', async () => {
    const user = await newCustomer(app, { acceptTerms: false });
    const api = apiClient(app, user.accessToken);
    expect((await api.get('/api/v1/me/profile').expect(404)).body.error.code).toBe('PROFILE_NOT_FOUND');
    expect((await api.post('/api/v1/posts', analysis()).expect(409)).body.error.code).toBe('PROFILE_REQUIRED');

    const handle = `it_${Date.now()}`;
    const created = await api.put('/api/v1/me/profile', { handle, displayName: 'Budi <b>Tester</b>', bio: 'Belajar saham.' }).expect(201);
    expect(created.headers.location).toBe(`/api/v1/profiles/${handle}`);
    const changed = await api.put('/api/v1/me/profile', { handle, displayName: 'Budi Tester', bio: null }).expect(200);
    expect(changed.body).toEqual(expect.objectContaining({ handle, displayName: 'Budi Tester', bio: null, badge: 'NONE' }));

    const other = await member();
    expect((await other.api.put('/api/v1/me/profile', { handle, displayName: 'Copy' }).expect(409)).body.error.code).toBe('HANDLE_TAKEN');
    expect((await other.api.put('/api/v1/me/profile', { handle: 'bions_official', displayName: 'Fake' }).expect(400)).body.error.code).toBe('HANDLE_NOT_ALLOWED');

    const seen = (await other.api.get(`/api/v1/profiles/${handle}`).expect(200)).body;
    expect(seen).toEqual(expect.objectContaining({ handle, isMe: false, stats: { followers: 0, following: 0, posts: 0 } }));
    expect(JSON.stringify(seen)).not.toMatch(/userId|accountId|username/);
    // Staff have no profile and cannot write in the community.
    expect((await moderator.api.put('/api/v1/me/profile', { handle: 'it_moderator', displayName: 'Mod' }).expect(403)).body.error.code).toBe('CUSTOMERS_ONLY');
  });

  test('posts: published at once, plain text kept as typed, edits add revisions, a stale edit loses', async () => {
    const author = await member();
    const reader = await member();
    const created = await author.api.post('/api/v1/posts', analysis({ body: 'Laba naik <script>alert(1)</script>', topics: ['perbankan'] })).expect(201);
    const post = created.body;
    expect(post).toEqual(
      expect.objectContaining({ status: 'PUBLISHED', revisionNo: 1, edited: false, isMine: true, textFormat: 'PLAIN', symbols: ['BNSA'], moderation: null }),
    );
    expect(post.content.body).toBe('Laba naik <script>alert(1)</script>');
    expect(post.topics.map((t) => t.slug)).toEqual(['perbankan']);
    expect(await feedIds(reader.api)).toContain(post.postId);
    expect(await feedIds(reader.api, '&topic=perbankan')).toContain(post.postId);
    const asReader = (await reader.api.get(`/api/v1/posts/${post.postId}`).expect(200)).body;
    expect(asReader).not.toHaveProperty('moderation');
    expect(asReader.isMine).toBe(false);

    // Two edits from revision 1 at the same moment: one wins, the other must reload.
    const tries = await Promise.all(
      // topics: undefined is left out of the JSON, so the edit keeps the topics
      ['Laba naik 11,0% (dikoreksi).', 'Laba naik 12%.'].map((body) => author.api.put(`/api/v1/posts/${post.postId}`, { ...analysis({ body, topics: undefined }), expectedRevisionNo: 1 })),
    );
    expect(tries.map((r) => r.status).sort()).toEqual([200, 409]);
    const lost = tries.find((r) => r.status === 409);
    expect(lost.body.error).toEqual(expect.objectContaining({ code: 'REVISION_CONFLICT', details: { currentRevisionNo: 2 } }));

    const revisions = (await reader.api.get(`/api/v1/posts/${post.postId}/revisions`).expect(200)).body;
    expect(revisions.currentRevisionNo).toBe(2);
    expect(revisions.data.map((r) => r.content.body)[0]).toBe('Laba naik <script>alert(1)</script>');
    expect((await reader.api.put(`/api/v1/posts/${post.postId}`, { ...analysis(), expectedRevisionNo: 2 }).expect(403)).body.error.code).toBe('NOT_YOUR_POST');
    const edited = (await reader.api.get(`/api/v1/posts/${post.postId}`).expect(200)).body;
    expect(edited).toEqual(expect.objectContaining({ revisionNo: 2, edited: true }));
    expect(edited.topics.map((t) => t.slug)).toEqual(['perbankan']);
  });

  test('screening holds a guaranteed-profit promise for a moderator; KEEP needs the current revision', async () => {
    const author = await member();
    const reader = await member();
    const held = (await author.api.post('/api/v1/posts', analysis({ title: 'SURY', body: 'SURY pasti naik 3x lipat minggu depan!' })).expect(201)).body;
    expect(held.status).toBe('HELD_FOR_REVIEW');
    expect(held.moderation).toEqual(expect.objectContaining({ action: 'HIDE', decidedBy: 'SYSTEM', revisionNo: 1 }));
    expect(await feedIds(reader.api)).not.toContain(held.postId);
    expect((await reader.api.get(`/api/v1/posts/${held.postId}`).expect(404)).body.error.code).toBe('POST_NOT_FOUND');
    expect(await deliverEvents(held.postId)).toEqual(['community.moderated']);
    const notes = (await author.api.get('/api/v1/notifications').expect(200)).body.data;
    expect(notes[0]).toEqual(expect.objectContaining({ type: 'CONTENT_MODERATED', title: 'Postingan Anda sedang ditinjau', deepLink: `/posts/${held.postId}` }));

    const queue = (await moderator.api.get('/api/v1/staff/moderation/queue?pageSize=100').expect(200)).body.data;
    const item = queue.find((q) => q.postId === held.postId);
    expect(item).toEqual(expect.objectContaining({ postStatus: 'HELD_FOR_REVIEW', isCurrentRevision: true, flags: [{ reasonCode: 'GUARANTEED_PROFIT', detectorCode: 'SIM-GUARANTEE' }] }));
    const detail = (await moderator.api.get(`/api/v1/staff/moderation/revisions/${item.postRevisionId}`).expect(200)).body;
    expect(detail.flags[0]).toEqual(expect.objectContaining({ detectorCode: 'SIM-GUARANTEE', score: 0.95, evidence: { field: 'body', phrase: 'pasti naik' } }));
    expect(detail.actions).toEqual([expect.objectContaining({ action: 'HIDE', actorType: 'SYSTEM', policyVersion: 'SIM-MOD-1.0' })]);
    expect(detail.author.handle).toBe(author.handle);

    // The author edits the claim away while it waits: the post stays held, and the old revision
    // can no longer be approved.
    await author.api.put(`/api/v1/posts/${held.postId}`, { ...analysis({ title: 'SURY', body: 'SURY menarik, tetapi ada risiko.' }), expectedRevisionNo: 1 }).expect(200);
    const stale = await moderator.api.post(`/api/v1/staff/moderation/revisions/${item.postRevisionId}/actions`, { action: 'KEEP', reason: 'Tidak melanggar kebijakan.' }).expect(409);
    expect(stale.body.error).toEqual(expect.objectContaining({ code: 'REVISION_NOT_CURRENT', details: { currentRevisionNo: 2 } }));
    const current = (await moderator.api.get('/api/v1/staff/moderation/queue?pageSize=100').expect(200)).body.data.find((q) => q.postId === held.postId);
    expect(current.revisionNo).toBe(2);
    const kept = await moderator.api.post(`/api/v1/staff/moderation/revisions/${current.postRevisionId}/actions`, { action: 'KEEP', reason: 'Klaim sudah diperbaiki penulis.' }).expect(201);
    expect(kept.body).toEqual(expect.objectContaining({ action: 'KEEP', postStatus: 'PUBLISHED', revisionNo: 2 }));
    expect(await feedIds(reader.api)).toContain(held.postId);
  });

  test('reports bind the revision the reader saw; HIDE closes them, is audited and tells the author', async () => {
    const author = await member();
    const [alice, bob] = [await member(), await member()];
    const post = (await author.api.post('/api/v1/posts', analysis({ body: 'Gabung grup VIP kami untuk sinyal harian.' })).expect(201)).body;
    expect(post.status).toBe('PUBLISHED'); // one weaker hit: flagged, not held

    const report = await alice.api.post(`/api/v1/posts/${post.postId}/reports`, { revisionNo: 1, reasonCode: 'MANIPULATION', detail: 'Ajakan grup berbayar.' }).expect(201);
    expect(report.body).toEqual(expect.objectContaining({ revisionNo: 1, status: 'OPEN' }));
    expect((await alice.api.post(`/api/v1/posts/${post.postId}/reports`, { revisionNo: 1, reasonCode: 'SPAM' }).expect(409)).body.error.code).toBe('ALREADY_REPORTED');
    expect((await author.api.post(`/api/v1/posts/${post.postId}/reports`, { revisionNo: 1, reasonCode: 'SPAM' }).expect(409)).body.error.code).toBe('CANNOT_REPORT_OWN_POST');
    expect((await bob.api.post(`/api/v1/posts/${post.postId}/reports`, { revisionNo: 9, reasonCode: 'SPAM' }).expect(404)).body.error.code).toBe('REVISION_NOT_FOUND');

    // The author edits after the report; Bob reports the new text too.
    await author.api.put(`/api/v1/posts/${post.postId}`, { ...analysis({ body: 'Diskusi BNSA, tanpa ajakan apa pun.' }), expectedRevisionNo: 1 }).expect(200);
    await bob.api.post(`/api/v1/posts/${post.postId}/reports`, { revisionNo: 2, reasonCode: 'OTHER' }).expect(201);

    const queue = (await moderator.api.get('/api/v1/staff/moderation/queue?pageSize=100').expect(200)).body.data.filter((q) => q.postId === post.postId);
    const first = queue.find((q) => q.revisionNo === 1);
    expect(first).toEqual(expect.objectContaining({ isCurrentRevision: false, openReports: 1, reportReasons: ['MANIPULATION'] }));
    const detail = (await moderator.api.get(`/api/v1/staff/moderation/revisions/${first.postRevisionId}`).expect(200)).body;
    expect(detail.content.body).toBe('Gabung grup VIP kami untuk sinyal harian.');
    expect(detail.reports).toEqual([expect.objectContaining({ reportId: report.body.reportId, reasonCode: 'MANIPULATION' })]);
    // A report on another revision cannot be linked to this decision.
    const other = queue.find((q) => q.revisionNo === 2);
    const otherReportId = (await moderator.api.get(`/api/v1/staff/moderation/revisions/${other.postRevisionId}`).expect(200)).body.reports[0].reportId;
    await moderator.api.post(`/api/v1/staff/moderation/revisions/${first.postRevisionId}/actions`, { action: 'HIDE', reason: 'Ajakan grup VIP berbayar.', reportId: otherReportId }).expect(400);

    const hidden = await moderator.api.post(`/api/v1/staff/moderation/revisions/${first.postRevisionId}/actions`, { action: 'HIDE', reason: 'Ajakan grup VIP berbayar.' }).expect(201);
    expect(hidden.body).toEqual(expect.objectContaining({ postStatus: 'HIDDEN', reportId: report.body.reportId }));
    expect(hidden.body.closedReportIds.sort()).toEqual([report.body.reportId, otherReportId].sort());
    expect((await alice.api.get(`/api/v1/posts/${post.postId}`).expect(404)).body.error.code).toBe('POST_NOT_FOUND');
    const own = (await author.api.get(`/api/v1/posts/${post.postId}`).expect(200)).body;
    expect(own).toEqual(expect.objectContaining({ status: 'HIDDEN', moderation: expect.objectContaining({ action: 'HIDE', reason: 'Ajakan grup VIP berbayar.', decidedBy: 'HUMAN', revisionNo: 1 }) }));
    expect((await author.api.put(`/api/v1/posts/${post.postId}`, { ...analysis(), expectedRevisionNo: 2 }).expect(409)).body.error.code).toBe('POST_NOT_EDITABLE');
    expect((await moderator.api.get('/api/v1/staff/moderation/queue?pageSize=100').expect(200)).body.data.some((q) => q.postId === post.postId)).toBe(false);

    const audit = await db.withConnection((c) =>
      c.execute("SELECT actor_user_id, metadata_redacted FROM bns_audit_event WHERE action = 'MODERATION_DECISION' AND resource_key = :id", { id: String(first.postRevisionId) }),
    );
    expect(audit.rows).toHaveLength(1);
    expect(Number(audit.rows[0].ACTOR_USER_ID)).toBe(moderator.userId);
    expect(JSON.parse(audit.rows[0].METADATA_REDACTED)).toEqual(expect.objectContaining({ action: 'HIDE', before: { status: 'PUBLISHED' }, after: { status: 'HIDDEN' } }));
    expect(audit.rows[0].METADATA_REDACTED).not.toMatch(/grup VIP kami/);

    expect(await deliverEvents(post.postId)).toEqual(['community.moderated']);
    const notes = (await author.api.get('/api/v1/notifications').expect(200)).body.data;
    expect(notes[0]).toEqual(expect.objectContaining({ type: 'CONTENT_MODERATED', title: 'Postingan Anda disembunyikan' }));
    expect(notes[0].body).not.toMatch(/VIP/);

    await moderator.api.post(`/api/v1/staff/moderation/revisions/${first.postRevisionId}/actions`, { action: 'REMOVE', reason: 'Pelanggaran berulang.' }).expect(201);
    expect((await moderator.api.post(`/api/v1/staff/moderation/revisions/${first.postRevisionId}/actions`, { action: 'KEEP', reason: 'Dipulihkan.' }).expect(409)).body.error.code).toBe('POST_REMOVED');
  });

  test('KEEP on an older revision of a published post dismisses its reports and changes nothing else', async () => {
    // Before the fix KEEP was refused on any older revision, so such reports could only be closed
    // by WARN, RESTRICT, HIDE or REMOVE.
    const author = await member();
    const reader = await member();
    const post = (await author.api.post('/api/v1/posts', analysis({ body: 'Catatan BNSA: volume naik minggu ini.' })).expect(201)).body;
    expect(post.status).toBe('PUBLISHED');
    const report = (await reader.api.post(`/api/v1/posts/${post.postId}/reports`, { revisionNo: 1, reasonCode: 'OTHER', detail: 'Kurang jelas.' }).expect(201)).body;
    await author.api.put(`/api/v1/posts/${post.postId}`, { ...analysis({ body: 'Catatan BNSA: volume naik, ini bukan saran.' }), expectedRevisionNo: 1 }).expect(200);

    const old = (await moderator.api.get('/api/v1/staff/moderation/queue?pageSize=100').expect(200)).body.data.find((q) => q.postId === post.postId);
    expect(old).toEqual(expect.objectContaining({ revisionNo: 1, isCurrentRevision: false, openReports: 1 }));
    const kept = await moderator.api.post(`/api/v1/staff/moderation/revisions/${old.postRevisionId}/actions`, { action: 'KEEP', reason: 'Tidak melanggar kebijakan.' }).expect(201);
    expect(kept.body).toEqual(expect.objectContaining({ action: 'KEEP', postStatus: 'PUBLISHED', revisionNo: 1, closedReportIds: [report.reportId] }));

    expect((await moderator.api.get('/api/v1/staff/moderation/queue?pageSize=100').expect(200)).body.data.some((q) => q.postId === post.postId)).toBe(false);
    const shown = (await reader.api.get(`/api/v1/posts/${post.postId}`).expect(200)).body;
    expect(shown).toEqual(expect.objectContaining({ status: 'PUBLISHED', revisionNo: 2 }));
    const status = await db.withConnection((c) => c.execute('SELECT status FROM bns_content_report WHERE report_id = :id', { id: report.reportId }));
    expect(status.rows[0].STATUS).toBe('DISMISSED');
  });

  test('a revision the screening held stays out of the public history after a later revision is approved', async () => {
    // Before the fix GET /revisions showed every revision to every reader, so the held text became
    // public as soon as the clean edit was approved, although no moderator ever approved it.
    const author = await member();
    const reader = await member();
    const held = (await author.api.post('/api/v1/posts', analysis({ title: 'SURY', body: 'SURY pasti naik 3x lipat minggu depan!' })).expect(201)).body;
    expect(held.status).toBe('HELD_FOR_REVIEW');
    await author.api.put(`/api/v1/posts/${held.postId}`, { ...analysis({ title: 'SURY', body: 'SURY menarik, tetapi ada risiko.' }), expectedRevisionNo: 1 }).expect(200);
    const queue = (await moderator.api.get('/api/v1/staff/moderation/queue?pageSize=100').expect(200)).body.data;
    const current = queue.find((q) => q.postId === held.postId && q.isCurrentRevision);
    await moderator.api.post(`/api/v1/staff/moderation/revisions/${current.postRevisionId}/actions`, { action: 'KEEP', reason: 'Klaim sudah diperbaiki penulis.' }).expect(201);

    const history = async (who) => (await who.api.get(`/api/v1/posts/${held.postId}/revisions`).expect(200)).body;
    const seen = await history(reader);
    expect(seen).toEqual(expect.objectContaining({ currentRevisionNo: 2 }));
    expect(seen.data.map((r) => r.revisionNo)).toEqual([2]);
    expect(JSON.stringify(seen)).not.toMatch(/pasti naik/);
    expect((await history(author)).data.map((r) => r.revisionNo)).toEqual([1, 2]); // the author still sees everything

    // A moderator who reads revision 1 and keeps it makes it readable again: the latest decision counts.
    const old = (await moderator.api.get(`/api/v1/posts/${held.postId}/revisions`).expect(200)).body.data.map((r) => r.revisionNo);
    expect(old).toEqual([2]); // staff are not the author either; they use the moderation tools
    const detail = await db.withConnection((c) =>
      c.execute('SELECT post_revision_id FROM bns_post_revision WHERE post_id = :postId AND revision_no = 1', { postId: held.postId }),
    );
    await moderator.api.post(`/api/v1/staff/moderation/revisions/${Number(detail.rows[0].POST_REVISION_ID)}/actions`, { action: 'KEEP', reason: 'Sudah ditinjau ulang.' }).expect(201);
    expect((await history(reader)).data.map((r) => r.revisionNo)).toEqual([1, 2]);
  });

  test('restrictions: RESTRICT stops posting but not replying; a revoke or the end time lifts it', async () => {
    const author = await member();
    const reader = await member();
    const post = (await author.api.post('/api/v1/posts', analysis()).expect(201)).body;
    expect((await moderator.api.get(`/api/v1/staff/moderation/users/${author.userId}/restrictions`).expect(200)).body).toEqual(expect.objectContaining({ activeScopes: [], data: [] }));
    await reader.api.post(`/api/v1/posts/${post.postId}/reports`, { revisionNo: 1, reasonCode: 'MISLEADING' }).expect(201);
    const item = (await moderator.api.get('/api/v1/staff/moderation/queue?pageSize=100').expect(200)).body.data.find((q) => q.postId === post.postId);

    await moderator.api.post(`/api/v1/staff/moderation/revisions/${item.postRevisionId}/actions`, { action: 'RESTRICT', reason: 'Klaim menyesatkan berulang.' }).expect(400);
    const restricted = await moderator.api
      .post(`/api/v1/staff/moderation/revisions/${item.postRevisionId}/actions`, { action: 'RESTRICT', reason: 'Klaim menyesatkan berulang.', restriction: { scope: 'POSTING', durationDays: 1 } })
      .expect(201);
    const restrictionId = restricted.body.restriction.restrictionId;
    expect(restricted.body).toEqual(expect.objectContaining({ postStatus: 'PUBLISHED', restriction: expect.objectContaining({ scope: 'POSTING', active: true, sourceActionId: restricted.body.actionId }) }));

    const refused = await author.api.post('/api/v1/posts', analysis()).expect(403);
    expect(refused.body.error).toEqual(expect.objectContaining({ code: 'COMMUNITY_RESTRICTED', details: { scope: 'POSTING', until: restricted.body.restriction.endsAt } }));
    const other = (await reader.api.post('/api/v1/posts', analysis()).expect(201)).body;
    await author.api.post(`/api/v1/posts/${other.postId}/replies`, { body: 'Setuju, terima kasih.', conflictDisclosure: 'Tidak ada' }).expect(201);

    // The end time lifts it by itself: the same data, seen by an API whose clock is a day later.
    const later = await createOracleTestApp({ clock: createFixedClock(addSeconds(new Date(), 25 * 3600)), envOverrides: { LOGIN_RATE_LIMIT_PER_15_MIN: '1000' } });
    try {
      const login = await signIn(later.app, { username: author.username, password: author.password });
      await apiClient(later.app, login.body.accessToken).post('/api/v1/posts', analysis()).expect(201);
    } finally {
      await later.close();
    }

    const list = (await moderator.api.get(`/api/v1/staff/moderation/users/${author.userId}/restrictions`).expect(200)).body;
    expect(list).toEqual(expect.objectContaining({ username: maskUsername(author.username), activeScopes: ['POSTING'] }));
    const revoked = await moderator.api.post(`/api/v1/staff/moderation/restrictions/${restrictionId}/revoke`, { reason: 'Banding diterima tim.' }).expect(201);
    expect(revoked.body).toEqual(expect.objectContaining({ active: false, revokedAt: expect.any(String) }));
    expect((await moderator.api.post(`/api/v1/staff/moderation/restrictions/${restrictionId}/revoke`, { reason: 'Banding diterima tim.' }).expect(409)).body.error.code).toBe('ALREADY_REVOKED');
    await author.api.post('/api/v1/posts', analysis()).expect(201);

    // A restriction without a post, and staff cannot be restricted.
    const comment = await moderator.api.post(`/api/v1/staff/moderation/users/${reader.userId}/restrictions`, { scope: 'COMMENTING', reason: 'Balasan kasar berulang.' }).expect(201);
    expect(comment.body).toEqual(expect.objectContaining({ scope: 'COMMENTING', endsAt: null, active: true }));
    expect((await reader.api.post(`/api/v1/posts/${post.postId}/replies`, { body: 'Halo', conflictDisclosure: 'Tidak ada' }).expect(403)).body.error.code).toBe('COMMUNITY_RESTRICTED');
    expect((await moderator.api.post(`/api/v1/staff/moderation/users/${moderator.userId}/restrictions`, { scope: 'POSTING', reason: 'Tidak berlaku untuk staf.' }).expect(409)).body.error.code).toBe('NOT_A_CUSTOMER');
    await moderator.api.post(`/api/v1/staff/moderation/users/${reader.userId}/restrictions`, { scope: 'ACCOUNT_ACCESS', reason: 'Belum didukung di slice ini.' }).expect(400);
  });

  test('replies, follows, blocks and reactions; a reply tells the author without repeating the text', async () => {
    const author = await member();
    const fan = await member();
    const troll = await member();
    const post = (await author.api.post('/api/v1/posts', analysis()).expect(201)).body;

    await fan.api.put(`/api/v1/profiles/${author.handle}/follow`).expect(200);
    expect((await fan.api.put(`/api/v1/profiles/${author.handle}/follow`).expect(200)).body).toEqual({ handle: author.handle, following: true, followedBy: false, blocking: false });
    expect(await feedIds(fan.api, '&scope=following')).toEqual([post.postId]);
    expect((await fan.api.get(`/api/v1/profiles/${author.handle}`).expect(200)).body.stats).toEqual({ followers: 1, following: 0, posts: 1 });
    expect((await fan.api.put(`/api/v1/profiles/${fan.handle}/follow`).expect(409)).body.error.code).toBe('CANNOT_TARGET_SELF');

    const reply = (await fan.api.post(`/api/v1/posts/${post.postId}/replies`, { body: 'Terima kasih ringkasannya.', conflictDisclosure: 'Tidak ada' }).expect(201)).body;
    expect(reply.parentPostId).toBe(post.postId);
    expect((await fan.api.post(`/api/v1/posts/${reply.postId}/replies`, { body: 'Balasan bertingkat', conflictDisclosure: 'Tidak ada' }).expect(409)).body.error.code).toBe('CANNOT_REPLY_TO_REPLY');
    expect((await author.api.get(`/api/v1/posts/${post.postId}/replies`).expect(200)).body).toEqual(expect.objectContaining({ total: 1 }));
    expect(await deliverEvents(post.postId)).toEqual(['community.replied']);
    const note = (await author.api.get('/api/v1/notifications').expect(200)).body.data[0];
    expect(note).toEqual(expect.objectContaining({ type: 'COMMUNITY_REPLY', deepLink: `/posts/${post.postId}`, body: `@${fan.handle} membalas postingan Anda. Buka aplikasi untuk membacanya.` }));

    await fan.api.put(`/api/v1/posts/${post.postId}/reaction`, { type: 'LIKE' }).expect(200);
    const changed = (await fan.api.put(`/api/v1/posts/${post.postId}/reaction`, { type: 'USEFUL' }).expect(200)).body;
    expect(changed).toEqual({ postId: post.postId, reactions: { LIKE: 0, USEFUL: 1 }, myReaction: 'USEFUL' });
    expect((await fan.api.delete(`/api/v1/posts/${post.postId}/reaction`).expect(200)).body.myReaction).toBeNull();

    // The author blocks the troll: the troll cannot reply, react or follow, and their feeds part.
    await troll.api.put(`/api/v1/profiles/${author.handle}/follow`).expect(200);
    expect((await author.api.put(`/api/v1/profiles/${troll.handle}/block`).expect(200)).body).toEqual({ handle: troll.handle, following: false, followedBy: false, blocking: true });
    expect((await troll.api.post(`/api/v1/posts/${post.postId}/replies`, { body: 'Halo', conflictDisclosure: 'Tidak ada' }).expect(403)).body.error.code).toBe('BLOCKED');
    expect((await troll.api.put(`/api/v1/posts/${post.postId}/reaction`, { type: 'LIKE' }).expect(403)).body.error.code).toBe('BLOCKED');
    expect((await troll.api.put(`/api/v1/profiles/${author.handle}/follow`).expect(403)).body.error.code).toBe('BLOCKED');
    expect(await feedIds(troll.api)).not.toContain(post.postId);
    await author.api.delete(`/api/v1/profiles/${troll.handle}/block`).expect(200);
    expect(await feedIds(troll.api)).toContain(post.postId);
  });

  test('follow lists: who is behind the counts, with my own follow state, and nobody blocked either way', async () => {
    const [author, fan, second, noProfile] = [await member(), await member(), await member(), await newCustomer(app, { acceptTerms: false })];
    const list = async (viewer, handle, name, query = '') => (await viewer.get(`/api/v1/profiles/${handle}/${name}${query}`).expect(200)).body;
    const handles = (body) => body.data.map((person) => person.handle);
    await fan.api.put(`/api/v1/profiles/${author.handle}/follow`).expect(200);
    await second.api.put(`/api/v1/profiles/${author.handle}/follow`).expect(200);
    await author.api.put(`/api/v1/profiles/${second.handle}/follow`).expect(200);

    const followers = await list(author.api, author.handle, 'followers');
    expect(followers).toEqual(expect.objectContaining({ page: 1, pageSize: 20, total: 2 }));
    expect(followers.data[0]).toEqual({ handle: second.handle, displayName: expect.any(String), badge: 'NONE', isMe: false, relation: { handle: second.handle, following: true, followedBy: true, blocking: false } });
    expect(followers.data[1].relation).toEqual({ handle: fan.handle, following: false, followedBy: true, blocking: false });
    expect(handles(await list(author.api, author.handle, 'followers', '?page=2&pageSize=1'))).toEqual([fan.handle]);
    expect(handles(await list(fan.api, author.handle, 'following'))).toEqual([second.handle]);
    expect((await list(fan.api, author.handle, 'followers')).data[1]).toEqual(expect.objectContaining({ handle: fan.handle, isMe: true, relation: null }));
    expect((await list(apiClient(app, noProfile.accessToken), author.handle, 'followers')).data.map((person) => person.relation)).toEqual([null, null]);
    await author.api.get('/api/v1/profiles/tidak_ada_orang/followers').expect(404);

    // The second blocks the fan: each is gone from what the other sees, and the fan sees no list of the second at all.
    await second.api.put(`/api/v1/profiles/${fan.handle}/block`).expect(200);
    expect(await list(fan.api, author.handle, 'followers')).toEqual(expect.objectContaining({ total: 1, data: [expect.objectContaining({ handle: fan.handle })] }));
    expect(handles(await list(second.api, author.handle, 'followers'))).toEqual([second.handle]);
    expect(await list(fan.api, second.handle, 'followers')).toEqual(expect.objectContaining({ total: 0, data: [] }));
    expect((await list(author.api, author.handle, 'followers')).total).toBe(2);
  });

  test('the hourly limit and the COMMUNITY_POSTING switch', async () => {
    const author = await member();
    const results = [];
    for (let i = 0; i < 11; i += 1) results.push((await author.api.post('/api/v1/posts', analysis({ body: `Catatan harian ${i}` }))).status);
    expect(results).toEqual([...Array(10).fill(201), 429]);

    const other = await member();
    await services.serviceControls.changeControl({ actorUserId: moderator.userId, serviceCode: 'COMMUNITY_POSTING', action: 'DISABLE', reason: 'Integration test pause', expiresAt: null });
    try {
      expect((await other.api.post('/api/v1/posts', analysis()).expect(503)).body.error.code).toBe('SERVICE_PAUSED');
      expect((await other.api.get('/api/v1/feed').expect(200)).body.data).toEqual(expect.any(Array)); // reading goes on
    } finally {
      await services.serviceControls.changeControl({ actorUserId: moderator.userId, serviceCode: 'COMMUNITY_POSTING', action: 'ENABLE', reason: 'Integration test resume' });
    }
    await other.api.post('/api/v1/posts', analysis()).expect(201);
  });
});
