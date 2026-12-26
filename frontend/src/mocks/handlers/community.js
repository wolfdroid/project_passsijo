import { http } from 'msw';
import { FEED_SCOPES, isTopicSlug } from '../../utils/postContract.js';
import { isProfileHandle } from '../../utils/profileContract.js';
import { editPost, listFollows, listRevisions, listTopics, profileExists, readAttachment, readMyProfile, readPost, readProfile, receiveUpload, refuseInvalidWrite, reportPost, saveMyProfile, setReaction, setRelation, visiblePosts, visibleReplies, writePost } from '../communityState.js';
import { findMockUserById } from '../auth/index.js';
import { apiPath, errorResponse, fieldIssue, jsonResponse, notFound, paginate, parseId, readPagination, validationError } from '../http.js';
import { withScenario } from '../scenarios.js';
import { authenticateBearer } from './bearer.js';

/**
 * The community routes the customer screens use (contract: backend/docs/openapi.yaml, tag Community):
 *
 *   GET  /feed?scope&topic&page&pageSize           published top-level posts, newest first
 *   GET  /community/topics
 *   POST /posts, GET and PUT /posts/{id}           write, read and edit a post or reply (the contract has no route that deletes one)
 *   GET, POST /posts/{id}/replies                  oldest first; answer a post
 *   GET  /me/profile, PUT /me/profile              my profile (404 until there is one); create or change it
 *   GET  /profiles/{handle}, /profiles/{handle}/posts, /profiles/{handle}/followers, /profiles/{handle}/following
 *   PUT, DELETE /profiles/{handle}/follow, /profiles/{handle}/block, /posts/{id}/reaction
 *   POST /posts/{id}/reports
 *   POST /uploads                                  the raw file of a picture (PNG, JPEG, WebP), for a post to name
 *   GET  /posts/{id}/attachments/{attachmentId}    the picture of a post
 *
 *   GET  /posts/{id}/revisions                     the revisions of a post this reader may see, oldest first (Batch 20c; read only)
 *
 * Research links are not mocked for writing; a post's picture is (POST /uploads, then its fileId in the post; GET /posts/{id}/attachments/{id} gives it back). What changes is kept in src/mocks/communityState.js.
 *
 * FAIL-CLOSED (Batch 20c, COM-01; backend/src/modules/community read only): every route first asks the Bearer check of handlers/bearer.js: no token 401 AUTH_REQUIRED, a token the mock never issued 401 TOKEN_INVALID, an expired one 401
 * TOKEN_EXPIRED, an ended session 401 SESSION_ENDED. There is NO fallback to the dataset's customer any more (the old `userId ?? USER_ID` was the permissive pattern of ASUMSI A40). READING is for every signed-in user, staff included (a staff
 * member has no profile and sees what a customer without one sees). WRITING (profile, follow, block, post, reply, edit, reaction, report) is for customers only: staff get 403 CUSTOMERS_ONLY. THE ORDER is the backend's (Batch 20d,
 * routes: `authenticate`, then `validate({ params, body })`, then the service whose first line is `requireCustomer`): sign-in, then the id in the path, then the shape of the body (400), and only then the role (403). A staff member
 * who sends a bad body is told 400, one who sends a good body is told 403 CUSTOMERS_ONLY; `refuseInvalidWrite` (communityState.js) is the body check and changes nothing.
 */
const roleOf = (userId) => findMockUserById(userId)?.role ?? 'CUSTOMER';
const customersOnly = () => errorResponse({ status: 403, code: 'CUSTOMERS_ONLY', message: 'The community is for customers. Staff use the moderation tools.' });

const bodyOf = async (request) => {
  try {
    return await request.json();
  } catch {
    return null;
  }
};

/** The answer for a caller who is not a customer: a body that is not well formed is 400 first, a good one is 403 (`kind`: which body, null when the route has none). */
const refuseNonCustomer = async (request, kind) => (kind === null ? null : refuseInvalidWrite(kind, await bodyOf(request))) ?? customersOnly();

/** Runs `resolve(userId)` for a signed-in caller (the routes that only read). A failed sign-in check is returned as it is. */
const asCaller = (request, resolve) => {
  const auth = authenticateBearer(request);
  return auth.response ?? resolve(auth.userId);
};

/** A handler of one profile or one post: the caller is checked first, then the id in the path, then (for a write) the role. */
const onProfile = (resolve, options = {}) =>
  withScenario('community', (info) => {
    const auth = authenticateBearer(info.request);
    if (auth.response) return auth.response;
    if (!isProfileHandle(info.params.handle)) return validationError([fieldIssue('params', 'handle', 'INVALID_FORMAT', 'Not a handle.')]);
    if (options.writes && roleOf(auth.userId) !== 'CUSTOMER') return refuseNonCustomer(info.request, options.kind ?? null);
    return resolve({ ...info, userId: auth.userId, handle: info.params.handle });
  });
const onPost = (resolve, options = {}) =>
  withScenario('community', (info) => {
    const auth = authenticateBearer(info.request);
    if (auth.response) return auth.response;
    const postId = parseId(info.params.postId);
    if (postId === null) return validationError([fieldIssue('params', 'postId', 'INVALID_VALUE', 'postId must be a positive whole number.')]);
    if (options.writes && roleOf(auth.userId) !== 'CUSTOMER') return refuseNonCustomer(info.request, options.kind ?? null);
    return resolve({ ...info, userId: auth.userId, postId });
  });
/** One page of the people who follow a profile, or whom it follows. */
const answerFollows = ({ request, userId, handle, empty }, list) => {
  const pagination = readPagination(new URL(request.url).searchParams);
  if (pagination.details) return validationError(pagination.details);
  const people = listFollows(userId, handle, list);
  return people === null ? notFound('PROFILE_NOT_FOUND', 'Profile not found.') : jsonResponse(paginate(empty ? [] : people, pagination));
};
const WRITES = { writes: true };
const WRITES_OF = (kind) => ({ writes: true, kind });

export const communityHandlers = [
  http.get(
    apiPath('/feed'),
    withScenario('community', ({ request, empty }) =>
      asCaller(request, (userId) => {
        const search = new URL(request.url).searchParams;
        const pagination = readPagination(search);
        const scope = search.get('scope') ?? 'all';
        const topic = search.get('topic');
        const details = [...(pagination.details ?? [])];
        if (!FEED_SCOPES.includes(scope)) details.push(fieldIssue('query', 'scope', 'INVALID_VALUE', 'scope must be all or following.'));
        if (topic !== null && !isTopicSlug(topic)) details.push(fieldIssue('query', 'topic', 'INVALID_VALUE', 'Not a topic.'));
        if (details.length > 0) return validationError(details);
        return jsonResponse({ ...paginate(empty ? [] : visiblePosts(userId, { topic, following: scope === 'following' }), pagination), scope });
      }),
    ),
  ),
  http.get(apiPath('/community/topics'), withScenario('community', (info) => asCaller(info.request, () => listTopics()))),

  http.post(
    apiPath('/uploads'),
    withScenario('community', async ({ request }) => {
      const auth = authenticateBearer(request);
      if (auth.response) return auth.response;
      if (roleOf(auth.userId) !== 'CUSTOMER') return customersOnly();
      return receiveUpload(auth.userId, { contentType: request.headers.get('Content-Type'), bytes: new Uint8Array(await request.arrayBuffer()) });
    }),
  ),
  http.get(
    apiPath('/posts/:postId/attachments/:attachmentId'),
    onPost(({ params, userId, postId }) => {
      const attachmentId = parseId(params.attachmentId);
      if (attachmentId === null) return validationError([fieldIssue('params', 'attachmentId', 'INVALID_VALUE', 'attachmentId must be a positive whole number.')]);
      return readAttachment(userId, postId, attachmentId);
    }),
  ),
  http.post(apiPath('/posts'), withScenario('community', async ({ request }) => {
    const auth = authenticateBearer(request);
    if (auth.response) return auth.response;
    if (roleOf(auth.userId) !== 'CUSTOMER') return refuseNonCustomer(request, 'post');
    return writePost(auth.userId, await bodyOf(request));
  })),
  http.get(apiPath('/posts/:postId'), onPost(({ userId, postId }) => readPost(userId, postId))),
  http.put(apiPath('/posts/:postId'), onPost(async ({ request, userId, postId }) => editPost(userId, postId, await bodyOf(request)), WRITES_OF('edit'))),
  http.get(apiPath('/posts/:postId/revisions'), onPost(({ userId, postId }) => listRevisions(userId, postId))),
  http.get(
    apiPath('/posts/:postId/replies'),
    onPost(({ request, userId, postId, empty }) => {
      const pagination = readPagination(new URL(request.url).searchParams);
      if (pagination.details) return validationError(pagination.details);
      const replies = visibleReplies(userId, postId);
      return replies === null ? notFound('POST_NOT_FOUND', 'Post not found.') : jsonResponse(paginate(empty ? [] : replies, pagination));
    }),
  ),
  http.post(apiPath('/posts/:postId/replies'), onPost(async ({ request, userId, postId }) => writePost(userId, await bodyOf(request), postId), WRITES_OF('reply'))),

  http.get(apiPath('/me/profile'), withScenario('community', ({ request, empty }) => asCaller(request, (userId) => (empty ? notFound('PROFILE_NOT_FOUND', 'You have no profile yet.') : readMyProfile(userId))))),
  http.put(apiPath('/me/profile'), withScenario('community', async ({ request }) => {
    const auth = authenticateBearer(request);
    if (auth.response) return auth.response;
    if (roleOf(auth.userId) !== 'CUSTOMER') return refuseNonCustomer(request, 'profile');
    return saveMyProfile(auth.userId, await bodyOf(request));
  })),

  http.get(apiPath('/profiles/:handle'), onProfile(({ userId, handle }) => readProfile(userId, handle))),
  http.get(
    apiPath('/profiles/:handle/posts'),
    onProfile(({ request, userId, handle, empty }) => {
      const pagination = readPagination(new URL(request.url).searchParams);
      if (pagination.details) return validationError(pagination.details);
      if (!profileExists(handle)) return notFound('PROFILE_NOT_FOUND', 'Profile not found.');
      return jsonResponse(paginate(empty ? [] : visiblePosts(userId, { handle }), pagination));
    }),
  ),

  http.get(apiPath('/profiles/:handle/followers'), onProfile((info) => answerFollows(info, 'followers'))),
  http.get(apiPath('/profiles/:handle/following'), onProfile((info) => answerFollows(info, 'following'))),

  http.put(apiPath('/profiles/:handle/follow'), onProfile(({ userId, handle }) => setRelation(userId, handle, 'follow', true), WRITES)),
  http.delete(apiPath('/profiles/:handle/follow'), onProfile(({ userId, handle }) => setRelation(userId, handle, 'follow', false), WRITES)),
  http.put(apiPath('/profiles/:handle/block'), onProfile(({ userId, handle }) => setRelation(userId, handle, 'block', true), WRITES)),
  http.delete(apiPath('/profiles/:handle/block'), onProfile(({ userId, handle }) => setRelation(userId, handle, 'block', false), WRITES)),

  http.put(apiPath('/posts/:postId/reaction'), onPost(async ({ request, userId, postId }) => setReaction(userId, postId, (await bodyOf(request))?.type ?? 'MISSING'), WRITES_OF('reaction'))),
  http.delete(apiPath('/posts/:postId/reaction'), onPost(({ userId, postId }) => setReaction(userId, postId, null), WRITES)),
  http.post(apiPath('/posts/:postId/reports'), onPost(async ({ request, userId, postId }) => reportPost(userId, postId, await bodyOf(request)), WRITES_OF('report'))),
];
