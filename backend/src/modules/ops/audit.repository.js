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
 * Actions written so far:
 *   ACCOUNT_LOCKED           too many wrong passwords; the sign-in is locked for a while
 *   ORPHAN_FILES_REMOVED     the worker deleted stored files that no row pointed to (a crash left them)
 *   PAPER_RUN_RESET          a customer archived a simulation run and started a new one
 *   SERVICE_CONTROL_CHANGED  staff switched a service (for example ORDER_SUBMISSION) on or off
 *   STAFF_USER_CREATED       `npm run staff:create` made a staff user and granted its roles
 *   SUPPORT_CASE_ASSIGNED    a support agent took a case from the queue
 *   SUPPORT_CASE_RESOLVED    the assigned agent resolved a case (the note itself is not copied here)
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
