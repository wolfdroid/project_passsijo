import * as accountService from '../services/accountService';
import * as instrumentService from '../services/instrumentService';
import { followRun } from '../store/useAccountStore';
import { jakartaDate, periodRange } from '../utils/market';
import { useRequest } from './useRequest';

/** @param {number} instrumentId */
export function useInstrument(instrumentId) {
  return useRequest((signal) => instrumentService.getInstrument(instrumentId, signal), `instrument:${instrumentId}`, {
    mayReuse: true,
  });
}

/**
 * Quote terbaru. Basi ditentukan `isStale` dari server, bukan ambang hardcode (guide §10.3).
 * @param {number} instrumentId
 * @param {number} reloadKey
 */
export function useQuote(instrumentId, reloadKey) {
  return useRequest((signal) => instrumentService.getQuote(instrumentId, signal), `quote:${instrumentId}`, {
    reloadKey,
  });
}

/**
 * Bar harian untuk periode grafik.
 * @param {number} instrumentId
 * @param {string} periodKey
 * @param {number} reloadKey
 */
export function useBars(instrumentId, periodKey, reloadKey) {
  return useRequest(
    (signal) => instrumentService.getBars(instrumentId, periodRange(periodKey), signal),
    `bars:${instrumentId}:${periodKey}`,
    { reloadKey },
  );
}

/**
 * Bar per menit dari hari bursa terakhir; hanya dimuat saat grafiknya dipilih.
 * @param {number} instrumentId
 * @param {boolean} enabled
 * @param {number} reloadKey
 */
export function useMinuteBars(instrumentId, enabled, reloadKey) {
  return useRequest((signal) => instrumentService.getMinuteBars(instrumentId, signal), `minutes:${instrumentId}`, {
    enabled,
    reloadKey,
  });
}

/** Jam dan fase bursa hari ini. Dimuat ulang saat tanggal Jakarta berganti. */
export function useTodaySession() {
  return useRequest((signal) => instrumentService.getTodaySession(signal), `session:${jakartaDate()}`, {
    mayReuse: true,
  });
}

/**
 * Posisi saham ini: jumlah dari /positions, nilai pasar dan laba belum terealisasi dari /performance.
 * Null bila tidak punya posisi.
 *
 * @param {number|null} accountId
 * @param {number} instrumentId
 * @param {number} reloadKey
 */
export function usePosition(accountId, instrumentId, reloadKey) {
  return useRequest(
    async (signal) => {
      const [positions, performance] = await Promise.all([
        accountService.getPositions(accountId, signal),
        accountService.getPerformance(accountId, signal),
      ]);
      followRun(performance);
      const position = positions.find((item) => item.instrumentId === instrumentId);
      if (!position || position.totalQuantity <= 0) return null;
      const holding = (performance.holdings ?? []).find((item) => item.instrumentId === instrumentId) ?? null;
      return { position, holding };
    },
    `position:${accountId}:${instrumentId}`,
    { enabled: accountId != null, reloadKey },
  );
}
