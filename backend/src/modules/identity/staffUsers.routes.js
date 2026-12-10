/**
 * Staff user tools (SECURITY_OPS or ADMIN; see staffUsers.service.js for who may change whom):
 *   GET  /api/v1/staff/users?username=sim.budi            find a user by exact username
 *   GET  /api/v1/staff/users/:userId                      status, staff role grants, active sessions
 *   PUT  /api/v1/staff/users/:userId/status               { status: SUSPENDED | ACTIVE, reason }
 *   POST /api/v1/staff/users/:userId/sessions/revoke      { reason }   sign the user out everywhere
 *   POST /api/v1/staff/users/:userId/roles/:userRoleId/revoke   { reason }   remove a staff role
 */
import { Router } from 'express';
import { z } from 'zod';
import { requireStaffRole } from '../../middleware/requireStaffRole.js';
import { validate } from '../../middleware/validate.js';
import { boundedText, idParam } from '../../shared/schemas.js';
import { USER_ADMIN_ROLES } from './staffUsers.service.js';

const reason = boundedText({ min: 10, max: 400, clean: true });
const userParams = z.object({ userId: idParam }).strict();
const grantParams = z.object({ userId: idParam, userRoleId: idParam }).strict();
const findQuery = z.object({ username: z.string().trim().toLowerCase().min(1).max(50) }).strict();
const statusBody = z.object({ status: z.enum(['SUSPENDED', 'ACTIVE']), reason }).strict();
const reasonBody = z.object({ reason }).strict();

export function createStaffUsersRouter({ staffUsersService, authService, authenticate, config }) {
  const router = Router();
  const staff = [authenticate, requireStaffRole({ authService, config }, ...USER_ADMIN_ROLES)];
  const actorOf = (req) => ({ userId: req.auth.userId, staffRoles: req.auth.staffRoles });

  router.get('/staff/users', ...staff, validate({ query: findQuery }), async (req, res) => {
    res.json(await staffUsersService.findUser({ username: req.valid.query.username }));
  });
  router.get('/staff/users/:userId', ...staff, validate({ params: userParams }), async (req, res) => {
    res.json(await staffUsersService.findUser({ userId: req.valid.params.userId }));
  });
  router.put('/staff/users/:userId/status', ...staff, validate({ params: userParams, body: statusBody }), async (req, res) => {
    res.json(await staffUsersService.setStatus({ actor: actorOf(req), ...req.valid.params, ...req.valid.body, requestId: req.id }));
  });
  router.post('/staff/users/:userId/sessions/revoke', ...staff, validate({ params: userParams, body: reasonBody }), async (req, res) => {
    res.json(await staffUsersService.endSessions({ actor: actorOf(req), ...req.valid.params, ...req.valid.body, requestId: req.id }));
  });
  router.post('/staff/users/:userId/roles/:userRoleId/revoke', ...staff, validate({ params: grantParams, body: reasonBody }), async (req, res) => {
    res.json(await staffUsersService.revokeRole({ actor: actorOf(req), ...req.valid.params, ...req.valid.body, requestId: req.id }));
  });
  return router;
}
