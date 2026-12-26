/**
 * The community for customers (developer guide 11.4 and 12.1): public profiles, posts and replies
 * with revisions, the feed, reactions, follows and blocks. Rules: community.rules.js.
 *
 * Writing (customers only, and only with a public profile):
 * - A new post or reply checks, inside one transaction: the COMMUNITY_POSTING service switch, the
 *   author's restrictions (POSTING for posts, COMMENTING for replies) and the hourly limit (counted
 *   under a lock on the user row). Then the post, revision 1 and its screening are written
 *   together. A screened revision that must wait for a moderator makes the post HELD_FOR_REVIEW;
 *   otherwise it is PUBLISHED at once.
 * - An edit names the revision it started from (`expectedRevisionNo`). The post row is locked, so
 *   of two edits from the same revision only the first wins; the other gets 409 REVISION_CONFLICT.
 *   The edit adds a new revision and is screened again. Older revisions are kept.
 * - A published reply to someone else's post tells that author (event community.replied ->
 *   notification COMMUNITY_REPLY, which never repeats the reply text).
 *
 * Reading: the feed and a profile's posts show PUBLISHED top-level posts, newest first, never from
 * a profile that blocked the viewer or that the viewer blocked. A post that is not published is
 * visible to its author only (404 POST_NOT_FOUND for everyone else), with the latest moderation
 * decision so the author knows why.
 *
 * Attachments and research links (slice D2), on top-level posts only:
 * - up to 4 of the author's own POST_ATTACHMENT uploads (images or PDFs). A file still being
 *   scanned can be attached; others see it only once it is CLEAN, the author sees its state.
 *   A file belongs to one post (its later revisions may keep it).
 * - up to 3 links to research. A post is public, so it may only cite PUBLISHED or SUPERSEDED
 *   versions of PUBLIC documents; a link whose research is withdrawn later shows as unavailable.
 * - an edit keeps both lists of the revision it replaces unless it sends new ones.
 */
import { isUniqueViolation, violatedConstraint } from '../../db/oracleErrors.js';
import { badRequest, conflict, forbidden, notFound, tooManyRequests } from '../../shared/errors.js';
import { toOffset } from '../../shared/pagination.js';
import { addSeconds, toDbTimestamp } from '../../shared/time.js';
import { authorCanEdit, canView, handleProblem, MAX_POSTS_PER_HOUR, revisionIsPublic } from './community.rules.js';

const postNotFound = () => notFound('POST_NOT_FOUND', 'Post not found.');
const profileNotFound = () => notFound('PROFILE_NOT_FOUND', 'Profile not found.');

/** Fields only a top-level post has; a reply has a body and a conflict disclosure. */
const POST_ONLY_FIELDS = ['title', 'thesis', 'riskStatement', 'evidenceText', 'investmentHorizon', 'sponsorName', 'topics', 'symbols', 'attachments', 'researchLinks'];

/** Attachments as a viewer sees them: others only CLEAN ones, the author all of them with their state. */
function attachmentsView(postId, attachments, isMine) {
  return attachments
    .filter((a) => isMine || a.status === 'CLEAN')
    .map((a) => ({
      attachmentId: a.attachmentId,
      type: a.type,
      sizeBytes: a.sizeBytes,
      ...(isMine && { fileId: a.fileId, status: a.status }),
      url: `/api/v1/posts/${postId}/attachments/${a.attachmentId}`,
    }));
}

/** A research link is shown only while its research is still public and readable. */
function researchLinkView(link) {
  const available = link.documentStatus === 'APPROVED' && link.accessClass === 'PUBLIC' && ['PUBLISHED', 'SUPERSEDED'].includes(link.versionStatus);
  if (!available) return { relationship: link.relationship, available: false };
  return { relationship: link.relationship, available: true, documentId: link.documentId, versionNo: link.versionNo, title: link.title };
}

function ownProfileView(p) {
  return { handle: p.handle, displayName: p.displayName, bio: p.bio, badge: p.badge, coverCode: p.coverCode, createdAt: p.createdAt };
}

/** What everyone may see about a post. `extras` from postExtras; `decision` only for the author. */
function postView(post, extras, viewerProfileId, decision = null, files = { attachments: [], researchLinks: [] }) {
  const r = post.revision;
  const isMine = viewerProfileId !== null && post.authorProfileId === viewerProfileId;
  return {
    postId: post.postId,
    parentPostId: post.parentPostId,
    status: post.status,
    author: post.author,
    isMine,
    revisionNo: r.revisionNo,
    edited: r.revisionNo > 1,
    publishedAt: post.publishedAt,
    updatedAt: r.createdAt,
    textFormat: 'PLAIN',
    content: {
      title: r.title,
      body: r.body,
      thesis: r.thesis,
      riskStatement: r.riskStatement,
      evidenceText: r.evidenceText,
      investmentHorizon: r.investmentHorizon,
      conflictDisclosure: r.conflictDisclosure,
    },
    sponsorship: { sponsored: r.sponsored, sponsorName: r.sponsorName },
    topics: extras.topics,
    symbols: extras.symbols,
    attachments: attachmentsView(post.postId, files.attachments, isMine),
    researchLinks: files.researchLinks.map(researchLinkView),
    replyCount: extras.replyCount,
    reactions: extras.reactions,
    myReaction: extras.myReaction,
    ...(isMine && { moderation: decision }),
  };
}

const revisionView = (r) => ({
  revisionNo: r.revisionNo,
  createdAt: r.createdAt,
  textFormat: 'PLAIN',
  content: {
    title: r.title,
    body: r.body,
    thesis: r.thesis,
    riskStatement: r.riskStatement,
    evidenceText: r.evidenceText,
    investmentHorizon: r.investmentHorizon,
    conflictDisclosure: r.conflictDisclosure,
  },
  sponsorship: { sponsored: r.sponsored, sponsorName: r.sponsorName },
});

export function createCommunityService({ db, repository, moderation, serviceControls, outboxRepository, filesService, clock }) {
  const requireCustomer = (role) => {
    if (role !== 'CUSTOMER') throw forbidden('CUSTOMERS_ONLY', 'The community is for customers. Staff use the moderation tools.');
  };

  async function requireOwnProfile(connection, userId) {
    const profile = await repository.findProfileByUser(connection, userId);
    if (!profile) throw conflict('PROFILE_REQUIRED', 'Create your public profile first (PUT /me/profile).');
    return profile;
  }

  /** The viewer's profile id, or null (no profile yet, or staff). */
  const viewerProfileId = async (connection, userId) => (await repository.findProfileByUser(connection, userId))?.profileId ?? null;

  async function viewMany(connection, posts, viewer) {
    const extras = await repository.postExtras(connection, { postIds: posts.map((p) => p.postId), viewerProfileId: viewer });
    const files = await repository.revisionExtras(connection, posts.map((p) => p.revision.postRevisionId));
    return posts.map((p) => postView(p, extras.get(p.postId), viewer, null, files.get(p.revision.postRevisionId)));
  }

  async function viewOne(connection, postId, viewer) {
    const post = await repository.findPost(connection, postId);
    if (!post || !canView(post, viewer)) throw postNotFound();
    const extras = (await repository.postExtras(connection, { postIds: [postId], viewerProfileId: viewer })).get(postId);
    const isMine = post.authorProfileId === viewer;
    const files = (await repository.revisionExtras(connection, [post.revision.postRevisionId])).get(post.revision.postRevisionId);
    return postView(post, extras, viewer, isMine ? await moderation.latestDecision(connection, postId) : null, files);
  }

  /**
   * Attaches files and research links to a new revision (inside the caller's transaction).
   * Each file must be the author's own POST_ATTACHMENT upload, usable, and not used by another post.
   */
  async function attachToRevision(connection, { userId, postId, postRevisionId, attachments, researchLinks, createdAt }) {
    if (attachments?.length) {
      const files = [];
      for (const fileId of attachments) {
        const file = await filesService.lockForAttach(connection, { userId, fileId, purpose: 'POST_ATTACHMENT' });
        const usage = await filesService.usage(connection, fileId);
        if (usage.postId !== null && usage.postId !== postId) {
          throw conflict('FILE_ALREADY_USED', `File ${fileId} is attached to another post.`, { fileId });
        }
        files.push(file);
      }
      await repository.insertAttachments(connection, { postRevisionId, files, createdAt });
    }
    if (researchLinks?.length) {
      const found = await repository.findCitableVersions(connection, researchLinks);
      const missing = researchLinks.filter((l) => !found.has(`${l.documentId}/${l.versionNo}`));
      if (missing.length) {
        throw badRequest(
          'RESEARCH_NOT_CITABLE',
          'A post can only cite published research that everyone may read.',
          missing.map((l) => ({ location: 'body', field: 'researchLinks', issue: 'NOT_CITABLE', message: `Research ${l.documentId} version ${l.versionNo} cannot be cited.` })),
        );
      }
      const links = researchLinks.map((l) => ({ versionId: found.get(`${l.documentId}/${l.versionNo}`), relationship: l.relationship }));
      await repository.insertResearchLinks(connection, { postRevisionId, links, createdAt });
    }
  }

  /** Topic slugs and stock symbols to ids; unknown ones are a 400 that names them. */
  async function resolveTags(connection, { topics = [], symbols = [] }) {
    const foundTopics = await repository.findTopics(connection, topics);
    const foundSymbols = await repository.findInstruments(connection, symbols);
    const unknownTopics = topics.filter((slug) => !foundTopics.some((t) => t.slug === slug));
    const unknownSymbols = symbols.filter((s) => !foundSymbols.some((i) => i.symbol === s));
    const details = [
      ...unknownTopics.map((slug) => ({ location: 'body', field: 'topics', issue: 'UNKNOWN_TOPIC', message: `No active topic "${slug}".` })),
      ...unknownSymbols.map((s) => ({ location: 'body', field: 'symbols', issue: 'UNKNOWN_SYMBOL', message: `No stock "${s}".` })),
    ];
    if (details.length) throw badRequest('UNKNOWN_TAG', 'Some topics or stocks do not exist.', details);
    return { topicIds: foundTopics.map((t) => t.topicId), instrumentIds: foundSymbols.map((i) => i.instrumentId) };
  }

  function rejectPostOnlyFields(content) {
    const extra = POST_ONLY_FIELDS.filter((field) => content[field] !== undefined && content[field] !== null);
    if (extra.length) {
      throw badRequest(
        'FIELD_NOT_ALLOWED_ON_REPLY',
        'A reply has only a body and a conflict disclosure.',
        extra.map((field) => ({ location: 'body', field, issue: 'NOT_ALLOWED_ON_REPLY', message: 'Remove this field.' })),
      );
    }
  }

  /** Visible, published, and nobody blocked anybody: a post the viewer may react to, reply to or report. */
  async function requireInteractable(connection, { postId, profile }) {
    const post = await repository.findPost(connection, postId);
    if (!post || !canView(post, profile.profileId)) throw postNotFound();
    if (post.status !== 'PUBLISHED') throw conflict('POST_NOT_PUBLISHED', 'This post is not published.', { status: post.status });
    if (post.authorProfileId !== profile.profileId) {
      const relation = await repository.relationsBetween(connection, { profileId: profile.profileId, otherProfileId: post.authorProfileId });
      if (relation.blocking || relation.blockedBy) throw forbidden('BLOCKED', 'You cannot interact with this profile.');
    }
    return post;
  }

  /**
   * Writes a new post or reply (inside the caller's transaction): the checks, the post row,
   * revision 1, the screening, the status, the tags and, for a reply, the author's notification.
   */
  async function writeNew(connection, { userId, profile, parent, content, tags, attachments = [], researchLinks = [] }) {
    const kind = parent ? 'REPLY' : 'POST';
    await serviceControls.assertEnabled(connection, 'COMMUNITY_POSTING');
    await moderation.assertMayWrite(connection, { userId, kind });
    await repository.lockUser(connection, userId);
    const now = clock.now();
    const recent = await repository.countPostsSince(connection, { authorProfileId: profile.profileId, since: toDbTimestamp(addSeconds(now, -3600)) });
    if (recent >= MAX_POSTS_PER_HOUR) {
      throw tooManyRequests('TOO_MANY_POSTS', `You can write at most ${MAX_POSTS_PER_HOUR} posts and replies per hour.`, 3600, { limit: MAX_POSTS_PER_HOUR });
    }
    const resolved = parent ? { topicIds: [], instrumentIds: [] } : await resolveTags(connection, tags);

    const createdAt = toDbTimestamp(now);
    const postId = await repository.insertPost(connection, { authorProfileId: profile.profileId, parentPostId: parent?.postId ?? null, createdAt });
    const postRevisionId = await repository.insertRevision(connection, { postId, revisionNo: 1, editedByUserId: userId, createdAt, content });
    await attachToRevision(connection, { userId, postId, postRevisionId, attachments, researchLinks, createdAt });
    const screening = await moderation.screenRevision(connection, { postId, postRevisionId, content, now });
    const status = screening.held ? 'HELD_FOR_REVIEW' : 'PUBLISHED';
    await repository.setCurrentRevision(connection, { postId, revisionNo: 1, status, publishedAt: createdAt });
    await repository.replaceTags(connection, { postId, ...resolved, createdAt });

    if (parent && status === 'PUBLISHED' && parent.authorProfileId !== profile.profileId) {
      await outboxRepository.addEvent(connection, {
        aggregateType: 'community_post',
        aggregateKey: parent.postId,
        eventType: 'community.replied',
        dedupeKey: `community.replied:${postId}`,
        payload: { postId, parentPostId: parent.postId },
        availableAt: createdAt,
      });
    }
    return viewOne(connection, postId, profile.profileId);
  }

  /** Follow and block state as the viewer sees it. */
  async function relationView(connection, { profile, target }) {
    const relation = await repository.relationsBetween(connection, { profileId: profile.profileId, otherProfileId: target.profileId });
    return { handle: target.handle, following: relation.following, followedBy: relation.followedBy, blocking: relation.blocking };
  }

  /** Locks nothing: follow and block are idempotent (adding twice or removing twice changes nothing). */
  async function changeRelation({ userId, role, handle, relationType, add }) {
    requireCustomer(role);
    return db.withTransaction(async (connection) => {
      const profile = await requireOwnProfile(connection, userId);
      const target = await repository.findProfileByHandle(connection, handle);
      if (!target) throw profileNotFound();
      if (target.profileId === profile.profileId) throw conflict('CANNOT_TARGET_SELF', 'You cannot follow or block yourself.');
      const now = toDbTimestamp(clock.now());
      if (relationType === 'FOLLOW' && add) {
        const relation = await repository.relationsBetween(connection, { profileId: profile.profileId, otherProfileId: target.profileId });
        if (relation.blocking || relation.blockedBy) throw forbidden('BLOCKED', 'You cannot follow this profile.');
      }
      if (add) {
        await repository.addRelation(connection, { actorProfileId: profile.profileId, targetProfileId: target.profileId, relationType, createdAt: now });
        if (relationType === 'BLOCK') {
          // A block ends any follow, both ways.
          await repository.removeRelation(connection, { actorProfileId: profile.profileId, targetProfileId: target.profileId, relationType: 'FOLLOW' });
          await repository.removeRelation(connection, { actorProfileId: target.profileId, targetProfileId: profile.profileId, relationType: 'FOLLOW' });
        }
      } else {
        await repository.removeRelation(connection, { actorProfileId: profile.profileId, targetProfileId: target.profileId, relationType });
      }
      return relationView(connection, { profile, target });
    });
  }

  return {
    // ---------------------------------------------------------------- profiles

    /** GET /me/profile */
    async getMyProfile({ userId }) {
      return db.withConnection(async (connection) => {
        const profile = await repository.findProfileByUser(connection, userId);
        if (!profile) throw profileNotFound();
        return ownProfileView(profile);
      });
    },

    /** PUT /me/profile: creates the profile, or changes it. Returns { created, profile }. */
    async saveMyProfile({ userId, role, handle, displayName, bio, coverCode }) {
      requireCustomer(role);
      const problem = handleProblem(handle);
      if (problem) {
        throw badRequest('HANDLE_NOT_ALLOWED', 'Choose another handle.', [
          { location: 'body', field: 'handle', issue: problem, message: problem === 'HANDLE_RESERVED' ? 'This handle looks like an official BIONS account.' : 'Use 3-30 lower-case letters, digits or _.' },
        ]);
      }
      return db.withTransaction(async (connection) => {
        await repository.lockUser(connection, userId);
        const existing = await repository.findProfileByUser(connection, userId);
        try {
          if (existing) await repository.updateProfile(connection, { profileId: existing.profileId, handle, displayName, bio, coverCode });
          else await repository.insertProfile(connection, { userId, handle, displayName, bio, coverCode, createdAt: toDbTimestamp(clock.now()) });
        } catch (error) {
          if (isUniqueViolation(error) && violatedConstraint(error) === 'UQ_BNS_PUBLIC_PROFILE_HANDLE') throw conflict('HANDLE_TAKEN', 'This handle is already taken.');
          throw error;
        }
        return { created: !existing, profile: ownProfileView(await repository.findProfileByUser(connection, userId)) };
      });
    },

    /** GET /profiles/{handle}: what everyone may see, plus the viewer's follow/block state. */
    async getProfile({ userId, handle }) {
      return db.withReadOnlySnapshot(async (connection) => {
        const target = await repository.findProfileByHandle(connection, handle);
        if (!target) throw profileNotFound();
        const viewer = await repository.findProfileByUser(connection, userId);
        const isMe = viewer?.profileId === target.profileId;
        return {
          handle: target.handle,
          displayName: target.displayName,
          bio: target.bio,
          badge: target.badge,
          coverCode: target.coverCode,
          joinedAt: target.createdAt,
          stats: await repository.profileStats(connection, target.profileId),
          isMe,
          relation: viewer && !isMe ? await relationView(connection, { profile: viewer, target }) : null,
        };
      });
    },

    /** GET /profiles/{handle}/followers and /following: people the viewer blocked, or who blocked them, are left out (so `blocking` is always false here). */
    async listFollows({ userId, handle, list, page }) {
      return db.withReadOnlySnapshot(async (connection) => {
        const target = await repository.findProfileByHandle(connection, handle);
        if (!target) throw profileNotFound();
        const viewer = await viewerProfileId(connection, userId);
        const filter = { list, profileId: target.profileId, viewerProfileId: viewer };
        const total = await repository.countFollows(connection, filter);
        const people = await repository.listFollows(connection, { ...filter, ...toOffset(page) });
        return {
          total,
          data: people.map(({ profileId, following, followedBy, ...person }) => {
            const isMe = profileId === viewer;
            return { ...person, isMe, relation: viewer === null || isMe ? null : { handle: person.handle, following, followedBy, blocking: false } };
          }),
        };
      });
    },

    follow: ({ userId, role, handle }) => changeRelation({ userId, role, handle, relationType: 'FOLLOW', add: true }),
    unfollow: ({ userId, role, handle }) => changeRelation({ userId, role, handle, relationType: 'FOLLOW', add: false }),
    block: ({ userId, role, handle }) => changeRelation({ userId, role, handle, relationType: 'BLOCK', add: true }),
    unblock: ({ userId, role, handle }) => changeRelation({ userId, role, handle, relationType: 'BLOCK', add: false }),

    /** GET /community/topics */
    listTopics: () => db.withConnection((connection) => repository.listTopics(connection)),

    // ---------------------------------------------------------------- reading

    /** GET /feed?scope=all|following&topic= */
    async feed({ userId, scope, topic, page }) {
      return db.withReadOnlySnapshot(async (connection) => {
        const viewer = await viewerProfileId(connection, userId);
        if (scope === 'following' && viewer === null) return { total: 0, data: [] };
        const filter = { viewerProfileId: viewer, scope, topicSlug: topic ?? null };
        const total = await repository.countFeed(connection, filter);
        const posts = await repository.listFeed(connection, { ...filter, ...toOffset(page) });
        return { total, data: await viewMany(connection, posts, viewer) };
      });
    },

    /** GET /profiles/{handle}/posts */
    async profilePosts({ userId, handle, page }) {
      return db.withReadOnlySnapshot(async (connection) => {
        const target = await repository.findProfileByHandle(connection, handle);
        if (!target) throw profileNotFound();
        const viewer = await viewerProfileId(connection, userId);
        const filter = { viewerProfileId: viewer, scope: 'all', authorProfileId: target.profileId };
        const total = await repository.countFeed(connection, filter);
        const posts = await repository.listFeed(connection, { ...filter, ...toOffset(page) });
        return { total, data: await viewMany(connection, posts, viewer) };
      });
    },

    /** GET /posts/{id} */
    async getPost({ userId, postId }) {
      return db.withReadOnlySnapshot(async (connection) => viewOne(connection, postId, await viewerProfileId(connection, userId)));
    },

    /**
     * GET /posts/{id}/revisions: oldest first. An edit never hides what was said before, but a
     * revision the screening or a moderator hid (and nobody approved later) is shown only to the
     * author (revisionIsPublic).
     */
    async listRevisions({ userId, postId }) {
      return db.withReadOnlySnapshot(async (connection) => {
        const post = await repository.findPost(connection, postId);
        const viewer = await viewerProfileId(connection, userId);
        if (!post || !canView(post, viewer)) throw postNotFound();
        const isAuthor = viewer !== null && post.authorProfileId === viewer;
        const readable = (await repository.listRevisions(connection, postId)).filter(
          (r) => isAuthor || revisionIsPublic({ lastDecision: r.lastDecision, isCurrent: r.revisionNo === post.currentRevisionNo }),
        );
        return { postId, currentRevisionNo: post.currentRevisionNo, data: readable.map(revisionView) };
      });
    },

    /** GET /posts/{id}/replies: oldest first. */
    async listReplies({ userId, postId, page }) {
      return db.withReadOnlySnapshot(async (connection) => {
        const viewer = await viewerProfileId(connection, userId);
        const parent = await repository.findPost(connection, postId);
        if (!parent || !canView(parent, viewer)) throw postNotFound();
        const total = await repository.countReplies(connection, { parentPostId: postId, viewerProfileId: viewer });
        const replies = await repository.listReplies(connection, { parentPostId: postId, viewerProfileId: viewer, ...toOffset(page) });
        return { total, data: await viewMany(connection, replies, viewer) };
      });
    },

    // ---------------------------------------------------------------- writing

    /** POST /posts */
    async createPost({ userId, role, content, topics, symbols, attachments, researchLinks }) {
      requireCustomer(role);
      return db.withTransaction(async (connection) => {
        const profile = await requireOwnProfile(connection, userId);
        return writeNew(connection, { userId, profile, parent: null, content, tags: { topics, symbols }, attachments, researchLinks });
      });
    },

    /** POST /posts/{id}/replies: to a published top-level post. */
    async reply({ userId, role, postId, content }) {
      requireCustomer(role);
      rejectPostOnlyFields(content);
      return db.withTransaction(async (connection) => {
        const profile = await requireOwnProfile(connection, userId);
        const parent = await requireInteractable(connection, { postId, profile });
        if (parent.parentPostId !== null) throw conflict('CANNOT_REPLY_TO_REPLY', 'Reply to the post itself; replies have one level.');
        return writeNew(connection, { userId, profile, parent, content, tags: null });
      });
    },

    /** PUT /posts/{id}: a new revision, from the revision the author last saw. */
    async editPost({ userId, role, postId, expectedRevisionNo, content, topics, symbols, attachments, researchLinks }) {
      requireCustomer(role);
      return db.withTransaction(async (connection) => {
        const profile = await requireOwnProfile(connection, userId);
        const post = await repository.lockPost(connection, postId);
        if (!post || !canView(post, profile.profileId)) throw postNotFound();
        if (post.authorProfileId !== profile.profileId) throw forbidden('NOT_YOUR_POST', 'Only the author can edit a post.');
        const kind = post.parentPostId === null ? 'POST' : 'REPLY';
        if (kind === 'REPLY') rejectPostOnlyFields({ ...content, topics, symbols, attachments, researchLinks });
        if (!authorCanEdit(post.status)) throw conflict('POST_NOT_EDITABLE', 'A hidden or removed post cannot be edited.', { status: post.status });
        if (post.currentRevisionNo !== expectedRevisionNo) {
          throw conflict('REVISION_CONFLICT', 'The post changed since you opened it. Reload it and edit again.', { currentRevisionNo: post.currentRevisionNo });
        }
        await serviceControls.assertEnabled(connection, 'COMMUNITY_POSTING');
        await moderation.assertMayWrite(connection, { userId, kind });

        const now = clock.now();
        const createdAt = toDbTimestamp(now);
        const revisionNo = post.currentRevisionNo + 1;
        const postRevisionId = await repository.insertRevision(connection, { postId, revisionNo, editedByUserId: userId, createdAt, content });
        // Lists the edit does not send are kept from the revision it replaces.
        const fromRevisionId = post.revision.postRevisionId;
        if (attachments === undefined) await repository.copyAttachments(connection, { fromRevisionId, toRevisionId: postRevisionId, createdAt });
        if (researchLinks === undefined) await repository.copyResearchLinks(connection, { fromRevisionId, toRevisionId: postRevisionId, createdAt });
        await attachToRevision(connection, { userId, postId, postRevisionId, attachments, researchLinks, createdAt });
        const screening = await moderation.screenRevision(connection, { postId, postRevisionId, content, now });
        await repository.setCurrentRevision(connection, { postId, revisionNo, status: screening.held ? 'HELD_FOR_REVIEW' : post.status, publishedAt: createdAt });
        if (kind === 'POST' && (topics !== undefined || symbols !== undefined)) {
          const current = (await repository.postExtras(connection, { postIds: [postId], viewerProfileId: null })).get(postId);
          const resolved = await resolveTags(connection, { topics: topics ?? current.topics.map((t) => t.slug), symbols: symbols ?? current.symbols });
          await repository.replaceTags(connection, { postId, ...resolved, createdAt });
        }
        return viewOne(connection, postId, profile.profileId);
      });
    },

    /**
     * DELETE /posts/{id}: the author deletes their own post or reply. It disappears for everyone
     * (404 POST_NOT_FOUND, also for the author), and from feeds, profiles and reply lists.
     * Revisions, reports and moderation decisions are kept, and the post still counts toward the
     * hourly writing limit. Replies to a deleted post stay in the database but cannot be reached.
     */
    async deletePost({ userId, role, postId }) {
      requireCustomer(role);
      return db.withTransaction(async (connection) => {
        const profile = await requireOwnProfile(connection, userId);
        const post = await repository.lockPost(connection, postId);
        if (!post || !canView(post, profile.profileId)) throw postNotFound();
        if (post.authorProfileId !== profile.profileId) throw forbidden('NOT_YOUR_POST', 'Only the author can delete a post.');
        await repository.markDeleted(connection, { postId, now: toDbTimestamp(clock.now()) });
      });
    },

    /**
     * GET /posts/{id}/attachments/{attachmentId}: a file of the post's current revision, for anyone
     * who may see the post. Others get only CLEAN files (404 otherwise); the author gets 409 while
     * the file is not usable.
     */
    async downloadAttachment({ userId, postId, attachmentId }) {
      return db.withConnection(async (connection) => {
        const viewer = await viewerProfileId(connection, userId);
        const post = await repository.findPost(connection, postId);
        if (!post || !canView(post, viewer)) throw postNotFound();
        const files = (await repository.revisionExtras(connection, [post.revision.postRevisionId])).get(post.revision.postRevisionId);
        const attachment = files.attachments.find((a) => a.attachmentId === attachmentId);
        const isMine = post.authorProfileId === viewer;
        if (!attachment || attachment.fileId === null || (!isMine && attachment.status !== 'CLEAN')) {
          throw notFound('ATTACHMENT_NOT_FOUND', 'Attachment not found.');
        }
        return filesService.readClean(connection, attachment.fileId);
      });
    },

    /** PUT /posts/{id}/reaction: one reaction per profile; a new type replaces the old one. */
    async react({ userId, role, postId, reactionType }) {
      requireCustomer(role);
      return db.withTransaction(async (connection) => {
        const profile = await requireOwnProfile(connection, userId);
        await requireInteractable(connection, { postId, profile });
        await repository.setReaction(connection, { profileId: profile.profileId, postId, reactionType, createdAt: toDbTimestamp(clock.now()) });
        const extras = (await repository.postExtras(connection, { postIds: [postId], viewerProfileId: profile.profileId })).get(postId);
        return { postId, reactions: extras.reactions, myReaction: extras.myReaction };
      });
    },

    /** DELETE /posts/{id}/reaction */
    async unreact({ userId, role, postId }) {
      requireCustomer(role);
      return db.withTransaction(async (connection) => {
        const profile = await requireOwnProfile(connection, userId);
        const post = await repository.findPost(connection, postId);
        if (!post || !canView(post, profile.profileId)) throw postNotFound();
        await repository.removeReaction(connection, { profileId: profile.profileId, postId });
        const extras = (await repository.postExtras(connection, { postIds: [postId], viewerProfileId: profile.profileId })).get(postId);
        return { postId, reactions: extras.reactions, myReaction: extras.myReaction };
      });
    },
  };
}
