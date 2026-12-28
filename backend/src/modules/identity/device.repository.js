/**
 * SQL for devices, sign-in code challenges and push registrations (slice E1).
 *
 * Same rules as every repository: the service passes the connection and owns the transaction,
 * values are bind variables, rows become camelCase objects, times are UTC ISO text.
 */
import { returningId } from '../../db/oracle.js';
import { isUniqueViolation } from '../../db/oracleErrors.js';
import { toCount, toId } from '../../shared/ids.js';
import { sqlTimestampParam as tsParam, sqlTimestampText as tsText } from '../../shared/time.js';

/** A renewed sign-in is noted on the session only, so the device was last seen at the newest of the two. */
const LAST_SEEN = 'NVL(GREATEST(d.last_seen_at, (SELECT MAX(s.last_seen_at) FROM bns_auth_session s WHERE s.device_id = d.device_id)), d.last_seen_at)';

const DEVICE_COLUMNS = `
  d.device_id, d.user_id, d.status, d.client_type, d.label,
  ${tsText('d.created_at')} AS created_at, ${tsText(LAST_SEEN)} AS last_seen_at,
  ${tsText('d.trusted_at')} AS trusted_at, ${tsText('d.revoked_at')} AS revoked_at`;

function mapDevice(row) {
  if (!row) return null;
  return {
    deviceId: toId(row.DEVICE_ID),
    userId: toId(row.USER_ID),
    status: row.STATUS,
    clientType: row.CLIENT_TYPE ?? null,
    label: row.LABEL ?? null,
    createdAt: row.CREATED_AT,
    lastSeenAt: row.LAST_SEEN_AT,
    trustedAt: row.TRUSTED_AT,
    revokedAt: row.REVOKED_AT,
  };
}

const PUSH_COLUMNS = `
  p.push_registration_id, p.user_id, p.device_id, p.provider, p.platform, p.token, p.status,
  ${tsText('p.registered_at')} AS registered_at, ${tsText('p.last_seen_at')} AS last_seen_at`;

function mapPush(row) {
  if (!row) return null;
  return {
    pushRegistrationId: toId(row.PUSH_REGISTRATION_ID),
    userId: toId(row.USER_ID),
    deviceId: toId(row.DEVICE_ID),
    provider: row.PROVIDER,
    platform: row.PLATFORM,
    token: row.TOKEN,
    status: row.STATUS,
    registeredAt: row.REGISTERED_AT,
    lastSeenAt: row.LAST_SEEN_AT,
  };
}

export const deviceRepository = {
  // ── Devices ──────────────────────────────────────────────────────────────────────────────

  /** The user's device with this key hash, locked until the transaction ends; or null. */
  async findDeviceByKey(connection, { userId, keyHash }) {
    const result = await connection.execute(
      `SELECT ${DEVICE_COLUMNS} FROM bns_device d
        WHERE d.user_id = :userId AND d.device_key_hash = :keyHash
          FOR UPDATE OF d.status`,
      { userId, keyHash },
    );
    return mapDevice(result.rows[0]);
  },

  /**
   * Adds a PENDING device and returns its id, or null when the same key was added at the same
   * moment by another request (the unique key on user and key hash); the caller reads it again.
   */
  async insertDevice(connection, { userId, keyHash, clientType, label, now }) {
    try {
      const result = await connection.execute(
        `INSERT INTO bns_device (user_id, device_key_hash, status, last_seen_at, client_type, label, created_at)
         VALUES (:userId, :keyHash, 'PENDING', ${tsParam('now')}, :clientType, :label, ${tsParam('now')})
         RETURNING device_id INTO :deviceId`,
        { userId, keyHash, clientType, label, now, deviceId: returningId() },
      );
      return toId(result.outBinds.deviceId[0]);
    } catch (error) {
      if (isUniqueViolation(error)) return null;
      throw error;
    }
  },

  /** One device of a user (not another user's), optionally locked; or null. */
  async findDevice(connection, { userId, deviceId, lock = false }) {
    const result = await connection.execute(
      `SELECT ${DEVICE_COLUMNS} FROM bns_device d
        WHERE d.device_id = :deviceId AND d.user_id = :userId${lock ? ' FOR UPDATE OF d.status' : ''}`,
      { userId, deviceId },
    );
    return mapDevice(result.rows[0]);
  },

  /** The user's devices that are not removed, newest use first, with whether a push token is active. */
  async listDevices(connection, userId) {
    const result = await connection.execute(
      `SELECT ${DEVICE_COLUMNS},
              (SELECT COUNT(*) FROM bns_push_registration p WHERE p.device_id = d.device_id AND p.status = 'ACTIVE') AS push_count
         FROM bns_device d
        WHERE d.user_id = :userId AND d.status <> 'REVOKED'
        ORDER BY ${LAST_SEEN} DESC NULLS LAST, d.device_id DESC`,
      { userId },
    );
    return result.rows.map((row) => ({ ...mapDevice(row), pushRegistered: toCount(row.PUSH_COUNT) > 0 }));
  },

  /** The newest device of a user in any state, or null. */
  async newestDeviceId(connection, userId) {
    const result = await connection.execute(`SELECT MAX(device_id) AS device_id FROM bns_device WHERE user_id = :userId`, { userId });
    const value = result.rows[0]?.DEVICE_ID;
    return value === null || value === undefined ? null : toId(value);
  },

  async touchDevice(connection, { deviceId, now, label = null }) {
    await connection.execute(
      `UPDATE bns_device SET last_seen_at = ${tsParam('now')}, label = COALESCE(:label, label) WHERE device_id = :deviceId`,
      { deviceId, now, label },
    );
  },

  /** PENDING (or TRUSTED) becomes TRUSTED. Never touches a REVOKED device. Returns true when it changed. */
  async trustDevice(connection, { deviceId, now }) {
    const result = await connection.execute(
      `UPDATE bns_device SET status = 'TRUSTED', trusted_at = ${tsParam('now')}, last_seen_at = ${tsParam('now')}
        WHERE device_id = :deviceId AND status IN ('PENDING', 'TRUSTED')`,
      { deviceId, now },
    );
    return result.rowsAffected > 0;
  },

  async setLabel(connection, { deviceId, label }) {
    await connection.execute(`UPDATE bns_device SET label = :label WHERE device_id = :deviceId`, { deviceId, label });
  },

  /** Removes a device for good. Returns true when it changed. */
  async revokeDevice(connection, { deviceId, now }) {
    const result = await connection.execute(
      `UPDATE bns_device SET status = 'REVOKED', revoked_at = ${tsParam('now')}
        WHERE device_id = :deviceId AND status <> 'REVOKED'`,
      { deviceId, now },
    );
    return result.rowsAffected > 0;
  },

  // ── Sessions of a device ─────────────────────────────────────────────────────────────────

  /** The device a session was started on (null for sessions from before slice E1). */
  async sessionDeviceId(connection, sessionId) {
    const result = await connection.execute(`SELECT device_id FROM bns_auth_session WHERE auth_session_id = :sessionId`, { sessionId });
    const value = result.rows[0]?.DEVICE_ID;
    return value === null || value === undefined ? null : toId(value);
  },

  /** Ends every ACTIVE session of a device, and their refresh tokens. Returns how many sessions ended. */
  async revokeDeviceSessions(connection, { deviceId, now }) {
    // Lock order: the sessions first, then their tokens (as in refresh and logout).
    await connection.execute(`SELECT auth_session_id FROM bns_auth_session WHERE device_id = :deviceId AND status = 'ACTIVE' FOR UPDATE`, { deviceId });
    await connection.execute(
      `UPDATE bns_refresh_token SET status = 'REVOKED', revoked_at = ${tsParam('now')}
        WHERE status = 'ACTIVE'
          AND auth_session_id IN (SELECT auth_session_id FROM bns_auth_session WHERE device_id = :deviceId AND status = 'ACTIVE')`,
      { deviceId, now },
    );
    const result = await connection.execute(
      `UPDATE bns_auth_session SET status = 'REVOKED', revoked_at = ${tsParam('now')}, revoke_reason = 'DEVICE_REVOKED'
        WHERE device_id = :deviceId AND status = 'ACTIVE'`,
      { deviceId, now },
    );
    return result.rowsAffected;
  },

  // ── Sign-in code challenges ──────────────────────────────────────────────────────────────

  /**
   * Codes sent to a user since a time, for the limits. Codes for a forgotten password count apart: anybody can ask for
   * those, and that must not use up the sign-in codes of the owner.
   */
  async countCodesSince(connection, { userId, since, recovery = false }) {
    const result = await connection.execute(
      `SELECT COUNT(*) AS n FROM bns_device_verification
        WHERE user_id = :userId AND method = 'OTP_EMAIL' AND created_at >= ${tsParam('since')}
          AND purpose ${recovery ? '=' : '<>'} 'RECOVERY'`,
      { userId, since },
    );
    return toCount(result.rows[0].N);
  },

  /** A new code replaces the older one of the same device. */
  async cancelPendingCodes(connection, { deviceId }) {
    await connection.execute(
      `UPDATE bns_device_verification SET status = 'CANCELED' WHERE device_id = :deviceId AND status = 'PENDING'`,
      { deviceId },
    );
  },

  /** The password changed: no sign-in that began with the old one may be finished with its code. */
  async cancelPendingCodesOfUser(connection, { userId }) {
    await connection.execute(
      `UPDATE bns_device_verification SET status = 'CANCELED' WHERE user_id = :userId AND status = 'PENDING'`,
      { userId },
    );
  },

  async insertChallenge(connection, { deviceId, userId, purpose, reference, codeHash, clientType, expiresAt, now }) {
    const result = await connection.execute(
      `INSERT INTO bns_device_verification
              (device_id, user_id, purpose, method, challenge_reference, code_hash, client_type, expires_at, status, attempt_count, created_at)
       VALUES (:deviceId, :userId, :purpose, 'OTP_EMAIL', :reference, :codeHash, :clientType, ${tsParam('expiresAt')}, 'PENDING', 0, ${tsParam('now')})
       RETURNING device_verification_id INTO :id`,
      { deviceId, userId, purpose, reference, codeHash, clientType, expiresAt, now, id: returningId() },
    );
    return toId(result.outBinds.id[0]);
  },

  /**
   * A challenge by the hash of its id, with its device and user, locked until the transaction
   * ends (two tries at the same moment run one after the other); or null.
   */
  async findChallenge(connection, reference) {
    const result = await connection.execute(
      `SELECT v.device_verification_id, v.device_id, v.user_id, v.purpose, v.code_hash, v.client_type, v.status,
              v.attempt_count, ${tsText('v.expires_at')} AS expires_at,
              d.device_key_hash, d.status AS device_status, d.label AS device_label,
              u.username, u.role, u.status AS user_status, u.email_normalized,
              ${tsText('u.email_verified_at')} AS email_verified_at
         FROM bns_device_verification v
         JOIN bns_device d ON d.device_id = v.device_id
         JOIN bns_app_users u ON u.user_id = v.user_id
        WHERE v.challenge_reference = :reference
          FOR UPDATE OF v.status, d.status`, // the device too: a removal waits, or is seen
      { reference },
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      verificationId: toId(row.DEVICE_VERIFICATION_ID),
      deviceId: toId(row.DEVICE_ID),
      userId: toId(row.USER_ID),
      purpose: row.PURPOSE,
      codeHash: row.CODE_HASH,
      clientType: row.CLIENT_TYPE,
      status: row.STATUS,
      attemptCount: toCount(row.ATTEMPT_COUNT),
      expiresAt: row.EXPIRES_AT,
      deviceKeyHash: row.DEVICE_KEY_HASH,
      deviceStatus: row.DEVICE_STATUS,
      deviceLabel: row.DEVICE_LABEL ?? null,
      username: row.USERNAME,
      role: row.ROLE,
      userStatus: row.USER_STATUS,
      email: row.EMAIL_NORMALIZED,
      emailVerifiedAt: row.EMAIL_VERIFIED_AT,
    };
  },

  async recordWrongCode(connection, { verificationId, attemptCount, failed }) {
    await connection.execute(
      `UPDATE bns_device_verification SET attempt_count = :attemptCount, status = CASE WHEN :failed = 1 THEN 'FAILED' ELSE status END
        WHERE device_verification_id = :verificationId AND status = 'PENDING'`,
      { verificationId, attemptCount, failed: failed ? 1 : 0 },
    );
  },

  async setChallengeStatus(connection, { verificationId, status }) {
    await connection.execute(
      `UPDATE bns_device_verification SET status = :status WHERE device_verification_id = :verificationId AND status = 'PENDING'`,
      { verificationId, status },
    );
  },

  async markVerified(connection, { verificationId, attemptCount, now }) {
    await connection.execute(
      `UPDATE bns_device_verification SET status = 'VERIFIED', verified_at = ${tsParam('now')}, attempt_count = :attemptCount
        WHERE device_verification_id = :verificationId AND status = 'PENDING'`,
      { verificationId, attemptCount, now },
    );
  },

  /** The code reached the user's mailbox, so the address works: mark it verified (only the first time). */
  async markEmailVerified(connection, { userId, now }) {
    await connection.execute(
      `UPDATE bns_app_users SET email_verified_at = ${tsParam('now')} WHERE user_id = :userId AND email_verified_at IS NULL`,
      { userId, now },
    );
  },

  // ── Push registrations ───────────────────────────────────────────────────────────────────

  async findActivePushForDevice(connection, deviceId) {
    const result = await connection.execute(
      `SELECT ${PUSH_COLUMNS} FROM bns_push_registration p WHERE p.device_id = :deviceId AND p.status = 'ACTIVE' FOR UPDATE OF p.status`,
      { deviceId },
    );
    return mapPush(result.rows[0]);
  },

  async findActivePushByToken(connection, tokenHash) {
    const result = await connection.execute(
      `SELECT ${PUSH_COLUMNS} FROM bns_push_registration p WHERE p.token_hash = :tokenHash AND p.status = 'ACTIVE' FOR UPDATE OF p.status`,
      { tokenHash },
    );
    return mapPush(result.rows[0]);
  },

  async insertPush(connection, { userId, deviceId, provider, platform, token, tokenHash, now }) {
    const result = await connection.execute(
      `INSERT INTO bns_push_registration (user_id, device_id, provider, platform, token, token_hash, status, registered_at, last_seen_at)
       VALUES (:userId, :deviceId, :provider, :platform, :token, :tokenHash, 'ACTIVE', ${tsParam('now')}, ${tsParam('now')})
       RETURNING push_registration_id INTO :id`,
      { userId, deviceId, provider, platform, token, tokenHash, now, id: returningId() },
    );
    return toId(result.outBinds.id[0]);
  },

  async touchPush(connection, { pushRegistrationId, now }) {
    await connection.execute(
      `UPDATE bns_push_registration SET last_seen_at = ${tsParam('now')} WHERE push_registration_id = :pushRegistrationId`,
      { pushRegistrationId, now },
    );
  },

  async endPush(connection, { pushRegistrationId, reason, now }) {
    await connection.execute(
      `UPDATE bns_push_registration SET status = 'REVOKED', revoked_at = ${tsParam('now')}, revoke_reason = :reason
        WHERE push_registration_id = :pushRegistrationId AND status = 'ACTIVE'`,
      { pushRegistrationId, reason, now },
    );
  },

  /** Ends the ACTIVE push token of a device, if any. Returns true when one ended. */
  async endPushForDevice(connection, { deviceId, reason, now }) {
    const result = await connection.execute(
      `UPDATE bns_push_registration SET status = 'REVOKED', revoked_at = ${tsParam('now')}, revoke_reason = :reason
        WHERE device_id = :deviceId AND status = 'ACTIVE'`,
      { deviceId, reason, now },
    );
    return result.rowsAffected > 0;
  },
};
