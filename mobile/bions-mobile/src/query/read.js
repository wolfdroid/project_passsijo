/** Bagian useRequest yang tidak bergantung pada React, supaya bisa diuji: opsi query dan terjemahan hasilnya. */
import { ApiError } from '../services/apiClient';
import { shouldRetryRead } from './queryClient';

/** Pembacaan yang menunggu jaringan. Satu objek yang sama, supaya layar tidak digambar ulang terus. */
const OFFLINE = new ApiError({ code: 'OFFLINE' });

/**
 * Kunci cache: pengguna, jenis data, lalu parameternya. Awalannya dipakai refreshAfter().
 * @param {number|null} userId
 * @param {string} key mis. "cash:501"
 */
export const readKey = (userId, key) => [userId, key.split(':')[0], key];

/**
 * @param {object} input
 * @param {number|null} input.userId
 * @param {string} input.key
 * @param {(signal: AbortSignal) => Promise<any>} input.fetcher
 * @param {boolean} input.enabled
 * @param {boolean} input.isLocal Dibaca dari HP, bukan dari jaringan.
 * @param {boolean} input.isOneTime Tidak disimpan setelah layarnya ditutup.
 * @param {() => boolean} input.isVisible Layar pemakainya sedang di depan.
 * @param {() => boolean} input.isQuiet Pembaruan berkala: punya jeda sendiri (useAutoRefresh), jadi tidak diulang di sini.
 */
export function readOptions({ userId, key, fetcher, enabled, isLocal, isOneTime, isVisible, isQuiet }) {
  return {
    queryKey: readKey(userId, key),
    queryFn: async ({ signal }) => (await fetcher(signal)) ?? null,
    enabled,
    retry: (failures, error) => !isLocal && !isQuiet() && shouldRetryRead(failures, error),
    networkMode: isLocal ? 'always' : 'online',
    // Layar lain memuat ulang sendiri saat dibuka lagi (useFocusReload).
    refetchOnWindowFocus: isVisible,
    refetchOnReconnect: isVisible,
    structuralSharing: false,
    ...(isLocal || isOneTime ? { gcTime: 0 } : null),
  };
}

/**
 * Hasil query dalam bentuk yang dipakai layar.
 *
 * @param {import('@tanstack/react-query').QueryObserverResult} query
 * @param {{ data: any, updatedAt: number|null }} held Data terakhir yang berhasil dimuat hook ini, juga untuk
 *   parameter sebelumnya.
 * @param {boolean} isAsked Pemuatan ini diminta layar (bukan pembaruan diam-diam).
 * `isSwitching`: yang tampil masih milik parameter sebelumnya (halaman atau pilihan lain) sementara yang baru dimuat.
 */
export function readResult(query, held, isAsked) {
  const isPaused = query.fetchStatus === 'paused';
  const isFetching = query.fetchStatus === 'fetching';
  return {
    data: held.data,
    updatedAt: held.updatedAt,
    error: isPaused ? OFFLINE : (query.error ?? null),
    isLoading: isFetching && (isAsked || query.data === undefined),
    isSwitching: isFetching && query.data === undefined && held.data !== null,
  };
}
