/**
 * The signed-in user's devices and push token (slice E1).
 *
 *   GET    /api/v1/me/devices                       devices not removed, the current one marked
 *   PATCH  /api/v1/me/devices/{deviceId}            body { label }: rename
 *   POST   /api/v1/me/devices/{deviceId}/revoke     "not my device": ends its sessions and push token
 *   GET    /api/v1/me/push-registration             push token of the current device (404 if none)
 *   PUT    /api/v1/me/push-registration             body { provider, platform, token }: 201 new, 200 same
 *   DELETE /api/v1/me/push-registration             remove it (204, also when there was none)
 */
import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { notFound } from '../../shared/errors.js';
import { boundedText, idParam } from '../../shared/schemas.js';

const deviceParams = z.object({ deviceId: idParam }).strict();
export const deviceLabel = boundedText({ max: 60 });
const renameBody = z.object({ label: deviceLabel }).strict();
const emptyBody = z.object({}).strict();

// FCM tokens are long URL-safe strings with ":" (about 160 characters today).
const pushBody = z
  .object({
    provider: z.enum(['FCM']),
    platform: z.enum(['ANDROID', 'IOS', 'WEB']),
    token: z.string().regex(/^[A-Za-z0-9:_.-]{32,1000}$/, 'Send the token exactly as the push service gave it.'),
  })
  .strict();

export function createDevicesRouter({ devicesService, authenticate }) {
  const router = Router();
  const who = (req) => ({ userId: req.auth.userId, sessionId: req.auth.sessionId });

  router.get('/me/devices', authenticate, async (req, res) => {
    res.json({ data: await devicesService.list(who(req)) });
  });

  router.patch('/me/devices/:deviceId', authenticate, validate({ params: deviceParams, body: renameBody }), async (req, res) => {
    res.json(await devicesService.rename({ ...who(req), deviceId: req.valid.params.deviceId, label: req.valid.body.label }));
  });

  router.post('/me/devices/:deviceId/revoke', authenticate, validate({ params: deviceParams, body: emptyBody }), async (req, res) => {
    res.json(await devicesService.revoke({ ...who(req), deviceId: req.valid.params.deviceId, requestId: req.id }));
  });

  router.get('/me/push-registration', authenticate, async (req, res) => {
    const push = await devicesService.getPush(who(req));
    if (!push) throw notFound('PUSH_NOT_REGISTERED', 'This device has no push token.');
    res.json(push);
  });

  router.put('/me/push-registration', authenticate, validate({ body: pushBody }), async (req, res) => {
    const { created, push } = await devicesService.registerPush({ ...who(req), ...req.valid.body });
    res.status(created ? 201 : 200).json(push);
  });

  router.delete('/me/push-registration', authenticate, async (req, res) => {
    await devicesService.removePush(who(req));
    res.status(204).end();
  });

  return router;
}
