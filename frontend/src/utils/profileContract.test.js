// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { checkProfileInput, isProfileHandle, normalizeMyProfile, normalizeProfilePosts, normalizePublicProfile, normalizeReactions, normalizeRelation } from './profileContract.js';

const profile = (changes = {}) => ({
  handle: 'nadia_p', displayName: 'Nadia P.', bio: null, badge: 'NONE', coverCode: null, joinedAt: '2026-08-03T04:30:00Z', stats: { followers: 1, following: 2, posts: 3 }, isMe: false,
  relation: { handle: 'nadia_p', following: false, followedBy: true, blocking: false }, ...changes,
});
const post = (changes = {}) => ({
  postId: 7, parentPostId: null, status: 'PUBLISHED', author: { handle: 'nadia_p', displayName: 'Nadia P.', badge: 'NONE' }, isMine: false, revisionNo: 3, edited: true, publishedAt: '2026-12-10T05:06:00Z', updatedAt: null, textFormat: 'PLAIN',
  content: { title: null, body: '<b>halo</b>', thesis: null, riskStatement: null, evidenceText: null, investmentHorizon: null, conflictDisclosure: '' }, sponsorship: { sponsored: false, sponsorName: null },
  topics: [{ slug: 'a', name: 'A' }], symbols: ['BNSA'], attachments: [{ attachmentId: 1 }], researchLinks: [], replyCount: 2, reactions: { LIKE: 1, USEFUL: 0 }, myReaction: 'LIKE', ...changes,
});
const page = (data) => ({ data, page: 1, pageSize: 5, total: data.length });

describe('a profile', () => {
  it('keeps what the contract gives and drops the rest', () => {
    expect(normalizePublicProfile(profile({ userId: 9, email: 'x@example.test' }))).toEqual(profile());
    expect(normalizeMyProfile({ handle: 'raka', displayName: 'Raka', bio: 'hai', badge: 'NONE', coverCode: 'pasar', createdAt: '2026-08-03T04:30:00Z' })).toEqual({ handle: 'raka', displayName: 'Raka', bio: 'hai', badge: 'NONE', coverCode: 'pasar' });
    expect(normalizePublicProfile(profile({ coverCode: 'hutan' })).coverCode).toBeNull(); // a cover this version does not have
  });

  it('a relation is null for my own profile and for a viewer without one', () => {
    expect(normalizePublicProfile(profile({ isMe: true, relation: null })).relation).toBeNull();
  });

  it('an unknown badge gives no standing; a field of the wrong kind makes the answer unreadable', () => {
    expect(normalizePublicProfile(profile({ badge: 'MEMBER' })).badge).toBe('NONE');
    for (const bad of [null, [], profile({ handle: 'Nadia P' }), profile({ joinedAt: 'kemarin' }), profile({ stats: { followers: -1, following: 0, posts: 0 } }), profile({ isMe: 'ya' }), profile({ relation: { handle: 'nadia_p' } })]) {
      expect(() => normalizePublicProfile(bad)).toThrow(TypeError);
    }
    expect(() => normalizeRelation({ handle: 'a', following: 1, followedBy: false, blocking: false })).toThrow(TypeError);
  });
});

describe('the posts of a profile', () => {
  it('keeps the revision, the text as plain text, and the numbers', () => {
    const { posts, total } = normalizeProfilePosts(page([post()]), 'nadia_p');
    expect(total).toBe(1);
    expect(posts[0]).toMatchObject({ postId: 7, revisionNo: 3, edited: true, body: '<b>halo</b>', files: [{ status: 'CLEAN' }], symbols: ['BNSA'], reactions: { LIKE: 1, USEFUL: 0 }, myReaction: 'LIKE' });
  });

  it('a research link that is no longer available has no document, even when the server sends one', () => {
    const links = [{ relationship: 'SUPPORTS', available: true, documentId: 101, versionNo: 2, title: 'Riset' }, { relationship: 'DISPUTES', available: false, documentId: 102, title: 'Ditarik' }];
    expect(normalizeProfilePosts(page([post({ researchLinks: links })]), 'nadia_p').posts[0].researchLinks).toEqual([{ relationship: 'SUPPORTS', documentId: 101, title: 'Riset', versionNo: 2 }, { relationship: 'DISPUTES', documentId: null, title: null, versionNo: null }]);
  });

  it('refuses a post of somebody else, and a post without a revision', () => {
    expect(() => normalizeProfilePosts(page([post()]), 'arif_s')).toThrow(TypeError);
    expect(() => normalizeProfilePosts(page([post({ revisionNo: undefined })]), 'nadia_p')).toThrow(TypeError);
  });

  it('reads the answer to a reaction', () => {
    expect(normalizeReactions({ postId: 7, reactions: { LIKE: 1, USEFUL: 4 }, myReaction: null })).toEqual({ postId: 7, reactions: { LIKE: 1, USEFUL: 4 }, myReaction: null });
    expect(() => normalizeReactions({ postId: 7 })).toThrow(TypeError);
  });
});

describe('the files of a post', () => {
  const read = (attachments, changes = {}) => normalizeProfilePosts(page([post({ attachments, ...changes })]), 'nadia_p').posts[0];

  it('shows its first picture and lists the other files; others see clean files without a state or file id', () => {
    const answer = read([{ attachmentId: 1, type: 'application/pdf', sizeBytes: 10 }, { attachmentId: 2, type: 'image/PNG', sizeBytes: 20, url: 'https://elsewhere.example/x.png' }, { attachmentId: 3, type: 'image/jpeg' }]);
    expect(answer.image).toEqual({ attachmentId: 2, type: 'image/png', status: 'CLEAN', fileId: null }); // the address is made from the ids, never taken from the answer
    expect(answer.files.map((file) => file.attachmentId)).toEqual([1, 3]);
    expect(answer.attachments.map((file) => file.attachmentId)).toEqual([1, 2, 3]);
  });

  it('the writer sees the scan state and the file ids; a deleted file is neither shown nor listed', () => {
    const answer = read([{ attachmentId: 4, type: 'image/png', status: 'DELETED', fileId: 40 }, { attachmentId: 5, type: 'image/webp', status: 'PENDING', fileId: 50 }], { isMine: true });
    expect(answer.image).toEqual({ attachmentId: 5, type: 'image/webp', status: 'PENDING', fileId: 50 });
    expect(answer.files).toEqual([]);
  });

  it('no picture, no files; an unknown scan state or an impossible id makes the answer unreadable', () => {
    expect(read([])).toMatchObject({ image: null, files: [], attachments: [] });
    for (const bad of [[{ attachmentId: 1, type: 'image/png', status: 'MAYBE' }], [{ attachmentId: 0, type: 'image/png' }], [{ attachmentId: 1, type: 'image/png', fileId: -2 }], {}]) {
      expect(() => read(bad)).toThrow(TypeError);
    }
  });
});

describe('handles', () => {
  it.each([['nadia_p', true], ['1', true], ['a'.repeat(40), true], ['a'.repeat(41), false], ['', false], ['Nadia', false], ['a/b', false], ['..', false], [null, false]])('%s in an address: %s', (value, expected) => {
    expect(isProfileHandle(value)).toBe(expected);
  });
});

describe('the profile form', () => {
  const check = (changes) => checkProfileInput({ handle: 'raka_demo', displayName: 'Raka', bio: '', ...changes });

  it('sends the handle in lower case without "@", trimmed text, and null for an empty bio', () => {
    expect(check({ handle: ' @Raka_Demo ', displayName: ' Raka D. ', bio: '   ' })).toEqual({ body: { handle: 'raka_demo', displayName: 'Raka D.', bio: null }, errors: {} });
  });

  it.each([['', /Isi handle/], ['ab', /3 sampai 30/], ['a'.repeat(31), /3 sampai 30/], ['raka demo', /3 sampai 30/], ['raka-demo', /3 sampai 30/]])('handle "%s" is refused', (handle, message) => {
    expect(check({ handle }).errors.handle).toMatch(message);
  });

  it('counts the name in bytes as well, because the server does', () => {
    expect(check({ displayName: 'a'.repeat(80) }).errors).toEqual({});
    expect(check({ displayName: 'a'.repeat(81) }).errors.displayName).toMatch(/terlalu panjang/);
    expect(check({ displayName: '😀'.repeat(21) }).errors.displayName).toMatch(/terlalu panjang/); // 21 characters, 84 bytes
    expect(check({ displayName: '  ' }).errors.displayName).toMatch(/Isi nama/);
  });

  it('a bio has at most 500 characters', () => {
    expect(check({ bio: 'a'.repeat(500) }).errors).toEqual({});
    expect(check({ bio: '😀'.repeat(500) }).errors).toEqual({}); // 500 characters for the server too
    expect(check({ bio: 'a'.repeat(501) }).errors.bio).toMatch(/terlalu panjang/);
  });
});
