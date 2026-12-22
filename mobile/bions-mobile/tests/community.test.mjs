import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.EXPO_PUBLIC_API_BASE_URL = 'http://api.test';
const { useAuthStore } = await import('../src/store/useAuthStore.js');
const { useCommunityStore } = await import('../src/store/useCommunityStore.js');
const community = await import('../src/services/communityService.js');
const u = await import('../src/utils/community.js');
const { isUncertainSend, errorMessage } = await import('../src/utils/errors.js');
const { store } = await import('./support/stub-secure-store.mjs');

const realFetch = globalThis.fetch;
let calls;
const json = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status });
const fail = (status, code) => json(status, { error: { code, message: code, requestId: 'req-1' } });
function fakeFetch(handler) {
  globalThis.fetch = async (url, init) => {
    const path = String(url).replace('http://api.test/api/v1', '');
    calls.push({
      path,
      method: init.method,
      headers: init.headers,
      body: init.body ? JSON.parse(init.body) : undefined,
    });
    return handler(path, init);
  };
}

beforeEach(() => {
  calls = [];
  useAuthStore.setState({ status: 'signedIn', accessToken: 'tok', user: { userId: 1, username: 'sim.budi' } });
  useCommunityStore.getState().reset();
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const NOW = Date.parse('2026-12-17T07:00:00Z');

test('relative time and post time lines follow frame C1/C2 wording', () => {
  assert.equal(u.relativeTime('2026-12-17T06:59:30Z', NOW), 'Baru saja');
  assert.equal(u.relativeTime('2026-12-17T06:15:00Z', NOW), '45 menit lalu');
  assert.equal(u.relativeTime('2026-12-17T05:00:00Z', NOW), '2 jam lalu');
  assert.equal(u.relativeTime('2026-12-15T05:00:00Z', NOW), '15 Des 2026');
  assert.equal(u.relativeTime(null, NOW), '');
  const post = { publishedAt: '2026-12-17T02:00:00Z', updatedAt: '2026-12-17T03:00:00Z', edited: true, revisionNo: 2 };
  assert.equal(u.postTimeLine(post, NOW), '5 jam lalu, diedit');
  assert.equal(u.postDetailLine({ ...post, publishedAt: '2026-12-10T05:05:00Z' }), '10 Des 2026, 12.05 WIB, diedit');
  assert.equal(
    u.postDetailLine({ ...post, edited: false, publishedAt: '2026-12-10T05:05:00Z' }),
    '10 Des 2026, 12.05 WIB',
  );
});

test('like label shows count and liked state, moderation states only for the author', () => {
  assert.equal(u.likeLabel({ reactions: { LIKE: 12 }, myReaction: null }), 'Suka (12)');
  assert.equal(u.likeLabel({ reactions: { LIKE: 8 }, myReaction: 'LIKE' }), 'Disukai (8)');
  assert.equal(u.likeLabel({ myReaction: null }), 'Suka (0)');
  assert.equal(u.postModerationState({ status: 'HELD_FOR_REVIEW' }), 'review');
  assert.equal(u.postModerationState({ status: 'HIDDEN' }), 'hidden');
  assert.equal(u.postModerationState({ status: 'REMOVED' }), 'hidden');
  assert.equal(u.postModerationState({ status: 'PUBLISHED' }), null);
});

test('compose check: body 1..1000 code points, disclosure required', () => {
  assert.equal(u.countChars('😀😀'), 2, 'an emoji counts as one character, like the server');
  assert.deepEqual(u.checkCompose({ body: 'Halo', disclosure: 'Tidak memiliki saham' }), {});
  const empty = u.checkCompose({ body: '   ', disclosure: ' ' });
  assert.ok(empty.body && empty.disclosure);
  assert.ok(u.checkCompose({ body: 'a'.repeat(1001), disclosure: 'x' }).body.includes('1.000'));
  assert.deepEqual(u.checkCompose({ body: 'a'.repeat(1000), disclosure: 'x' }), {});
});

test('profile check mirrors server handle rules', () => {
  assert.deepEqual(u.checkProfile({ handle: 'budi_belajar', displayName: 'Budi' }), {});
  assert.ok(u.checkProfile({ handle: 'Bu', displayName: 'Budi' }).handle);
  assert.ok(u.checkProfile({ handle: 'budi.sim', displayName: 'Budi' }).handle, 'dots are not allowed');
  assert.ok(u.checkProfile({ handle: 'admin_budi', displayName: 'Budi' }).handle.includes('resmi'));
  assert.ok(u.checkProfile({ handle: 'mybionsx', displayName: 'Budi' }).handle, 'reserved part anywhere');
  assert.ok(u.checkProfile({ handle: 'budi_1', displayName: '  ' }).displayName);
  assert.equal(u.suggestHandle('sim.budi'), 'sim_budi');
});

test('report reasons map to API codes; private data goes as OTHER with detail', () => {
  const codes = [
    'MISLEADING',
    'SPAM',
    'GUARANTEED_PROFIT',
    'MANIPULATION',
    'SUSPECTED_INSIDER_INFORMATION',
    'ABUSE',
    'IMPERSONATION',
    'OTHER',
  ];
  for (const reason of u.REPORT_REASONS) assert.ok(codes.includes(reason.code), reason.code);
  const privacy = u.REPORT_REASONS.find((reason) => reason.key === 'privacy');
  assert.deepEqual([privacy.code, privacy.detail], ['OTHER', 'Membagikan data pribadi']);
});

test('feed query, post body, like PUT/DELETE, report body', async () => {
  fakeFetch((path, init) => {
    if (path.startsWith('/feed')) return json(200, { data: [], page: 2, pageSize: 20, total: 0 });
    if (path === '/posts') return json(201, { postId: 9, status: 'HELD_FOR_REVIEW' });
    if (path === '/posts/9/reaction')
      return json(200, {
        postId: 9,
        reactions: { LIKE: 1, USEFUL: 0 },
        myReaction: init.method === 'PUT' ? 'LIKE' : null,
      });
    if (path === '/posts/9/reports') return json(201, { reportId: 1 });
    return fail(404, 'NOT_FOUND');
  });
  await community.getFeed({ scope: 'following', page: 2 });
  assert.equal(calls[0].path, '/feed?scope=following&page=2&pageSize=20');

  const created = await community.createPost({ body: 'Halo', conflictDisclosure: 'Tidak ada', symbols: ['DEMO-A'] });
  assert.equal(created.status, 'HELD_FOR_REVIEW');
  assert.equal(calls[1].method, 'POST');
  assert.deepEqual(calls[1].body, { body: 'Halo', conflictDisclosure: 'Tidak ada', symbols: ['DEMO-A'] });
  assert.equal(calls[1].headers['Idempotency-Key'], undefined, 'POST /posts has no idempotency key in OpenAPI');

  assert.equal((await community.setLike(9, true)).myReaction, 'LIKE');
  assert.deepEqual([calls[2].method, calls[2].body], ['PUT', { type: 'LIKE' }]);
  assert.equal((await community.setLike(9, false)).myReaction, null);
  assert.equal(calls[3].method, 'DELETE');

  await community.reportPost(9, { revisionNo: 2, reasonCode: 'SPAM', detail: null });
  assert.deepEqual(calls[4].body, { revisionNo: 2, reasonCode: 'SPAM', detail: null });
});

test('getMyProfile: 404 means "no profile yet", other errors are thrown', async () => {
  fakeFetch(() => fail(404, 'PROFILE_NOT_FOUND'));
  assert.equal(await community.getMyProfile(), null);
  fakeFetch(() => fail(503, 'SERVICE_PAUSED'));
  await assert.rejects(community.getMyProfile(), { code: 'SERVICE_PAUSED' });
});

test('profile store: none → ready after save; held posts tracked and cleared on logout', async () => {
  fakeFetch(() => fail(404, 'PROFILE_NOT_FOUND'));
  await useCommunityStore.getState().loadProfile();
  assert.equal(useCommunityStore.getState().status, 'none');
  useCommunityStore.getState().setProfile({ handle: 'budi_1', displayName: 'Budi' });
  assert.equal(useCommunityStore.getState().status, 'ready');

  useCommunityStore.getState().addHeldPost(5);
  useCommunityStore.getState().addHeldPost(6);
  useCommunityStore.getState().addHeldPost(5);
  assert.deepEqual(useCommunityStore.getState().heldPostIds, [5, 6]);
  useCommunityStore.getState().dropHeldPosts([6]);
  assert.deepEqual(useCommunityStore.getState().heldPostIds, [5]);

  useAuthStore.setState({ status: 'signedOut' });
  assert.deepEqual(useCommunityStore.getState().heldPostIds, []);
  assert.equal(useCommunityStore.getState().profile, null);
});

test('a post is never re-sent automatically after TOKEN_EXPIRED; a like (PUT) is', async () => {
  store.set('bions.refreshToken', 'rt0');
  let refreshed = 0;
  fakeFetch((path, init) => {
    if (path === '/auth/refresh') {
      refreshed += 1;
      return json(200, { accessToken: `new${refreshed}`, refreshToken: `rt${refreshed}`, user: { userId: 1 } });
    }
    if (path === '/me') return json(200, { userId: 1 });
    if (init.headers.Authorization === 'Bearer tok') return fail(401, 'TOKEN_EXPIRED');
    if (path === '/posts') return json(201, { postId: 1, status: 'PUBLISHED' });
    return json(200, { postId: 9, reactions: { LIKE: 1 }, myReaction: 'LIKE' });
  });
  await assert.rejects(community.createPost({ body: 'x', conflictDisclosure: 'y' }), { code: 'SESSION_REFRESHED' });
  assert.equal(calls.filter((call) => call.path === '/posts').length, 1, 'POST sent once');

  useAuthStore.setState({ accessToken: 'tok' });
  calls = [];
  await community.setLike(9, true);
  assert.equal(calls.filter((call) => call.path === '/posts/9/reaction').length, 2, 'PUT retried once with new token');
});

test('uncertain send: timeout, network and 5xx (not 503) may have been saved', () => {
  assert.equal(isUncertainSend({ code: 'TIMEOUT' }), true);
  assert.equal(isUncertainSend({ code: 'NETWORK_ERROR' }), true);
  assert.equal(isUncertainSend({ status: 500, code: 'INTERNAL' }), true);
  assert.equal(isUncertainSend({ status: 503, code: 'SERVICE_PAUSED' }), false);
  assert.equal(isUncertainSend({ status: 429, code: 'TOO_MANY_POSTS' }), false);
  assert.match(errorMessage({ code: 'TOO_MANY_POSTS' }, { includeReference: false }), /10 postingan/);
  assert.match(errorMessage({ code: 'PROFILE_REQUIRED' }, { includeReference: false }), /profil komunitas/);
});
