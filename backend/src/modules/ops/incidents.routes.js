/**
 * Incidents (staff; the roles that may switch services, see serviceControls.service.js):
 *   GET  /api/v1/staff/ops/incidents?openOnly=true       incidents of this environment, newest first
 *   POST /api/v1/staff/ops/incidents                     open one: { severity, summary, serviceCode }
 *   GET  /api/v1/staff/ops/incidents/:incidentId         with its steps and the switches made for it
 *   POST /api/v1/staff/ops/incidents/:incidentId/events  a step: { eventType, detail }
 * The runbook is docs/runbooks/incident.md.
 */
import { Router } from 'express';
import { z } from 'zod';
import { requireStaffRole } from '../../middleware/requireStaffRole.js';
import { validate } from '../../middleware/validate.js';
import { boundedText, idParam } from '../../shared/schemas.js';
import { INCIDENT_STEPS, SEVERITIES } from './incidents.service.js';
import { SERVICE_CODES, SWITCH_ROLES } from './serviceControls.service.js';

const openBody = z
  .object({ severity: z.enum(SEVERITIES), summary: boundedText({ min: 10, max: 400, clean: true }), serviceCode: z.enum(SERVICE_CODES) })
  .strict();
const listQuery = z.object({ openOnly: z.enum(['true', 'false']).optional() }).strict();
const incidentParams = z.object({ incidentId: idParam }).strict();
const stepBody = z.object({ eventType: z.enum(INCIDENT_STEPS), detail: boundedText({ min: 3, max: 1000, clean: true }) }).strict();

export function createIncidentsRouter({ incidentsService, authService, authenticate, config }) {
  const router = Router();
  const staff = [authenticate, requireStaffRole({ authService, config }, ...SWITCH_ROLES)];

  router.get('/staff/ops/incidents', ...staff, validate({ query: listQuery }), async (req, res) => {
    res.json({ environment: config.bionsEnv, data: await incidentsService.listIncidents({ openOnly: req.valid.query.openOnly === 'true' }) });
  });
  router.post('/staff/ops/incidents', ...staff, validate({ body: openBody }), async (req, res) => {
    const incident = await incidentsService.openIncident({ actorUserId: req.auth.userId, ...req.valid.body, requestId: req.id });
    res.status(201).location(`/api/v1/staff/ops/incidents/${incident.incidentId}`).json(incident);
  });
  router.get('/staff/ops/incidents/:incidentId', ...staff, validate({ params: incidentParams }), async (req, res) => {
    res.json(await incidentsService.getIncident(req.valid.params.incidentId));
  });
  router.post('/staff/ops/incidents/:incidentId/events', ...staff, validate({ params: incidentParams, body: stepBody }), async (req, res) => {
    res.json(await incidentsService.addStep({ actorUserId: req.auth.userId, incidentId: req.valid.params.incidentId, ...req.valid.body, requestId: req.id }));
  });
  return router;
}
