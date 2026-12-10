/**
 * Data access for incidents (BNS_INCIDENT, BNS_INCIDENT_EVENT). Only parameterized SQL.
 */
import { returningId } from '../../db/oracle.js';
import { toId } from '../../shared/ids.js';
import { sqlTimestampParam as tsParam, sqlTimestampText as tsText } from '../../shared/time.js';

const INCIDENT_COLUMNS = `i.incident_id, i.incident_number, i.severity, i.summary, i.service_code, i.environment,
  ${tsText('i.detected_at')} AS detected_at, i.owner_user_id, i.status`;

const mapIncident = (row) =>
  row && {
    incidentId: toId(row.INCIDENT_ID),
    incidentNumber: row.INCIDENT_NUMBER,
    severity: row.SEVERITY,
    summary: row.SUMMARY,
    serviceCode: row.SERVICE_CODE,
    environment: row.ENVIRONMENT,
    detectedAt: row.DETECTED_AT,
    ownerUserId: row.OWNER_USER_ID === null ? null : toId(row.OWNER_USER_ID),
    status: row.STATUS,
  };

export const incidentsRepository = {
  async insertIncident(connection, { incidentNumber, severity, summary, serviceCode, environment, detectedAt, ownerUserId }) {
    const result = await connection.execute(
      `INSERT INTO bns_incident (incident_number, severity, summary, service_code, environment, detected_at, owner_user_id, status)
       VALUES (:incidentNumber, :severity, :summary, :serviceCode, :environment, ${tsParam('detectedAt')}, :ownerUserId, 'OPEN')
       RETURNING incident_id INTO :id`,
      { incidentNumber, severity, summary, serviceCode, environment, detectedAt, ownerUserId, id: returningId() },
    );
    return toId(result.outBinds.id[0]);
  },

  /** One incident; `lock` holds its row until the transaction ends (status changes, switch links). */
  async findIncident(connection, incidentId, { lock = false } = {}) {
    const result = await connection.execute(
      `SELECT ${INCIDENT_COLUMNS} FROM bns_incident i WHERE i.incident_id = :incidentId${lock ? ' FOR UPDATE' : ''}`,
      { incidentId },
    );
    return mapIncident(result.rows[0]);
  },

  /** Incidents of one environment, newest first; optionally only those not CLOSED. */
  async listIncidents(connection, { environment, openOnly, limit = 100 }) {
    const result = await connection.execute(
      `SELECT ${INCIDENT_COLUMNS} FROM bns_incident i
        WHERE i.environment = :environment AND (:openOnly = 0 OR i.status <> 'CLOSED')
        ORDER BY i.detected_at DESC, i.incident_id DESC
        FETCH FIRST :limit ROWS ONLY`,
      { environment, openOnly: openOnly ? 1 : 0, limit },
    );
    return result.rows.map(mapIncident);
  },

  async setStatus(connection, { incidentId, status }) {
    await connection.execute('UPDATE bns_incident SET status = :status WHERE incident_id = :incidentId', { incidentId, status });
  },

  async addEvent(connection, { incidentId, eventType, actorUserId, occurredAt, detail }) {
    const result = await connection.execute(
      `INSERT INTO bns_incident_event (incident_id, event_type, actor_user_id, actor_type, occurred_at, detail_redacted)
       VALUES (:incidentId, :eventType, :actorUserId, :actorType, ${tsParam('occurredAt')}, :detail)
       RETURNING incident_event_id INTO :id`,
      { incidentId, eventType, actorUserId, actorType: actorUserId ? 'HUMAN' : 'SYSTEM', occurredAt, detail, id: returningId() },
    );
    return toId(result.outBinds.id[0]);
  },

  async listEvents(connection, incidentId) {
    const result = await connection.execute(
      `SELECT incident_event_id, event_type, actor_user_id, actor_type, ${tsText('occurred_at')} AS occurred_at, detail_redacted
         FROM bns_incident_event WHERE incident_id = :incidentId ORDER BY occurred_at, incident_event_id`,
      { incidentId },
    );
    return result.rows.map((row) => ({
      incidentEventId: toId(row.INCIDENT_EVENT_ID),
      eventType: row.EVENT_TYPE,
      actorUserId: row.ACTOR_USER_ID === null ? null : toId(row.ACTOR_USER_ID),
      actorType: row.ACTOR_TYPE,
      occurredAt: row.OCCURRED_AT,
      detail: row.DETAIL_REDACTED,
    }));
  },

  /** The service switches that named this incident, oldest first. */
  async listSwitches(connection, incidentId) {
    const result = await connection.execute(
      `SELECT service_control_event_id, service_code, action, ${tsText('effective_at')} AS effective_at, actor_user_id
         FROM bns_service_control_event WHERE incident_id = :incidentId ORDER BY effective_at, service_control_event_id`,
      { incidentId },
    );
    return result.rows.map((row) => ({
      serviceControlEventId: toId(row.SERVICE_CONTROL_EVENT_ID),
      serviceCode: row.SERVICE_CODE,
      action: row.ACTION,
      effectiveAt: row.EFFECTIVE_AT,
      actorUserId: toId(row.ACTOR_USER_ID),
    }));
  },
};
