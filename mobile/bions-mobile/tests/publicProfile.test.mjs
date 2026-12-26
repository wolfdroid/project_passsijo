import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

process.env.EXPO_PUBLIC_API_BASE_URL = 'http://api.test';
const { useAuthStore } = await import('../src/store/useAuthStore.js');
const community = await import('../src/services/communityService.js');
const { COVER_NAMES, coverName, profilePostsState } = await import('../src/utils/profile.js');

const WEB_COVERS = new URL('../../../frontend/src/features/profile/profileCover.js', import.meta.url);
const realFetch = globalThis.fetch;
let calls;

beforeEach(() => {
  calls = [];
  useAuthStore.setState({ status: 'signedIn', accessToken: 'tok', user: { userId: 1, username: 'sim.budi' } });
  globalThis.fetch = async (url, init) => {
    calls.push(`${init.method ?? 'GET'} ${String(url).replace('http://api.test/api/v1', '')}`);
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

test('profile requests follow the contract', async () => {
  await community.getProfile('nadia_p');
  await community.getProfilePosts('nadia_p', { page: 2 });
  await community.getFollowList('nadia_p', 'followers', { page: 2 });
  await community.setBlock('nadia_p', true);
  await community.setBlock('nadia_p', false);
  assert.deepEqual(calls, [
    'GET /profiles/nadia_p',
    'GET /profiles/nadia_p/posts?page=2&pageSize=10',
    'GET /profiles/nadia_p/followers?page=2&pageSize=20',
    'PUT /profiles/nadia_p/block',
    'DELETE /profiles/nadia_p/block',
  ]);
});

test('cover: the choice of the owner wins, an unknown or missing choice falls back to the handle', () => {
  const fromHandle = coverName('nadia_p');
  assert.ok(COVER_NAMES.includes(fromHandle));
  for (const name of COVER_NAMES) assert.equal(coverName('nadia_p', name), name);
  assert.equal(coverName('nadia_p', null), fromHandle);
  assert.equal(coverName('nadia_p', 'baru'), fromHandle);
});

test('cover: the same handle gets the same cover as on the web', {
  skip: !existsSync(WEB_COVERS) && 'frontend/ is not here',
}, async () => {
  const { coverOf } = await import(WEB_COVERS.href);
  const handles = ['nadia_p', 'arif_s', 'dimas_analis', 'raka_demo', 'budi_sim', 'abc', 'a'.repeat(30), '___'];
  assert.deepEqual(handles.map((handle) => coverName(handle)), handles.map((handle) => coverOf(handle).name));
});

test('posts of a profile: a block hides what is already on the screen; old posts stay when a reload fails', () => {
  const data = { data: [] };
  assert.equal(profilePostsState({ blocking: true, data, error: null }), 'blocked');
  assert.equal(profilePostsState({ blocking: false, data, error: new Error('x') }), 'ready');
  assert.equal(profilePostsState({ blocking: false, data: null, error: new Error('x') }), 'error');
  assert.equal(profilePostsState({ blocking: false, data: null, error: null }), 'loading');
});
