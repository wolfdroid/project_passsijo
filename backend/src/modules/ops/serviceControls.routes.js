/**
 * Staff routes for the service switches.
 *
 *   GET /api/v1/staff/ops/service-controls                roles: TRADING_OPS, AI_OPS, SECURITY_OPS or ADMIN
 *   PUT /api/v1/staff/ops/service-controls/:serviceCode   roles: SECURITY_OPS or ADMIN for every service;
 *       TRADING_OPS also for ORDER_SUBMISSION, SIMULATED_TRANSFERS and MARKET_DATA; AI_OPS also for AI
 *       body: { "action": "DISABLE", "reason": "Incident 12: quote feed is stale", "expiresAt": "2026-12-03T05:00:00Z" }
 *
 * A change needs a reason (at least 10 characters) and always writes an audit record.
 * `expiresAt` is optional and only for DISABLE: the service switches itself back on at that time.
 * Setting the same state twice is harmless: it just adds another event with the new reason.
 */
import { Router } from 'express';
import { z } from 'zod';
import { requireStaffRole } from '../../middleware/requireStaffRole.js';
import { validate } from '../../middleware/validate.js';
import { forbidden } from '../../shared/errors.js';
import { SERVICE_CODES, SWITCH_ROLES, switchRoles } from './serviceControls.service.js';
import { boundedText, safeId } from '../../shared/schemas.js';

const changeParams = z.object({ serviceCode: z.enum(SERVICE_CODES) }).strict();
const changeBody = z
  .object({
    action: z.enum(['ENABLE', 'DISABLE']),
    reason: boundedText({ min: 10, max: 400 }),
    expiresAt: z.iso.datetime({ offset: true }).optional(),
    // The incident this switch belongs to (same service, not CLOSED); shown on the incident.
    incidentId: safeId.optional(),
  })
  .strict();

export function createServiceControlsRouter({ serviceControlsService, authService, authenticate, config }) {
  const router = Router();
  router.get(
    '/staff/ops/service-controls',
    authenticate,
    requireStaffRole({ authService, config }, ...SWITCH_ROLES),
    async (_req, res) => {
      res.json({ environment: config.bionsEnv, data: await serviceControlsService.getCurrentStates() });
    },
  );
  router.put(
    '/staff/ops/service-controls/:serviceCode',
    authenticate,
    requireStaffRole({ authService, config }, ...SWITCH_ROLES),
    validate({ params: changeParams, body: changeBody }),
    async (req, res) => {
      const allowed = switchRoles(req.valid.params.serviceCode);
      if (!req.auth.staffRoles.some((role) => allowed.includes(role))) {
        throw forbidden('ROLE_REQUIRED', `Switching ${req.valid.params.serviceCode} needs one of these roles: ${allowed.join(', ')}.`);
      }
      const state = await serviceControlsService.changeControl({
        actorUserId: req.auth.userId,
        serviceCode: req.valid.params.serviceCode,
        ...req.valid.body,
        requestId: req.id,
      });
      res.json({ environment: config.bionsEnv, ...state });
    },
  );
  return router;
}
