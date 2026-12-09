/**
 * Upload routes.
 *
 *   POST /api/v1/uploads                 customer; the body is the raw file (not JSON, not a form):
 *                                        Content-Type image/png, image/jpeg, image/webp or application/pdf.
 *                                        202 with the file id; the file stays quarantined until scanned.
 *   GET  /api/v1/uploads/:fileId         the uploader: scan status of one file
 *
 * Research PDFs are uploaded by staff through POST /api/v1/staff/research/uploads (research routes),
 * which uses the same service.
 *
 * The raw body is read as a stream by the files service (never `express.raw`, which would hold the
 * whole file in memory). requireJson lets exactly these upload routes through (see app.js).
 */
import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { forbidden } from '../../shared/errors.js';
import { contentLengthOf, sendUploaded } from '../../shared/http.js';
import { idParam } from '../../shared/schemas.js';

const fileParams = z.object({ fileId: idParam }).strict();
const noQuery = z.object({}).strict();

/** The paths whose POST body is a raw file. app.js passes them to requireJson. */
export const UPLOAD_PATHS = ['/api/v1/uploads', '/api/v1/staff/research/uploads'];

export function createFilesRouter({ filesService, authenticate }) {
  const router = Router();

  router.post('/uploads', authenticate, validate({ query: noQuery }), async (req, res) => {
    if (req.auth.role !== 'CUSTOMER') throw forbidden('CUSTOMERS_ONLY', 'Only customers can upload post attachments.');
    const file = await filesService.receive({
      userId: req.auth.userId,
      purpose: 'POST_ATTACHMENT',
      contentType: req.headers['content-type'],
      contentLength: contentLengthOf(req),
      body: req,
    });
    sendUploaded(res, file);
  });

  router.get('/uploads/:fileId', authenticate, validate({ params: fileParams }), async (req, res) => {
    res.json(await filesService.getMine({ userId: req.auth.userId, ...req.valid.params }));
  });

  return router;
}
