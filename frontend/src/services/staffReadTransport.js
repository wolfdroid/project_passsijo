import { AppError, ERROR_CODES } from './appError.js';

/**
 * The Staff READ boundary (Batch 21b): a transport that can only GET the staff operations on this list, with exactly the query they take, and nothing else. It is built on top of the app transport (Bearer, refresh on TOKEN_EXPIRED,
 * one replay of a read) but it is NOT the customer read transport (that one refuses every /staff path), and it is NOT a generic client: no method other than GET, no path that is not in the list, no header, no body, no option except
 * `signal` and the listed query. There is no write here (the staff ops write boundary is services/staffOpsWriteTransport.js, with its own closed list of two).
 *
 * Every staff read is a new, reviewed line and a test. Since Batch 21c the list holds the three reads of Staff Operations (the grants are the server's decision; this list does not grant anything):
 *   opsStatus        GET /staff/ops/status             TRADING_OPS, SECURITY_OPS or ADMIN
 *   serviceControls  GET /staff/ops/service-controls   TRADING_OPS, AI_OPS, SECURITY_OPS or ADMIN
 *   deadOutbox       GET /staff/ops/outbox/dead        TRADING_OPS, SECURITY_OPS or ADMIN        query: page, pageSize
 *
 * Batch 21d added the two reads of Staff Support (SUPPORT or ADMIN):
 *   supportCases     GET /staff/support/cases          query: scope, page, pageSize
 *   supportCase      GET /staff/support/cases/{id}     the case with its INTERNAL notes
 *
 * Batch 21e added the four reads of Staff Moderation (MODERATOR only; ADMIN is not enough):
 *   moderationQueue           GET /staff/moderation/queue                                          query: page, pageSize
 *   moderationRevision        GET /staff/moderation/revisions/{postRevisionId}                     the revision with its reports, flags and decisions
 *   moderationRestrictions    GET /staff/moderation/users/{userId}/restrictions
 *   moderationAttachment      GET /staff/moderation/revisions/{postRevisionId}/attachments/{attachmentId}   a FILE (`binary`: read as a Blob, for a download only)
 *
 * Batch 21f added the six reads of Staff Research (RESEARCH_PUBLISHER only; ADMIN is not enough):
 *   researchDocuments         GET /staff/research/documents                                        query: page, pageSize, status (the DOCUMENT's: DRAFT, APPROVED, WITHDRAWN)
 *   researchDocument          GET /staff/research/documents/{documentId}                            every version, author, idea and workflow event
 *   researchGrants            GET /staff/research/documents/{documentId}/grants
 *   researchAuthors           GET /staff/research/authors
 *   researchReview            GET /staff/research/documents/{documentId}/versions/{versionNo}/download   a FILE (`binary`: read as a Blob, for a download only)
 *   researchUploadStatus      GET /uploads/{fileId}                                                 the scan state of MY upload: the ONE read outside /staff (the backend only asks to be signed in and to own the file)
 *
 *   assistantKnowledge        GET /staff/ai/knowledge                                               the lessons of the AI assistant, and why some are held back (RESEARCH_PUBLISHER, who write them)
 *
 * Nothing is planned beyond this list in this file.
 */
export const STAFF_READ_OPERATIONS = Object.freeze([
  Object.freeze({ name: 'opsStatus', pattern: /^\/staff\/ops\/status$/, query: Object.freeze([]) }),
  Object.freeze({ name: 'serviceControls', pattern: /^\/staff\/ops\/service-controls$/, query: Object.freeze([]) }),
  Object.freeze({ name: 'deadOutbox', pattern: /^\/staff\/ops\/outbox\/dead$/, query: Object.freeze(['page', 'pageSize']) }),
  Object.freeze({ name: 'supportCases', pattern: /^\/staff\/support\/cases$/, query: Object.freeze(['scope', 'page', 'pageSize']) }),
  Object.freeze({ name: 'supportCase', pattern: /^\/staff\/support\/cases\/[1-9]\d{0,15}$/, query: Object.freeze([]) }),
  Object.freeze({ name: 'moderationQueue', pattern: /^\/staff\/moderation\/queue$/, query: Object.freeze(['page', 'pageSize']) }),
  Object.freeze({ name: 'moderationRevision', pattern: /^\/staff\/moderation\/revisions\/[1-9]\d{0,15}$/, query: Object.freeze([]) }),
  Object.freeze({ name: 'moderationRestrictions', pattern: /^\/staff\/moderation\/users\/[1-9]\d{0,15}\/restrictions$/, query: Object.freeze([]) }),
  Object.freeze({ name: 'moderationAttachment', pattern: /^\/staff\/moderation\/revisions\/[1-9]\d{0,15}\/attachments\/[1-9]\d{0,15}$/, query: Object.freeze([]), binary: true }),
  Object.freeze({ name: 'researchDocuments', pattern: /^\/staff\/research\/documents$/, query: Object.freeze(['page', 'pageSize', 'status']) }),
  Object.freeze({ name: 'researchDocument', pattern: /^\/staff\/research\/documents\/[1-9]\d{0,15}$/, query: Object.freeze([]) }),
  Object.freeze({ name: 'researchGrants', pattern: /^\/staff\/research\/documents\/[1-9]\d{0,15}\/grants$/, query: Object.freeze([]) }),
  Object.freeze({ name: 'researchAuthors', pattern: /^\/staff\/research\/authors$/, query: Object.freeze([]) }),
  Object.freeze({ name: 'researchReview', pattern: /^\/staff\/research\/documents\/[1-9]\d{0,15}\/versions\/[1-9]\d{0,15}\/download$/, query: Object.freeze([]), binary: true }),
  Object.freeze({ name: 'researchUploadStatus', pattern: /^\/uploads\/[1-9]\d{0,15}$/, query: Object.freeze([]) }),
  Object.freeze({ name: 'assistantKnowledge', pattern: /^\/staff\/ai\/knowledge$/, query: Object.freeze([]) }),
]);

const refuse = (message) => new AppError(message, { code: ERROR_CODES.INVALID_REQUEST });

/**
 * @param {{ get: Function }} transport the app transport (services/authServices.js getAuthTransport)
 * @param {ReadonlyArray<{ name: string, pattern: RegExp, query: ReadonlyArray<string> }>} [operations] replace in tests only
 */
export function createStaffReadTransport(transport, operations = STAFF_READ_OPERATIONS) {
  if (!transport || typeof transport.get !== 'function') throw new TypeError('createStaffReadTransport needs a transport with get.');
  return Object.freeze({
    /**
     * @param {string} path an absolute staff path of the list, no query string, no encoded or odd characters
     * @param {{ signal?: AbortSignal, query?: Record<string, string | number> }} [options]
     */
    get(path, { signal, query, ...unexpected } = {}) {
      if (Object.keys(unexpected).length > 0) throw refuse('A staff read takes only a signal and its query.');
      if (typeof path !== 'string' || path.length > 200 || /[^A-Za-z0-9/_-]/.test(path)) throw refuse('Not a staff read path.');
      const operation = operations.find((item) => item.pattern.test(path));
      if (!operation) throw refuse('Not a staff read that this app makes.');
      const keys = Object.keys(query ?? {});
      if (keys.some((key) => !operation.query.includes(key))) throw refuse('A query the staff read does not take.');
      for (const key of keys) {
        if (!['string', 'number'].includes(typeof query[key]) || (typeof query[key] === 'number' && !Number.isSafeInteger(query[key]))) throw refuse('A query value that is not text or a whole number.');
      }
      return transport.get(path, { signal, ...(keys.length > 0 ? { query } : {}), auth: 'bearer', ...(operation.binary === true ? { parseAs: 'blob' } : {}) });
    },
  });
}
