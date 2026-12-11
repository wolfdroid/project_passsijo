/**
 * Document routes (signed-in owner only; another user's account or document is always "not found").
 *
 *   GET  /api/v1/accounts/:accountId/documents?documentType=&paperRunId=&page=&pageSize=
 *        my confirmations and statements, newest first
 *   POST /api/v1/accounts/:accountId/statements      body: { "month": "2026-11", "paperRunId": 12 }
 *        asks for the statement of a finished month: 202 when a new one was queued,
 *        200 when it already existed (asking twice is harmless)
 *   GET  /api/v1/documents/:documentId               one document (status, period, SHA-256)
 *   GET  /api/v1/documents/:documentId/download      the PDF, once its status is GENERATED
 *
 * Documents are made by the worker (job document_generation), so a new one is PENDING at first.
 */
import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { pageQuerySchema, pageResponse } from '../../shared/pagination.js';
import { sendFileStream } from '../../shared/http.js';
import { idParam, safeId } from '../../shared/schemas.js';
import { DOCUMENT_TYPES } from './documents.rules.js';

const accountParams = z.object({ accountId: idParam }).strict();
const documentParams = z.object({ documentId: idParam }).strict();
const listQuery = pageQuerySchema
  .extend({ documentType: z.enum(DOCUMENT_TYPES).optional(), paperRunId: idParam.optional() })
  .strict();
const statementBody = z
  .object({
    // Years 2000-2999 only: no paper run is older, and JavaScript dates read the years 0-99 as 1900-1999.
    month: z.string().regex(/^2\d{3}-(0[1-9]|1[0-2])$/, 'Use a month like "2026-11".'),
    paperRunId: safeId.optional(),
  })
  .strict();

/** Only letters, digits, dots and dashes reach the header, so the file name needs no escaping. */
const safeFileName = (name) => name.replace(/[^A-Za-z0-9._-]/g, '_');

export function createDocumentsRouter({ documentsService, authenticate }) {
  const router = Router();

  router.get('/accounts/:accountId/documents', authenticate, validate({ params: accountParams, query: listQuery }), async (req, res) => {
    const { page, pageSize, documentType, paperRunId } = req.valid.query;
    const result = await documentsService.listDocuments({
      userId: req.auth.userId,
      accountId: req.valid.params.accountId,
      documentType,
      paperRunId,
      page: { page, pageSize },
    });
    res.json(pageResponse(result.data, { page, pageSize }, result.total));
  });

  router.post('/accounts/:accountId/statements', authenticate, validate({ params: accountParams, body: statementBody }), async (req, res) => {
    const result = await documentsService.requestStatement({ userId: req.auth.userId, accountId: req.valid.params.accountId, ...req.valid.body });
    res
      .status(result.created ? 202 : 200)
      .location(`/api/v1/documents/${result.document.documentId}`)
      .json(result.document);
  });

  router.get('/documents/:documentId', authenticate, validate({ params: documentParams }), async (req, res) => {
    res.json(await documentsService.getDocument({ userId: req.auth.userId, ...req.valid.params }));
  });

  router.get('/documents/:documentId/download', authenticate, validate({ params: documentParams }), async (req, res) => {
    const file = await documentsService.download({ userId: req.auth.userId, ...req.valid.params });
    await sendFileStream(res, file, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${safeFileName(file.fileName)}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Document-SHA256': file.sha256,
    });
  });

  return router;
}
