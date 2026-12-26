/**
 * Komunitas di mode Firebase. Berbeda dari data pribadi, isinya dibaca semua pengguna yang masuk:
 *   profiles/{uid}, handles/{handle} (supaya nama unik), posts/{id}, replies/{id}, reactions/{id}_{uid},
 *   follows/{dari}_{ke}, blocks/{dari}_{ke}, reports/{id}_{versi}_{uid}.
 * Tidak ada moderator, jadi postingan langsung terbit. Aturan aksesnya di firebase/firestore.rules.
 */
import { fail, invalid } from './failure';
import { currentNames, isSymbol } from './market';
import { CONFLICT, writeDelete, writeSet } from './rest';

const FEED_LIMIT = 200;
const POSTS_PER_HOUR = 10;
const HANDLE = /^[a-z0-9_]{3,30}$/;
const RESERVED = ['bions', 'bni', 'admin', 'official', 'resmi', 'moderator', 'support', 'staff', 'system', 'sistem'];
const REASONS = ['SPAM', 'GUARANTEED_PROFIT', 'ABUSE', 'OTHER', 'MISLEADING', 'MANIPULATION'];

const iso = (millis) => new Date(millis).toISOString();
const length = (value) => Array.from(value).length;
const newestFirst = (a, b) => b.publishedAt.localeCompare(a.publishedAt) || b.postId - a.postId;
const dataOf = (rows) => rows.map((row) => row.data);
const edges = (ctx, collection, field, uid) => ctx.db.query(collection, { where: [field, 'EQUAL', uid] }).then(dataOf);

// ------------------------------------------------------------------------------------------------------- profil

const profileOf = async (ctx, uid) => (await ctx.db.get(`profiles/${uid}`))?.data ?? null;
const requireProfile = async (ctx) => (await profileOf(ctx, ctx.uid)) ?? fail(409, 'PROFILE_REQUIRED');

async function findByHandle(ctx, handle) {
  const owner = HANDLE.test(handle) ? await ctx.db.get(`handles/${handle}`) : null;
  const profile = owner && (await profileOf(ctx, owner.data.uid));
  return profile ? { ...profile, uid: owner.data.uid } : fail(404, 'PROFILE_NOT_FOUND');
}

const mineView = ({ handle, displayName, bio, badge, createdAt }) => ({ handle, displayName, bio, badge, createdAt });

export const myProfile = async (ctx) => mineView((await profileOf(ctx, ctx.uid)) ?? fail(404, 'PROFILE_NOT_FOUND'));

export async function saveProfile(ctx) {
  const { handle, displayName, bio = null } = ctx.body ?? {};
  if (typeof handle !== 'string' || !HANDLE.test(handle) || RESERVED.some((part) => handle.includes(part))) fail(400, 'HANDLE_NOT_ALLOWED');
  if (typeof displayName !== 'string' || displayName.trim() === '' || length(displayName) > 80) invalid('displayName', 'INVALID_VALUE');
  if (bio !== null && (typeof bio !== 'string' || length(bio) > 500)) invalid('bio', 'INVALID_VALUE');
  const [current, holder] = await Promise.all([ctx.db.get(`profiles/${ctx.uid}`), ctx.db.get(`handles/${handle}`)]);
  if (holder && holder.data.uid !== ctx.uid) fail(409, 'HANDLE_TAKEN');
  const profile = {
    handle, displayName: displayName.trim(), bio: bio?.trim() || null, badge: 'NONE', createdAt: current?.data.createdAt ?? iso(ctx.now),
  };
  const writes = [writeSet(`profiles/${ctx.uid}`, profile, current)];
  if (!holder) writes.push(writeSet(`handles/${handle}`, { uid: ctx.uid }, null));
  if (current && current.data.handle !== handle) writes.push(writeDelete(`handles/${current.data.handle}`));
  try {
    await ctx.db.commit(writes);
  } catch (error) {
    if (error.code === CONFLICT) fail(409, 'HANDLE_TAKEN');
    throw error;
  }
  return mineView(profile);
}

async function relationWith(ctx, target) {
  const [following, followers, blocked] = await Promise.all([
    edges(ctx, 'follows', 'from', ctx.uid), edges(ctx, 'follows', 'to', ctx.uid), edges(ctx, 'blocks', 'from', ctx.uid),
  ]);
  return {
    handle: target.handle, following: following.some((edge) => edge.to === target.uid),
    followedBy: followers.some((edge) => edge.from === target.uid), blocking: blocked.some((edge) => edge.to === target.uid),
  };
}

export async function publicProfile(ctx) {
  const target = await findByHandle(ctx, ctx.params.handle);
  const isMe = target.uid === ctx.uid;
  const [viewer, followers, following, posts, relation] = await Promise.all([
    profileOf(ctx, ctx.uid), edges(ctx, 'follows', 'to', target.uid), edges(ctx, 'follows', 'from', target.uid),
    edges(ctx, 'posts', 'uid', target.uid), isMe ? null : relationWith(ctx, target),
  ]);
  return {
    handle: target.handle, displayName: target.displayName, bio: target.bio, badge: target.badge, coverCode: null, joinedAt: target.createdAt,
    stats: { followers: followers.length, following: following.length, posts: posts.length }, isMe, relation: viewer ? relation : null,
  };
}

/** @param {'follows'|'blocks'} collection */
export async function setRelation(ctx, collection, on) {
  await requireProfile(ctx);
  const target = await findByHandle(ctx, ctx.params.handle);
  if (target.uid === ctx.uid) fail(409, 'CANNOT_TARGET_SELF');
  const mine = `${ctx.uid}_${target.uid}`;
  if (collection === 'follows' && on && (await hiddenFrom(ctx)).has(target.uid)) fail(403, 'BLOCKED');
  const writes = [on ? writeSet(`${collection}/${mine}`, { from: ctx.uid, to: target.uid, at: iso(ctx.now) }) : writeDelete(`${collection}/${mine}`)];
  if (collection === 'blocks' && on) writes.push(writeDelete(`follows/${mine}`), writeDelete(`follows/${target.uid}_${ctx.uid}`));
  await ctx.db.commit(writes);
  return relationWith(ctx, target);
}

/** Orang yang saya blokir atau yang memblokir saya: postingannya tidak saling terlihat. */
async function hiddenFrom(ctx) {
  const [byMe, ofMe] = await Promise.all([edges(ctx, 'blocks', 'from', ctx.uid), edges(ctx, 'blocks', 'to', ctx.uid)]);
  return new Set([...byMe.map((edge) => edge.to), ...ofMe.map((edge) => edge.from)]);
}

/** @param {'from'|'to'} side Sisi orang yang didaftar: 'from' = pengikut, 'to' = yang diikuti. */
export async function followList(ctx, side) {
  const target = await findByHandle(ctx, ctx.params.handle);
  const [rows, hidden, viewer, mine, toMe] = await Promise.all([
    edges(ctx, 'follows', side === 'from' ? 'to' : 'from', target.uid), hiddenFrom(ctx), profileOf(ctx, ctx.uid),
    edges(ctx, 'follows', 'from', ctx.uid), edges(ctx, 'follows', 'to', ctx.uid),
  ]);
  const shown = hidden.has(target.uid) ? [] : rows.filter((edge) => !hidden.has(edge[side]));
  const page = ctx.page(shown.sort((a, b) => b.at.localeCompare(a.at)).map((edge) => edge[side]));
  const people = await ctx.db.getMany(page.data.map((uid) => `profiles/${uid}`));
  return {
    ...page,
    data: page.data.flatMap((uid) => {
      const person = people.find((row) => row.id === uid)?.data;
      if (!person) return [];
      const { handle, displayName, badge } = person;
      const isMe = uid === ctx.uid;
      const relation = viewer && !isMe
        ? { handle, following: mine.some((edge) => edge.to === uid), followedBy: toMe.some((edge) => edge.from === uid), blocking: false }
        : null;
      return [{ handle, displayName, badge, isMe, relation }];
    }),
  };
}

// --------------------------------------------------------------------------------------------------- postingan

/** Lengkapi satu halaman postingan dengan nama penulis terbaru, jumlah balasan, dan suka. */
async function present(ctx, posts) {
  if (posts.length === 0) return [];
  const ids = posts.map((post) => post.postId);
  const [authors, replies, reactions] = await Promise.all([
    ctx.db.getMany([...new Set(posts.map((post) => post.uid))].map((uid) => `profiles/${uid}`)),
    ctx.db.query('replies', { where: ['parentPostId', 'IN', ids] }).then(dataOf),
    ctx.db.query('reactions', { where: ['postId', 'IN', ids] }).then(dataOf),
  ]);
  return posts.map((post) => {
    const author = authors.find((row) => row.id === post.uid)?.data;
    const mine = reactions.filter((item) => item.postId === post.postId);
    return {
      postId: post.postId, parentPostId: post.parentPostId, status: 'PUBLISHED', isMine: post.uid === ctx.uid,
      author: { handle: author?.handle ?? '', displayName: author?.displayName ?? '', badge: author?.badge ?? 'NONE' },
      revisionNo: 1, edited: false, publishedAt: post.publishedAt, updatedAt: post.publishedAt,
      content: { title: null, body: currentNames(post.body), thesis: null, evidenceText: null, riskStatement: null, investmentHorizon: null, conflictDisclosure: post.conflictDisclosure },
      sponsorship: { sponsored: false, sponsorName: null }, symbols: (post.symbols ?? []).map(currentNames), topics: [], attachments: [], researchLinks: [],
      replyCount: replies.filter((item) => item.parentPostId === post.postId).length,
      reactions: { LIKE: mine.filter((item) => item.type === 'LIKE').length, USEFUL: mine.filter((item) => item.type === 'USEFUL').length },
      myReaction: mine.find((item) => item.uid === ctx.uid)?.type ?? null, moderation: null,
    };
  });
}

async function presentPage(ctx, posts) {
  const page = ctx.page(posts);
  return { ...page, data: await present(ctx, page.data) };
}

export async function feed(ctx) {
  const isFollowing = ctx.query.scope === 'following';
  const [posts, hidden, following] = await Promise.all([
    ctx.db.query('posts', { newestBy: 'publishedAt', limit: FEED_LIMIT }).then(dataOf), hiddenFrom(ctx),
    isFollowing ? edges(ctx, 'follows', 'from', ctx.uid) : [],
  ]);
  const followed = new Set(following.map((edge) => edge.to));
  return presentPage(ctx, posts.filter((post) => !hidden.has(post.uid) && (!isFollowing || followed.has(post.uid))).sort(newestFirst));
}

export async function profilePosts(ctx) {
  const target = await findByHandle(ctx, ctx.params.handle);
  const [posts, hidden] = await Promise.all([edges(ctx, 'posts', 'uid', target.uid), hiddenFrom(ctx)]);
  return presentPage(ctx, hidden.has(target.uid) ? [] : posts.sort(newestFirst));
}

async function findPost(ctx, postId) {
  const [post, reply] = await Promise.all([ctx.db.get(`posts/${postId}`), ctx.db.get(`replies/${postId}`)]);
  return (post ?? reply)?.data ?? fail(404, 'POST_NOT_FOUND');
}

export const readPost = async (ctx) => (await present(ctx, [await findPost(ctx, ctx.params.postId)]))[0];

export async function listReplies(ctx) {
  await findPost(ctx, ctx.params.postId);
  const [replies, hidden] = await Promise.all([edges(ctx, 'replies', 'parentPostId', ctx.params.postId), hiddenFrom(ctx)]);
  return presentPage(ctx, replies.filter((reply) => !hidden.has(reply.uid)).sort((a, b) => a.postId - b.postId));
}

/** @param {number|null} parentPostId null = postingan baru, selain itu balasan. */
export async function write(ctx, parentPostId) {
  const { body, conflictDisclosure, symbols = [] } = ctx.body ?? {};
  if (typeof body !== 'string' || body.trim() === '' || length(body) > 3000) invalid('body', 'INVALID_VALUE');
  if (typeof conflictDisclosure !== 'string' || conflictDisclosure.trim() === '' || length(conflictDisclosure) > 500) invalid('conflictDisclosure', 'INVALID_VALUE');
  if (!Array.isArray(symbols) || symbols.length > 5) invalid('symbols', 'INVALID_VALUE');
  if (!symbols.every(isSymbol)) fail(400, 'UNKNOWN_TAG');
  await requireProfile(ctx);
  if (parentPostId !== null && (await findPost(ctx, parentPostId)).parentPostId !== null) fail(409, 'CANNOT_REPLY_TO_REPLY');
  // Berurut menurut waktu, dan masih bilangan bulat yang aman di JavaScript.
  const postId = ctx.now * 100 + Math.floor(Math.random() * 100);
  const post = { postId, parentPostId, uid: ctx.uid, body: body.trim(), conflictDisclosure: conflictDisclosure.trim(), symbols, publishedAt: iso(ctx.now) };
  await ctx.changeUser((user) => {
    const recent = (user.postTimes ?? []).filter((time) => ctx.now - time < 3600_000);
    if (recent.length >= POSTS_PER_HOUR) fail(409, 'TOO_MANY_POSTS');
    user.postTimes = [...recent, ctx.now];
  }, [writeSet(`${parentPostId === null ? 'posts' : 'replies'}/${postId}`, post, null)]);
  return (await present(ctx, [post]))[0];
}

export async function react(ctx, on) {
  const { postId } = ctx.params;
  await Promise.all([requireProfile(ctx), findPost(ctx, postId)]);
  const type = on ? ctx.body?.type : null;
  if (on && !['LIKE', 'USEFUL'].includes(type)) invalid('type', 'INVALID_VALUE');
  const path = `reactions/${postId}_${ctx.uid}`;
  await ctx.db.commit([on ? writeSet(path, { postId, uid: ctx.uid, type }) : writeDelete(path)]);
  const all = dataOf(await ctx.db.query('reactions', { where: ['postId', 'EQUAL', postId] }));
  const count = (kind) => all.filter((item) => item.type === kind).length;
  return { postId, reactions: { LIKE: count('LIKE'), USEFUL: count('USEFUL') }, myReaction: type };
}

export async function report(ctx) {
  const { revisionNo, reasonCode, detail = null } = ctx.body ?? {};
  const { postId } = ctx.params;
  if (!REASONS.includes(reasonCode) || (detail !== null && (typeof detail !== 'string' || length(detail) > 1000))) invalid('reasonCode', 'INVALID_VALUE');
  const path = `reports/${postId}_${revisionNo}_${ctx.uid}`;
  const [post, earlier] = await Promise.all([findPost(ctx, postId), ctx.db.get(path)]);
  if (post.uid === ctx.uid) fail(409, 'CANNOT_REPORT_OWN_POST');
  if (revisionNo !== 1) fail(404, 'REVISION_NOT_FOUND');
  if (earlier) fail(409, 'ALREADY_REPORTED');
  await ctx.db.commit([writeSet(path, { postId, revisionNo, uid: ctx.uid, reasonCode, detail, createdAt: iso(ctx.now) }, null)]);
  return { postId, revisionNo, reasonCode, status: 'OPEN', createdAt: iso(ctx.now) };
}
