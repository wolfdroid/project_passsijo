/**
 * Incidents (developer guide 19, 20.2; runbook docs/runbooks/incident.md).
 *
 * An operator opens an incident when something is wrong (OPEN, a DETECTED event), records each
 * step (ACKNOWLEDGED, MITIGATION_STARTED, MITIGATED, RECOVERED, CLOSED or a NOTE), and names the
 * incident when switching a service off or on, so the incident shows every switch made for it.
 *
 * Status follows the steps: MITIGATED -> MITIGATED, RECOVERED -> RESOLVED, CLOSED -> CLOSED. A
 * CLOSED incident takes no more steps or switches. Every change is also in the audit log.
 * The incident text is written by staff for staff; it must not hold customer data.
 */
import { randomBytes } from 'node:crypto';
import { badRequest, conflict, notFound } from '../../shared/errors.js';
import { toDbTimestamp } from '../../shared/time.js';

export const SEVERITIES = ['SEV1', 'SEV2', 'SEV3', 'SEV4'];
export const INCIDENT_STEPS = ['ACKNOWLEDGED', 'MITIGATION_STARTED', 'MITIGATED', 'RECOVERED', 'CLOSED', 'NOTE'];
const STATUS_AFTER = { MITIGATED: 'MITIGATED', RECOVERED: 'RESOLVED', CLOSED: 'CLOSED' };

/** "INC-20261210-3F9A1C": the date (UTC) and 6 random hex characters. */
const newIncidentNumber = (now) => `INC-${now.toISOString().slice(0, 10).replaceAll('-', '')}-${randomBytes(3).toString('hex').toUpperCase()}`;

export function createIncidentsService({ db, repository, auditRepository, clock, environment }) {
  async function audit(connection, { actorUserId, action, incidentId, requestId, metadata }) {
    await auditRepository.addEvent(connection, {
      actorUserId,
      action,
      resourceType: 'incident',
      resourceKey: incidentId,
      correlationId: requestId,
      occurredAt: toDbTimestamp(clock.now()),
      metadata,
    });
  }

  return {
    async openIncident({ actorUserId, severity, summary, serviceCode, requestId }) {
      return db.withTransaction(async (connection) => {
        const now = toDbTimestamp(clock.now());
        const incidentId = await repository.insertIncident(connection, {
          incidentNumber: newIncidentNumber(clock.now()),
          severity,
          summary,
          serviceCode,
          environment,
          detectedAt: now,
          ownerUserId: actorUserId,
        });
        await repository.addEvent(connection, { incidentId, eventType: 'DETECTED', actorUserId, occurredAt: now, detail: `${severity} opened for ${serviceCode}` });
        await audit(connection, { actorUserId, action: 'INCIDENT_OPENED', incidentId, requestId, metadata: { severity, serviceCode, environment } });
        return this.readIncident(connection, incidentId);
      });
    },

    async listIncidents({ openOnly }) {
      return db.withConnection((connection) => repository.listIncidents(connection, { environment, openOnly }));
    },

    async getIncident(incidentId) {
      return db.withConnection(async (connection) => {
        const incident = await this.readIncident(connection, incidentId);
        if (!incident) throw notFound('INCIDENT_NOT_FOUND', 'Incident not found.');
        return incident;
      });
    },

    /** The incident with its steps and the service switches made for it, or null. */
    async readIncident(connection, incidentId) {
      const incident = await repository.findIncident(connection, incidentId);
      if (!incident || incident.environment !== environment) return null;
      return { ...incident, events: await repository.listEvents(connection, incidentId), switches: await repository.listSwitches(connection, incidentId) };
    },

    async addStep({ actorUserId, incidentId, eventType, detail, requestId }) {
      return db.withTransaction(async (connection) => {
        const incident = await repository.findIncident(connection, incidentId, { lock: true });
        if (!incident || incident.environment !== environment) throw notFound('INCIDENT_NOT_FOUND', 'Incident not found.');
        if (incident.status === 'CLOSED') throw conflict('INCIDENT_CLOSED', 'This incident is closed.');
        const now = toDbTimestamp(clock.now());
        await repository.addEvent(connection, { incidentId, eventType, actorUserId, occurredAt: now, detail });
        const status = STATUS_AFTER[eventType] ?? incident.status;
        if (status !== incident.status) await repository.setStatus(connection, { incidentId, status });
        await audit(connection, { actorUserId, action: 'INCIDENT_STEP', incidentId, requestId, metadata: { eventType, statusBefore: incident.status, statusAfter: status } });
        return this.readIncident(connection, incidentId);
      });
    },

    /**
     * Inside a service switch's transaction: checks that the named incident may take a switch of
     * this service (same environment and service, not CLOSED) and records a NOTE on it.
     * Throws 400 INCIDENT_NOT_USABLE otherwise.
     */
    async linkSwitch(connection, { incidentId, serviceCode, action, actorUserId, eventId }) {
      const incident = await repository.findIncident(connection, incidentId, { lock: true });
      const problem = !incident || incident.environment !== environment
        ? 'does not exist'
        : incident.status === 'CLOSED'
          ? 'is closed'
          : incident.serviceCode !== serviceCode
            ? `is about ${incident.serviceCode}, not ${serviceCode}`
            : null;
      if (problem) {
        throw badRequest('VALIDATION_FAILED', 'The incident cannot take this switch.', [
          { location: 'body', field: 'incidentId', issue: 'INCIDENT_NOT_USABLE', message: `Incident ${incidentId} ${problem}.` },
        ]);
      }
      await repository.addEvent(connection, {
        incidentId,
        eventType: 'NOTE',
        actorUserId,
        occurredAt: toDbTimestamp(clock.now()),
        detail: `Service switch ${eventId}: ${serviceCode} ${action}`,
      });
    },
  };
}
