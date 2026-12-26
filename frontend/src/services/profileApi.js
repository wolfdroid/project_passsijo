import { AppError, ERROR_CODES } from './appError.js';
import { isProfileHandle, normalizeFollowPage, normalizeMyProfile, normalizeProfilePosts, normalizePublicProfile } from '../utils/profileContract.js';

/**
 * Reads of the community profile, on top of the read transport (GET only):
 *
 *   getProfile        GET /profiles/{handle}                        the public profile of a customer
 *   getMyProfile      GET /me/profile                               only whether I have one and how it is called; null when there is none yet
 *   getOwnProfile     GET /me/profile, then GET /profiles/{handle}   my profile the way others see it (with its numbers), or null when there is none yet
 *   listProfilePosts  GET /profiles/{handle}/posts?page&pageSize     ONE page of the published posts, newest first
 *   listFollows       GET /profiles/{handle}/followers | following   ONE page of the people behind its numbers, newest first
 *
 * A failure is the transport's AppError; an answer that is not what the contract promises, or that is about another profile, is INVALID_RESPONSE. Nothing is kept.
 *
 * @param {{ get: (path: string, options?: object) => Promise<{ data: unknown }> }} transport the read transport (services/readTransport.js)
 */
export function createProfileApi(transport) {
  if (!transport || typeof transport.get !== 'function') throw new TypeError('createProfileApi needs a read transport.');

  async function read(path, normalize, { signal, query } = {}) {
    const { data } = await transport.get(path, { signal, query });
    try {
      return normalize(data);
    } catch (cause) {
      throw new AppError('The answer could not be read.', { code: ERROR_CODES.INVALID_RESPONSE, cause });
    }
  }

  const profilePath = (handle) => {
    if (!isProfileHandle(handle)) throw new AppError('Not a profile handle.', { code: ERROR_CODES.INVALID_REQUEST });
    return `/profiles/${handle}`;
  };

  const getProfile = async ({ handle, signal }) =>
    read(profilePath(handle), (body) => {
      const profile = normalizePublicProfile(body);
      if (profile.handle !== handle) throw new TypeError('another profile');
      return profile;
    }, { signal });

  async function getMyProfile({ signal } = {}) {
    try {
      return await read('/me/profile', normalizeMyProfile, { signal });
    } catch (error) {
      if (error?.status === 404 && error.code === 'PROFILE_NOT_FOUND') return null; // not a failure: this customer has not made one
      throw error;
    }
  }

  return Object.freeze({
    getProfile,
    getMyProfile,

    async getOwnProfile({ signal } = {}) {
      const mine = await getMyProfile({ signal });
      return mine === null ? null : getProfile({ handle: mine.handle, signal });
    },

    listProfilePosts: async ({ handle, page, pageSize, signal }) =>
      read(`${profilePath(handle)}/posts`, (body) => {
        const answer = normalizeProfilePosts(body, handle);
        if (answer.page !== page) throw new TypeError('another page');
        return answer;
      }, { signal, query: { page, pageSize } }),

    /** @param {{ handle: string, list: 'followers' | 'following', page: number, pageSize: number, signal?: AbortSignal }} options */
    listFollows: async ({ handle, list, page, pageSize, signal }) =>
      read(`${profilePath(handle)}/${list}`, (body) => {
        const answer = normalizeFollowPage(body);
        if (answer.page !== page) throw new TypeError('another page');
        return answer;
      }, { signal, query: { page, pageSize } }),
  });
}
