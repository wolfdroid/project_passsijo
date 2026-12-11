/**
 * Current state of each service switch (order submission, transfers, AI, ...).
 *
 * A service is OFF when its newest event is DISABLE and that event has not expired yet.
 * A service with no events is ON. Orders check ORDER_SUBMISSION and transfers check
 * SIMULATED_TRANSFERS inside their own transaction. Staff change a switch with `changeControl`,
 * which always writes an audit record.
 */
import { badRequest, serviceUnavailable } from '../../shared/errors.js';
import { toDbTimestamp } from '../../shared/time.js';

// Same list as the CHECK constraint on BNS_SERVICE_CONTROL_EVENT.SERVICE_CODE.
export const SERVICE_CODES = ['ORDER_SUBMISSION', 'SIMULATED_TRANSFERS', 'AI', 'COMMUNITY_POSTING', 'UPLOADS', 'MARKET_DATA'];

/**
 * Who may switch each service on or off (guide 10.4 and 20.2). SECURITY_OPS manages incidents and
 * service controls (its BNS_ROLE description) and ADMIN configures the system, so both may switch
 * every service. The team that runs a capability may pause it too, so the operator who sees an
 * incident first can act: TRADING_OPS the simulator and trading services, AI_OPS the assistant.
 */
const SERVICE_OWNERS = {
  ORDER_SUBMISSION: ['TRADING_OPS'],
  SIMULATED_TRANSFERS: ['TRADING_OPS'],
  MARKET_DATA: ['TRADING_OPS'],
  AI: ['AI_OPS'],
  COMMUNITY_POSTING: [],
  UPLOADS: [],
};

/** The roles that may switch this service. */
export const switchRoles = (serviceCode) => [...SERVICE_OWNERS[serviceCode], 'SECURITY_OPS', 'ADMIN'];

/** Every role that may switch at least one service (they may also read the switches). */
export const SWITCH_ROLES = [...new Set(SERVICE_CODES.flatMap(switchRoles))];

/** True when the newest event switches the service off and has not expired yet. */
const isDisabled = (event, now) => event?.action === 'DISABLE' && (!event.expiresAt || new Date(event.expiresAt) > now);

/** One service's state as the API shows it. */
const toState = (serviceCode, event, now) => ({
  serviceCode,
  enabled: !isDisabled(event, now),
  lastChange: event
    ? { action: event.action, effectiveAt: event.effectiveAt, expiresAt: event.expiresAt, reason: event.reason, incidentId: event.incidentId ?? null }
    : null,
});

export function createServiceControlsService({ db, repository, auditRepository, clock, environment, logger, incidents = null }) {
  return {
    async getCurrentStates() {
      const now = clock.now();
      const events = await db.withConnection((connection) =>
        repository.findLatestEvents(connection, { environment, now: toDbTimestamp(now) }),
      );
      const byService = new Map(events.map((event) => [event.serviceCode, event]));
      return SERVICE_CODES.map((serviceCode) => toState(serviceCode, byService.get(serviceCode), now));
    },

    /**
     * Switches one service on (ENABLE) or off (DISABLE), starting now (developer guide 20.2).
     * Writes the switch event and its audit record in one transaction, with the before and after
     * state. A DISABLE may end by itself at `expiresAt`. Returns the new state of the service.
     *
     * Note: ORDER_SUBMISSION stops NEW orders only. Cancels, matching and settlement go on, so
     * customers can still get out of open orders during an incident.
     */
    async changeControl({ actorUserId, serviceCode, action, reason, expiresAt = null, incidentId = null, requestId = 'no-request-id' }) {
      const now = clock.now();
      if (expiresAt && action !== 'DISABLE') {
        throw badRequest('VALIDATION_FAILED', 'Only a DISABLE can have an end time.', [
          { location: 'body', field: 'expiresAt', issue: 'ONLY_FOR_DISABLE', message: 'Remove expiresAt or use DISABLE.' },
        ]);
      }
      if (expiresAt && new Date(expiresAt) <= now) {
        throw badRequest('VALIDATION_FAILED', 'The end time must be in the future.', [
          { location: 'body', field: 'expiresAt', issue: 'NOT_IN_FUTURE', message: 'Use a time after now.' },
        ]);
      }
      const state = await db.withTransaction(async (connection) => {
        const before = (await repository.findLatestEvents(connection, { environment, now: toDbTimestamp(now) }))
          .find((event) => event.serviceCode === serviceCode);
        const eventId = await repository.addEvent(connection, {
          serviceCode,
          environment,
          action,
          effectiveAt: toDbTimestamp(now),
          expiresAt: expiresAt ? toDbTimestamp(new Date(expiresAt)) : null,
          actorUserId,
          reason,
          incidentId,
        });
        if (incidentId) await incidents.linkSwitch(connection, { incidentId, serviceCode, action, actorUserId, eventId });
        await auditRepository.addEvent(connection, {
          actorUserId,
          action: 'SERVICE_CONTROL_CHANGED',
          resourceType: 'service_control',
          resourceKey: `${environment}:${serviceCode}`,
          correlationId: requestId,
          occurredAt: toDbTimestamp(now),
          metadata: {
            serviceControlEventId: eventId,
            environment,
            serviceCode,
            enabledBefore: !isDisabled(before, now),
            action,
            expiresAt,
            reason,
            incidentId,
          },
        });
        const after = (await repository.findLatestEvents(connection, { environment, now: toDbTimestamp(now) }))
          .find((event) => event.serviceCode === serviceCode);
        return toState(serviceCode, after, now);
      });
      logger.warn({ event: 'service_control_changed', serviceCode, action, enabled: state.enabled, actorUserId });
      return state;
    },

    /**
     * Stops an action while operations has switched its service off (for example during an
     * incident). Read fresh inside the caller's transaction, never cached, so a switch works at once.
     * Throws 503 SERVICE_PAUSED.
     */
    async isEnabled(connection, serviceCode) {
      const now = clock.now();
      const events = await repository.findLatestEvents(connection, { environment, now: toDbTimestamp(now) });
      return !isDisabled(events.find((event) => event.serviceCode === serviceCode), now);
    },

    async assertEnabled(connection, serviceCode) {
      const now = clock.now();
      const events = await repository.findLatestEvents(connection, { environment, now: toDbTimestamp(now) });
      if (isDisabled(events.find((event) => event.serviceCode === serviceCode), now)) {
        throw serviceUnavailable('SERVICE_PAUSED', 'This service is paused for maintenance. Please try again later.');
      }
    },
  };
}
