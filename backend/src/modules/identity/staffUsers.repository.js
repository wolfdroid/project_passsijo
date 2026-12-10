/**
 * Data access for the staff user tools (suspend, end sessions, remove a staff role).
 * Only parameterized SQL. Lock order: the user row, then their sessions, then refresh tokens.
 */
import { toId } from '../../shared/ids.js';
import { sqlTimestampParam as tsParam, sqlTimestampText as tsText } from '../../shared/time.js';

const USER_COLUMNS = `u.user_id, u.username, u.role, u.status`;
const mapUser = (row) => row && { userId: toId(row.USER_ID), username: row.USERNAME, role: row.ROLE, status: row.STATUS };

export const staffUsersRepository = {
  async findUser(connection, { userId, username, lock = false }) {
    const where = userId !== undefined ? 'u.user_id = :key' : 'u.username = :key';
    const result = await connection.execute(
      `SELECT ${USER_COLUMNS} FROM bns_app_users u WHERE ${where}${lock ? ' FOR UPDATE' : ''}`,
      { key: userId ?? username },
    );
    return mapUser(result.rows[0]);
  },

  /** Staff role grants that are not revoked (including future and expired ones, so staff see all). */
  async listRoleGrants(connection, userId) {
    const result = await connection.execute(
      `SELECT ur.user_role_id, r.code, ${tsText('ur.valid_from')} AS valid_from, ${tsText('ur.expires_at')} AS expires_at, ur.grant_reason
         FROM bns_user_role ur JOIN bns_role r ON r.role_id = ur.role_id
        WHERE ur.user_id = :userId AND ur.revoked_at IS NULL
        ORDER BY r.code, ur.user_role_id`,
      { userId },
    );
    return result.rows.map((row) => ({
      userRoleId: toId(row.USER_ROLE_ID),
      code: row.CODE,
      validFrom: row.VALID_FROM,
      expiresAt: row.EXPIRES_AT,
      grantReason: row.GRANT_REASON,
    }));
  },

  async countActiveSessions(connection, { userId, now }) {
    const result = await connection.execute(
      `SELECT COUNT(*) AS n FROM bns_auth_session WHERE user_id = :userId AND status = 'ACTIVE' AND expires_at > ${tsParam('now')}`,
      { userId, now },
    );
    return Number(result.rows[0].N);
  },

  async setStatus(connection, { userId, status }) {
    await connection.execute('UPDATE bns_app_users SET status = :status WHERE user_id = :userId', { userId, status });
  },

  /** Ends every active session of the user and their refresh tokens. Returns how many sessions ended. */
  async revokeAllSessions(connection, { userId, reason, now }) {
    await connection.execute(`SELECT auth_session_id FROM bns_auth_session WHERE user_id = :userId AND status = 'ACTIVE' FOR UPDATE`, { userId });
    await connection.execute(
      `UPDATE bns_refresh_token SET status = 'REVOKED', revoked_at = ${tsParam('now')}
        WHERE status = 'ACTIVE'
          AND auth_session_id IN (SELECT auth_session_id FROM bns_auth_session WHERE user_id = :userId AND status = 'ACTIVE')`,
      { userId, now },
    );
    const sessions = await connection.execute(
      `UPDATE bns_auth_session SET status = 'REVOKED', revoked_at = ${tsParam('now')}, revoke_reason = :reason
        WHERE user_id = :userId AND status = 'ACTIVE'`,
      { userId, reason, now },
    );
    return sessions.rowsAffected;
  },

  /** One not-yet-revoked grant of this user, locked. */
  async findGrantForUpdate(connection, { userId, userRoleId }) {
    const result = await connection.execute(
      `SELECT ur.user_role_id, r.code FROM bns_user_role ur JOIN bns_role r ON r.role_id = ur.role_id
        WHERE ur.user_role_id = :userRoleId AND ur.user_id = :userId AND ur.revoked_at IS NULL
          FOR UPDATE OF ur.revoked_at`,
      { userId, userRoleId },
    );
    const row = result.rows[0];
    return row ? { userRoleId: toId(row.USER_ROLE_ID), code: row.CODE } : null;
  },

  async revokeGrant(connection, { userRoleId, now }) {
    await connection.execute(
      `UPDATE bns_user_role SET revoked_at = ${tsParam('now')} WHERE user_role_id = :userRoleId AND revoked_at IS NULL`,
      { userRoleId, now },
    );
  },
};
