/**
 * Staff routes for events the worker gave up on (status DEAD).
 *
 *   GET  /api/v1/staff/ops/outbox/dead                     roles: TRADING_OPS, SECURITY_OPS or ADMIN
 *   POST /api/v1/staff/ops/outbox/:outboxEventId/replay    roles: TRADING_OPS or ADMIN
 *        body: { "reason": "SMTP was down 10:00-10:40, mail server is back" }
 *
 * A replay needs a reason (at least 10 characters) and always writes an audit record.
 * See outboxOps.service.js.
 */
import { Router } from 'express';
import { z } from 'zod';
import { requireStaffRole } from '../../middleware/requireStaffRole.js';
import { validate } from '../../middleware/validate.js';
import { pageQuerySchema, pageResponse } from '../../shared/pagination.js';
import { boundedText, idParam } from '../../shared/schemas.js';

const replayParams = z.object({ outboxEventId: idParam }).strict();
const replayBody = z.object({ reason: boundedText({ min: 10, max: 400 }) }).strict();

export function createOutboxOpsRouter({ outboxOpsService, authService, authenticate, config }) {
  const router = Router();
  router.get(
    '/staff/ops/outbox/dead',
    authenticate,
    requireStaffRole({ authService, config }, 'TRADING_OPS', 'SECURITY_OPS', 'ADMIN'),
    validate({ query: pageQuerySchema }),
    async (req, res) => {
      const { page, pageSize } = req.valid.query;
      const result = await outboxOpsService.listDead({ page: { page, pageSize } });
      res.json(pageResponse(result.data, { page, pageSize }, result.total));
    },
  );
  router.post(
    '/staff/ops/outbox/:outboxEventId/replay',
    authenticate,
    requireStaffRole({ authService, config }, 'TRADING_OPS', 'ADMIN'),
    validate({ params: replayParams, body: replayBody }),
    async (req, res) => {
      const event = await outboxOpsService.replay({
        actorUserId: req.auth.userId,
        outboxEventId: req.valid.params.outboxEventId,
        reason: req.valid.body.reason,
        requestId: req.id,
      });
      res.json(event);
    },
  );
  return router;
}
