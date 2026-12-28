import { useEffect, useRef } from 'react';
import { useIsFocused } from '@react-navigation/native';
import { refreshWait } from '../utils/refresh';
import { useAppActive } from './useAppActive';

/**
 * Memuat ulang sebuah request secara berkala selama layarnya dilihat, seperti pembaruan order di web (guide §10.3).
 *
 * - Jeda dihitung dari jawaban terakhir, jadi tidak pernah ada dua request sekaligus.
 * - Berhenti saat layar lain di depan atau app di latar belakang; begitu app kembali, data langsung dimuat ulang.
 *   (Kembali ke layar ini sudah ditangani useFocusReload.)
 * - Setelah gagal, jedanya makin panjang dan menghormati Retry-After. Data lama tetap tampil.
 *
 * @param {ReturnType<typeof import('./useRequest').useRequest>} request
 * @param {boolean} isNeeded false bila tidak ada lagi yang bisa berubah, mis. semua order selesai.
 * @param {number} [interval] Jeda dalam milidetik; bawaannya 5 detik.
 */
export function useAutoRefresh(request, isNeeded, interval) {
  const { isLoading, updatedAt, failures, error, refreshQuietly } = request;
  const isFocused = useIsFocused();
  const isActive = useAppActive();
  const wasAway = useRef(false);
  const retryAfter = error?.retryAfter;

  useEffect(() => {
    if (!isActive) {
      wasAway.current = true;
      return undefined;
    }
    if (!isNeeded || !isFocused || isLoading) return undefined;
    const wait = wasAway.current ? 0 : refreshWait(failures, retryAfter, interval);
    const timer = setTimeout(() => {
      wasAway.current = false;
      refreshQuietly();
    }, wait);
    return () => clearTimeout(timer);
  }, [isNeeded, isFocused, isActive, isLoading, updatedAt, failures, retryAfter, interval, refreshQuietly]);
}
