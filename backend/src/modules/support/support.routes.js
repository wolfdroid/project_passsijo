/**
 * Support routes.
 *
 * Customers (own cases only):
 *   POST /api/v1/support/cases                     body: { subject, category, message, orderId?, paperTransferId? }
 *   GET  /api/v1/support/cases?page=&pageSize=     my cases, newest first
 *   GET  /api/v1/support/cases/:caseId             my case with its messages
 *   POST /api/v1/support/cases/:caseId/messages    body: { body }
 *
 * Staff (roles SUPPORT or ADMIN; MFA: the e-mailed sign-in code):
 *   GET  /api/v1/staff/support/cases?scope=queue|mine|all
 *   GET  /api/v1/staff/support/cases/:caseId
 *   POST /api/v1/staff/support/cases/:caseId/assign
 *   POST /api/v1/staff/support/cases/:caseId/messages   body: { body, visibility: CUSTOMER | INTERNAL }
 *   POST /api/v1/staff/support/cases/:caseId/resolve    body: { note }   (the note is sent to the customer)
 */
import { Router } from 'express';
import { z } from 'zod';
import { requireStaffRole } from '../../middleware/requireStaffRole.js';
import { validate } from '../../middleware/validate.js';
import { pageQuerySchema, pageResponse } from '../../shared/pagination.js';
import { boundedText, idParam, safeId } from '../../shared/schemas.js';
import { CUSTOMER_CATEGORIES } from './support.rules.js';

const caseParams = z.object({ caseId: idParam }).strict();
const messageText = boundedText({ max: 4000, clean: true });
const openBody = z
  .object({
    subject: boundedText({ min: 5, max: 400, clean: true }),
    category: z.enum(CUSTOMER_CATEGORIES),
    message: messageText,
    orderId: safeId.optional(),
    paperTransferId: safeId.optional(),
  })
  .strict();
const replyBody = z.object({ body: messageText }).strict();
const staffReplyBody = z.object({ body: messageText, visibility: z.enum(['CUSTOMER', 'INTERNAL']) }).strict();
const resolveBody = z.object({ note: boundedText({ min: 10, max: 4000, clean: true }) }).strict();
const staffListQuery = pageQuerySchema.extend({ scope: z.enum(['queue', 'mine', 'all']).default('all') }).strict();

export function createSupportRouter({ supportService, authService, authenticate, config }) {
  const router = Router();
  const supportStaff = requireStaffRole({ authService, config }, 'SUPPORT', 'ADMIN');
  const customer = (req) => ({ userId: req.auth.userId, role: req.auth.role });
  const staff = (req) => ({ staff: { userId: req.auth.userId, roles: req.auth.staffRoles } });

  router.post('/support/cases', authenticate, validate({ body: openBody }), async (req, res) => {
    const supportCase = await supportService.openCase({ ...customer(req), ...req.valid.body });
    res.status(201).location(`/api/v1/support/cases/${supportCase.caseId}`).json(supportCase);
  });

  router.get('/support/cases', authenticate, validate({ query: pageQuerySchema }), async (req, res) => {
    const { page, pageSize } = req.valid.query;
    const result = await supportService.listMyCases({ ...customer(req), page: { page, pageSize } });
    res.json(pageResponse(result.data, { page, pageSize }, result.total));
  });

  router.get('/support/cases/:caseId', authenticate, validate({ params: caseParams }), async (req, res) => {
    res.json(await supportService.getMyCase({ ...customer(req), ...req.valid.params }));
  });

  router.post('/support/cases/:caseId/messages', authenticate, validate({ params: caseParams, body: replyBody }), async (req, res) => {
    res.status(201).json(await supportService.replyAsCustomer({ ...customer(req), ...req.valid.params, ...req.valid.body }));
  });

  router.get('/staff/support/cases', authenticate, supportStaff, validate({ query: staffListQuery }), async (req, res) => {
    const { page, pageSize, scope } = req.valid.query;
    const result = await supportService.listStaffCases({ ...staff(req), scope, page: { page, pageSize } });
    res.json({ ...pageResponse(result.data, { page, pageSize }, result.total), scope });
  });

  router.get('/staff/support/cases/:caseId', authenticate, supportStaff, validate({ params: caseParams }), async (req, res) => {
    res.json(await supportService.getStaffCase({ ...staff(req), ...req.valid.params }));
  });

  router.post('/staff/support/cases/:caseId/assign', authenticate, supportStaff, validate({ params: caseParams }), async (req, res) => {
    res.json(await supportService.assignToMe({ ...staff(req), ...req.valid.params, requestId: req.id }));
  });

  router.post('/staff/support/cases/:caseId/messages', authenticate, supportStaff, validate({ params: caseParams, body: staffReplyBody }), async (req, res) => {
    res.status(201).json(await supportService.replyAsStaff({ ...staff(req), ...req.valid.params, ...req.valid.body }));
  });

  router.post('/staff/support/cases/:caseId/resolve', authenticate, supportStaff, validate({ params: caseParams, body: resolveBody }), async (req, res) => {
    res.json(await supportService.resolve({ ...staff(req), ...req.valid.params, ...req.valid.body, requestId: req.id }));
  });

  return router;
}
