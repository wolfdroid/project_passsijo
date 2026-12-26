import { listInstruments } from '../services/instrumentService';
import * as researchService from '../services/researchService';
import { useRequest } from './useRequest';

/** Satu halaman daftar riset (frame L1). */
export const RESEARCH_PAGE_SIZE = 20;
/** Riset di kartu "Riset terbaru" Beranda. */
const LATEST_COUNT = 3;
/** Kode saham di riset dicocokkan dengan satu halaman besar /instruments, supaya tidak mencari per kode. */
const INSTRUMENT_LOOKUP_SIZE = 100;

/**
 * Daftar riset per halaman, terbit terbaru dulu.
 * @param {number} page
 * @param {string|null} documentType Null = semua jenis.
 * @param {number} reloadKey
 */
export function useResearchList(page, documentType, reloadKey) {
  return useRequest(
    (signal) => researchService.listResearch({ page, pageSize: RESEARCH_PAGE_SIZE, documentType }, signal),
    `research:${documentType ?? 'all'}:${page}`,
    { reloadKey },
  );
}

/**
 * Riset terbit terbaru untuk kartu "Riset terbaru" di Beranda.
 * @param {number} reloadKey
 */
export function useLatestResearch(reloadKey) {
  return useRequest(
    async (signal) => (await researchService.listResearch({ page: 1, pageSize: LATEST_COUNT }, signal)).data,
    'research:latest',
    { reloadKey },
  );
}

/**
 * Detail satu riset (frame L2).
 * @param {number} documentId
 * @param {number} reloadKey
 */
export function useResearch(documentId, reloadKey) {
  return useRequest((signal) => researchService.getResearch(documentId, signal), `research:doc:${documentId}`, {
    reloadKey,
  });
}

/**
 * Saham yang disebut riset, dicari dari kodenya. Data = { [symbol]: Instrument }; kode yang tidak ada di
 * pasar simulasi tidak punya entri.
 * @param {string[]} symbols
 */
export function useInstrumentsBySymbol(symbols) {
  const key = symbols.join(',');
  return useRequest(
    async (signal) => {
      const { data } = await listInstruments({ page: 1, pageSize: INSTRUMENT_LOOKUP_SIZE }, signal);
      return Object.fromEntries(
        data.filter((item) => symbols.includes(item.symbol)).map((item) => [item.symbol, item]),
      );
    },
    `instruments:symbols:${key}`,
    { enabled: symbols.length > 0, mayReuse: true },
  );
}
