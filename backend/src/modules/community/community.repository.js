/**
 * SQL for the community: public profiles, posts and replies with their revisions, reactions,
 * follows and blocks, topics and the stocks a post is about.
 *
 * Tables: BNS_PUBLIC_PROFILE, BNS_COMMUNITY_POST, BNS_POST_REVISION, BNS_POST_REACTION,
 * BNS_PROFILE_RELATION, BNS_COMMUNITY_TOPIC, BNS_POST_TOPIC, BNS_POST_INSTRUMENT.
 *
 * A post and its current revision point at each other (community_post.current_revision_no ->
 * post_revision). So a new post is written in three steps inside one transaction: the post row
 * (status DRAFT, no revision yet), revision 1, then the post row again with the revision number
 * and its real status.
 *
 * Lists never return a post whose author blocked the viewer or whom the viewer blocked.
 */
import { returningId } from '../../db/oracle.js';
import { isUniqueViolation } from '../../db/oracleErrors.js';
import { toBoolean, toCount, toId } from '../../shared/ids.js';
import { sqlTimestampParam as tsParam, sqlTimestampText as tsText } from '../../shared/time.js';

// ------------------------------------------------------------------ helpers

/** ":p0, :p1, …" and the binds for an IN list. Callers never pass an empty list. */
function inList(prefix, values) {
  const binds = Object.fromEntries(values.map((value, i) => [`${prefix}${i}`, value]));
  return { sql: values.map((_, i) => `:${prefix}${i}`).join(', '), binds };
}

const PROFILE_COLUMNS = `pp.profile_id, pp.user_id, pp.handle, pp.display_name, pp.bio, pp.badge_type, pp.cover_code, ${tsText('pp.created_at')} AS created_at`;

function mapProfile(row) {
  return {
    profileId: toId(row.PROFILE_ID),
    userId: toId(row.USER_ID),
    handle: row.HANDLE,
    displayName: row.DISPLAY_NAME,
    bio: row.BIO,
    badge: row.BADGE_TYPE,
    coverCode: row.COVER_CODE,
    createdAt: row.CREATED_AT,
  };
}

const POST_COLUMNS = `
  p.post_id, p.parent_post_id, p.status, p.current_revision_no, p.author_profile_id,
  ${tsText('p.published_at')} AS published_at, ${tsText('p.created_at')} AS created_at,
  pr.user_id AS author_user_id, pr.handle, pr.display_name, pr.badge_type,
  r.post_revision_id, r.title, r.body, r.thesis, r.risk_statement, r.conflict_disclosure, r.evidence_text,
  r.investment_horizon, r.is_sponsored, r.sponsor_name, ${tsText('r.created_at')} AS revised_at`;

const POST_FROM = `
  FROM bns_community_post p
  JOIN bns_public_profile pr ON pr.profile_id = p.author_profile_id
  JOIN bns_post_revision r ON r.post_id = p.post_id AND r.revision_no = p.current_revision_no`;

/** Neither side blocked the other. Binds :viewer (null when the viewer has no profile); `other` is the SQL of the other profile's id. */
const notBlocked = (other) => `NOT EXISTS (
    SELECT 1 FROM bns_profile_relation b
     WHERE b.relation_type = 'BLOCK'
       AND ((b.actor_profile_id = :viewer AND b.target_profile_id = ${other})
         OR (b.actor_profile_id = ${other} AND b.target_profile_id = :viewer)))`;
const NOT_BLOCKED = notBlocked('p.author_profile_id');

/** Which end of a follow the profile is, and which end its list shows. */
const FOLLOW_LISTS = {
  followers: { own: 'target_profile_id', listed: 'actor_profile_id' },
  following: { own: 'actor_profile_id', listed: 'target_profile_id' },
};
/** Empty when the viewer and the profile itself blocked each other, like its posts. */
const followListFrom = (list) => `
  FROM bns_profile_relation f JOIN bns_public_profile pp ON pp.profile_id = f.${FOLLOW_LISTS[list].listed}
 WHERE f.${FOLLOW_LISTS[list].own} = :profileId AND f.relation_type = 'FOLLOW'
   AND ${notBlocked('pp.profile_id')} AND ${notBlocked(':profileId')}`;
/** 1 when the first profile follows the second. */
const follows = (actor, target) => `CASE WHEN EXISTS (
    SELECT 1 FROM bns_profile_relation r
     WHERE r.actor_profile_id = ${actor} AND r.target_profile_id = ${target} AND r.relation_type = 'FOLLOW') THEN 1 ELSE 0 END`;

function mapRevision(row) {
  return {
    postRevisionId: toId(row.POST_REVISION_ID),
    revisionNo: toCount(row.REVISION_NO ?? row.CURRENT_REVISION_NO),
    title: row.TITLE,
    body: row.BODY,
    thesis: row.THESIS,
    riskStatement: row.RISK_STATEMENT,
    conflictDisclosure: row.CONFLICT_DISCLOSURE,
    evidenceText: row.EVIDENCE_TEXT,
    investmentHorizon: row.INVESTMENT_HORIZON,
    sponsored: toBoolean(row.IS_SPONSORED),
    sponsorName: row.SPONSOR_NAME,
    createdAt: row.REVISED_AT ?? row.CREATED_AT,
  };
}

function mapPost(row) {
  return {
    postId: toId(row.POST_ID),
    parentPostId: toId(row.PARENT_POST_ID),
    status: row.STATUS,
    currentRevisionNo: toCount(row.CURRENT_REVISION_NO),
    authorProfileId: toId(row.AUTHOR_PROFILE_ID),
    authorUserId: toId(row.AUTHOR_USER_ID),
    author: { handle: row.HANDLE, displayName: row.DISPLAY_NAME, badge: row.BADGE_TYPE },
    publishedAt: row.PUBLISHED_AT,
    createdAt: row.CREATED_AT,
    revision: mapRevision(row),
  };
}

/** WHERE text and binds for the feed and for the posts of one profile. */
function feedFilter({ viewerProfileId, scope, topicSlug, authorProfileId }) {
  const where = ["p.status = 'PUBLISHED'", 'p.parent_post_id IS NULL', NOT_BLOCKED];
  const binds = { viewer: viewerProfileId };
  if (scope === 'following') {
    where.push(`p.author_profile_id IN (SELECT f.target_profile_id FROM bns_profile_relation f
                                         WHERE f.actor_profile_id = :viewer AND f.relation_type = 'FOLLOW')`);
  }
  if (topicSlug) {
    where.push(`EXISTS (SELECT 1 FROM bns_post_topic pt JOIN bns_community_topic t ON t.topic_id = pt.topic_id
                         WHERE pt.post_id = p.post_id AND t.slug = :topicSlug)`);
    binds.topicSlug = topicSlug;
  }
  if (authorProfileId) {
    where.push('p.author_profile_id = :authorProfileId');
    binds.authorProfileId = authorProfileId;
  }
  return { where: where.join(' AND '), binds };
}

/** Replies the viewer may see: published ones, and the viewer's own in any state. */
const REPLY_FILTER = `p.parent_post_id = :parentPostId AND (p.status = 'PUBLISHED' OR (p.status <> 'DELETED' AND p.author_profile_id = :viewer)) AND ${NOT_BLOCKED}`;

// ------------------------------------------------------------------ repository

/** Attachment scan_status allows PENDING, CLEAN and BLOCKED; a FAILED scan stays PENDING there. */
const ATTACHMENT_STATUS = { CLEAN: 'CLEAN', BLOCKED: 'BLOCKED', PENDING: 'PENDING', FAILED: 'PENDING' };

export const communityRepository = {
  // ---------------------------------------------------------------- profiles

  async findProfileByUser(connection, userId) {
    const result = await connection.execute(`SELECT ${PROFILE_COLUMNS} FROM bns_public_profile pp WHERE pp.user_id = :userId`, { userId });
    return result.rows[0] ? mapProfile(result.rows[0]) : null;
  },

  /** Locks the user row: one profile change (or new post, for the hourly limit) at a time per user. */
  async lockUser(connection, userId) {
    await connection.execute('SELECT user_id FROM bns_app_users WHERE user_id = :userId FOR UPDATE', { userId });
  },

  async findProfileByHandle(connection, handle) {
    const result = await connection.execute(`SELECT ${PROFILE_COLUMNS} FROM bns_public_profile pp WHERE pp.handle = :handle`, { handle });
    return result.rows[0] ? mapProfile(result.rows[0]) : null;
  },

  /** A taken handle (or a second profile for one user) raises ORA-00001. */
  async insertProfile(connection, { userId, handle, displayName, bio, coverCode, createdAt }) {
    const result = await connection.execute(
      `INSERT INTO bns_public_profile (user_id, handle, display_name, bio, badge_type, cover_code, created_at)
       VALUES (:userId, :handle, :displayName, :bio, 'NONE', :coverCode, ${tsParam('createdAt')})
       RETURNING profile_id INTO :id`,
      { userId, handle, displayName, bio, coverCode: coverCode ?? null, createdAt, id: returningId() },
    );
    return toId(result.outBinds.id[0]);
  },

  /** `coverCode` undefined keeps the current cover; null clears it. */
  async updateProfile(connection, { profileId, handle, displayName, bio, coverCode }) {
    await connection.execute(
      `UPDATE bns_public_profile
          SET handle = :handle, display_name = :displayName, bio = :bio,
              cover_code = CASE WHEN :keepCover = 1 THEN cover_code ELSE :coverCode END
        WHERE profile_id = :profileId`,
      { profileId, handle, displayName, bio, keepCover: coverCode === undefined ? 1 : 0, coverCode: coverCode ?? null },
    );
  },

  /** Followers, profiles followed, and published top-level posts. */
  async profileStats(connection, profileId) {
    const result = await connection.execute(
      `SELECT (SELECT COUNT(*) FROM bns_profile_relation WHERE target_profile_id = :profileId AND relation_type = 'FOLLOW') AS followers,
              (SELECT COUNT(*) FROM bns_profile_relation WHERE actor_profile_id = :profileId AND relation_type = 'FOLLOW') AS following,
              (SELECT COUNT(*) FROM bns_community_post WHERE author_profile_id = :profileId AND status = 'PUBLISHED' AND parent_post_id IS NULL) AS posts
         FROM dual`,
      { profileId },
    );
    const row = result.rows[0];
    return { followers: toCount(row.FOLLOWERS), following: toCount(row.FOLLOWING), posts: toCount(row.POSTS) };
  },

  /** @param {{ list: 'followers' | 'following', profileId: number, viewerProfileId: number | null }} filter */
  async countFollows(connection, { list, profileId, viewerProfileId }) {
    const result = await connection.execute(`SELECT COUNT(*) AS n ${followListFrom(list)}`, { profileId, viewer: viewerProfileId });
    return toCount(result.rows[0].N);
  },

  /** The people of one page, newest follow first, with the follows between each of them and the viewer. */
  async listFollows(connection, { list, profileId, viewerProfileId, offset, limit }) {
    const result = await connection.execute(
      `SELECT pp.profile_id, pp.handle, pp.display_name, pp.badge_type,
              ${follows(':viewer', 'pp.profile_id')} AS is_followed, ${follows('pp.profile_id', ':viewer')} AS follows_viewer
       ${followListFrom(list)}
        ORDER BY f.created_at DESC, f.profile_relation_id DESC OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
      { profileId, viewer: viewerProfileId, offset, limit },
    );
    return result.rows.map((r) => ({
      profileId: toId(r.PROFILE_ID),
      handle: r.HANDLE,
      displayName: r.DISPLAY_NAME,
      badge: r.BADGE_TYPE,
      following: toBoolean(r.IS_FOLLOWED),
      followedBy: toBoolean(r.FOLLOWS_VIEWER),
    }));
  },

  /** Follow and block relations between two profiles, both directions. */
  async relationsBetween(connection, { profileId, otherProfileId }) {
    const result = await connection.execute(
      `SELECT actor_profile_id, relation_type FROM bns_profile_relation
        WHERE (actor_profile_id = :profileId AND target_profile_id = :otherProfileId)
           OR (actor_profile_id = :otherProfileId AND target_profile_id = :profileId)`,
      { profileId, otherProfileId },
    );
    const has = (actor, type) => result.rows.some((r) => toId(r.ACTOR_PROFILE_ID) === actor && r.RELATION_TYPE === type);
    return {
      following: has(profileId, 'FOLLOW'),
      followedBy: has(otherProfileId, 'FOLLOW'),
      blocking: has(profileId, 'BLOCK'),
      blockedBy: has(otherProfileId, 'BLOCK'),
    };
  },

  /** Adds a relation once; adding it again changes nothing. */
  async addRelation(connection, { actorProfileId, targetProfileId, relationType, createdAt }) {
    try {
      await connection.execute(
        `INSERT INTO bns_profile_relation (actor_profile_id, target_profile_id, relation_type, created_at)
         SELECT :actorProfileId, :targetProfileId, :relationType, ${tsParam('createdAt')} FROM dual
          WHERE NOT EXISTS (SELECT 1 FROM bns_profile_relation
                             WHERE actor_profile_id = :actorProfileId AND target_profile_id = :targetProfileId AND relation_type = :relationType)`,
        { actorProfileId, targetProfileId, relationType, createdAt },
      );
    } catch (error) {
      // Two requests at the same moment: the other one added it, which is the same result.
      if (!isUniqueViolation(error)) throw error;
    }
  },

  async removeRelation(connection, { actorProfileId, targetProfileId, relationType }) {
    await connection.execute(
      'DELETE FROM bns_profile_relation WHERE actor_profile_id = :actorProfileId AND target_profile_id = :targetProfileId AND relation_type = :relationType',
      { actorProfileId, targetProfileId, relationType },
    );
  },

  // ---------------------------------------------------------------- topics and stocks

  async listTopics(connection) {
    const result = await connection.execute("SELECT slug, name, description FROM bns_community_topic WHERE status = 'ACTIVE' ORDER BY name, topic_id");
    return result.rows.map((r) => ({ slug: r.SLUG, name: r.NAME, description: r.DESCRIPTION }));
  },

  /** Active topics with these slugs. */
  async findTopics(connection, slugs) {
    if (slugs.length === 0) return [];
    const list = inList('s', slugs);
    const result = await connection.execute(`SELECT topic_id, slug FROM bns_community_topic WHERE status = 'ACTIVE' AND slug IN (${list.sql})`, list.binds);
    return result.rows.map((r) => ({ topicId: toId(r.TOPIC_ID), slug: r.SLUG }));
  },

  async findInstruments(connection, symbols) {
    if (symbols.length === 0) return [];
    const list = inList('s', symbols);
    const result = await connection.execute(`SELECT instrument_id, symbol FROM bns_instrument WHERE symbol IN (${list.sql})`, list.binds);
    return result.rows.map((r) => ({ instrumentId: toId(r.INSTRUMENT_ID), symbol: r.SYMBOL }));
  },

  /** Replaces the topics and stocks of a post. */
  async replaceTags(connection, { postId, topicIds, instrumentIds, createdAt }) {
    await connection.execute('DELETE FROM bns_post_topic WHERE post_id = :postId', { postId });
    await connection.execute('DELETE FROM bns_post_instrument WHERE post_id = :postId', { postId });
    for (const topicId of topicIds) {
      await connection.execute(`INSERT INTO bns_post_topic (post_id, topic_id, created_at) VALUES (:postId, :topicId, ${tsParam('createdAt')})`, { postId, topicId, createdAt });
    }
    for (const instrumentId of instrumentIds) {
      await connection.execute(`INSERT INTO bns_post_instrument (post_id, instrument_id, created_at) VALUES (:postId, :instrumentId, ${tsParam('createdAt')})`, {
        postId,
        instrumentId,
        createdAt,
      });
    }
  },

  // ---------------------------------------------------------------- posts and revisions

  /** Step 1 of a new post: the row itself, still DRAFT and without a revision. */
  async insertPost(connection, { authorProfileId, parentPostId, createdAt }) {
    const result = await connection.execute(
      `INSERT INTO bns_community_post (author_profile_id, parent_post_id, status, created_at)
       VALUES (:authorProfileId, :parentPostId, 'DRAFT', ${tsParam('createdAt')})
       RETURNING post_id INTO :id`,
      { authorProfileId, parentPostId, createdAt, id: returningId() },
    );
    return toId(result.outBinds.id[0]);
  },

  /** A new revision. (post_id, revision_no) is unique, so two writers can never add the same number. */
  async insertRevision(connection, { postId, revisionNo, editedByUserId, createdAt, content }) {
    const result = await connection.execute(
      `INSERT INTO bns_post_revision (post_id, revision_no, body, thesis, risk_statement, conflict_disclosure, edited_by_user_id,
                                      title, evidence_text, investment_horizon, is_sponsored, sponsor_name, created_at)
       VALUES (:postId, :revisionNo, :body, :thesis, :riskStatement, :conflictDisclosure, :editedByUserId,
               :title, :evidenceText, :investmentHorizon, :isSponsored, :sponsorName, ${tsParam('createdAt')})
       RETURNING post_revision_id INTO :id`,
      {
        postId,
        revisionNo,
        editedByUserId,
        createdAt,
        body: content.body,
        thesis: content.thesis ?? null,
        riskStatement: content.riskStatement ?? null,
        conflictDisclosure: content.conflictDisclosure,
        title: content.title ?? null,
        evidenceText: content.evidenceText ?? null,
        investmentHorizon: content.investmentHorizon ?? null,
        isSponsored: content.sponsorName ? 1 : 0,
        sponsorName: content.sponsorName ?? null,
        id: returningId(),
      },
    );
    return toId(result.outBinds.id[0]);
  },

  /**
   * Points the post at a revision and sets its status. `publishedAt` is only set when the post is
   * published for the first time (an earlier publication time is kept).
   */
  async setCurrentRevision(connection, { postId, revisionNo, status, publishedAt }) {
    await connection.execute(
      `UPDATE bns_community_post
          SET current_revision_no = :revisionNo, status = :status,
              published_at = CASE WHEN :status = 'PUBLISHED' THEN NVL(published_at, ${tsParam('publishedAt')}) ELSE published_at END
        WHERE post_id = :postId`,
      { postId, revisionNo, status, publishedAt },
    );
  },

  /** The author deleted the post: it disappears for everyone. Revisions, reports and decisions stay. */
  async markDeleted(connection, { postId, now }) {
    await connection.execute(
      `UPDATE bns_community_post SET status = 'DELETED', deleted_at = ${tsParam('now')} WHERE post_id = :postId`,
      { postId, now },
    );
  },

  /** A moderation decision changes the status. Published for the first time: the time is set. */
  async setStatus(connection, { postId, status, now }) {
    await connection.execute(
      `UPDATE bns_community_post
          SET status = :status,
              published_at = CASE WHEN :status = 'PUBLISHED' THEN NVL(published_at, ${tsParam('now')}) ELSE published_at END
        WHERE post_id = :postId`,
      { postId, status, now },
    );
  },

  /** Locks the post row until the transaction ends, then reads it with its current revision. */
  async lockPost(connection, postId) {
    const locked = await connection.execute('SELECT post_id FROM bns_community_post WHERE post_id = :postId FOR UPDATE', { postId });
    return locked.rows.length ? communityRepository.findPost(connection, postId) : null;
  },

  /** A post with its current revision and author (any status), or null. */
  async findPost(connection, postId) {
    const result = await connection.execute(`SELECT ${POST_COLUMNS} ${POST_FROM} WHERE p.post_id = :postId`, { postId });
    return result.rows[0] ? mapPost(result.rows[0]) : null;
  },

  /** One revision of a post, or null. */
  async findRevision(connection, { postId, revisionNo }) {
    const result = await connection.execute(
      `SELECT post_revision_id, revision_no FROM bns_post_revision WHERE post_id = :postId AND revision_no = :revisionNo`,
      { postId, revisionNo },
    );
    return result.rows[0] ? { postRevisionId: toId(result.rows[0].POST_REVISION_ID), revisionNo: toCount(result.rows[0].REVISION_NO) } : null;
  },

  /** Every revision of a post, oldest first. */
  async listRevisions(connection, postId) {
    const result = await connection.execute(
      `SELECT r.post_revision_id, r.revision_no, r.title, r.body, r.thesis, r.risk_statement, r.conflict_disclosure, r.evidence_text,
              r.investment_horizon, r.is_sponsored, r.sponsor_name, ${tsText('r.created_at')} AS created_at,
              (SELECT MAX(a.action) KEEP (DENSE_RANK LAST ORDER BY a.created_at, a.moderation_action_id)
                 FROM bns_moderation_action a
                WHERE a.post_revision_id = r.post_revision_id AND a.action IN ('KEEP', 'HIDE', 'REMOVE')) AS last_decision
         FROM bns_post_revision r WHERE r.post_id = :postId ORDER BY r.revision_no`,
      { postId },
    );
    // lastDecision: the latest KEEP, HIDE or REMOVE on the revision (screening or moderator), or null.
    return result.rows.map((row) => ({ ...mapRevision(row), lastDecision: row.LAST_DECISION ?? null }));
  },

  /** Posts and replies this profile wrote since `since` (for the hourly limit). */
  async countPostsSince(connection, { authorProfileId, since }) {
    const result = await connection.execute(
      `SELECT COUNT(*) AS n FROM bns_community_post WHERE author_profile_id = :authorProfileId AND created_at >= ${tsParam('since')}`,
      { authorProfileId, since },
    );
    return toCount(result.rows[0].N);
  },

  async countFeed(connection, filter) {
    const { where, binds } = feedFilter(filter);
    const result = await connection.execute(`SELECT COUNT(*) AS n FROM bns_community_post p WHERE ${where}`, binds);
    return toCount(result.rows[0].N);
  },

  /** Newest first. */
  async listFeed(connection, { offset, limit, ...filter }) {
    const { where, binds } = feedFilter(filter);
    const result = await connection.execute(
      `SELECT ${POST_COLUMNS} ${POST_FROM} WHERE ${where}
        ORDER BY p.published_at DESC, p.post_id DESC OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
      { ...binds, offset, limit },
    );
    return result.rows.map(mapPost);
  },

  async countReplies(connection, { parentPostId, viewerProfileId }) {
    const result = await connection.execute(`SELECT COUNT(*) AS n FROM bns_community_post p WHERE ${REPLY_FILTER}`, { parentPostId, viewer: viewerProfileId });
    return toCount(result.rows[0].N);
  },

  /** Oldest first, like a conversation. */
  async listReplies(connection, { parentPostId, viewerProfileId, offset, limit }) {
    const result = await connection.execute(
      `SELECT ${POST_COLUMNS} ${POST_FROM} WHERE ${REPLY_FILTER}
        ORDER BY p.created_at, p.post_id OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
      { parentPostId, viewer: viewerProfileId, offset, limit },
    );
    return result.rows.map(mapPost);
  },

  /**
   * The extra facts shown with a list of posts, read in a few queries for the whole page:
   * topics, stocks, reaction counts, the viewer's own reaction and the number of published replies.
   * @returns {Map<number, { topics, symbols, reactions, myReaction, replyCount }>}
   */
  async postExtras(connection, { postIds, viewerProfileId }) {
    const extras = new Map(postIds.map((id) => [id, { topics: [], symbols: [], reactions: { LIKE: 0, USEFUL: 0 }, myReaction: null, replyCount: 0 }]));
    if (postIds.length === 0) return extras;
    const list = inList('p', postIds);
    const of = (row) => extras.get(toId(row.POST_ID));

    const topics = await connection.execute(
      `SELECT pt.post_id, t.slug, t.name FROM bns_post_topic pt JOIN bns_community_topic t ON t.topic_id = pt.topic_id
        WHERE pt.post_id IN (${list.sql}) ORDER BY t.name`,
      list.binds,
    );
    for (const r of topics.rows) of(r).topics.push({ slug: r.SLUG, name: r.NAME });

    const symbols = await connection.execute(
      `SELECT pi.post_id, i.symbol FROM bns_post_instrument pi JOIN bns_instrument i ON i.instrument_id = pi.instrument_id
        WHERE pi.post_id IN (${list.sql}) ORDER BY i.symbol`,
      list.binds,
    );
    for (const r of symbols.rows) of(r).symbols.push(r.SYMBOL);

    const reactions = await connection.execute(
      `SELECT post_id, reaction_type, COUNT(*) AS n,
              MAX(CASE WHEN profile_id = :viewer THEN 1 ELSE 0 END) AS mine
         FROM bns_post_reaction WHERE post_id IN (${list.sql}) GROUP BY post_id, reaction_type`,
      { ...list.binds, viewer: viewerProfileId },
    );
    for (const r of reactions.rows) {
      of(r).reactions[r.REACTION_TYPE] = toCount(r.N);
      if (toBoolean(r.MINE)) of(r).myReaction = r.REACTION_TYPE;
    }

    const replies = await connection.execute(
      `SELECT parent_post_id AS post_id, COUNT(*) AS n FROM bns_community_post
        WHERE parent_post_id IN (${list.sql}) AND status = 'PUBLISHED' GROUP BY parent_post_id`,
      list.binds,
    );
    for (const r of replies.rows) of(r).replyCount = toCount(r.N);
    return extras;
  },

  // ---------------------------------------------------------------- reactions

  /** One reaction per profile and post: a new type replaces the old one. */
  async setReaction(connection, { profileId, postId, reactionType, createdAt }, retried = false) {
    try {
      await connection.execute(
        `MERGE INTO bns_post_reaction t
       USING (SELECT :profileId AS profile_id, :postId AS post_id FROM dual) s
          ON (t.profile_id = s.profile_id AND t.post_id = s.post_id)
        WHEN MATCHED THEN UPDATE SET t.reaction_type = :reactionType
        WHEN NOT MATCHED THEN INSERT (profile_id, post_id, reaction_type, created_at)
             VALUES (:profileId, :postId, :reactionType, ${tsParam('createdAt')})`,
        { profileId, postId, reactionType, createdAt },
      );
    } catch (error) {
      // Two MERGEs at the same moment can both try to insert; the second one then updates.
      if (!isUniqueViolation(error) || retried) throw error;
      await communityRepository.setReaction(connection, { profileId, postId, reactionType, createdAt }, true);
    }
  },

  async removeReaction(connection, { profileId, postId }) {
    await connection.execute('DELETE FROM bns_post_reaction WHERE profile_id = :profileId AND post_id = :postId', { profileId, postId });
  },

  // ---------------------------------------------------------------- attachments and research links (slice D2)

  /**
   * Attachments and research links of revisions: Map postRevisionId -> { attachments, researchLinks }.
   * Attachments carry their file's state; links carry what the reader needs to decide whether the
   * linked research may be shown (document status and access class, version state).
   */
  async revisionExtras(connection, revisionIds) {
    const extras = new Map(revisionIds.map((id) => [id, { attachments: [], researchLinks: [] }]));
    if (revisionIds.length === 0) return extras;
    const list = inList('r', revisionIds);
    const attachments = await connection.execute(
      `SELECT a.post_attachment_id, a.post_revision_id, a.mime_type, a.sha256, a.scan_status, a.stored_file_id,
              f.size_bytes, f.status AS file_status, CASE WHEN f.purged_at IS NULL THEN 0 ELSE 1 END AS purged
         FROM bns_post_attachment a LEFT JOIN bns_stored_file f ON f.stored_file_id = a.stored_file_id
        WHERE a.post_revision_id IN (${list.sql}) ORDER BY a.post_revision_id, a.post_attachment_id`,
      list.binds,
    );
    for (const r of attachments.rows) {
      extras.get(toId(r.POST_REVISION_ID)).attachments.push({
        attachmentId: toId(r.POST_ATTACHMENT_ID),
        fileId: r.STORED_FILE_ID === null ? null : toId(r.STORED_FILE_ID),
        type: r.MIME_TYPE,
        sha256: r.SHA256,
        // The file's own state wins; rows from before slice D2 have only scan_status.
        status: toBoolean(r.PURGED) ? 'DELETED' : (r.FILE_STATUS ?? r.SCAN_STATUS),
        sizeBytes: r.SIZE_BYTES === null ? null : toCount(r.SIZE_BYTES),
      });
    }
    const links = await connection.execute(
      `SELECT l.post_revision_id, l.relationship_type, l.document_version_id, v.document_id, v.version_no, v.workflow_status,
              d.title, d.access_class, d.status AS document_status
         FROM bns_post_research_link l
         JOIN bns_document_version v ON v.document_version_id = l.document_version_id
         JOIN bns_research_document d ON d.document_id = v.document_id
        WHERE l.post_revision_id IN (${list.sql}) ORDER BY l.post_revision_id, l.post_research_link_id`,
      list.binds,
    );
    for (const r of links.rows) {
      extras.get(toId(r.POST_REVISION_ID)).researchLinks.push({
        versionId: toId(r.DOCUMENT_VERSION_ID),
        documentId: toId(r.DOCUMENT_ID),
        versionNo: toCount(r.VERSION_NO),
        relationship: r.RELATIONSHIP_TYPE,
        title: r.TITLE,
        accessClass: r.ACCESS_CLASS,
        documentStatus: r.DOCUMENT_STATUS,
        versionStatus: r.WORKFLOW_STATUS,
      });
    }
    return extras;
  },

  /** Attaches uploaded files to a revision. `files` are stored_file rows (locked by the caller). */
  async insertAttachments(connection, { postRevisionId, files, createdAt }) {
    for (const file of files) {
      await connection.execute(
        `INSERT INTO bns_post_attachment (post_revision_id, storage_key, mime_type, sha256, scan_status, stored_file_id, created_at)
         VALUES (:postRevisionId, :storageKey, :mimeType, :sha256, :scanStatus, :fileId, ${tsParam('createdAt')})`,
        {
          postRevisionId,
          storageKey: file.storageKey,
          mimeType: file.detectedType,
          sha256: file.sha256,
          scanStatus: file.status === 'CLEAN' ? 'CLEAN' : 'PENDING',
          fileId: file.fileId,
          createdAt,
        },
      );
    }
  },

  /**
   * Copies a stored file's scan result to every post attachment that uses it. Called by the files
   * service (it is passed this repository) in the same transaction that records the scan.
   */
  async syncAttachmentScan(connection, { fileId, status }) {
    await connection.execute(`UPDATE bns_post_attachment SET scan_status = :scanStatus WHERE stored_file_id = :fileId`, {
      fileId,
      scanStatus: ATTACHMENT_STATUS[status],
    });
  },

  async insertResearchLinks(connection, { postRevisionId, links, createdAt }) {
    for (const link of links) {
      await connection.execute(
        `INSERT INTO bns_post_research_link (post_revision_id, document_version_id, relationship_type, created_at)
         VALUES (:postRevisionId, :versionId, :relationship, ${tsParam('createdAt')})`,
        { postRevisionId, versionId: link.versionId, relationship: link.relationship, createdAt },
      );
    }
  },

  /** An edit keeps the attachments of the revision it replaces (when it sends no new list). */
  async copyAttachments(connection, { fromRevisionId, toRevisionId, createdAt }) {
    await connection.execute(
      `INSERT INTO bns_post_attachment (post_revision_id, storage_key, mime_type, sha256, scan_status, stored_file_id, created_at)
       SELECT :toRevisionId, storage_key, mime_type, sha256, scan_status, stored_file_id, ${tsParam('createdAt')}
         FROM bns_post_attachment WHERE post_revision_id = :fromRevisionId ORDER BY post_attachment_id`,
      { fromRevisionId, toRevisionId, createdAt },
    );
  },

  /** An edit keeps the research links of the revision it replaces (when it sends no new list). */
  async copyResearchLinks(connection, { fromRevisionId, toRevisionId, createdAt }) {
    await connection.execute(
      `INSERT INTO bns_post_research_link (post_revision_id, document_version_id, relationship_type, created_at)
       SELECT :toRevisionId, document_version_id, relationship_type, ${tsParam('createdAt')}
         FROM bns_post_research_link WHERE post_revision_id = :fromRevisionId`,
      { fromRevisionId, toRevisionId, createdAt },
    );
  },

  /**
   * Research versions a post may cite: PUBLISHED or SUPERSEDED versions of APPROVED PUBLIC documents.
   * @returns {Promise<Map<string, number>>} "documentId/versionNo" -> document_version_id
   */
  async findCitableVersions(connection, refs) {
    const found = new Map();
    for (const { documentId, versionNo } of refs) {
      const result = await connection.execute(
        `SELECT v.document_version_id FROM bns_document_version v JOIN bns_research_document d ON d.document_id = v.document_id
          WHERE v.document_id = :documentId AND v.version_no = :versionNo AND v.workflow_status IN ('PUBLISHED', 'SUPERSEDED')
            AND d.status = 'APPROVED' AND d.access_class = 'PUBLIC'`,
        { documentId, versionNo },
      );
      if (result.rows[0]) found.set(`${documentId}/${versionNo}`, toId(result.rows[0].DOCUMENT_VERSION_ID));
    }
    return found;
  },
};
