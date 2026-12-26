/**
 * Moderation (developer guide 10.4 and 12.1): automated screening, customer reports, moderator
 * decisions and user restrictions. The rules themselves are in moderation.rules.js.
 *
 * Used by the community service inside ITS transaction (same connection, no early commit):
 *   screenRevision   flags a new revision and, when it must wait for a moderator, records the
 *                    SYSTEM decision (HIDE under SIM-MOD-1.0) and tells the author
 *   assertMayWrite   403 COMMUNITY_RESTRICTED while a restriction is active
 *   latestDecision   the newest decision on a post, shown to its author
 *
 * Customers: report a post or reply, naming the exact revision they saw.
 *
 * Moderators (role MODERATOR):
 *   queue, revision detail (with reports, flags, earlier decisions and the author's restrictions),
 *   decisions, and granting or revoking restrictions. Each decision locks the post row first, is
 *   written with its audit record in one transaction, and tells the author through the outbox
 *   (event community.moderated -> notification CONTENT_MODERATED).
 *
 * Which reports a decision closes: HIDE and REMOVE take the whole post out of view, so they close
 * the open reports on every revision of the post. KEEP, WARN and RESTRICT close the reports on the
 * decided revision only.
 */
import { isUniqueViolation } from '../../db/oracleErrors.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../../shared/errors.js';
import { toOffset } from '../../shared/pagination.js';
import { maskUsername } from '../../shared/text.js';
import { addSeconds, toDbTimestamp } from '../../shared/time.js';
import {
  activeRestrictions,
  blockingScopes,
  DETECTOR_VERSION,
  MODERATION_POLICY_VERSION,
  planDecision,
  screenText,
  shouldHold,
  strongestHit,
} from './moderation.rules.js';

const DAY_SECONDS = 24 * 60 * 60;
const postNotFound = () => notFound('POST_NOT_FOUND', 'Post not found.');

/** Grants with `active` and, when revoked, when that happened. */
function restrictionView(events, now) {
  const active = new Set(activeRestrictions(events, now).map((e) => e.eventId));
  const revokes = new Map(events.filter((e) => e.action === 'REVOKE').map((e) => [e.revokesEventId, e]));
  return events
    .filter((e) => e.action === 'GRANT')
    .map((e) => ({
      restrictionId: e.eventId,
      scope: e.scope,
      startsAt: e.startsAt,
      endsAt: e.endsAt,
      reason: e.reason,
      decidedBy: e.actorType,
      sourceActionId: e.sourceActionId,
      active: active.has(e.eventId),
      revokedAt: revokes.get(e.eventId)?.startsAt ?? null,
      revokeReason: revokes.get(e.eventId)?.reason ?? null,
    }));
}

// The audit row keeps at most this many closed report ids (plus the count), so its metadata stays
// well under the 4000 bytes of metadata_redacted however many people reported the post.
const AUDITED_REPORT_IDS = 50;

export function createModerationService({ db, repository, communityRepository, outboxRepository, auditRepository, filesService = null, clock }) {
  async function tellAuthor(connection, { actionId, postId, outcome, restrictionEndsAt = null, now }) {
    await outboxRepository.addEvent(connection, {
      aggregateType: 'community_post',
      aggregateKey: postId,
      eventType: 'community.moderated',
      dedupeKey: `community.moderated:${actionId}`,
      payload: { moderationActionId: actionId, postId, outcome, ...(outcome === 'RESTRICTED' ? { restrictionEndsAt } : {}) },
      availableAt: toDbTimestamp(now),
    });
  }

  /** Adds a GRANT (inside the caller's transaction). */
  async function grant(connection, { staffUserId, userId, scope, durationDays, reason, sourceActionId = null, requestId, now }) {
    const user = await repository.findUser(connection, userId);
    if (!user) throw notFound('USER_NOT_FOUND', 'User not found.');
    if (user.role !== 'CUSTOMER') throw conflict('NOT_A_CUSTOMER', 'Community restrictions apply to customers only.');
    await repository.lockUser(connection, userId);
    const startsAt = toDbTimestamp(now);
    const endsAt = durationDays ? toDbTimestamp(addSeconds(now, durationDays * DAY_SECONDS)) : null;
    const eventId = await repository.insertRestrictionEvent(connection, {
      userId,
      actorUserId: staffUserId,
      actorType: 'HUMAN',
      action: 'GRANT',
      scope,
      startsAt,
      endsAt,
      reason,
      sourceActionId,
    });
    await auditRepository.addEvent(connection, {
      actorUserId: staffUserId,
      action: 'USER_RESTRICTION_GRANTED',
      resourceType: 'app_user',
      resourceKey: userId,
      correlationId: requestId,
      occurredAt: startsAt,
      metadata: { restrictionEventId: eventId, scope, startsAt, endsAt, sourceActionId, reason },
    });
    return { restrictionId: eventId, scope, startsAt, endsAt, reason, decidedBy: 'HUMAN', sourceActionId, active: true, revokedAt: null, revokeReason: null };
  }

  return {
    // ---------------------------------------------------------------- used by the community service

    /**
     * Screens a new revision. Writes one flag per detector hit. When the revision must wait for a
     * moderator, adds the SYSTEM decision and the outbox event, and returns `held: true`; the
     * caller then sets the post to HELD_FOR_REVIEW.
     */
    async screenRevision(connection, { postId, postRevisionId, content, now }) {
      const hits = screenText({
        title: content.title,
        body: content.body,
        thesis: content.thesis,
        evidenceText: content.evidenceText,
        riskStatement: content.riskStatement,
        investmentHorizon: content.investmentHorizon,
      });
      const detectedAt = toDbTimestamp(now);
      const flagIds = [];
      for (const hit of hits) {
        flagIds.push(await repository.insertFlag(connection, { postRevisionId, detectorVersion: DETECTOR_VERSION, detectedAt, ...hit }));
      }
      if (!shouldHold(hits)) return { held: false, flags: hits.length };

      const top = strongestHit(hits);
      const actionId = await repository.insertAction(connection, {
        postRevisionId,
        action: 'HIDE',
        actorType: 'SYSTEM',
        policyVersion: MODERATION_POLICY_VERSION,
        automatedFlagId: flagIds[hits.indexOf(top)],
        reason: `Held for review by automated screening (${top.reasonCode}).`,
        createdAt: detectedAt,
      });
      await tellAuthor(connection, { actionId, postId, outcome: 'HELD', now });
      return { held: true, flags: hits.length, reasonCode: top.reasonCode };
    },

    /** Throws 403 COMMUNITY_RESTRICTED while the user may not write this kind of content (POST or REPLY). */
    async assertMayWrite(connection, { userId, kind }) {
      const now = clock.now();
      const events = await repository.listRestrictionEvents(connection, { userId, scopes: blockingScopes(kind) });
      const active = activeRestrictions(events, now);
      if (active.length === 0) return;
      // "until": the latest end among the active grants; null when one has no end.
      const until = active.some((e) => e.endsAt === null) ? null : active.map((e) => e.endsAt).sort().at(-1);
      // AppError directly: forbidden() takes no details, and the client needs the scope and end time.
      throw new AppError(
        403,
        'COMMUNITY_RESTRICTED',
        kind === 'REPLY' ? 'You cannot reply right now because of a moderation decision.' : 'You cannot post right now because of a moderation decision.',
        { scope: active[0].scope, until },
      );
    },

    latestDecision: (connection, postId) => repository.latestDecisionForPost(connection, postId),

    // ---------------------------------------------------------------- customers

    /** POST /posts/{id}/reports: about the exact revision the customer saw. */
    async report({ userId, role, postId, revisionNo, reasonCode, detail }) {
      if (role !== 'CUSTOMER') throw forbidden('CUSTOMERS_ONLY', 'Reports are sent by customers.');
      return db.withTransaction(async (connection) => {
        const post = await communityRepository.findPost(connection, postId);
        if (!post || post.status !== 'PUBLISHED') throw postNotFound();
        if (post.authorUserId === userId) throw conflict('CANNOT_REPORT_OWN_POST', 'You cannot report your own post.');
        const revision = await communityRepository.findRevision(connection, { postId, revisionNo });
        if (!revision) throw notFound('REVISION_NOT_FOUND', 'This post has no such revision.');
        const createdAt = toDbTimestamp(clock.now());
        let reportId;
        try {
          reportId = await repository.insertReport(connection, { reporterUserId: userId, postRevisionId: revision.postRevisionId, reasonCode, detail: detail ?? null, createdAt });
        } catch (error) {
          if (isUniqueViolation(error)) throw conflict('ALREADY_REPORTED', 'You already reported this version of the post.');
          throw error;
        }
        return { reportId, postId, revisionNo, reasonCode, status: 'OPEN', createdAt };
      });
    },

    // ---------------------------------------------------------------- moderators

    /** GET /staff/moderation/queue */
    async listQueue({ page }) {
      return db.withReadOnlySnapshot(async (connection) => ({
        total: await repository.countQueue(connection),
        data: await repository.listQueue(connection, toOffset(page)),
      }));
    },

    /** GET /staff/moderation/revisions/{id} */
    async getRevision({ postRevisionId }) {
      return db.withReadOnlySnapshot(async (connection) => {
        const revision = await repository.findRevision(connection, postRevisionId);
        if (!revision) throw notFound('REVISION_NOT_FOUND', 'Revision not found.');
        const events = await repository.listRestrictionEvents(connection, { userId: revision.author.userId });
        // Slice D2: what the revision carries. Moderators see every attachment with its scan state.
        const files = (await communityRepository.revisionExtras(connection, [postRevisionId])).get(postRevisionId);
        return {
          ...revision,
          author: { ...revision.author, username: maskUsername(revision.author.username) },
          attachments: files.attachments.map((a) => ({
            ...a,
            url: `/api/v1/staff/moderation/revisions/${postRevisionId}/attachments/${a.attachmentId}`,
          })),
          researchLinks: files.researchLinks,
          isCurrentRevision: revision.revisionNo === revision.post.currentRevisionNo,
          textFormat: 'PLAIN',
          revisions: await repository.listRevisionIds(connection, revision.postId),
          reports: (await repository.listReports(connection, postRevisionId)).map((report) => ({
            ...report,
            reporter: { ...report.reporter, username: maskUsername(report.reporter.username) },
          })),
          flags: await repository.listFlags(connection, postRevisionId),
          actions: await repository.listActions(connection, postRevisionId),
          authorRestrictions: restrictionView(events, clock.now()),
        };
      });
    },

    /**
     * GET /staff/moderation/revisions/{id}/attachments/{attachmentId}: an attachment of any
     * revision, for review. Only CLEAN files are served; nothing unscanned reaches a moderator.
     */
    async downloadAttachment({ postRevisionId, attachmentId }) {
      return db.withConnection(async (connection) => {
        const files = (await communityRepository.revisionExtras(connection, [postRevisionId])).get(postRevisionId);
        const attachment = files.attachments.find((a) => a.attachmentId === attachmentId);
        if (!attachment || attachment.fileId === null) throw notFound('ATTACHMENT_NOT_FOUND', 'Attachment not found.');
        return filesService.readClean(connection, attachment.fileId);
      });
    },

    /** POST /staff/moderation/revisions/{id}/actions */
    async decide({ staff, postRevisionId, action, reason, reportId = null, restriction = null, requestId = 'no-request-id' }) {
      return db.withTransaction(async (connection) => {
        const revision = await repository.findRevision(connection, postRevisionId);
        if (!revision) throw notFound('REVISION_NOT_FOUND', 'Revision not found.');
        const post = await communityRepository.lockPost(connection, revision.postId);
        const isCurrentRevision = revision.revisionNo === post.currentRevisionNo;
        const plan = planDecision({ action, postStatus: post.status, isCurrentRevision });
        if (plan.problem === 'POST_REMOVED') throw conflict('POST_REMOVED', 'This post was removed; it takes no further decisions.');
        if (plan.problem === 'REVISION_NOT_CURRENT') {
          throw conflict('REVISION_NOT_CURRENT', 'The author edited this post. Review the current revision before publishing it again.', {
            currentRevisionNo: post.currentRevisionNo,
          });
        }

        if (reportId !== null) {
          const report = await repository.findReport(connection, reportId);
          if (!report || report.postRevisionId !== postRevisionId) {
            throw badRequest('REPORT_NOT_ON_REVISION', 'The report must be about this revision.', [
              { location: 'body', field: 'reportId', issue: 'NOT_ON_REVISION', message: 'Use a report on this revision.' },
            ]);
          }
        }
        const linkedReportId = reportId ?? (await repository.oldestOpenReport(connection, postRevisionId));

        const now = clock.now();
        const createdAt = toDbTimestamp(now);
        const actionId = await repository.insertAction(connection, {
          postRevisionId,
          reportId: linkedReportId,
          moderatorUserId: staff.userId,
          action,
          reason,
          actorType: 'HUMAN',
          createdAt,
        });
        if (plan.newStatus) await communityRepository.setStatus(connection, { postId: post.postId, status: plan.newStatus, now: createdAt });
        const wholePost = action === 'HIDE' || action === 'REMOVE';
        const closedReports = await repository.closeReports(connection, wholePost ? { postId: post.postId, status: plan.reportStatus } : { postRevisionId, status: plan.reportStatus });

        const granted =
          action === 'RESTRICT'
            ? await grant(connection, { staffUserId: staff.userId, userId: revision.author.userId, ...restriction, reason, sourceActionId: actionId, requestId, now })
            : null;
        if (plan.outcome) await tellAuthor(connection, { actionId, postId: post.postId, outcome: plan.outcome, restrictionEndsAt: granted?.endsAt ?? null, now });

        const statusAfter = plan.newStatus ?? post.status;
        await auditRepository.addEvent(connection, {
          actorUserId: staff.userId,
          action: 'MODERATION_DECISION',
          resourceType: 'post_revision',
          resourceKey: postRevisionId,
          correlationId: requestId,
          occurredAt: createdAt,
          // ids, states and the moderator's reason only: never the post text
          metadata: {
            moderationActionId: actionId,
            postId: post.postId,
            revisionNo: revision.revisionNo,
            action,
            reason,
            before: { status: post.status },
            after: { status: statusAfter },
            closedReportIds: closedReports.slice(0, AUDITED_REPORT_IDS),
            closedReportCount: closedReports.length,
            restrictionEventId: granted?.restrictionId ?? null,
          },
        });
        return {
          actionId,
          action,
          reason,
          postId: post.postId,
          postRevisionId,
          revisionNo: revision.revisionNo,
          postStatus: statusAfter,
          reportId: linkedReportId,
          closedReportIds: closedReports,
          restriction: granted,
          createdAt,
        };
      });
    },

    /** GET /staff/moderation/users/{userId}/restrictions */
    async listRestrictions({ userId }) {
      return db.withReadOnlySnapshot(async (connection) => {
        const user = await repository.findUser(connection, userId);
        if (!user) throw notFound('USER_NOT_FOUND', 'User not found.');
        const restrictions = restrictionView(await repository.listRestrictionEvents(connection, { userId }), clock.now());
        return { userId, username: maskUsername(user.username), activeScopes: [...new Set(restrictions.filter((r) => r.active).map((r) => r.scope))], data: restrictions };
      });
    },

    /** POST /staff/moderation/users/{userId}/restrictions (not tied to one post). */
    async grantRestriction({ staff, userId, scope, durationDays = null, reason, requestId = 'no-request-id' }) {
      return db.withTransaction((connection) => grant(connection, { staffUserId: staff.userId, userId, scope, durationDays, reason, requestId, now: clock.now() }));
    },

    /** POST /staff/moderation/restrictions/{id}/revoke */
    async revokeRestriction({ staff, restrictionId, reason, requestId = 'no-request-id' }) {
      return db.withTransaction(async (connection) => {
        const target = await repository.findRestrictionEvent(connection, restrictionId);
        if (!target || target.action !== 'GRANT') throw notFound('RESTRICTION_NOT_FOUND', 'Restriction not found.');
        await repository.lockUser(connection, target.userId);
        const now = clock.now();
        const events = await repository.listRestrictionEvents(connection, { userId: target.userId });
        if (events.some((e) => e.action === 'REVOKE' && e.revokesEventId === restrictionId)) throw conflict('ALREADY_REVOKED', 'This restriction was already revoked.');
        if (!activeRestrictions(events, now).some((e) => e.eventId === restrictionId)) throw conflict('RESTRICTION_NOT_ACTIVE', 'This restriction has already ended.');
        const startsAt = toDbTimestamp(now);
        let eventId;
        try {
          eventId = await repository.insertRestrictionEvent(connection, {
            userId: target.userId,
            actorUserId: staff.userId,
            actorType: 'HUMAN',
            action: 'REVOKE',
            scope: target.scope,
            startsAt,
            reason,
            revokesEventId: restrictionId,
          });
        } catch (error) {
          if (isUniqueViolation(error)) throw conflict('ALREADY_REVOKED', 'This restriction was already revoked.');
          throw error;
        }
        await auditRepository.addEvent(connection, {
          actorUserId: staff.userId,
          action: 'USER_RESTRICTION_REVOKED',
          resourceType: 'app_user',
          resourceKey: target.userId,
          correlationId: requestId,
          occurredAt: startsAt,
          metadata: { restrictionEventId: eventId, revokesEventId: restrictionId, scope: target.scope, reason },
        });
        return restrictionView([...events, { ...target, eventId, action: 'REVOKE', startsAt, endsAt: null, reason, revokesEventId: restrictionId }], now).find(
          (r) => r.restrictionId === restrictionId,
        );
      });
    },
  };
}
