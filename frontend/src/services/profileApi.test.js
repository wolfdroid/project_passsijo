// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { AppError } from './appError.js';
import { createCommunityWriteApi } from './communityWriteApi.js';
import { createProfileApi } from './profileApi.js';

const publicProfile = (handle) => ({ handle, displayName: 'R', bio: null, badge: 'NONE', joinedAt: '2026-08-03T04:30:00Z', stats: { followers: 0, following: 0, posts: 0 }, isMe: true, relation: null });
const relation = { handle: 'nadia_p', following: true, followedBy: false, blocking: false };
const reactions = { postId: 7, reactions: { LIKE: 1, USEFUL: 0 }, myReaction: 'LIKE' };

describe('createProfileApi', () => {
  it('my profile is two reads: which handle is mine, then that public profile with its numbers', async () => {
    const get = vi.fn(async (path) => ({ data: path === '/me/profile' ? { handle: 'raka', displayName: 'R', bio: null, badge: 'NONE' } : publicProfile('raka') }));
    const signal = new AbortController().signal;
    expect(await createProfileApi({ get }).getOwnProfile({ signal })).toMatchObject({ handle: 'raka', isMe: true });
    expect(get.mock.calls.map(([path, options]) => [path, options.signal])).toEqual([['/me/profile', signal], ['/profiles/raka', signal]]);
  });

  it('no profile yet is null, not a failure; any other failure stays one', async () => {
    const failing = (error) => createProfileApi({ get: async () => { throw error; } }).getOwnProfile();
    expect(await failing(new AppError('x', { status: 404, code: 'PROFILE_NOT_FOUND' }))).toBeNull();
    await expect(failing(new AppError('x', { status: 404, code: 'NOT_FOUND' }))).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(failing(new AppError('x', { status: 503, code: 'DOWN' }))).rejects.toMatchObject({ code: 'DOWN' });
  });

  it('asks for one page of posts and refuses an answer about another page or profile', async () => {
    const get = vi.fn(async () => ({ data: { data: [], page: 2, pageSize: 5, total: 7 } }));
    const api = createProfileApi({ get });
    expect(await api.listProfilePosts({ handle: 'nadia_p', page: 2, pageSize: 5 })).toMatchObject({ page: 2, total: 7 });
    expect(get).toHaveBeenCalledWith('/profiles/nadia_p/posts', { signal: undefined, query: { page: 2, pageSize: 5 } });
    await expect(api.listProfilePosts({ handle: 'nadia_p', page: 1, pageSize: 5 })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(createProfileApi({ get: async () => ({ data: publicProfile('arif_s') }) }).getProfile({ handle: 'nadia_p' })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('asks for one page of the people behind a number, and refuses an answer that is not one', async () => {
    const people = [{ handle: 'arif_s', displayName: 'Arif S.', badge: 'NONE', isMe: false, relation: { ...relation, handle: 'arif_s' }, userId: 9 }, { handle: 'raka', displayName: 'R', badge: 'NONE', isMe: true, relation: null }];
    const get = vi.fn(async () => ({ data: { data: people, page: 1, pageSize: 20, total: 2 } }));
    const answer = await createProfileApi({ get }).listFollows({ handle: 'nadia_p', list: 'followers', page: 1, pageSize: 20 });
    expect(get).toHaveBeenCalledWith('/profiles/nadia_p/followers', { signal: undefined, query: { page: 1, pageSize: 20 } });
    expect(answer.people[0]).toEqual({ handle: 'arif_s', displayName: 'Arif S.', badge: 'NONE', isMe: false, relation: { ...relation, handle: 'arif_s' } });
    people[1].isMe = 'ya';
    await expect(createProfileApi({ get }).listFollows({ handle: 'nadia_p', list: 'followers', page: 1, pageSize: 20 })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('never asks for an impossible handle', async () => {
    const get = vi.fn();
    const api = createProfileApi({ get });
    await expect(api.getProfile({ handle: '../me' })).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    await expect(api.listProfilePosts({ handle: 'A B', page: 1, pageSize: 5 })).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(get).not.toHaveBeenCalled();
  });
});

describe('createCommunityWriteApi', () => {
  const build = (data) => {
    const transport = { put: vi.fn(async () => ({ data })), post: vi.fn(async () => ({ data })), delete: vi.fn(async () => ({ data })) };
    return { transport, api: createCommunityWriteApi(transport) };
  };
  const signed = { auth: 'bearer', generation: 4 };

  it.each([['setFollow', 'follow'], ['setBlock', 'block']])('%s puts or deletes the one relation', async (name, path) => {
    const { transport, api } = build(relation);
    expect(await api[name]({ handle: 'nadia_p', on: true, generation: 4 })).toEqual(relation);
    expect(transport.put).toHaveBeenCalledWith(`/profiles/nadia_p/${path}`, undefined, signed);
    await api[name]({ handle: 'nadia_p', on: false, generation: 4 });
    expect(transport.delete).toHaveBeenCalledWith(`/profiles/nadia_p/${path}`, signed);
  });

  it('a reaction names its type; none takes it away', async () => {
    const { transport, api } = build(reactions);
    await api.setReaction({ postId: 7, type: 'LIKE', generation: 4 });
    expect(transport.put).toHaveBeenCalledWith('/posts/7/reaction', { type: 'LIKE' }, signed);
    await api.setReaction({ postId: 7, type: null, generation: 4 });
    expect(transport.delete).toHaveBeenCalledWith('/posts/7/reaction', signed);
  });

  it('a report names the revision that was seen', async () => {
    const { transport, api } = build({ reportId: 1 });
    await api.reportPost({ postId: 7, revisionNo: 3, reasonCode: 'SPAM', generation: 4 });
    expect(transport.post).toHaveBeenCalledWith('/posts/7/reports', { revisionNo: 3, reasonCode: 'SPAM', detail: null }, signed);
  });

  it('saving sends the three fields of the contract and nothing else', async () => {
    const { transport, api } = build({ handle: 'raka', displayName: 'R', bio: null, badge: 'NONE' });
    await api.saveProfile({ handle: 'raka', displayName: 'R', bio: null, badge: 'OFFICIAL', generation: 4 });
    expect(transport.put).toHaveBeenCalledWith('/me/profile', { handle: 'raka', displayName: 'R', bio: null }, signed);
  });

  it('sends once: a failure is passed on, and an answer about something else is unreadable', async () => {
    const { transport, api } = build(relation);
    transport.put.mockRejectedValueOnce(new AppError('x', { status: 401, code: 'TOKEN_EXPIRED' }));
    await expect(api.setFollow({ handle: 'nadia_p', on: true, generation: 4 })).rejects.toMatchObject({ code: 'TOKEN_EXPIRED' });
    expect(transport.put).toHaveBeenCalledTimes(1);
    await expect(api.setFollow({ handle: 'arif_s', on: true, generation: 4 })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});
