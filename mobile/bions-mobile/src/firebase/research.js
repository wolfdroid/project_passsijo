/** Riset contoh untuk mode Firebase. Judul dan penerbitnya sintetis; tidak ada berkas PDF yang bisa diunduh. */
import { fail } from './failure';

const TEAM = {
  authorId: 1, displayName: 'Tim Riset BIONS', organization: 'BIONS', authorType: 'EDITORIAL', role: 'LEAD',
  conflictDisclosure: 'Tidak ada kepentingan yang perlu diungkapkan.',
};
const DOCUMENTS = [
  [101, 'Membaca order limit: kapan order Anda terisi', 'EDUCATION', [], '2026-12-08T03:00:00.000Z'],
  [98, 'Pekan 30 November–4 Desember: bank memimpin, TLNK jalan di tempat', 'MARKET_BRIEF', ['BNSA', 'BMDK', 'TLNK', 'PNGN'], '2026-12-04T10:30:00.000Z'],
  [102, 'Settlement T+2: kapan saham dan uang berpindah', 'EDUCATION', [], '2026-12-02T03:00:00.000Z'],
  [103, 'BNSA: kas naik, margin masih tipis', 'COMPANY', ['BNSA'], '2026-11-27T03:00:00.000Z'],
  [97, 'TLNK: pelanggan bertambah, tagihan tidak', 'COMPANY', ['TLNK'], '2026-11-24T09:45:00.000Z'],
  [104, 'Membaca laporan keuangan dua bank: BNSA dan BMDK', 'SECTOR', ['BNSA', 'BMDK'], '2026-11-20T04:30:00.000Z'],
  [96, 'PNGN dan harga gandum: siapa yang menanggung selisihnya', 'COMPANY', ['PNGN'], '2026-11-18T09:40:00.000Z'],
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
