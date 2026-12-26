import { AppError, ERROR_CODES } from './appError.js';
import { isValidId } from '../utils/identifiers.js';
import { DOCUMENT_STATUSES, normalizeAuthorList, normalizeGrantList, normalizeKnowledge, normalizeStaffDocument, normalizeStaffDocumentPage, normalizeStoredFile } from '../utils/staffResearchContract.js';

/**
 * The seven READS of Staff Research (Batch 21f) on the staff read transport (staffReadTransport.js): the list of documents, one document with every version, the grants of a document, the authors, the scan state of an upload, the review PDF and what the assistant knows.
 * Each makes ONE GET, nothing is kept, nothing is polled (the scan state is read when the publisher asks). It does NOT use the customer Research reads (they never answer a draft, a workflow event or a grant). A failure of the transport is passed on as
 * its AppError (a 403 stays a 403 for the screen to word, a 404 too); an answer that is not what the contract promises is INVALID_RESPONSE and the text of the problem is never shown. Nothing a person wrote is put in an error.
 *
 * THE LIST asks only for the DOCUMENT statuses the contract has (DRAFT, APPROVED, WITHDRAWN); a version status (IN_REVIEW, PUBLISHED, ...) is never sent as a `status`.
 * THE REVIEW PDF: the server sends only a CLEAN file, as a download, and gives its SHA-256 in `X-Document-SHA256`. It is handed back only when it is `application/pdf`, not empty, starts with "%PDF-" and, when the browser can hash it, matches the hash
 * (the server's header, and the version's own `sha256` when the screen gives it). The file name is the app's own, never the server's. A download is never retried here.
 * @param {{ get: (path: string, options?: object) => Promise<{ data: unknown, headers?: Headers, status?: number }> }} transport services/staffReadTransport.js
 */
export function createStaffResearchApi(transport) {
  if (!transport || typeof transport.get !== 'function') throw new TypeError('createStaffResearchApi needs a staff read transport.');
  const refuse = (message) => new AppError(message, { code: ERROR_CODES.INVALID_REQUEST });
  const invalid = (message, cause) => new AppError(message ?? 'The answer could not be read.', { code: ERROR_CODES.INVALID_RESPONSE, cause });
  const read = async (path, normalize, options) => {
    const { data } = await transport.get(path, options);
    try {
      return normalize(data);
    } catch (cause) {
      throw invalid(undefined, cause);
    }
  };
  return Object.freeze({
    /** @param {{ status?: 'DRAFT' | 'APPROVED' | 'WITHDRAWN' | null, page?: number, pageSize?: number, signal?: AbortSignal }} [input] */
    listDocuments({ status = null, page = 1, pageSize = 20, signal } = {}) {
      if (status !== null && !DOCUMENT_STATUSES.includes(status)) return Promise.reject(refuse('status is not a document status.'));
      if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) return Promise.reject(refuse('page or pageSize is not valid.'));
      return read('/staff/research/documents', (data) => normalizeStaffDocumentPage(data, { page, pageSize, status }), { signal, query: { page, pageSize, ...(status === null ? {} : { status }) } });
    },
    /** @param {{ documentId: number, signal?: AbortSignal }} input */
    getDocument({ documentId, signal } = {}) {
      if (!isValidId(documentId)) return Promise.reject(refuse('documentId must be a positive whole number.'));
      return read(`/staff/research/documents/${documentId}`, (data) => normalizeStaffDocument(data, documentId), { signal });
    },
    /** @param {{ documentId: number, signal?: AbortSignal }} input */
    listGrants({ documentId, signal } = {}) {
      if (!isValidId(documentId)) return Promise.reject(refuse('documentId must be a positive whole number.'));
      return read(`/staff/research/documents/${documentId}/grants`, (data) => normalizeGrantList(data, documentId), { signal });
    },
    /** @param {{ signal?: AbortSignal }} [input] */
    listAuthors({ signal } = {}) {
      return read('/staff/research/authors', normalizeAuthorList, { signal });
    },
    /** @param {{ signal?: AbortSignal }} [input] */
    getKnowledge({ signal } = {}) {
      return read('/staff/ai/knowledge', normalizeKnowledge, { signal });
    },
    /** @param {{ fileId: number, signal?: AbortSignal }} input the scan state of an upload of THIS publisher (another person's file is 404) */
    getUpload({ fileId, signal } = {}) {
      if (!isValidId(fileId)) return Promise.reject(refuse('fileId must be a positive whole number.'));
      return read(`/uploads/${fileId}`, (data) => normalizeStoredFile(data, fileId), { signal });
    },
    /** @param {{ documentId: number, versionNo: number, expectedSha256?: string | null, signal?: AbortSignal }} input @returns {Promise<{ blob: Blob, filename: string }>} */
    async downloadReview({ documentId, versionNo, expectedSha256 = null, signal } = {}) {
      if (!isValidId(documentId) || !isValidId(versionNo)) throw refuse('The document and the version must be positive whole numbers.');
      const result = await transport.get(`/staff/research/documents/${documentId}/versions/${versionNo}/download`, { signal });
      const type = String(result.headers?.get?.('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
      if (type !== 'application/pdf') throw invalid('The server did not answer with a PDF.');
      const blob = result.data;
      if (Object.prototype.toString.call(blob) !== '[object Blob]' || !(blob.size > 0)) throw invalid('The file is empty or is not a file.');
      const served = String(result.headers?.get?.('X-Document-SHA256') ?? '').trim().toLowerCase();
      const wanted = expectedSha256 === null ? null : String(expectedSha256).toLowerCase();
      if (served !== '' && !/^[0-9a-f]{64}$/.test(served)) throw invalid('The file fingerprint is not readable.');
      if (wanted !== null && served !== '' && served !== wanted) throw invalid('The file is not the version the document described.');
      const buffer = typeof blob.arrayBuffer === 'function' ? await blob.arrayBuffer().catch(() => null) : null;
      if (buffer !== null) {
        if (new TextDecoder().decode(new Uint8Array(buffer, 0, Math.min(5, buffer.byteLength))) !== '%PDF-') throw invalid('The file is not a PDF.');
        const want = wanted ?? (served === '' ? null : served);
        if (globalThis.crypto?.subtle && want !== null) {
          const digest = [...new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', buffer))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
          if (digest !== want) throw invalid('The file does not match its SHA-256.');
        }
      }
      return { blob, filename: `BIONS-riset-tinjau-${documentId}-v${versionNo}.pdf` };
    },
  });
}
