/**
 * Research routes.
 *
 * Readers (any signed-in user; see research.service.js for who sees what):
 *   GET  /api/v1/research                                          ?documentType=&symbol=&page=&pageSize=
 *   GET  /api/v1/research/most-cited                               ?days=30&limit=5  most cited by community posts
 *   GET  /api/v1/research/:documentId                              document, current version, version list
 *   GET  /api/v1/research/:documentId/versions/:versionNo          one published or superseded version
 *   GET  /api/v1/research/:documentId/versions/:versionNo/download the PDF (only when its file is CLEAN)
 *
 * Research publishers (staff role RESEARCH_PUBLISHER, MFA first: the e-mailed sign-in code):
 *   POST  /api/v1/staff/research/uploads                           raw PDF body (Content-Type application/pdf);
 *                                                                  202 with the file id, scanned later
 *   GET   /api/v1/staff/research/documents                         ?status=&page=&pageSize=
 *   POST  /api/v1/staff/research/documents                         body: title, publisher, accessClass, ...
 *   GET   /api/v1/staff/research/documents/:documentId             with every version, author, idea and event
 *   PATCH /api/v1/staff/research/documents/:documentId             change details or stocks
 *   POST  /api/v1/staff/research/documents/:documentId/versions    body: fileId, authors, tradingIdeas?, lessons?, ...
 *   PATCH /api/v1/staff/research/documents/:documentId/versions/:versionNo           (DRAFT or CHANGES_REQUESTED)
 *   POST  /api/v1/staff/research/documents/:documentId/versions/:versionNo/workflow  body: { action, reason?, scheduledPublishAt? }
 *   GET   /api/v1/staff/research/documents/:documentId/versions/:versionNo/download  review copy of the PDF
 *   GET   /api/v1/staff/research/documents/:documentId/grants
 *   POST  /api/v1/staff/research/documents/:documentId/grants      body: { userId, validFrom?, validUntil? }
 *   POST  /api/v1/staff/research/documents/:documentId/grants/:grantId/revoke   body: { reason }
 *   GET   /api/v1/staff/research/authors
 *   POST  /api/v1/staff/research/authors                           body: { displayName, authorType, ... }
 */
import { Router } from 'express';
import { z } from 'zod';
import { requireStaffRole } from '../../middleware/requireStaffRole.js';
import { validate } from '../../middleware/validate.js';
import { pageQuerySchema, pageResponse } from '../../shared/pagination.js';
import { contentLengthOf, sendFileStream, sendUploaded } from '../../shared/http.js';
import { idParam, plainText, positiveMoney, safeId } from '../../shared/schemas.js';
import {
  ACCESS_CLASSES,
  AUTHOR_TYPES,
  CONTRIBUTION_ROLES,
  DOCUMENT_TYPES,
  MAX_AUTHORS,
  MAX_IDEAS,
  MAX_LESSON_CHARS,
  MAX_LESSONS,
  MAX_SYMBOLS,
  WORKFLOW_ACTIONS,
} from './research.rules.js';

const unique = (list) => new Set(list).size === list.length;
/** A time with a zone ("2026-12-05T01:00:00Z" or "+07:00"), stored as UTC. */
const timestamp = z.iso.datetime({ offset: true }).transform((value) => new Date(value).toISOString());
const symbol = z.string().regex(/^[A-Z0-9]{1,12}$/, 'Use a stock code, for example "BNSA".');
const symbols = z.array(symbol).max(MAX_SYMBOLS).refine(unique, 'Each stock once.');
const url = z.url({ protocol: /^https$/ }).max(500);
const reason = plainText({ max: 400, maxBytes: 400 });

const documentFields = {
  title: plainText({ max: 200, maxBytes: 200, required: true }),
  publisher: plainText({ max: 200, maxBytes: 200, required: true }),
  canonicalUrl: url.nullish().transform((value) => value ?? null),
  accessClass: z.enum(ACCESS_CLASSES),
  licenseReference: plainText({ max: 500, maxBytes: 500, required: true }),
  documentType: z.enum(DOCUMENT_TYPES),
};
const createDocumentBody = z.object({ ...documentFields, symbols: symbols.default([]) }).strict();
const updateDocumentBody = z
  .object({
    title: documentFields.title.optional(),
    publisher: documentFields.publisher.optional(),
    canonicalUrl: url.nullable().optional(),
    accessClass: documentFields.accessClass.optional(),
    licenseReference: documentFields.licenseReference.optional(),
    documentType: documentFields.documentType.optional(),
    symbols: symbols.optional(),
  })
  .strict()
  .refine((b) => Object.values(b).some((v) => v !== undefined), 'Send at least one field to change.');

const author = z
  .object({
    authorId: safeId,
    role: z.enum(CONTRIBUTION_ROLES),
    conflictDisclosure: plainText({ max: 1000, maxBytes: 4000, required: true }),
  })
  .strict();
const idea = z
  .object({
    symbol,
    direction: z.enum(['BUY', 'SELL']),
    entryLow: positiveMoney.nullish(),
    entryHigh: positiveMoney.nullish(),
    targetPrice: positiveMoney.nullish(),
    stopPrice: positiveMoney.nullish(),
    validFrom: timestamp,
    validUntil: timestamp,
    investmentHorizon: plainText({ max: 200, maxBytes: 200, required: true }),
    riskStatement: plainText({ max: 1000, maxBytes: 4000, required: true }),
  })
  .strict();
/** One short text the AI assistant may answer from once the version is published. */
const lesson = z
  .object({ title: plainText({ max: 200, maxBytes: 500, required: true }), body: plainText({ max: MAX_LESSON_CHARS, required: true }) })
  .strict();
const versionFields = {
  fileId: safeId,
  reportingPeriod: plainText({ max: 48, maxBytes: 48 }),
  authors: z.array(author).min(1).max(MAX_AUTHORS),
  tradingIdeas: z.array(idea).max(MAX_IDEAS),
  lessons: z.array(lesson).max(MAX_LESSONS),
};
const createVersionBody = z
  .object({ ...versionFields, tradingIdeas: versionFields.tradingIdeas.default([]), lessons: versionFields.lessons.default([]) })
  .strict();
const updateVersionBody = z
  .object({
    fileId: safeId.optional(),
    reportingPeriod: versionFields.reportingPeriod.optional(),
    authors: versionFields.authors.optional(),
    tradingIdeas: versionFields.tradingIdeas.optional(),
    lessons: versionFields.lessons.optional(),
  })
  .strict()
  .refine((b) => Object.values(b).some((v) => v !== undefined), 'Send at least one field to change.');

const workflowBody = z
  .object({ action: z.enum(WORKFLOW_ACTIONS), reason, scheduledPublishAt: timestamp.optional() })
  .strict()
  .refine((b) => !['requestChanges', 'withdraw'].includes(b.action) || (b.reason && b.reason.length >= 10), {
    path: ['reason'],
    message: 'Explain this step in at least 10 characters.',
  })
  .refine((b) => b.scheduledPublishAt === undefined || b.action === 'approve', {
    path: ['scheduledPublishAt'],
    message: 'Only approve takes a scheduled publication time.',
  });

const grantBody = z.object({ userId: safeId, validFrom: timestamp.optional(), validUntil: timestamp.optional() }).strict();
const revokeBody = z.object({ reason: plainText({ max: 400, maxBytes: 400, required: true }) }).strict();
const authorBody = z
  .object({
    userId: safeId.optional(),
    displayName: plainText({ max: 200, maxBytes: 200, required: true }),
    organization: plainText({ max: 200, maxBytes: 200 }),
    authorType: z.enum(AUTHOR_TYPES),
    credentialReference: plainText({ max: 200, maxBytes: 200 }),
  })
  .strict();

const listQuery = pageQuerySchema.extend({ documentType: z.enum(DOCUMENT_TYPES).optional(), symbol: symbol.optional() }).strict();
const staffListQuery = pageQuerySchema.extend({ status: z.enum(['DRAFT', 'APPROVED', 'WITHDRAWN']).optional() }).strict();
const noQuery = z.object({}).strict();
const mostCitedQuery = z
  .object({ days: z.coerce.number().int().min(1).max(365).default(30), limit: z.coerce.number().int().min(1).max(20).default(5) })
  .strict();
const documentParams = z.object({ documentId: idParam }).strict();
const versionParams = z.object({ documentId: idParam, versionNo: idParam }).strict();
const grantParams = z.object({ documentId: idParam, grantId: idParam }).strict();

/** Sends a PDF as a download (never shown inline). */
function sendPdf(res, file) {
  return sendFileStream(res, file, {
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="${file.fileName}"`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Document-SHA256': file.sha256,
  });
}

export function createResearchRouter({ researchService, filesService, authService, authenticate, config }) {
  const router = Router();
  const publisher = requireStaffRole({ authService, config }, 'RESEARCH_PUBLISHER');
  const reader = (req) => ({ userId: req.auth.userId, role: req.auth.role });
  const staff = (req) => ({ staff: { userId: req.auth.userId, roles: req.auth.staffRoles }, requestId: req.id });

  // ───────────── readers ─────────────

  router.get('/research', authenticate, validate({ query: listQuery }), async (req, res) => {
    const { page, pageSize, documentType, symbol: stock } = req.valid.query;
    const result = await researchService.list({ ...reader(req), documentType, symbol: stock, page: { page, pageSize } });
    res.json(pageResponse(result.data, { page, pageSize }, result.total));
  });

  // Before /research/:documentId, or "most-cited" would be read as a document id.
  router.get('/research/most-cited', authenticate, validate({ query: mostCitedQuery }), async (req, res) => {
    res.json(await researchService.mostCited({ ...reader(req), ...req.valid.query }));
  });

  router.get('/research/:documentId', authenticate, validate({ params: documentParams }), async (req, res) => {
    res.json(await researchService.get({ ...reader(req), ...req.valid.params }));
  });

  router.get('/research/:documentId/versions/:versionNo', authenticate, validate({ params: versionParams }), async (req, res) => {
    res.json(await researchService.getVersion({ ...reader(req), ...req.valid.params }));
  });

  router.get('/research/:documentId/versions/:versionNo/download', authenticate, validate({ params: versionParams }), async (req, res) => {
    await sendPdf(res, await researchService.download({ ...reader(req), ...req.valid.params }));
  });

  // ───────────── research publishers ─────────────

  router.post('/staff/research/uploads', authenticate, publisher, validate({ query: noQuery }), async (req, res) => {
    const file = await filesService.receive({
      userId: req.auth.userId,
      purpose: 'RESEARCH_VERSION',
      contentType: req.headers['content-type'],
      contentLength: contentLengthOf(req),
      body: req,
    });
    sendUploaded(res, file);
  });

  router.get('/staff/research/documents', authenticate, publisher, validate({ query: staffListQuery }), async (req, res) => {
    const { page, pageSize, status } = req.valid.query;
    const result = await researchService.staffList({ status, page: { page, pageSize } });
    res.json(pageResponse(result.data, { page, pageSize }, result.total));
  });

  router.post('/staff/research/documents', authenticate, publisher, validate({ body: createDocumentBody }), async (req, res) => {
    const document = await researchService.createDocument({ ...staff(req), ...req.valid.body });
    res.status(201).location(`/api/v1/staff/research/documents/${document.documentId}`).json(document);
  });

  router.get('/staff/research/documents/:documentId', authenticate, publisher, validate({ params: documentParams }), async (req, res) => {
    res.json(await researchService.staffGet(req.valid.params));
  });

  router.patch(
    '/staff/research/documents/:documentId',
    authenticate,
    publisher,
    validate({ params: documentParams, body: updateDocumentBody }),
    async (req, res) => {
      res.json(await researchService.updateDocument({ ...staff(req), ...req.valid.params, ...req.valid.body }));
    },
  );

  router.post(
    '/staff/research/documents/:documentId/versions',
    authenticate,
    publisher,
    validate({ params: documentParams, body: createVersionBody }),
    async (req, res) => {
      res.status(201).json(await researchService.createVersion({ ...staff(req), ...req.valid.params, ...req.valid.body }));
    },
  );

  router.patch(
    '/staff/research/documents/:documentId/versions/:versionNo',
    authenticate,
    publisher,
    validate({ params: versionParams, body: updateVersionBody }),
    async (req, res) => {
      res.json(await researchService.updateVersion({ ...staff(req), ...req.valid.params, ...req.valid.body }));
    },
  );

  router.post(
    '/staff/research/documents/:documentId/versions/:versionNo/workflow',
    authenticate,
    publisher,
    validate({ params: versionParams, body: workflowBody }),
    async (req, res) => {
      res.json(await researchService.transition({ ...staff(req), ...req.valid.params, ...req.valid.body }));
    },
  );

  router.get(
    '/staff/research/documents/:documentId/versions/:versionNo/download',
    authenticate,
    publisher,
    validate({ params: versionParams }),
    async (req, res) => {
      await sendPdf(res, await researchService.staffDownload(req.valid.params));
    },
  );

  router.get('/staff/research/documents/:documentId/grants', authenticate, publisher, validate({ params: documentParams }), async (req, res) => {
    res.json(await researchService.listGrants(req.valid.params));
  });

  router.post(
    '/staff/research/documents/:documentId/grants',
    authenticate,
    publisher,
    validate({ params: documentParams, body: grantBody }),
    async (req, res) => {
      res.status(201).json(await researchService.grantAccess({ ...staff(req), ...req.valid.params, ...req.valid.body }));
    },
  );

  router.post(
    '/staff/research/documents/:documentId/grants/:grantId/revoke',
    authenticate,
    publisher,
    validate({ params: grantParams, body: revokeBody }),
    async (req, res) => {
      res.json(await researchService.revokeGrant({ ...staff(req), ...req.valid.params, ...req.valid.body }));
    },
  );

  router.get('/staff/research/authors', authenticate, publisher, async (_req, res) => {
    res.json(await researchService.listAuthors());
  });

  router.post('/staff/research/authors', authenticate, publisher, validate({ body: authorBody }), async (req, res) => {
    res.status(201).json(await researchService.createAuthor({ ...staff(req), ...req.valid.body }));
  });

  return router;
}
