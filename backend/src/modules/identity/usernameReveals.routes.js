/**
 * Staff route that shows one customer's full username (audited; see usernameReveals.service.js):
 *   POST /api/v1/staff/username-reveals   { source, sourceId, userId }
 * `source` is the page the masked name is on; the caller needs a staff role of that page.
 */
import { Router } from 'express';
import { z } from 'zod';
import { requireStaffRole } from '../../middleware/requireStaffRole.js';
import { validate } from '../../middleware/validate.js';
import { safeId } from '../../shared/schemas.js';
import { REVEAL_ROLES } from './usernameReveals.service.js';

const revealBody = z.object({ source: z.enum(Object.keys(REVEAL_ROLES)), sourceId: safeId, userId: safeId }).strict();

export function createUsernameRevealsRouter({ usernameRevealsService, authService, authenticate, config }) {
  const router = Router();
  const roleOfPage = (req, res, next) => requireStaffRole({ authService, config }, ...REVEAL_ROLES[req.valid.body.source])(req, res, next);
  router.post('/staff/username-reveals', authenticate, validate({ body: revealBody }), roleOfPage, async (req, res) => {
    const staff = { userId: req.auth.userId, roles: req.auth.staffRoles };
    res.set('Cache-Control', 'private, no-store').json(await usernameRevealsService.reveal({ staff, ...req.valid.body, requestId: req.id }));
  });
  return router;
}
