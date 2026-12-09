/**
 * Staff provisioning (developer guide D17: seed and authority separation).
 *
 * Staff accounts are never part of the seed files. A database built with only the reference data
 * (00-run-reference.sql) has no users at all; the first operator is created here, on purpose, by
 * someone who runs `npm run staff:create`. One transaction writes:
 *   - the user (role STAFF, with a bcrypt password hash),
 *   - one BNS_USER_ROLE grant per staff role, with the reason and an optional approval reference,
 *   - one STAFF_USER_CREATED audit record (no password, no hash).
 * If any part fails, nothing is saved.
 *
 * The audit repository belongs to the ops module, so it is passed in (createStaffProvisioning)
 * instead of imported: modules only reach each other's data through what they are given.
 */
import { badRequest } from '../../shared/errors.js';
import { authRepository } from './auth.repository.js';
import { sqlTimestampParam as tsParam } from '../../shared/time.js';

export const STAFF_USERNAME_PATTERN = /^[a-z0-9._]{3,50}$/;

/**
 * @param {object} deps
 * @param {object} deps.auditRepository  the ops audit repository (records STAFF_USER_CREATED)
 * @returns {(connection: import('oracledb').Connection, input: object) => Promise<{ userId: number, roles: string[], auditEventId: number }>}
 *          provisionStaffUser, described below
 */
export function createStaffProvisioning({ auditRepository }) {
  return (connection, input) => provisionStaffUser(connection, input, { auditRepository });
}

/**
 * @param {import('oracledb').Connection} connection  inside a transaction (db.withTransaction)
 * @param {object} input
 * @param {string} input.username         3-50 of a-z 0-9 . _ (stored in lower case)
 * @param {string|null} [input.email]
 * @param {string} input.passwordHash     bcrypt hash; the plain password never reaches this module
 * @param {string[]} input.roleCodes      staff role codes from BNS_ROLE, for example ['TRADING_OPS']
 * @param {string} input.reason           why this person gets these roles (stored on each grant)
 * @param {string|null} [input.approvalReference]  ticket or approval id, when there is one
 * @param {string} input.now              database timestamp text (toDbTimestamp)
 * @param {string} input.correlationId    ties the audit record to this run of the script
 * @param {string} input.operator         who ran the script (the OS user name)
 * @returns {Promise<{ userId: number, roles: string[], auditEventId: number }>}
 */
async function provisionStaffUser(connection, { username, email = null, passwordHash, roleCodes, reason, approvalReference = null, now, correlationId, operator }, { auditRepository }) {
  const name = String(username ?? '').trim().toLowerCase();
  if (!STAFF_USERNAME_PATTERN.test(name)) {
    throw badRequest('VALIDATION_FAILED', 'Use 3-50 characters for the username: letters, numbers, dots or underscores.');
  }
  const wanted = [...new Set(roleCodes.map((code) => String(code).trim().toUpperCase()))].sort();
  if (wanted.length === 0) throw badRequest('VALIDATION_FAILED', 'Give at least one staff role.');
  if (wanted.includes('CUSTOMER')) throw badRequest('VALIDATION_FAILED', 'CUSTOMER is not a staff role.');
  if (!reason || String(reason).trim().length < 5) throw badRequest('VALIDATION_FAILED', 'Give a reason of at least 5 characters.');

  // The role catalogue lives in the reference data (02a-reference.sql), not in code.
  const binds = Object.fromEntries(wanted.map((code, i) => [`r${i}`, code]));
  const found = await connection.execute(
    `SELECT role_id, code FROM bns_role WHERE code IN (${wanted.map((_, i) => `:r${i}`).join(', ')})`,
    binds,
  );
  const roleIds = new Map(found.rows.map((row) => [row.CODE, row.ROLE_ID]));
  const unknown = wanted.filter((code) => !roleIds.has(code));
  if (unknown.length) throw badRequest('VALIDATION_FAILED', `Unknown role(s): ${unknown.join(', ')}.`);

  const userId = await authRepository.createUser(connection, { username: name, email, passwordHash, role: 'STAFF', now });
  for (const code of wanted) {
    await connection.execute(
      `INSERT INTO bns_user_role (user_id, role_id, granted_by_user_id, valid_from, grant_reason, approval_reference)
       VALUES (:userId, :roleId, NULL, ${tsParam('now')}, :reason, :approvalReference)`,
      { userId, roleId: roleIds.get(code), now, reason: String(reason).trim().slice(0, 400), approvalReference },
    );
  }
  const auditEventId = await auditRepository.addEvent(connection, {
    actorUserId: null, // no signed-in user: the script runs with database credentials
    action: 'STAFF_USER_CREATED',
    resourceType: 'app_user',
    resourceKey: userId,
    correlationId,
    occurredAt: now,
    metadata: { username: name, roles: wanted, reason: String(reason).trim().slice(0, 200), approvalReference, operator, via: 'npm run staff:create' },
  });
  return { userId, roles: wanted, auditEventId };
}
