/**
 * SQL for users, sign-in sessions, refresh tokens and staff role grants.
 *
 * Rules for every repository:
 * - Each function receives the `connection` from the service. It never opens its own connection
 *   and never commits; the service owns the transaction.
 * - Values are always passed as bind variables (`:name`), never pasted into the SQL text.
 * - Rows are turned into plain camelCase objects here, so services never see column names.
 * - Times are written and read as UTC ISO text (see shared/time.js).
 */
import { returningId } from '../../db/oracle.js';
import { isUniqueViolation, violatedConstraint } from '../../db/oracleErrors.js';
import { conflict } from '../../shared/errors.js';
import { toCount, toId } from '../../shared/ids.js';
import { sqlTimestampParam as tsParam, sqlTimestampText as tsText } from '../../shared/time.js';
import { staffUsersRepository } from './staffUsers.repository.js';

const USER_COLUMNS = `
  u.user_id, u.username, u.password_hash, u.role, u.status, u.email_normalized,
  ${tsText('u.email_verified_at')} AS email_verified_at,
  u.failed_login_count,
  ${tsText('u.locked_until')} AS locked_until`;

function mapUser(row) {
  if (!row) return null;
  return {
    userId: toId(row.USER_ID),
    username: row.USERNAME,
    passwordHash: row.PASSWORD_HASH,
    role: row.ROLE,
    status: row.STATUS,
    email: row.EMAIL_NORMALIZED,
    emailVerifiedAt: row.EMAIL_VERIFIED_AT,
    failedLoginCount: toCount(row.FAILED_LOGIN_COUNT),
    lockedUntil: row.LOCKED_UNTIL,
  };
}

export const authRepository = {
  async findUserByUsername(connection, username) {
    const result = await connection.execute(`SELECT ${USER_COLUMNS} FROM bns_app_users u WHERE u.username = :username`, { username });
    return mapUser(result.rows[0]);
  },

  async findUserById(connection, userId) {
    const result = await connection.execute(`SELECT ${USER_COLUMNS} FROM bns_app_users u WHERE u.user_id = :userId`, { userId });
    return mapUser(result.rows[0]);
  },

  /** Locked, so that requests for one mailbox come one after another (their number is limited). */
  async lockUserByEmail(connection, email) {
    const result = await connection.execute(`SELECT ${USER_COLUMNS} FROM bns_app_users u WHERE u.email_normalized = :email FOR UPDATE`, { email });
    return mapUser(result.rows[0]);
  },

  /**
   * Creates a CUSTOMER-tier user (or the given role) and returns the new user id.
   * Throws 409 USERNAME_TAKEN / EMAIL_TAKEN when the unique constraints say so.
   */
  async createUser(connection, { username, email, passwordHash, role, now }) {
    try {
      const result = await connection.execute(
        `INSERT INTO bns_app_users (username, password_hash, role, status, email_normalized, password_changed_at)
         VALUES (:username, :passwordHash, :role, 'ACTIVE', :email, ${tsParam('now')})
         RETURNING user_id INTO :userId`,
        { username, passwordHash, role, email: email ?? null, now, userId: returningId() },
      );
      return toId(result.outBinds.userId[0]);
    } catch (error) {
      if (isUniqueViolation(error)) {
        const constraint = violatedConstraint(error);
        if (constraint === 'UQ_BNS_APP_USERS_USERNAME') throw conflict('USERNAME_TAKEN', 'This username is already used.');
        if (constraint === 'UQ_BNS_APP_USERS_EMAIL_NORMALIZED') throw conflict('EMAIL_TAKEN', 'This e-mail address is already used.');
      }
      throw error;
    }
  },

  /**
   * Counts one failed sign-in in a single UPDATE (safe when two requests fail at the same time).
   * When the count reaches `maxAttempts`, the account is locked until `lockUntil` and the count
   * starts again from zero.
   * @returns {Promise<{ locked: boolean }>} locked is true when THIS failure locked the account
   */
  async recordFailedLogin(connection, { userId, maxAttempts, lockUntil }) {
    const result = await connection.execute(
      `UPDATE bns_app_users
          SET locked_until = CASE WHEN failed_login_count + 1 >= :maxAttempts THEN ${tsParam('lockUntil')} ELSE locked_until END,
              failed_login_count = CASE WHEN failed_login_count + 1 >= :maxAttempts THEN 0 ELSE failed_login_count + 1 END
        WHERE user_id = :userId
        RETURNING failed_login_count INTO :count`,
      { userId, maxAttempts, lockUntil, count: returningId() },
    );
    // The count only goes back to 0 when the account is locked.
    return { locked: Number(result.outBinds.count[0]) === 0 };
  },

  /** Returns false when the password changed after it was checked (`passwordHash` is the hash it was checked against). */
  async recordSuccessfulLogin(connection, { userId, passwordHash }) {
    const result = await connection.execute(
      `UPDATE bns_app_users SET failed_login_count = 0, locked_until = NULL WHERE user_id = :userId AND password_hash = :passwordHash`,
      { userId, passwordHash },
    );
    return result.rowsAffected > 0;
  },

  /** Replaces the password. Returns false when it is no longer `oldHash` (somebody else just changed it). */
  async changePassword(connection, { userId, oldHash, newHash, now }) {
    const result = await connection.execute(
      `UPDATE bns_app_users SET password_hash = :newHash, password_changed_at = ${tsParam('now')} WHERE user_id = :userId AND password_hash = :oldHash`,
      { userId, oldHash, newHash, now },
    );
    return result.rowsAffected > 0;
  },

  /** A forgotten password: replaces it without the old one, and ends a lock. Returns false when the user may not do this (any more). */
  async resetPassword(connection, { userId, newHash, now }) {
    const result = await connection.execute(
      `UPDATE bns_app_users SET password_hash = :newHash, password_changed_at = ${tsParam('now')}, failed_login_count = 0, locked_until = NULL
        WHERE user_id = :userId AND status = 'ACTIVE' AND role = 'CUSTOMER'`,
      { userId, newHash, now },
    );
    return result.rowsAffected > 0;
  },

  /** After a password change: ends every ACTIVE session of the user but this one (no `sessionId`: all of them). Returns how many ended. */
  revokeOtherSessions: (connection, { userId, sessionId, now }) =>
    staffUsersRepository.revokeAllSessions(connection, { userId, keepSessionId: sessionId, reason: 'PASSWORD_CHANGED', now }),

  /**
   * Starts a sign-in session on a device and returns its id.
   * `mfaVerifiedAt` is the time the sign-in code was accepted, or null when no code was needed.
   */
  async createSession(connection, { userId, clientType, deviceId, mfaVerifiedAt = null, issuedAt, expiresAt }) {
    const result = await connection.execute(
      `INSERT INTO bns_auth_session (user_id, auth_method, auth_identity_id, device_id, client_type, status, issued_at, expires_at, last_seen_at, mfa_verified_at)
       VALUES (:userId, 'PASSWORD', NULL, :deviceId, :clientType, 'ACTIVE', ${tsParam('issuedAt')}, ${tsParam('expiresAt')}, ${tsParam('issuedAt')},
               ${tsParam('mfaVerifiedAt')})
       RETURNING auth_session_id INTO :sessionId`,
      { userId, clientType, deviceId, mfaVerifiedAt, issuedAt, expiresAt, sessionId: returningId() },
    );
    return toId(result.outBinds.sessionId[0]);
  },

  /** A session together with its user, or null. */
  async findSessionWithUser(connection, sessionId) {
    const result = await connection.execute(
      `SELECT s.auth_session_id, s.user_id, s.status, ${tsText('s.expires_at')} AS expires_at,
              ${tsText('s.mfa_verified_at')} AS mfa_verified_at,
              u.username, u.role, u.status AS user_status
         FROM bns_auth_session s
         JOIN bns_app_users u ON u.user_id = s.user_id
        WHERE s.auth_session_id = :sessionId`,
      { sessionId },
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      sessionId: toId(row.AUTH_SESSION_ID),
      userId: toId(row.USER_ID),
      status: row.STATUS,
      expiresAt: row.EXPIRES_AT,
      mfaVerifiedAt: row.MFA_VERIFIED_AT,
      username: row.USERNAME,
      role: row.ROLE,
      userStatus: row.USER_STATUS,
    };
  },

  async touchSession(connection, { sessionId, now }) {
    await connection.execute(
      `UPDATE bns_auth_session SET last_seen_at = ${tsParam('now')} WHERE auth_session_id = :sessionId`,
      { sessionId, now },
    );
  },

  /** Ends an ACTIVE session. Returns true when a row changed. */
  async revokeSession(connection, { sessionId, reason, now }) {
    const result = await connection.execute(
      `UPDATE bns_auth_session
          SET status = 'REVOKED', revoked_at = ${tsParam('now')}, revoke_reason = :reason
        WHERE auth_session_id = :sessionId AND status = 'ACTIVE'`,
      { sessionId, reason, now },
    );
    return result.rowsAffected > 0;
  },

  async expireSession(connection, { sessionId }) {
    await connection.execute(
      `UPDATE bns_auth_session SET status = 'EXPIRED' WHERE auth_session_id = :sessionId AND status = 'ACTIVE'`,
      { sessionId },
    );
  },

  /** Revokes every still-ACTIVE refresh token of a session. */
  async revokeActiveRefreshTokens(connection, { sessionId, now }) {
    await connection.execute(
      `UPDATE bns_refresh_token SET status = 'REVOKED', revoked_at = ${tsParam('now')}
        WHERE auth_session_id = :sessionId AND status = 'ACTIVE'`,
      { sessionId, now },
    );
  },

  /** Stores a new refresh token (hash only) and returns its id. */
  async createRefreshToken(connection, { sessionId, tokenHash, parentTokenId, issuedAt, expiresAt }) {
    const result = await connection.execute(
      `INSERT INTO bns_refresh_token (auth_session_id, token_hash, parent_token_id, status, issued_at, expires_at)
       VALUES (:sessionId, :tokenHash, :parentTokenId, 'ACTIVE', ${tsParam('issuedAt')}, ${tsParam('expiresAt')})
       RETURNING refresh_token_id INTO :tokenId`,
      { sessionId, tokenHash, parentTokenId: parentTokenId ?? null, issuedAt, expiresAt, tokenId: returningId() },
    );
    return toId(result.outBinds.tokenId[0]);
  },

  /**
   * Locks the session a refresh token belongs to (lock order: session, then its tokens, as in
   * logout and device removal, so a refresh and a logout can never wait for each other).
   * Returns false when no token has this hash.
   */
  async lockSessionOfToken(connection, tokenHash) {
    const result = await connection.execute(
      `SELECT s.auth_session_id FROM bns_auth_session s
        WHERE s.auth_session_id = (SELECT t.auth_session_id FROM bns_refresh_token t WHERE t.token_hash = :tokenHash)
          FOR UPDATE`,
      { tokenHash },
    );
    return result.rows.length === 1;
  },

  /** Locks one session row (lock order: session, then its tokens). */
  async lockSession(connection, sessionId) {
    await connection.execute('SELECT auth_session_id FROM bns_auth_session WHERE auth_session_id = :sessionId FOR UPDATE', { sessionId });
  },

  /** The session a refresh token belongs to, and whether that session is still ACTIVE (no lock), or null. */
  async findSessionOfRefreshToken(connection, tokenHash) {
    const result = await connection.execute(
      `SELECT t.auth_session_id, s.status AS session_status
         FROM bns_refresh_token t JOIN bns_auth_session s ON s.auth_session_id = t.auth_session_id
        WHERE t.token_hash = :tokenHash`,
      { tokenHash },
    );
    const row = result.rows[0];
    return row ? { sessionId: toId(row.AUTH_SESSION_ID), sessionStatus: row.SESSION_STATUS } : null;
  },

  /**
   * Finds a refresh token by its hash and LOCKS the token row until the transaction ends.
   * The lock makes two refreshes with the same token run one after the other, so only the first
   * can rotate it; the second sees ROTATED and is treated as reuse.
   */
  async findRefreshTokenForUpdate(connection, tokenHash) {
    const result = await connection.execute(
      `SELECT t.refresh_token_id, t.auth_session_id, t.status, ${tsText('t.expires_at')} AS expires_at,
              s.user_id, s.status AS session_status, ${tsText('s.expires_at')} AS session_expires_at,
              u.role, u.status AS user_status
         FROM bns_refresh_token t
         JOIN bns_auth_session s ON s.auth_session_id = t.auth_session_id
         JOIN bns_app_users u ON u.user_id = s.user_id
        WHERE t.token_hash = :tokenHash
          FOR UPDATE OF t.status`,
      { tokenHash },
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      tokenId: toId(row.REFRESH_TOKEN_ID),
      sessionId: toId(row.AUTH_SESSION_ID),
      status: row.STATUS,
      expiresAt: row.EXPIRES_AT,
      userId: toId(row.USER_ID),
      sessionStatus: row.SESSION_STATUS,
      sessionExpiresAt: row.SESSION_EXPIRES_AT,
      role: row.ROLE,
      userStatus: row.USER_STATUS,
    };
  },

  async markRefreshTokenRotated(connection, { tokenId, now }) {
    await connection.execute(
      `UPDATE bns_refresh_token SET status = 'ROTATED', used_at = ${tsParam('now')}
        WHERE refresh_token_id = :tokenId AND status = 'ACTIVE'`,
      { tokenId, now },
    );
  },

  async markRefreshTokenExpired(connection, { tokenId }) {
    await connection.execute(
      `UPDATE bns_refresh_token SET status = 'EXPIRED' WHERE refresh_token_id = :tokenId AND status = 'ACTIVE'`,
      { tokenId },
    );
  },

  /** Staff roles that are active right now: not revoked, already started, not expired. */
  async findActiveStaffRoles(connection, { userId, now }) {
    const result = await connection.execute(
      `SELECT r.code, ${tsText('ur.expires_at')} AS expires_at
         FROM bns_user_role ur
         JOIN bns_role r ON r.role_id = ur.role_id
        WHERE ur.user_id = :userId
          AND ur.revoked_at IS NULL
          AND ur.valid_from <= ${tsParam('now')}
          AND (ur.expires_at IS NULL OR ur.expires_at > ${tsParam('now')})
        ORDER BY r.code`,
      { userId, now },
    );
    return result.rows.map((row) => ({ code: row.CODE, expiresAt: row.EXPIRES_AT }));
  },
};
