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
 *                         USER_SESSIONS_REVOKED
 *   Operations            SERVICE_CONTROL_CHANGED, INCIDENT_OPENED, INCIDENT_STEP,
 *                         OUTBOX_EVENT_REPLAYED, ORPHAN_FILES_REMOVED
 *   Trading               PAPER_RUN_RESET
 *   Support               SUPPORT_CASE_ASSIGNED, SUPPORT_CASE_RESOLVED (the note itself is not copied)
 *   Community             MODERATION_DECISION, USER_RESTRICTION_GRANTED, USER_RESTRICTION_REVOKED
 *   Research              RESEARCH_AUTHOR_CREATED, RESEARCH_DOCUMENT_CREATED, RESEARCH_DOCUMENT_UPDATED,
 *                         RESEARCH_VERSION_CREATED, RESEARCH_VERSION_UPDATED, RESEARCH_VERSION_PUBLISHED,
 *                         RESEARCH_ACCESS_GRANTED, RESEARCH_ACCESS_REVOKED
 */
import { returningId } from '../../db/oracle.js';
import { toId } from '../../shared/ids.js';
import { sqlTimestampParam as tsParam } from '../../shared/time.js';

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
};
