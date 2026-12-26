import { HttpResponse } from 'msw';
import { IMAGE_MAX_BYTES, IMAGE_TYPES, isTopicSlug, MAX_SYMBOLS, MAX_TOPICS, POST_LIMITS } from '../utils/postContract.js';
import { checkProfileInput, REACTIONS, REPORT_DETAIL_MAX, REPORT_REASONS } from '../utils/profileContract.js';
import { utf8ByteLength } from '../utils/textLimits.js';
import { clone, errorResponse, fieldIssue, jsonResponse, notFound, validationError } from './http.js';
import { MOCK_NOW } from './data/anchor.js';
import { feed, follows as seedFollows, profiles as seedProfiles, replies as seedReplies, topics as knownTopics } from './data/community.js';
import { postPictures } from './data/postPictures.js';
import { instruments } from './data/instruments.js';

/**
 * What a customer can change in the community, in memory of THIS page: profiles, posts and replies, follows, blocks, reactions and reports. Loading the page again starts from the dataset, like every other part
 * of the mock.
 *
 * The checks, their order and their codes follow backend/src/modules/community (read only): a profile is needed to follow, block and react (409 PROFILE_REQUIRED), not to report; a block ends follows both ways and
 * hides both people's posts from each other; repeating a call changes nothing; one report per customer and revision. ASUMSI: every caller is a customer.
 *
 * Writing: at most 10 posts and replies in an hour, an edit names the revision it started from, and a text that promises a sure profit is HELD_FOR_REVIEW. ASUMSI: only that screening rule of the backend is here, the
 * clock stands still (so "an hour" is "since the page was loaded"), and nobody ever decides about a held post.
 *
 * Pictures: POST /uploads keeps the file of a customer, and a post names it by its id (at most 4, each used by one post only); GET /posts/{id}/attachments/{id} gives it back to whoever may see the post.
 * ASUMSI: there is no virus scanner here, so an upload is CLEAN at once, and only the picture types a post may have are taken (no PDF).
 */
const MAX_POSTS_PER_HOUR = 10;
const SURE_PROFIT = /\b(pasti (naik|untung|cuan)|dijamin (untung|naik|cuan)|tanpa risiko)\b/i;
const TEXT_FIELDS = Object.keys(POST_LIMITS).filter((field) => field !== 'sponsorName');
const POST_ONLY_FIELDS = [...TEXT_FIELDS.filter((field) => field !== 'body' && field !== 'conflictDisclosure'), 'sponsorName', 'topics', 'symbols', 'attachments', 'researchLinks'];

const RESERVED_HANDLE_PARTS = ['bions', 'bni', 'admin', 'official', 'resmi', 'moderator', 'support', 'staff', 'system', 'sistem'];

let posts = []; // posts and replies: CommunityPost with the user id of the writer
let written = new Map(); // userId -> how many posts and replies this customer wrote on this page (the limit of an hour is per customer)
let pastRevisions = new Map(); // postId -> the revisions an edit replaced, oldest first (Batch 20c)
let profiles = [];
let follows = new Set(); // "actorUserId>targetUserId"
let blocks = new Set();
let reactions = new Map(); // "userId:postId" -> type
let reports = new Map(); // "userId:postId:revisionNo" -> report
let uploads = new Map(); // fileId -> { fileId, userId, type, bytes, usedBy: postId | null }
let pictures = new Map(); // attachmentId -> { type, bytes }
let lastId = 0; // of uploads and attachments
let reportMeta = new Map(); // reportId -> { reporterUserId, detail }: what ONLY a moderator reads (Batch 21e); never part of the customer's answer
let writeGuard = null; // (userId, 'POST' | 'REPLY') => Response | null: set by the moderation state (a restriction stops writing)
const resetListeners = new Set(); // called after every reset: the moderation fixtures (moderationState.js) lay themselves over the dataset again

/**
 * Back to the dataset (tests and the developer controls).
 * @param {{ ownProfile?: boolean }} [options] ownProfile false: Raka, the customer of the dataset, has not made a profile yet
 */
export function resetCommunity({ ownProfile = true } = {}) {
  posts = clone([...feed, ...seedReplies]).map((post) => ({ ...post, authorUserId: seedProfiles.find((profile) => profile.handle === post.author.handle).userId })); // the writer stays the same person after a change of handle
  written = new Map();
  pastRevisions = new Map();
  profiles = clone(seedProfiles).filter((profile) => ownProfile || profile.userId !== 1);
  follows = new Set(seedFollows.filter((pair) => ownProfile || !pair.includes(1)).map((pair) => pair.join('>')));
  blocks = new Set();
  reactions = new Map(ownProfile ? [['1:202', 'USEFUL']] : []);
  reports = new Map();
  uploads = new Map();
  pictures = new Map(Object.entries(postPictures).map(([attachmentId, { type, base64 }]) => [Number(attachmentId), { type, bytes: Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)) }]));
  lastId = 9000;
  reportMeta = new Map();
  resetListeners.forEach((listener) => listener());
}
resetCommunity();

const edge = (from, to) => `${from}>${to}`;
const profileOfUser = (userId) => profiles.find((profile) => profile.userId === userId) ?? null;
const profileByHandle = (handle) => profiles.find((profile) => profile.handle === handle) ?? null;

const blockedEitherWay = (a, b) => blocks.has(edge(a, b)) || blocks.has(edge(b, a));

const profileNotFound = () => notFound('PROFILE_NOT_FOUND', 'Profile not found.');
const postNotFound = () => notFound('POST_NOT_FOUND', 'Post not found.');
const conflict = (code, message) => errorResponse({ status: 409, code, message });
const profileRequired = () => conflict('PROFILE_REQUIRED', 'Make a community profile first.');

const asMine = (profile) => ({ handle: profile.handle, displayName: profile.displayName, bio: profile.bio, badge: profile.badge, createdAt: profile.createdAt });
const relationOf = (userId, target) => ({ handle: target.handle, following: follows.has(edge(userId, target.userId)), followedBy: follows.has(edge(target.userId, userId)), blocking: blocks.has(edge(userId, target.userId)) });

function countsOf(post, viewerId) {
  const counts = { ...post.reactions };
  let mine = null;
  for (const [key, type] of reactions) {
    const [userId, postId] = key.split(':').map(Number);
    if (postId !== post.postId) continue;
    counts[type] += 1;
    if (userId === viewerId) mine = type;
  }
  return { reactions: counts, myReaction: mine };
}

const hasAuthor = (post) => profileOfUser(post.authorUserId) !== null; // Raka's own posts are not there while he has no profile
const isPublic = (post) => post.status === 'PUBLISHED' && hasAuthor(post);
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const newestFirst = (a, b) => compare(b.publishedAt, a.publishedAt) || b.postId - a.postId;

function asSeenBy({ authorUserId, moderation = null, ...post }, viewerId) {
  const author = profileOfUser(authorUserId);
  const isMine = authorUserId === viewerId;
  return {
    ...clone(post),
    author: { handle: author.handle, displayName: author.displayName, badge: author.badge },
    isMine,
    ...(isMine ? { moderation: clone(moderation) } : {}),
    replyCount: posts.filter((reply) => reply.parentPostId === post.postId && isPublic(reply)).length,
    ...countsOf(post, viewerId),
    // others see clean files only, without their state or file id (schema PostAttachment)
    attachments: post.attachments
      .filter((file) => isMine || file.status === 'CLEAN')
      .map(({ attachmentId, type, status, sizeBytes, fileId = null }) => ({ attachmentId, type, sizeBytes, ...(isMine ? { fileId, status } : {}), url: `/api/v1/posts/${post.postId}/attachments/${attachmentId}` })),
  };
}

/**
 * The published posts this person may see, newest first (nobody sees the posts of someone they blocked, or who blocked them).
 * @param {number} viewerId
 * @param {{ handle?: string | null, topic?: string | null, following?: boolean }} [filter] following: only the people this viewer follows
 */
export function visiblePosts(viewerId, { handle = null, topic = null, following = false } = {}) {
  return posts
    .filter((post) => post.parentPostId === null && isPublic(post) && !blockedEitherWay(viewerId, post.authorUserId))
    .filter((post) => (handle === null || profileOfUser(post.authorUserId).handle === handle) && (topic === null || post.topics.some(({ slug }) => slug === topic)) && (!following || follows.has(edge(viewerId, post.authorUserId))))
    .sort(newestFirst)
    .map((post) => asSeenBy(post, viewerId));
}

/** Any post or reply this person may open: a published one, or their own. Blocks do not matter here (as in the backend). */
const findPost = (postId, viewerId) => posts.find((post) => post.postId === postId && hasAuthor(post) && (post.status === 'PUBLISHED' || post.authorUserId === viewerId)) ?? null;

export function readPost(userId, postId) {
  const post = findPost(postId, userId);
  return post ? jsonResponse(asSeenBy(post, userId)) : postNotFound();
}

/** The replies to a post, oldest first, or null when the post is not there for this person. */
export function visibleReplies(userId, postId) {
  if (!findPost(postId, userId)) return null;
  return posts
    .filter((reply) => reply.parentPostId === postId && hasAuthor(reply) && (reply.status === 'PUBLISHED' || reply.authorUserId === userId) && !blockedEitherWay(userId, reply.authorUserId))
    .sort((a, b) => a.postId - b.postId) // the order of writing; an edit keeps its place
    .map((reply) => asSeenBy(reply, userId));
}

export const listTopics = () => jsonResponse({ data: clone(knownTopics) });

export const profileExists = (handle) => profileByHandle(handle) !== null;

export function readMyProfile(userId) {
  const profile = profileOfUser(userId);
  return profile ? jsonResponse(asMine(profile)) : profileNotFound();
}

export function readProfile(userId, handle) {
  const target = profileByHandle(handle);
  if (!target) return profileNotFound();
  const viewer = profileOfUser(userId);
  const isMe = target.userId === userId;
  const ending = `>${target.userId}`;
  const starting = `${target.userId}>`;
  return jsonResponse({
    handle: target.handle,
    displayName: target.displayName,
    bio: target.bio,
    badge: target.badge,
    joinedAt: target.createdAt,
    stats: {
      followers: [...follows].filter((key) => key.endsWith(ending)).length,
      following: [...follows].filter((key) => key.startsWith(starting)).length,
      posts: posts.filter((post) => post.parentPostId === null && isPublic(post) && post.authorUserId === target.userId).length,
    },
    isMe,
    relation: isMe || !viewer ? null : relationOf(userId, target),
  });
}

/**
 * The people behind the numbers of a profile, newest follow first, or null when nobody has this handle. As in the backend: without the people this viewer blocked or who blocked them, and empty when that is the profile itself.
 * @param {'followers' | 'following'} list
 */
export function listFollows(userId, handle, list) {
  const target = profileByHandle(handle);
  if (!target) return null;
  if (blockedEitherWay(userId, target.userId)) return [];
  const hasProfile = profileOfUser(userId) !== null;
  return [...follows]
    .reverse()
    .map((key) => key.split('>').map(Number))
    .filter(([from, to]) => (list === 'followers' ? to : from) === target.userId)
    .map(([from, to]) => profileOfUser(list === 'followers' ? from : to))
    .filter((person) => !blockedEitherWay(userId, person.userId))
    .map((person) => {
      const isMe = person.userId === userId;
      return { handle: person.handle, displayName: person.displayName, badge: person.badge, isMe, relation: isMe || !hasProfile ? null : relationOf(userId, person) };
    });
}

/** The shape and the lengths of the profile body (what the backend's validation checks BEFORE the service): a refusal, or null. */
function profileShapeProblem(input) {
  const known = ['handle', 'displayName', 'bio'];
  const isObject = input !== null && typeof input === 'object' && !Array.isArray(input);
  if (!isObject || typeof input.handle !== 'string' || typeof input.displayName !== 'string' || Object.keys(input).some((key) => !known.includes(key)) || !['string', 'undefined'].includes(typeof (input.bio ?? undefined))) {
    return validationError([fieldIssue('body', null, 'INVALID_TYPE', 'Send handle, displayName and optionally bio.')]);
  }
  const { errors } = checkProfileInput({ handle: input.handle, displayName: input.displayName, bio: input.bio ?? '' });
  const details = ['displayName', 'bio'].filter((field) => errors[field]).map((field) => fieldIssue('body', field, 'TOO_BIG', 'Too long or empty.'));
  return details.length > 0 ? validationError(details) : null;
}

export function saveMyProfile(userId, input) {
  const problem = profileShapeProblem(input);
  if (problem) return problem;
  const { body, errors } = checkProfileInput({ handle: input.handle, displayName: input.displayName, bio: input.bio ?? '' });
  const reserved = RESERVED_HANDLE_PARTS.some((part) => body.handle.includes(part));
  if (errors.handle || reserved) {
    return errorResponse({ status: 400, code: 'HANDLE_NOT_ALLOWED', message: 'This handle can not be used.', details: [fieldIssue('body', 'handle', errors.handle ? 'HANDLE_FORMAT' : 'HANDLE_RESERVED', 'This handle can not be used.')] });
  }
  const holder = profileByHandle(body.handle);
  if (holder && holder.userId !== userId) return conflict('HANDLE_TAKEN', 'This handle is taken.');
  const existing = profileOfUser(userId);
  if (existing) {
    Object.assign(existing, body);
    return jsonResponse(asMine(existing));
  }
  const created = { userId, ...body, badge: 'NONE', createdAt: MOCK_NOW };
  profiles.push(created);
  return jsonResponse(asMine(created), { status: 201 });
}

/** @param {'follow' | 'block'} kind */
export function setRelation(userId, handle, kind, on) {
  const mine = profileOfUser(userId);
  if (!mine) return profileRequired();
  const target = profileByHandle(handle);
  if (!target) return profileNotFound();
  if (target.userId === userId) return conflict('CANNOT_TARGET_SELF', 'You cannot follow or block yourself.');
  const key = edge(userId, target.userId);
  if (kind === 'follow' && on && blockedEitherWay(userId, target.userId)) return errorResponse({ status: 403, code: 'BLOCKED', message: 'You cannot follow this profile.' });
  const set = kind === 'follow' ? follows : blocks;
  if (on) set.add(key);
  else set.delete(key);
  if (kind === 'block' && on) {
    follows.delete(key);
    follows.delete(edge(target.userId, userId));
  }
  return jsonResponse(relationOf(userId, target));
}

/** The text of a post or reply as sent, or what is wrong with it (the limits of the contract, in characters and in bytes). */
function readTexts(input, isReply) {
  const known = ['body', 'conflictDisclosure', ...POST_ONLY_FIELDS, 'expectedRevisionNo'];
  if (input === null || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some((key) => !known.includes(key))) return { details: [fieldIssue('body', null, 'INVALID_TYPE', 'Send the fields of the contract.')] };
  const details = [];
  const texts = {};
  for (const [field, { max, maxBytes }] of Object.entries(POST_LIMITS)) {
    const value = typeof input[field] === 'string' ? input[field].trim() : (input[field] ?? null);
    const required = field === 'body' || field === 'conflictDisclosure';
    if (value !== null && typeof value !== 'string') details.push(fieldIssue('body', field, 'INVALID_TYPE', 'Text expected.'));
    else if (required && !value) details.push(fieldIssue('body', field, 'TOO_SMALL', 'This field is required.'));
    else if (value !== null && (value.length > max || utf8ByteLength(value) > maxBytes)) details.push(fieldIssue('body', field, 'TOO_BIG', 'Too long.'));
    texts[field] = value || null;
  }
  const list = (field, max, isValid) => {
    if (input[field] !== undefined && !(Array.isArray(input[field]) && input[field].length <= max && input[field].every(isValid))) details.push(fieldIssue('body', field, 'INVALID_VALUE', `At most ${max}.`));
  };
  list('topics', MAX_TOPICS, isTopicSlug);
  list('symbols', MAX_SYMBOLS, (value) => typeof value === 'string');
  if (details.length > 0) return { details };
  const { sponsorName, ...content } = texts;
  const extra = isReply ? POST_ONLY_FIELDS.filter((field) => texts[field] || input[field]?.length > 0) : [];
  return { content, sponsorName, extra };
}

/** Topics and stocks that do not exist are named in the answer. */
function readTags(input) {
  const unknown = [
    ...(input.topics ?? []).filter((slug) => !knownTopics.some((topic) => topic.slug === slug)).map((slug) => fieldIssue('body', 'topics', 'UNKNOWN_TOPIC', `No topic "${slug}".`)),
    ...(input.symbols ?? []).filter((symbol) => !instruments.some((instrument) => instrument.symbol === symbol)).map((symbol) => fieldIssue('body', 'symbols', 'UNKNOWN_SYMBOL', `No stock "${symbol}".`)),
  ];
  if (unknown.length > 0) return { refusal: errorResponse({ status: 400, code: 'UNKNOWN_TAG', message: 'Some topics or stocks do not exist.', details: unknown }) };
  return {
    ...(input.topics ? { topics: knownTopics.filter((topic) => input.topics.includes(topic.slug)).map(({ slug, name }) => ({ slug, name })) } : {}),
    ...(input.symbols ? { symbols: [...input.symbols].sort() } : {}),
  };
}

/** What the screening makes of the text: published at once, or held until a moderator decides. */
function screen(content, revisionNo) {
  if (!TEXT_FIELDS.some((field) => SURE_PROFIT.test(content[field] ?? ''))) return null;
  return { action: 'HIDE', reason: 'Held automatically: GUARANTEED_PROFIT', decidedBy: 'SYSTEM', revisionNo, decidedAt: MOCK_NOW };
}

/** The type of a file by its first bytes (as the backend does), or null. */
function typeOfBytes(bytes) {
  const starts = (...head) => head.every((value, index) => bytes[index] === value);
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0x52, 0x49, 0x46, 0x46) && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

/** POST /uploads: the raw file of a customer, kept for a post to name. */
export function receiveUpload(userId, { contentType, bytes }) {
  const type = String(contentType ?? '').split(';')[0].trim().toLowerCase();
  if (!IMAGE_TYPES.includes(type)) return errorResponse({ status: 415, code: 'UNSUPPORTED_FILE_TYPE', message: 'Send a PNG, JPEG or WebP picture.' });
  if (bytes.length === 0) return errorResponse({ status: 400, code: 'EMPTY_FILE', message: 'The file is empty.' });
  if (bytes.length > IMAGE_MAX_BYTES) return errorResponse({ status: 413, code: 'FILE_TOO_LARGE', message: 'The file is too large.', details: [{ maxBytes: IMAGE_MAX_BYTES }] });
  if (typeOfBytes(bytes) !== type) return errorResponse({ status: 415, code: 'FILE_TYPE_MISMATCH', message: 'The bytes are not the declared type.' });
  lastId += 1;
  uploads.set(lastId, { fileId: lastId, userId, type, bytes, usedBy: null });
  return jsonResponse({ fileId: lastId, purpose: 'POST_ATTACHMENT', status: 'CLEAN', usable: true, type, sizeBytes: bytes.length, uploadedAt: MOCK_NOW }, { status: 202 });
}

/** The files a post names, as its attachments, or why they can not be used. A file that this post already had keeps its attachment. */
function attachFiles(userId, ids, postId, before = []) {
  if (!Array.isArray(ids) || ids.length > 4 || new Set(ids).size !== ids.length || !ids.every((value) => Number.isSafeInteger(value) && value > 0)) return { refusal: validationError([fieldIssue('body', 'attachments', 'INVALID_VALUE', 'At most 4 different file ids.')]) };
  for (const fileId of ids) {
    const file = uploads.get(fileId);
    if (!file || file.userId !== userId) return { refusal: notFound('FILE_NOT_FOUND', `File ${fileId} not found.`) };
    if (file.usedBy !== null && file.usedBy !== postId) return { refusal: conflict('FILE_ALREADY_USED', `File ${fileId} is attached to another post.`) };
  }
  return {
    attachments: ids.map((fileId) => {
      const file = uploads.get(fileId);
      file.usedBy = postId;
      const kept = before.find((item) => item.fileId === fileId);
      if (kept) return kept;
      lastId += 1;
      pictures.set(lastId, { type: file.type, bytes: file.bytes });
      return { attachmentId: lastId, fileId, type: file.type, status: 'CLEAN', sizeBytes: file.bytes.length };
    }),
  };
}

/** GET /posts/{id}/attachments/{attachmentId}: the file, for whoever may see the post (others: a clean one only). */
export function readAttachment(userId, postId, attachmentId) {
  const post = findPost(postId, userId);
  if (!post) return postNotFound();
  const file = post.attachments.find((item) => item.attachmentId === attachmentId);
  const picture = pictures.get(attachmentId);
  if (!file || !picture || (file.status !== 'CLEAN' && post.authorUserId !== userId)) return notFound('ATTACHMENT_NOT_FOUND', 'Attachment not found.');
  if (file.status !== 'CLEAN') return conflict('FILE_NOT_AVAILABLE', 'This file is not available.');
  return new HttpResponse(picture.bytes, { status: 200, headers: { 'Content-Type': picture.type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
}

const refuseExtra = (extra) => errorResponse({ status: 400, code: 'FIELD_NOT_ALLOWED_ON_REPLY', message: 'A reply has only a body and a conflict disclosure.', details: extra.map((field) => fieldIssue('body', field, 'NOT_ALLOWED_ON_REPLY', 'Remove this field.')) });

/** POST /posts (parentPostId null) and POST /posts/{id}/replies. */
export function writePost(userId, input, parentPostId = null) {
  const { details, content, sponsorName, extra } = readTexts(input, parentPostId !== null);
  if (details) return validationError(details);
  if (extra.length > 0) return refuseExtra(extra);
  if (!profileOfUser(userId)) return profileRequired();
  if (parentPostId !== null) {
    const parent = findPost(parentPostId, userId);
    if (!parent) return postNotFound();
    if (parent.status !== 'PUBLISHED') return conflict('POST_NOT_PUBLISHED', 'This post is not published.');
    if (blockedEitherWay(userId, parent.authorUserId)) return errorResponse({ status: 403, code: 'BLOCKED', message: 'You cannot reply to this post.' });
    if (parent.parentPostId !== null) return conflict('CANNOT_REPLY_TO_REPLY', 'Reply to the post itself.');
  }
  const restricted = writeGuard?.(userId, parentPostId === null ? 'POST' : 'REPLY') ?? null;
  if (restricted) return restricted;
  if ((written.get(userId) ?? 0) >= MAX_POSTS_PER_HOUR) return errorResponse({ status: 429, code: 'TOO_MANY_POSTS', message: `You can write at most ${MAX_POSTS_PER_HOUR} posts and replies per hour.`, retryAfterSeconds: 3600 });
  const { refusal, topics = [], symbols = [] } = readTags(input);
  if (refusal) return refusal;
  const postId = Math.max(...posts.map((post) => post.postId)) + 1;
  const { refusal: fileRefusal, attachments = [] } = input.attachments === undefined ? {} : attachFiles(userId, input.attachments, postId);
  if (fileRefusal) return fileRefusal;
  const moderation = screen(content, 1);
  const created = {
    postId,
    parentPostId,
    status: moderation ? 'HELD_FOR_REVIEW' : 'PUBLISHED',
    authorUserId: userId,
    revisionNo: 1,
    edited: false,
    publishedAt: moderation ? null : MOCK_NOW,
    updatedAt: MOCK_NOW,
    textFormat: 'PLAIN',
    content,
    sponsorship: { sponsored: sponsorName !== null, sponsorName },
    topics,
    symbols,
    attachments,
    researchLinks: [],
    reactions: { LIKE: 0, USEFUL: 0 },
    moderation,
  };
  posts.push(created);
  written.set(userId, (written.get(userId) ?? 0) + 1);
  return jsonResponse(asSeenBy(created, userId), { status: 201 });
}

/** PUT /posts/{id}: the whole text again, as a new revision. Topics and stocks stay when they are not named. */
export function editPost(userId, postId, input) {
  const { details, content, sponsorName, extra } = readTexts(input, false);
  if (details) return validationError(details);
  if (!Number.isSafeInteger(input.expectedRevisionNo) || input.expectedRevisionNo < 1) return validationError([fieldIssue('body', 'expectedRevisionNo', 'INVALID_VALUE', 'Name the revision.')]);
  if (!profileOfUser(userId)) return profileRequired();
  const post = findPost(postId, userId);
  if (!post) return postNotFound();
  if (post.authorUserId !== userId) return errorResponse({ status: 403, code: 'NOT_YOUR_POST', message: 'This is not your post.' });
  const tooMuch = post.parentPostId === null ? extra : readTexts(input, true).extra;
  if (tooMuch.length > 0) return refuseExtra(tooMuch);
  if (post.status !== 'PUBLISHED' && post.status !== 'HELD_FOR_REVIEW') return conflict('POST_NOT_EDITABLE', 'A hidden or removed post cannot be edited.');
  const restrictedEdit = writeGuard?.(userId, post.parentPostId === null ? 'POST' : 'REPLY') ?? null;
  if (restrictedEdit && post.revisionNo === input.expectedRevisionNo) return restrictedEdit;
  if (post.revisionNo !== input.expectedRevisionNo) return conflict('REVISION_CONFLICT', 'The post changed since you opened it. Reload it and edit again.');
  const { refusal, ...tags } = readTags(input);
  if (refusal) return refusal;
  const { refusal: fileRefusal, attachments } = input.attachments === undefined ? { attachments: post.attachments } : attachFiles(userId, input.attachments, post.postId, post.attachments); // left out: kept
  if (fileRefusal) return fileRefusal;
  const revisionNo = post.revisionNo + 1;
  const moderation = screen(content, revisionNo);
  pastRevisions.set(postId, [...(pastRevisions.get(postId) ?? []), { revisionNo: post.revisionNo, createdAt: post.updatedAt, content: clone(post.content), sponsorship: clone(post.sponsorship), hidden: post.status !== 'PUBLISHED' }]);
  Object.assign(post, { content, sponsorship: { sponsored: sponsorName !== null, sponsorName }, ...tags, attachments, revisionNo, edited: true, updatedAt: MOCK_NOW });
  if (moderation) Object.assign(post, { status: 'HELD_FOR_REVIEW', moderation }); // a held post stays held, also when the new text is fine
  return jsonResponse(asSeenBy(post, userId));
}

/**
 * GET /posts/{id}/revisions: every revision of a post this person may open, oldest first (the last is the current one). The author sees them all; another reader does not see a revision that was held when an edit replaced it
 * (the contract: "an earlier revision whose latest decision is HIDE or REMOVE"). The revisions of a post of the dataset that was edited before this page (revisionNo above 1) are made up here, without their old text: ASUMSI, the dataset
 * keeps only the current text.
 */
export function listRevisions(userId, postId) {
  const post = findPost(postId, userId);
  if (!post) return postNotFound();
  const isAuthor = post.authorUserId === userId;
  const made = pastRevisions.get(postId) ?? [];
  const missing = Array.from({ length: post.revisionNo - 1 }, (_, index) => index + 1).filter((number) => !made.some((past) => past.revisionNo === number));
  const earlier = [
    ...missing.map((revisionNo) => ({ revisionNo, createdAt: post.publishedAt ?? post.updatedAt, content: { ...clone(post.content), body: 'Versi sebelumnya (isi lama tidak tersimpan di data contoh).' }, sponsorship: clone(post.sponsorship), hidden: false })),
    ...made,
  ].sort((a, b) => a.revisionNo - b.revisionNo);
  const shown = [...earlier, { revisionNo: post.revisionNo, createdAt: post.updatedAt, content: clone(post.content), sponsorship: clone(post.sponsorship), hidden: false }].filter((revision) => isAuthor || !revision.hidden);
  return jsonResponse({
    postId,
    currentRevisionNo: post.revisionNo,
    data: shown.map(({ hidden, ...revision }) => ({ ...revision, textFormat: 'PLAIN' })), // eslint-disable-line no-unused-vars
  });
}

/**
 * The refusal the backend's body validation (zod, before the service) gives to a write, or null when the body is well formed (Batch 20d). It changes nothing. The handler uses it for a caller who is not a customer: the backend
 * checks the body first and the customer role after (`requireCustomer` is the first line of the service), so a staff member who sends a bad body is told 400 and one who sends a good body is told 403 CUSTOMERS_ONLY.
 * @param {'profile' | 'post' | 'reply' | 'edit' | 'reaction' | 'report'} kind
 */
export function refuseInvalidWrite(kind, input) {
  if (kind === 'profile') return profileShapeProblem(input);
  if (kind === 'reaction') return REACTIONS.includes(input?.type) ? null : validationError([fieldIssue('body', 'type', 'INVALID_VALUE', 'type must be LIKE or USEFUL.')]);
  if (kind === 'report') return reportShapeProblem(input);
  const { details, extra } = readTexts(input, kind === 'reply');
  if (details) return validationError(details);
  if (kind === 'edit' && !Number.isSafeInteger(input.expectedRevisionNo)) return validationError([fieldIssue('body', 'expectedRevisionNo', 'INVALID_VALUE', 'Name the revision.')]);
  if (extra.length > 0) return refuseExtra(extra);
  return null;
}

/** What a moderator would do (tests and the developer controls): the contract has this route only for staff. */
export function moderatePost(postId, { status, reason = null }) {
  const post = posts.find((item) => item.postId === postId);
  const action = { PUBLISHED: 'KEEP', HIDDEN: 'HIDE', REMOVED: 'REMOVE' }[status];
  Object.assign(post, { status, publishedAt: post.publishedAt ?? MOCK_NOW, moderation: { action, reason, decidedBy: 'HUMAN', revisionNo: post.revisionNo, decidedAt: MOCK_NOW } });
}

/** @param {string | null} type null takes my reaction away */
export function setReaction(userId, postId, type) {
  if (type !== null && !REACTIONS.includes(type)) return validationError([fieldIssue('body', 'type', 'INVALID_VALUE', 'type must be LIKE or USEFUL.')]);
  if (!profileOfUser(userId)) return profileRequired();
  const post = findPost(postId, userId);
  if (!post) return postNotFound();
  if (type !== null && post.status !== 'PUBLISHED') return conflict('POST_NOT_PUBLISHED', 'This post is not published.');
  if (type !== null && blockedEitherWay(userId, post.authorUserId)) return errorResponse({ status: 403, code: 'BLOCKED', message: 'You cannot react to this post.' });
  if (type === null) reactions.delete(`${userId}:${postId}`);
  else reactions.set(`${userId}:${postId}`, type);
  return jsonResponse({ postId, ...countsOf(post, userId) });
}

function reportShapeProblem(input) {
  const valid = input !== null && typeof input === 'object' && Number.isSafeInteger(input.revisionNo) && input.revisionNo > 0 && REPORT_REASONS.includes(input.reasonCode)
    && (input.detail === null || input.detail === undefined || (typeof input.detail === 'string' && input.detail.length <= REPORT_DETAIL_MAX));
  return valid ? null : validationError([fieldIssue('body', 'reasonCode', 'INVALID_VALUE', 'Send revisionNo, reasonCode and optionally detail.')]);
}

export function reportPost(userId, postId, input) {
  const problem = reportShapeProblem(input);
  if (problem) return problem;
  const post = findPost(postId, userId);
  if (!post) return postNotFound();
  if (post.authorUserId === userId) return conflict('CANNOT_REPORT_OWN_POST', 'You cannot report your own post.');
  if (input.revisionNo > post.revisionNo) return notFound('REVISION_NOT_FOUND', 'This post has no such revision.');
  const key = `${userId}:${postId}:${input.revisionNo}`;
  if (reports.has(key)) return conflict('ALREADY_REPORTED', 'You already reported this version.');
  const report = { reportId: reports.size + 1, postId, revisionNo: input.revisionNo, reasonCode: input.reasonCode, status: 'OPEN', createdAt: MOCK_NOW };
  reports.set(key, report);
  reportMeta.set(report.reportId, { reporterUserId: userId, detail: typeof input.detail === 'string' ? input.detail : null });
  return jsonResponse(report, { status: 201 });
}

/**
 * The seams of the STAFF MODERATION state (Batch 21e, moderationState.js), the only ways it reaches what the customer writes. There is ONE community: the moderator decides about the very posts, revisions and reports below, and
 * a restriction stops the very writes above. These functions change nothing by themselves.
 *   onCommunityReset(listener)      called after every reset (the moderation fixtures and its own state start again with the dataset)
 *   setCommunityWriteGuard(guard)   asked before a customer writes or edits a post or reply: a Response (403 COMMUNITY_RESTRICTED) or null
 *   communityForModeration()        the LIVE posts, reports and the revisions an edit replaced, plus who the people are: a moderator reads and changes them in place
 */
export const onCommunityReset = (listener) => {
  resetListeners.add(listener);
};
export const setCommunityWriteGuard = (guard) => {
  writeGuard = guard;
};
export const communityForModeration = () => ({ posts, reports, reportMeta, pastRevisions, profiles, profileOfUser, profileByHandle });
