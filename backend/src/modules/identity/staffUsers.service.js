/**
 * Staff tools for user access (developer guide 7.3, 19): suspend or reinstate a user, end all of
 * a user's sessions, and remove a staff role grant.
 *
 * Who may do what:
 * - SECURITY_OPS or ADMIN may act on customers.
 * - Only ADMIN may act on another staff member, and only ADMIN may remove an ADMIN grant.
 * - Nobody acts on themselves (no locking yourself out) or on SYSTEM users.
 *
 * Suspending ends every session at once (ACCOUNT_DISABLED); every request, refresh and sign-in
 * already refuses a user who is not ACTIVE. Every change is in the audit log with its reason.
 * Closing a user (CLOSED) is not offered here: what happens to their paper accounts is an open
 * product decision.
 */
import { conflict, forbidden, notFound } from '../../shared/errors.js';
import { toOffset } from '../../shared/pagination.js';
import { maskUsername } from '../../shared/text.js';
import { toDbTimestamp } from '../../shared/time.js';

export const USER_ADMIN_ROLES = ['SECURITY_OPS', 'ADMIN'];

export function createStaffUsersService({ db, repository, auditRepository, clock, logger }) {
  const now = () => toDbTimestamp(clock.now());

  /** Loads and locks the target and checks that the actor may change it. */
  async function lockTarget(connection, { actor, userId }) {
    const user = await repository.findUser(connection, { userId, lock: true });
    if (!user) throw notFound('USER_NOT_FOUND', 'User not found.');
    if (user.userId === actor.userId) throw forbidden('SELF_CHANGE_NOT_ALLOWED', 'Ask another administrator to change your own access.');
    if (user.role === 'SYSTEM') throw forbidden('SYSTEM_USER', 'System users cannot be changed here.');
    if (user.role === 'STAFF' && !actor.staffRoles.includes('ADMIN')) {
      throw forbidden('ROLE_REQUIRED', 'Only an ADMIN may change the access of another staff member.');
    }
    return user;
  }

  async function audit(connection, { actor, action, userId, requestId, metadata }) {
    await auditRepository.addEvent(connection, {
      actorUserId: actor.userId,
      action,
      resourceType: 'app_user',
      resourceKey: userId,
      correlationId: requestId,
      occurredAt: now(),
      metadata,
    });
  }

  async function view(connection, user) {
    return {
      ...user,
      username: user.role === 'CUSTOMER' ? maskUsername(user.username) : user.username,
      staffRoles: user.role === 'STAFF' ? await repository.listRoleGrants(connection, user.userId) : [],
      activeSessions: await repository.countActiveSessions(connection, { userId: user.userId, now: now() }),
    };
  }

  return {
    /**
     * GET /staff/role-grants: who holds which staff role now, for the "Roles & access" page.
     * Granting a role is not offered here: `npm run staff:create` does it with an approval reference.
     */
    async listRoleGrants({ roleCode, page }) {
      const now = toDbTimestamp(clock.now());
      return db.withConnection(async (connection) => {
        const total = await repository.countActiveGrants(connection, { roleCode, now });
        const data = await repository.listActiveGrants(connection, { roleCode, now, ...toOffset(page) });
        return { data, total };
      });
    },

    /** One user by id or exact username (a customer's username is masked; no other personal data). */
    async findUser({ userId, username }) {
      return db.withConnection(async (connection) => {
        const user = await repository.findUser(connection, { userId, username });
        if (!user) throw notFound('USER_NOT_FOUND', 'User not found.');
        return view(connection, user);
      });
    },

    /** ACTIVE <-> SUSPENDED. Suspending ends every session. Setting the same status again is a 409. */
    async setStatus({ actor, userId, status, reason, requestId }) {
      const result = await db.withTransaction(async (connection) => {
        const user = await lockTarget(connection, { actor, userId });
        if (user.status === 'CLOSED') throw conflict('USER_CLOSED', 'This user is closed.');
        if (user.status === status) throw conflict('STATUS_UNCHANGED', `The user is already ${status}.`);
        await repository.setStatus(connection, { userId, status });
        const sessionsEnded = status === 'SUSPENDED' ? await repository.revokeAllSessions(connection, { userId, reason: 'ACCOUNT_DISABLED', now: now() }) : 0;
        await audit(connection, {
          actor,
          action: status === 'SUSPENDED' ? 'USER_SUSPENDED' : 'USER_REINSTATED',
          userId,
          requestId,
          metadata: { statusBefore: user.status, statusAfter: status, reason, sessionsEnded },
        });
        return view(connection, { ...user, status });
      });
      logger?.warn({ event: 'user_status_changed', userId, status, actorUserId: actor.userId });
      return result;
    },

    /** Signs the user out everywhere (for example after a lost phone). Returns how many sessions ended. */
    async endSessions({ actor, userId, reason, requestId }) {
      return db.withTransaction(async (connection) => {
        await lockTarget(connection, { actor, userId });
        const sessionsEnded = await repository.revokeAllSessions(connection, { userId, reason: 'ADMIN_REVOKED', now: now() });
        await audit(connection, { actor, action: 'USER_SESSIONS_REVOKED', userId, requestId, metadata: { reason, sessionsEnded } });
        return { userId, sessionsEnded };
      });
    },

    /** Removes one staff role grant. It stops working on the user's next request. */
    async revokeRole({ actor, userId, userRoleId, reason, requestId }) {
      return db.withTransaction(async (connection) => {
        const user = await lockTarget(connection, { actor, userId });
        const grant = await repository.findGrantForUpdate(connection, { userId, userRoleId });
        if (!grant) throw notFound('ROLE_GRANT_NOT_FOUND', 'This role grant does not exist or was already removed.');
        if (grant.code === 'ADMIN' && !actor.staffRoles.includes('ADMIN')) {
          throw forbidden('ROLE_REQUIRED', 'Only an ADMIN may remove an ADMIN grant.');
        }
        await repository.revokeGrant(connection, { userRoleId, now: now() });
        await audit(connection, { actor, action: 'STAFF_ROLE_REVOKED', userId, requestId, metadata: { userRoleId, role: grant.code, reason } });
        return view(connection, user);
      });
    },
  };
}
