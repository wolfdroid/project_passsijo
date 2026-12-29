import { research as listItems } from './research.js';
import { deepFreeze } from './freeze.js';
import { RESEARCH_FILES } from './researchFiles.js';

/**
 * The FULL synthetic research documents behind GET /research, /research/{id}, /research/{id}/versions/{n} and the PDF (Batch 20b; schemas ResearchListItem, ResearchDocument, ResearchVersionDetail of backend/docs/openapi.yaml, read only).
 * The first two are the two list items of data/research.js (ids 101 and 102, the ones the Beranda card shows and the notifications point to), given versions and authors. ALL OF THIS IS SYNTHETIC: titles, publisher, authors, symbols, dates and
 * the PDF files. ASUMSI (the contract gives shapes only): which documents exist, who may read which, the version history, the authors. There is NO article text and NO summary: the contract has none, so the PDF is the article.
 * The PDFs are written in backend/scripts/research-notes/demo.js and printed by `npm run research:render` in backend/ (after a change here too: the title, date and authors stand on the first page). They talk about the prices of data/bars.js.
 * New documents get an id below 101: the staff state (researchStaffState.js) has its own from 106 up.
 *
 * Access (backend/src/modules/research/research.rules.js `mayRead`, read only): PUBLIC for any signed-in reader; ENTITLED only with an active grant (here: the demo customer has one for 103); INTERNAL for staff only. A reader who may not read
 * a document gets the same 404 as for a document that does not exist.
 *
 *   101 EDUCATION  PUBLIC     v1 (superseded), v2 (current)     two versions, a file in each
 *   102 EDUCATION  PUBLIC     v1                                one version
 *   103 COMPANY    ENTITLED   v1, v2, v3 (current), BNSA      reporting period; the demo customer holds the grant
 *   104 SECTOR     PUBLIC     v1, BNSA and BMDK
 *   105 DISCLOSURE INTERNAL   v1                                staff only
 *    98 MARKET_BRIEF PUBLIC   v1, all four stocks             the week of 30 November
 *    97 COMPANY    PUBLIC     v1, TLNK
 *    96 COMPANY    PUBLIC     v1, PNGN
 */
const AUTHOR = (authorId, displayName, authorType, role, organization = null, conflictDisclosure = 'Tidak memiliki saham yang dibahas.') => ({ authorId, displayName, organization, authorType, role, conflictDisclosure });
const TEAM = (id) => AUTHOR(id, 'Tim Riset BIONS', 'EDITORIAL', 'LEAD', 'BIONS', 'Tidak ada kepentingan yang perlu diungkapkan.');
const RINA = AUTHOR(2, 'Rina Pratama', 'INTERNAL_ANALYST', 'LEAD', 'BIONS');
const version = (versionNo, status, publishedAt, { reportingPeriod = null, authors }) => ({ versionNo, status, publishedAt, reportingPeriod, authors });
const withFiles = (document) => ({ ...document, versions: document.versions.map(({ authors, ...rest }) => ({ ...rest, file: { available: true, sizeBytes: RESEARCH_FILES[`${document.documentId}-v${rest.versionNo}`]?.sizeBytes }, authors })) });

const base = (documentId) => {
  const { currentVersion, ...rest } = listItems.find((item) => item.documentId === documentId); // the current version is DERIVED from the versions below
  void currentVersion;
  return rest;
};

export const RESEARCH_DOCUMENTS = deepFreeze([
  {
    ...base(101),
    licenseReference: 'LISENSI-SINTETIS-101',
    versions: [
      version(2, 'PUBLISHED', '2026-12-08T03:00:00Z', { authors: [TEAM(1)] }),
      version(1, 'SUPERSEDED', '2026-12-01T03:00:00Z', { authors: [TEAM(1)] }),
    ],
  },
  {
    ...base(102),
    licenseReference: 'LISENSI-SINTETIS-102',
    versions: [version(1, 'PUBLISHED', '2026-12-02T03:00:00Z', { authors: [TEAM(1), AUTHOR(2, 'Rina Pratama', 'INTERNAL_ANALYST', 'CO_AUTHOR', 'BIONS')] })],
  },
  {
    documentId: 103,
    title: 'BNSA: kas naik, margin masih tipis',
    publisher: 'Tim Riset BIONS',
    documentType: 'COMPANY',
    accessClass: 'ENTITLED',
    symbols: ['BNSA'],
    licenseReference: 'LISENSI-SINTETIS-103',
    versions: [
      version(3, 'PUBLISHED', '2026-11-27T03:00:00Z', { reportingPeriod: 'Kuartal III 2026', authors: [AUTHOR(3, 'Bima Santoso', 'EXTERNAL_ANALYST', 'LEAD', 'Mitra Riset Sintetis'), TEAM(1)] }),
      version(2, 'SUPERSEDED', '2026-11-20T03:00:00Z', { reportingPeriod: 'Kuartal III 2026', authors: [TEAM(1)] }),
      version(1, 'SUPERSEDED', '2026-11-13T03:00:00Z', { reportingPeriod: 'Kuartal II 2026', authors: [TEAM(1)] }),
    ],
  },
  {
    documentId: 104,
    title: 'Membaca laporan keuangan dua bank: BNSA dan BMDK',
    publisher: 'Tim Riset BIONS',
    documentType: 'SECTOR',
    accessClass: 'PUBLIC',
    symbols: ['BNSA', 'BMDK'],
    licenseReference: 'LISENSI-SINTETIS-104',
    versions: [version(1, 'PUBLISHED', '2026-11-20T04:30:00Z', { reportingPeriod: 'Kuartal III 2026', authors: [TEAM(1)] })],
  },
  {
    documentId: 105,
    title: 'Catatan internal pengungkapan (hanya staf)',
    publisher: 'Tim Riset BIONS',
    documentType: 'DISCLOSURE',
    accessClass: 'INTERNAL',
    symbols: [],
    licenseReference: 'LISENSI-SINTETIS-105',
    versions: [version(1, 'PUBLISHED', '2026-11-25T03:00:00Z', { authors: [TEAM(1)] })],
  },
  {
    documentId: 98,
    title: 'Pekan 30 November–4 Desember: bank memimpin, TLNK jalan di tempat',
    publisher: 'Tim Riset BIONS',
    documentType: 'MARKET_BRIEF',
    accessClass: 'PUBLIC',
    symbols: ['BNSA', 'BMDK', 'TLNK', 'PNGN'],
    licenseReference: 'LISENSI-SINTETIS-098',
    versions: [version(1, 'PUBLISHED', '2026-12-04T10:30:00Z', { authors: [TEAM(1)] })],
  },
  {
    documentId: 97,
    title: 'TLNK: pelanggan bertambah, tagihan tidak',
    publisher: 'Tim Riset BIONS',
    documentType: 'COMPANY',
    accessClass: 'PUBLIC',
    symbols: ['TLNK'],
    licenseReference: 'LISENSI-SINTETIS-097',
    versions: [version(1, 'PUBLISHED', '2026-11-24T09:45:00Z', { reportingPeriod: 'Kuartal III 2026', authors: [RINA] })],
  },
  {
    documentId: 96,
    title: 'PNGN dan harga gandum: siapa yang menanggung selisihnya',
    publisher: 'Tim Riset BIONS',
    documentType: 'COMPANY',
    accessClass: 'PUBLIC',
    symbols: ['PNGN'],
    licenseReference: 'LISENSI-SINTETIS-096',
    versions: [version(1, 'PUBLISHED', '2026-11-18T09:40:00Z', { reportingPeriod: 'Kuartal III 2026', authors: [RINA, TEAM(1)] })],
  },
].map(withFiles));

/** Who holds a grant to an ENTITLED document: the demo customer (user id 1) for 103. Nobody else. */
export const RESEARCH_GRANTS = deepFreeze({ 103: [1] });
