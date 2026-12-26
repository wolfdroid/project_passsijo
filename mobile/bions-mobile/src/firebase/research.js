/** Riset contoh untuk mode Firebase. Judul dan penerbitnya sintetis; tidak ada berkas PDF yang bisa diunduh. */
import { fail } from './failure';

const TEAM = {
  authorId: 1, displayName: 'Tim Riset BIONS', organization: 'BIONS', authorType: 'EDITORIAL', role: 'LEAD',
  conflictDisclosure: 'Tidak ada kepentingan yang perlu diungkapkan.',
};
const DOCUMENTS = [
  [101, 'Membaca order limit: kapan order Anda terisi', 'EDUCATION', [], '2026-12-08T03:00:00.000Z'],
  [102, 'Settlement T+2: kapan saham dan uang berpindah', 'EDUCATION', [], '2026-12-02T03:00:00.000Z'],
  [103, 'BNSA: kas naik, margin masih tipis', 'COMPANY', ['BNSA'], '2026-11-28T03:00:00.000Z'],
  [104, 'Sektor sintetis: membaca laporan keuangan BNSA dan BMDK', 'SECTOR', ['BNSA', 'BMDK'], '2026-11-20T03:00:00.000Z'],
].map(([documentId, title, documentType, symbols, publishedAt]) => ({
  documentId, title, publisher: 'Tim Riset BIONS', documentType, accessClass: 'PUBLIC', symbols,
  currentVersion: { versionNo: 1, status: 'PUBLISHED', publishedAt, reportingPeriod: null, sha256: '', file: { available: false, sizeBytes: null } },
}));

export const listResearch = ({ symbol, documentType }) =>
  DOCUMENTS.filter((item) => (!symbol || item.symbols.includes(symbol)) && (!documentType || item.documentType === documentType));

export function readResearch(documentId) {
  const found = DOCUMENTS.find((item) => item.documentId === documentId) ?? fail(404, 'RESEARCH_NOT_FOUND');
  return {
    ...found, canonicalUrl: null, licenseReference: `LISENSI-SINTETIS-${documentId}`, versions: [found.currentVersion],
    currentVersion: { ...found.currentVersion, authors: [TEAM], tradingIdeas: [] },
  };
}
