// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { createHttpClient } from '../services/httpClient.js';
import { setupMockServer } from '../test/mockServer.js';
import { authClock, createRegisteredUser, createSession, issueAccessToken, resetAuthMock, revokeSession } from './auth/index.js';
import { resetCommunity } from './communityState.js';
import { resetScenario } from './scenarios.js';

/**
 * Batch 20c: WHO may do WHAT in the Community mock (handlers/community.js, communityState.js), through a real HTTP client. It documents the behaviour of the MOCK, which follows backend/src/modules/community (read only): everything needs
 * a signed-in caller (no fallback to the dataset's customer); READING is for every signed-in user, staff included; WRITING is for customers with a profile (staff: 403 CUSTOMERS_ONLY; a customer without a profile: 409 PROFILE_REQUIRED).
 * Content that is PUBLIC (a published post) is read by every signed-in user; what is PRIVATE to a person (my reaction, my relation, my hidden or held posts, every revision of my own post) is that person's only.
 */
setupMockServer();
const client = createHttpClient({ baseUrl: 'http://localhost/api/v1' });
afterEach(() => { resetScenario(); resetAuthMock(); resetCommunity(); });

const as = (token) => (token === null ? {} : { headers: { Authorization: `Bearer ${token}` } });
const outcome = async (promise) => promise.then((answer) => ({ status: answer.status, data: answer.data }), (error) => ({ status: error.status ?? 'network', code: error.code }));
const get = (token, path, query) => outcome(client.get(path, { ...as(token), ...(query ? { query } : {}) }));
const send = (method, token, path, body) => outcome(client[method](path, ...(method === 'delete' ? [as(token)] : [body, as(token)])));
const signedIn = (userId) => {
  const session = createSession({ userId, mfaVerified: true });
  return { token: issueAccessToken(session.sessionId).token, sessionId: session.sessionId, userId };
};
const registered = (username) => signedIn(createRegisteredUser({ username, email: `${username}@example.test`, password: 'synthetic-test-password-one' }).userId);
const DEMO = 1; // Raka, the customer of the dataset (has a profile)
const STAFF = 3;
const POST = { body: 'Catatan saya hari ini.', conflictDisclosure: 'Tidak ada' };
let feedTotalAtStart = 0;
const feedIds = (answer) => answer.data.data.map((post) => post.postId);

const READS = [
  ['the feed', (token) => get(token, '/feed')],
  ['the topics', (token) => get(token, '/community/topics')],
  ['a post', (token) => get(token, '/posts/201')],
  ['its replies', (token) => get(token, '/posts/201/replies')],
  ['its revisions', (token) => get(token, '/posts/203/revisions')],
  ['my profile', (token) => get(token, '/me/profile')],
  ['a profile', (token) => get(token, '/profiles/nadia_p')],
  ['its posts', (token) => get(token, '/profiles/nadia_p/posts')],
  ['its followers', (token) => get(token, '/profiles/nadia_p/followers')],
  ['whom it follows', (token) => get(token, '/profiles/nadia_p/following')],
];
const WRITES = [
  ['save my profile', (token) => send('put', token, '/me/profile', { handle: 'tamu_baru', displayName: 'Tamu Baru' })],
  ['write a post', (token) => send('post', token, '/posts', POST)],
  ['write a reply', (token) => send('post', token, '/posts/201/replies', { body: 'Balasan.', conflictDisclosure: 'Tidak ada' })],
  ['edit a post', (token) => send('put', token, '/posts/201', { ...POST, expectedRevisionNo: 1 })],
  ['react', (token) => send('put', token, '/posts/201/reaction', { type: 'LIKE' })],
  ['take a reaction away', (token) => send('delete', token, '/posts/201/reaction')],
  ['report', (token) => send('post', token, '/posts/201/reports', { revisionNo: 1, reasonCode: 'SPAM' })],
  ['follow', (token) => send('put', token, '/profiles/nadia_p/follow')],
  ['unfollow', (token) => send('delete', token, '/profiles/nadia_p/follow')],
  ['block', (token) => send('put', token, '/profiles/nadia_p/block')],
  ['unblock', (token) => send('delete', token, '/profiles/nadia_p/block')],
];

describe('COM-01: fail-closed (no fallback to the dataset\'s customer)', () => {
  it('no token: 401 AUTH_REQUIRED on every read and every write', async () => {
    for (const [name, run] of [...READS, ...WRITES]) expect(await run(null), name).toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
  });

  it('a token the mock never issued (the old sentinel, a made-up text, a well-formed id): 401 TOKEN_INVALID on every read and every write', async () => {
    for (const token of ['test-only-token', 'mock-access.999.999', 'x']) {
      for (const [name, run] of [...READS, ...WRITES]) expect(await run(token), `${token} ${name}`).toMatchObject({ status: 401, code: 'TOKEN_INVALID' });
    }
  });

  it('an ended session is 401 SESSION_ENDED, an expired token is 401 TOKEN_EXPIRED, on every read and every write', async () => {
    const ended = signedIn(DEMO);
    revokeSession(ended.sessionId);
    for (const [name, run] of [...READS, ...WRITES]) expect(await run(ended.token), name).toMatchObject({ status: 401, code: 'SESSION_ENDED' });
    const old = signedIn(DEMO);
    authClock.advance(2 * 60 * 60 * 1000);
    for (const [name, run] of [...READS, ...WRITES]) expect(await run(old.token), name).toMatchObject({ status: 401, code: 'TOKEN_EXPIRED' });
  });

  it('nothing was changed by any refused call (a write with no sign-in leaves the dataset as it was)', async () => {
    const reader = signedIn(DEMO);
    const before = JSON.stringify([(await get(reader.token, '/feed')).data, (await get(reader.token, '/posts/201')).data, (await get(reader.token, '/me/profile')).data]);
    for (const [, run] of WRITES) {
      await run('test-only-token');
      await run(null);
    }
    expect(JSON.stringify([(await get(reader.token, '/feed')).data, (await get(reader.token, '/posts/201')).data, (await get(reader.token, '/me/profile')).data])).toBe(before);
  });
});

describe('staff: reading yes, writing never', () => {
  it('a staff member reads the community like a customer without a profile', async () => {
    const staff = signedIn(STAFF);
    for (const [name, run] of READS.filter(([name]) => name !== 'my profile')) expect(await run(staff.token), name).toMatchObject({ status: 200 });
    expect(await get(staff.token, '/me/profile')).toMatchObject({ status: 404, code: 'PROFILE_NOT_FOUND' });
  });

  it('every write of a staff member is 403 CUSTOMERS_ONLY (before the profile is looked at)', async () => {
    const staff = signedIn(STAFF);
    for (const [name, run] of WRITES) expect(await run(staff.token), name).toMatchObject({ status: 403, code: 'CUSTOMERS_ONLY' });
  });
});

describe('COM-02: a newly registered customer', () => {
  it('reads the public community with no profile and no trading account; every write needs the profile first (409 PROFILE_REQUIRED), a report does not', async () => {
    const a = registered('pembaca_a');
    expect((await get(a.token, '/feed')).status).toBe(200);
    expect(feedIds(await get(a.token, '/feed'))).toEqual(expect.arrayContaining([201, 202, 203]));
    expect(await get(a.token, '/me/profile')).toMatchObject({ status: 404, code: 'PROFILE_NOT_FOUND' });
    for (const name of ['write a post', 'write a reply', 'react', 'follow', 'block']) {
      const run = WRITES.find(([title]) => title === name)[1];
      expect(await run(a.token), name).toMatchObject({ status: 409, code: 'PROFILE_REQUIRED' });
    }
    expect(await send('post', a.token, '/posts/201/reports', { revisionNo: 1, reasonCode: 'SPAM' })).toMatchObject({ status: 201 });
  });

  it('after making a profile the customer writes, replies, reacts and follows as THAT customer, and nobody else is changed', async () => {
    const a = registered('penulis_a');
    const b = registered('penulis_b');
    expect(await send('put', a.token, '/me/profile', { handle: 'penulis_a', displayName: 'Penulis A' })).toMatchObject({ status: 201 });
    const written = await send('post', a.token, '/posts', POST);
    expect(written).toMatchObject({ status: 201, data: { isMine: true, author: { handle: 'penulis_a' } } });
    expect(await send('post', a.token, '/posts/201/replies', { body: 'Balasan A.', conflictDisclosure: 'Tidak ada' })).toMatchObject({ status: 201, data: { isMine: true } });
    expect(await send('put', a.token, '/posts/201/reaction', { type: 'USEFUL' })).toMatchObject({ status: 200, data: { myReaction: 'USEFUL' } });
    expect(await send('put', a.token, '/profiles/nadia_p/follow')).toMatchObject({ status: 200, data: { following: true } });
    // B sees the same public post as another person's, with none of A's private state
    const seen = await get(b.token, `/posts/${written.data.postId}`);
    expect(seen).toMatchObject({ status: 200, data: { isMine: false, myReaction: null, author: { handle: 'penulis_a' } } });
    expect((await get(b.token, '/posts/201')).data.myReaction).toBeNull();
    expect((await get(b.token, '/profiles/nadia_p')).data.relation).toBeNull(); // B has no profile: no relation to show, and A's follow is not B's
    // and the demo customer's own state did not move
    const demo = signedIn(DEMO);
    expect((await get(demo.token, '/posts/202')).data.myReaction).toBe('USEFUL');
    expect((await get(demo.token, '/profiles/nadia_p')).data.relation).toMatchObject({ following: false });
  });

  it('B cannot act in the name of A: not edit a post of A, not report it as A, not see its held state; the limit of an hour is per customer', async () => {
    const a = registered('penulis_c');
    const b = registered('penulis_d');
    await send('put', a.token, '/me/profile', { handle: 'penulis_c', displayName: 'Penulis C' });
    await send('put', b.token, '/me/profile', { handle: 'penulis_d', displayName: 'Penulis D' });
    const post = await send('post', a.token, '/posts', POST);
    expect(await send('put', b.token, `/posts/${post.data.postId}`, { ...POST, expectedRevisionNo: 1 })).toMatchObject({ status: 403, code: 'NOT_YOUR_POST' });
    const held = await send('post', a.token, '/posts', { body: 'Pasti untung besok.', conflictDisclosure: 'Tidak ada' });
    expect(held.data.status).toBe('HELD_FOR_REVIEW');
    expect(await get(b.token, `/posts/${held.data.postId}`)).toMatchObject({ status: 404, code: 'POST_NOT_FOUND' });
    expect(await get(a.token, `/posts/${held.data.postId}`)).toMatchObject({ status: 200 });
    for (let index = 0; index < 8; index += 1) expect((await send('post', a.token, '/posts', POST)).status).toBe(201); // 10 in all for A
    expect(await send('post', a.token, '/posts', POST)).toMatchObject({ status: 429, code: 'TOO_MANY_POSTS' });
    expect((await send('post', b.token, '/posts', POST)).status).toBe(201); // B has written none
  });

  it('the legacy fixture customer (the dataset\'s Raka) keeps what the dataset gives: profile, reaction, follows, own replies', async () => {
    const demo = signedIn(DEMO);
    expect(await get(demo.token, '/me/profile')).toMatchObject({ status: 200, data: { handle: 'raka_demo' } });
    expect((await get(demo.token, '/posts/202')).data).toMatchObject({ myReaction: 'USEFUL' });
    expect((await get(demo.token, '/posts/201/replies')).data.data.filter((reply) => reply.isMine).map((reply) => reply.postId)).toEqual([303, 308]);
    expect(await send('put', demo.token, '/posts/201', { ...POST, expectedRevisionNo: 1 })).toMatchObject({ status: 403, code: 'NOT_YOUR_POST' });
  });
});

describe('the revisions of a post (read only)', () => {
  it('a post that was never edited has one revision, the current one; an edited post lists them oldest first', async () => {
    const demo = signedIn(DEMO);
    const plain = await get(demo.token, '/posts/201/revisions');
    expect(plain).toMatchObject({ status: 200, data: { postId: 201, currentRevisionNo: 1 } });
    expect(plain.data.data.map((revision) => revision.revisionNo)).toEqual([1]);
    const edited = await get(demo.token, '/posts/203/revisions');
    expect(edited.data.data.map((revision) => revision.revisionNo)).toEqual([1, 2]);
    expect(edited.data.currentRevisionNo).toBe(2);
  });

  it('an edit adds a revision with the text it replaced; another reader never sees a revision that was held when it was replaced, the author sees all', async () => {
    const a = registered('revisi_a');
    const b = registered('revisi_b');
    await send('put', a.token, '/me/profile', { handle: 'revisi_a', displayName: 'Revisi A' });
    const first = await send('post', a.token, '/posts', { body: 'Pasti untung dari sini.', conflictDisclosure: 'Tidak ada' });
    expect(first.data.status).toBe('HELD_FOR_REVIEW');
    expect(await get(b.token, `/posts/${first.data.postId}/revisions`)).toMatchObject({ status: 404, code: 'POST_NOT_FOUND' }); // not open to B at all while held
    const post = await send('post', a.token, '/posts', { body: 'Versi satu.', conflictDisclosure: 'Tidak ada' });
    await send('put', a.token, `/posts/${post.data.postId}`, { body: 'Versi dua.', conflictDisclosure: 'Tidak ada', expectedRevisionNo: 1 });
    const mine = await get(a.token, `/posts/${post.data.postId}/revisions`);
    expect(mine.data.data.map((revision) => [revision.revisionNo, revision.content.body])).toEqual([[1, 'Versi satu.'], [2, 'Versi dua.']]);
    expect((await get(b.token, `/posts/${post.data.postId}/revisions`)).data.data.map((revision) => revision.revisionNo)).toEqual([1, 2]);
  });

  it('an unknown or unreadable post is 404 POST_NOT_FOUND, a bad id is 400, and there is no write on the route', async () => {
    const demo = signedIn(DEMO);
    expect(await get(demo.token, '/posts/9999/revisions')).toMatchObject({ status: 404, code: 'POST_NOT_FOUND' });
    expect(await get(demo.token, '/posts/abc/revisions')).toMatchObject({ status: 400 });
    expect((await send('put', demo.token, '/posts/201/revisions', {})).status).not.toBe(200);
  });
});

describe('the ORDER of the refusals (Batch 20d; backend: authenticate, then validation of the id and the body, then the role)', () => {
  const BAD = [
    ['save my profile', (token) => send('put', token, '/me/profile', { handle: 5 })],
    ['write a post', (token) => send('post', token, '/posts', { body: '' })],
    ['write a reply', (token) => send('post', token, '/posts/201/replies', { body: 'x', conflictDisclosure: 'y', title: 'not allowed on a reply' })],
    ['edit a post', (token) => send('put', token, '/posts/201', { body: 'x', conflictDisclosure: 'y' })], // no expectedRevisionNo
    ['react', (token) => send('put', token, '/posts/201/reaction', { type: 'LOVE' })],
    ['report', (token) => send('post', token, '/posts/201/reports', { revisionNo: 0, reasonCode: 'NOPE' })],
  ];

  it('a staff member who sends a body that is not well formed is told 400 VALIDATION_FAILED, not 403; with a good body the answer is 403 CUSTOMERS_ONLY', async () => {
    const staff = signedIn(STAFF);
    for (const [name, run] of BAD) expect(await run(staff.token), name).toMatchObject({ status: 400 });
    for (const [name, run] of WRITES) expect(await run(staff.token), `${name} (good body)`).toMatchObject({ status: 403, code: 'CUSTOMERS_ONLY' });
  });

  it('a bad id or handle in the path is 400 before the role; and a refused staff call changes nothing (no profile, no report, no post)', async () => {
    feedTotalAtStart = (await get(signedIn(DEMO).token, '/feed')).data.total;
    const staff = signedIn(STAFF);
    expect(await send('put', staff.token, '/posts/abc/reaction', { type: 'LIKE' })).toMatchObject({ status: 400 });
    expect(await send('put', staff.token, '/profiles/Bad-Handle/follow')).toMatchObject({ status: 400 });
    for (const [, run] of [...BAD, ...WRITES]) await run(staff.token);
    expect(await get(staff.token, '/me/profile')).toMatchObject({ status: 404, code: 'PROFILE_NOT_FOUND' });
    const demo = signedIn(DEMO);
    expect((await get(demo.token, '/feed')).data.total).toBe(feedTotalAtStart);
    expect(await send('post', demo.token, '/posts/201/reports', { revisionNo: 1, reasonCode: 'SPAM' })).toMatchObject({ status: 201 }); // not already reported by a refused call
  });

  it('sign-in is checked before everything: no token with a bad body is 401, not 400; a customer with a bad body is 400 (as before)', async () => {
    for (const [name, run] of BAD) expect(await run(null), name).toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
    const demo = signedIn(DEMO);
    for (const [name, run] of BAD) expect(await run(demo.token), name).toMatchObject({ status: 400 });
  });
});
