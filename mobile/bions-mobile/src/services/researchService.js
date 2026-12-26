/** Riset (GET /research, /research/{id}; backend/docs/openapi.yaml 0.12.0). Hanya versi yang sudah terbit. */
import { request } from './apiClient';

/**
 * @typedef {{ available: boolean, sizeBytes: number|null }} ResearchFile
 * @typedef {{ versionNo: number, status: 'PUBLISHED'|'SUPERSEDED', publishedAt: string,
 *   reportingPeriod: string|null, sha256: string, file: ResearchFile }} ResearchVersion
 * @typedef {{ authorId: number, displayName: string, organization: string|null, authorType: string,
 *   role: 'LEAD'|'CO_AUTHOR'|'REVIEWER', conflictDisclosure: string }} ResearchAuthor
 * @typedef {{ documentId: number, title: string, publisher: string, documentType: string, accessClass: string,
 *   symbols: string[], currentVersion: ResearchVersion }} ResearchListItem
 * @typedef {{ documentId: number, title: string, publisher: string, documentType: string, accessClass: string,
 *   canonicalUrl: string|null, licenseReference: string, symbols: string[],
 *   currentVersion: (ResearchVersion & { authors: ResearchAuthor[], tradingIdeas: any[] }) | null,
 *   versions: ResearchVersion[] }} ResearchDocument
 */

/**
 * Riset yang boleh saya baca, terbit terbaru dulu.
 *
 * @param {{ page?: number, pageSize?: number, symbol?: string, documentType?: string|null }} query
 * @param {AbortSignal} [signal]
 * @returns {Promise<{ data: ResearchListItem[], page: number, pageSize: number, total: number }>}
 */
export async function listResearch({ page = 1, pageSize = 20, symbol, documentType } = {}, signal) {
  const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (symbol) query.set('symbol', symbol);
  if (documentType) query.set('documentType', documentType);
  const body = await request(`/research?${query.toString()}`, { signal });
  return {
    data: body?.data ?? [],
    page: body?.page ?? page,
    pageSize: body?.pageSize ?? pageSize,
    total: body?.total ?? 0,
  };
}

/**
 * Satu riset dengan versi terbarunya (penulis ada di `currentVersion.authors`). 404 RESEARCH_NOT_FOUND bila
 * ditarik atau tidak boleh dibaca.
 *
 * @param {number} documentId
 * @param {AbortSignal} [signal]
 * @returns {Promise<ResearchDocument>}
 */
export function getResearch(documentId, signal) {
  return request(`/research/${documentId}`, { signal });
}

/**
 * Isi PDF satu versi. Jawaban gagal: 409 FILE_NOT_AVAILABLE, 503 FILE_UNAVAILABLE.
 *
 * @param {number} documentId
 * @param {number} versionNo
 * @param {AbortSignal} [signal]
 * @returns {Promise<{ bytes: Uint8Array, headers: Headers }>}
 */
export function downloadResearchPdf(documentId, versionNo, signal) {
  return request(`/research/${documentId}/versions/${versionNo}/download`, {
    signal,
    binary: 'application/pdf',
    timeoutMs: 60000,
  });
}
