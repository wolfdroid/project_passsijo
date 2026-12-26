/**
 * The audit log for staff (read-only): who did what, to which resource, when, and why.
 * Rows come from BNS_AUDIT_EVENT, newest first; see audit.repository.js for what is written.
 * An actor who is a customer is shown with the masked username.
 */
import { maskUsername } from '../../shared/text.js';
import { toDbTimestamp } from '../../shared/time.js';
import { toOffset } from '../../shared/pagination.js';

const actorView = ({ userId, username, role }) => ({ userId, username: role === 'CUSTOMER' ? maskUsername(username) : username });

export function createAuditLogService({ db, repository }) {
  return {
    async list({ action, resourceType, resourceKey, actorUserId, from, to, page }) {
      const filter = {
        action,
        resourceType,
        resourceKey,
        actorUserId,
        from: from ? toDbTimestamp(new Date(from)) : undefined,
        to: to ? toDbTimestamp(new Date(to)) : undefined,
      };
      return db.withConnection(async (connection) => {
        const total = await repository.countEvents(connection, filter);
        const events = await repository.listEvents(connection, { ...filter, ...toOffset(page) });
        return { data: events.map((event) => ({ ...event, actor: event.actor && actorView(event.actor) })), total };
      });
    },
  };
}
