/**
 * Shows staff one customer's full username (staff answers only carry the masked one, shared/text.js maskUsername).
 *
 * The request names the page the masked name is on. The normal read of that page runs first, so a name can be
 * revealed exactly when the page itself opens for this person, and only for a user that page shows.
 * Each reveal writes one audit record (PERSONAL_DATA_REVEALED) in the same transaction as the read of the name.
 */
import { notFound } from '../../shared/errors.js';
import { toDbTimestamp } from '../../shared/time.js';
import { USER_ADMIN_ROLES } from './staffUsers.service.js';

/** Page -> the staff roles that open it (the same as on the routes of that page). */
export const REVEAL_ROLES = Object.freeze({
  SUPPORT_CASE: ['SUPPORT', 'ADMIN'],
  MODERATION_REVISION: ['MODERATOR'],
  MODERATION_USER: ['MODERATOR'],
  RESEARCH_DOCUMENT: ['RESEARCH_PUBLISHER'],
  STAFF_USER: USER_ADMIN_ROLES,
});

export function createUsernameRevealsService({ db, staffUsersRepository, auditRepository, support, moderation, research, clock }) {
  /** Page -> the ids of the users it shows. Throws (404) when this person may not open the page. */
  const USERS_ON_PAGE = {
    SUPPORT_CASE: async (staff, caseId) => [(await support.getStaffCase({ staff, caseId })).customer.userId],
    MODERATION_REVISION: async (_staff, postRevisionId) => {
      const revision = await moderation.getRevision({ postRevisionId });
      return [revision.author.userId, ...revision.reports.map((report) => report.reporter.userId)];
    },
    MODERATION_USER: async (_staff, userId) => [(await moderation.listRestrictions({ userId })).userId],
    RESEARCH_DOCUMENT: async (_staff, documentId) => (await research.listGrants({ documentId })).data.map((grant) => grant.userId),
    STAFF_USER: async (_staff, userId) => [userId],
  };

  return {
    /** POST /staff/username-reveals */
    async reveal({ staff, source, sourceId, userId, requestId }) {
      if (!(await USERS_ON_PAGE[source](staff, sourceId)).includes(userId)) throw notFound('USER_NOT_FOUND', 'User not found.');
      return db.withTransaction(async (connection) => {
        const user = await staffUsersRepository.findUser(connection, { userId });
        if (!user) throw notFound('USER_NOT_FOUND', 'User not found.');
        await auditRepository.addEvent(connection, {
          actorUserId: staff.userId,
          action: 'PERSONAL_DATA_REVEALED',
          resourceType: 'app_user',
          resourceKey: userId,
          correlationId: requestId,
          occurredAt: toDbTimestamp(clock.now()),
          metadata: { field: 'username', source, sourceId },
        });
        return { userId, username: user.username };
      });
    },
  };
}
