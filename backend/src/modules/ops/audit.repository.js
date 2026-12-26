/**
 * SQL for the audit trail (BNS_AUDIT_EVENT): who did what, to which resource, and why.
 *
 * Rules (developer guide 12 and 20.2):
 * - Write the audit row IN THE SAME TRANSACTION as the action, so the action and its audit
 *   record are saved together or not at all.
 * - The table is append-only: rows are never changed or deleted.
 * - `metadata` must be small and safe: ids, codes, reasons and before/after states. Never passwords,
 *   tokens, message text or full request bodies.
 *
 * Actions written so far (search the code for `action: '` to find each one):
 *   Sign-in and devices   ACCOUNT_LOCKED, SIGN_IN_CODE_FAILED, DEVICE_TRUSTED, DEVICE_REVOKED,
 *                         EMAIL_ADDRESS_BOUNCED
 *   Staff and users       STAFF_USER_CREATED, STAFF_ROLE_REVOKED, USER_SUSPENDED, USER_REINSTATED,
 *                         USER_SESSIONS_REVOKED, PERSONAL_DATA_REVEALED (the field and the page, never the value)
 *   Operations            SERVICE_CONTROL_CHANGED, INCIDENT_OPENED, INCIDENT_STEP,
 *                         OUTBOX_EVENT_REPLAYED, ORPHAN_FILES_REMOVED
 *   Trading               PAPER_RUN_RESET
 *   Support               SUPPORT_CASE_ASSIGNED, SUPPORT_CASE_RESOLVED (the note itself is not copied)
 *   Community             MODERATION_DECISION, USER_RESTRICTION_GRANTED, USER_RESTRICTION_REVOKED
 *   Research              RESEARCH_AUTHOR_CREATED, RESEARCH_DOCUMENT_CREATED, RESEARCH_DOCUMENT_UPDATED,
 *                         RESEARCH_VERSION_CREATED, RESEARCH_VERSION_UPDATED, RESEARCH_VERSION_PUBLISHED,
 *                         RESEARCH_ACCESS_GRANTED, RESEARCH_ACCESS_REVOKED
 *   Learning assistant    AI_CAPABILITY_CHANGED, AI_MODEL_APPROVED
 */
import { returningId } from '../../db/oracle.js';
import { toId } from '../../shared/ids.js';
import { sqlTimestampParam as tsParam, sqlTimestampText as tsText } from '../../shared/time.js';

/** WHERE clause of the staff audit log; every filter is optional. */
function auditFilter({ action, resourceType, resourceKey, actorUserId, from, to }) {
  const where = ['1 = 1'];
  const binds = {};
  const add = (sql, name, value) => {
    if (value === undefined || value === null) return;
    where.push(sql);
    binds[name] = value;
  };
  add('a.action = :action', 'action', action);
  add('a.resource_type = :resourceType', 'resourceType', resourceType);
  add('a.resource_key = :resourceKey', 'resourceKey', resourceKey);
  add('a.actor_user_id = :actorUserId', 'actorUserId', actorUserId);
  add(`a.occurred_at >= ${tsParam('fromTime')}`, 'fromTime', from);
  add(`a.occurred_at <= ${tsParam('toTime')}`, 'toTime', to);
  return { where: where.join(' AND '), binds };
}

export const auditRepository = {
  /**
   * Adds one audit record. Returns its id.
   * @param {object} event
   * @param {number|null} event.actorUserId  null for the system (for example the worker)
   * @param {string} event.action           one of the actions listed above
   * @param {string} event.resourceType     for example "app_user", "paper_run", "service_control"
   * @param {string|number} event.resourceKey
   * @param {string} event.correlationId    the request id (X-Request-Id), or a worker run id
   * @param {string} event.occurredAt       database timestamp text (toDbTimestamp)
   * @param {object} [event.metadata]       small, redacted details (stored as JSON)
   */
  async addEvent(connection, { actorUserId, action, resourceType, resourceKey, correlationId, occurredAt, metadata = {} }) {
    const result = await connection.execute(
      `INSERT INTO bns_audit_event (actor_user_id, action, resource_type, resource_key, correlation_id, occurred_at, metadata_redacted)
       VALUES (:actorUserId, :action, :resourceType, :resourceKey, :correlationId, ${tsParam('occurredAt')}, :metadata)
       RETURNING audit_event_id INTO :id`,
      {
        actorUserId,
        action,
        resourceType,
        resourceKey: String(resourceKey),
        correlationId,
        occurredAt,
        metadata: JSON.stringify(metadata),
        id: returningId(),
      },
    );
    return toId(result.outBinds.id[0]);
  },

  async countEvents(connection, filter) {
    const { where, binds } = auditFilter(filter);
    const result = await connection.execute(`SELECT COUNT(*) AS n FROM bns_audit_event a WHERE ${where}`, binds);
    return Number(result.rows[0].N);
  },

  /** One page of the audit log, newest first, with the actor's username and role (null for the system). */
  async listEvents(connection, { offset, limit, ...filter }) {
    const { where, binds } = auditFilter(filter);
    const result = await connection.execute(
      `SELECT a.audit_event_id, a.actor_user_id, u.username AS actor_username, u.role AS actor_role, a.action, a.resource_type, a.resource_key,
              a.correlation_id, ${tsText('a.occurred_at')} AS occurred_at, a.metadata_redacted
         FROM bns_audit_event a
         LEFT JOIN bns_app_users u ON u.user_id = a.actor_user_id
        WHERE ${where}
        ORDER BY a.occurred_at DESC, a.audit_event_id DESC
       OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
      { ...binds, offset, limit },
    );
    return result.rows.map((row) => ({
      auditEventId: toId(row.AUDIT_EVENT_ID),
      occurredAt: row.OCCURRED_AT,
      actor: row.ACTOR_USER_ID === null ? null : { userId: toId(row.ACTOR_USER_ID), username: row.ACTOR_USERNAME, role: row.ACTOR_ROLE },
      action: row.ACTION,
      resourceType: row.RESOURCE_TYPE,
      resourceKey: row.RESOURCE_KEY,
      correlationId: row.CORRELATION_ID,
      metadata: row.METADATA_REDACTED ? JSON.parse(row.METADATA_REDACTED) : {},
    }));
  },
};
