/**
 * Moderation routes for staff with the MODERATOR role (MFA first: the e-mailed sign-in code).
 * ADMIN is not enough on its own: the guide keeps moderation with moderators (10.4).
 *
 *   GET  /api/v1/staff/moderation/queue                              revisions waiting for a decision
 *   GET  /api/v1/staff/moderation/revisions/:postRevisionId          one revision with reports, flags,
 *                                                                    decisions, the author's restrictions,
 *                                                                    attachments and research links
 *   GET  /api/v1/staff/moderation/revisions/:postRevisionId/attachments/:attachmentId   a CLEAN attachment
 *   POST /api/v1/staff/moderation/revisions/:postRevisionId/actions  body: { action, reason, reportId?,
 *                                                                    restriction?: { scope, durationDays? } }
 *   GET  /api/v1/staff/moderation/users/:userId/restrictions
 *   POST /api/v1/staff/moderation/users/:userId/restrictions         body: { scope, reason, durationDays? }
 *   POST /api/v1/staff/moderation/restrictions/:restrictionId/revoke body: { reason }
 *
 * Customers report content with POST /api/v1/posts/:postId/reports (community.routes.js).
 */
import { Router } from 'express';
import { z } from 'zod';
import { requireStaffRole } from '../../middleware/requireStaffRole.js';
import { validate } from '../../middleware/validate.js';
import { pageQuerySchema, pageResponse } from '../../shared/pagination.js';
import { sendFileStream } from '../../shared/http.js';
import { idParam, safeId } from '../../shared/schemas.js';
import { utf8Bytes } from '../../shared/text.js';
import { GRANTABLE_SCOPES, MAX_RESTRICTION_DAYS, MODERATION_ACTIONS } from './moderation.rules.js';

// 400 BYTES: the restriction reason column (VARCHAR2(400)) counts bytes, not characters.
const reason = z
  .string()
  .trim()
  .min(10, 'Explain the decision in at least 10 characters.')
  .max(400)
  .refine((value) => utf8Bytes(value) <= 400, 'Too long: at most 400 bytes.');
const restriction = z
  .object({ scope: z.enum(GRANTABLE_SCOPES), durationDays: z.number().int().min(1).max(MAX_RESTRICTION_DAYS).nullish() })
  .strict();
const decisionBody = z
  .object({ action: z.enum(MODERATION_ACTIONS), reason, reportId: safeId.optional(), restriction: restriction.optional() })
  .strict()
  .refine((b) => (b.action === 'RESTRICT') === (b.restriction !== undefined), {
    path: ['restriction'],
    message: 'RESTRICT needs a restriction; other actions take none.',
  });
const grantBody = restriction.extend({ reason }).strict();
const revokeBody = z.object({ reason }).strict();

const revisionParams = z.object({ postRevisionId: idParam }).strict();
const userParams = z.object({ userId: idParam }).strict();
const restrictionParams = z.object({ restrictionId: idParam }).strict();
const attachmentParams = z.object({ postRevisionId: idParam, attachmentId: idParam }).strict();

export function createModerationRouter({ moderationService, authService, authenticate, config }) {
  const router = Router();
  const moderator = requireStaffRole({ authService, config }, 'MODERATOR');
  const staff = (req) => ({ staff: { userId: req.auth.userId, roles: req.auth.staffRoles }, requestId: req.id });

  router.get('/staff/moderation/queue', authenticate, moderator, validate({ query: pageQuerySchema }), async (req, res) => {
    const { page, pageSize } = req.valid.query;
    const result = await moderationService.listQueue({ page: { page, pageSize } });
    res.json(pageResponse(result.data, { page, pageSize }, result.total));
  });

  router.get('/staff/moderation/revisions/:postRevisionId', authenticate, moderator, validate({ params: revisionParams }), async (req, res) => {
    res.json(await moderationService.getRevision(req.valid.params));
  });

  router.get(
    '/staff/moderation/revisions/:postRevisionId/attachments/:attachmentId',
    authenticate,
    moderator,
    validate({ params: attachmentParams }),
    async (req, res) => {
      const file = await moderationService.downloadAttachment(req.valid.params);
      // Always a download for staff: the browser never renders user content inside the staff tools.
      await sendFileStream(res, file, {
        'Content-Type': file.type,
        'Content-Disposition': 'attachment',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Document-SHA256': file.sha256,
      });
    },
  );

  router.post(
    '/staff/moderation/revisions/:postRevisionId/actions',
    authenticate,
    moderator,
    validate({ params: revisionParams, body: decisionBody }),
    async (req, res) => {
      res.status(201).json(await moderationService.decide({ ...staff(req), ...req.valid.params, ...req.valid.body }));
    },
  );

  router.get('/staff/moderation/users/:userId/restrictions', authenticate, moderator, validate({ params: userParams }), async (req, res) => {
    res.json(await moderationService.listRestrictions(req.valid.params));
  });

  router.post('/staff/moderation/users/:userId/restrictions', authenticate, moderator, validate({ params: userParams, body: grantBody }), async (req, res) => {
    res.status(201).json(await moderationService.grantRestriction({ ...staff(req), ...req.valid.params, ...req.valid.body }));
  });

  router.post(
    '/staff/moderation/restrictions/:restrictionId/revoke',
    authenticate,
    moderator,
    validate({ params: restrictionParams, body: revokeBody }),
    async (req, res) => {
      res.status(201).json(await moderationService.revokeRestriction({ ...staff(req), ...req.valid.params, ...req.valid.body }));
    },
  );

  return router;
}
