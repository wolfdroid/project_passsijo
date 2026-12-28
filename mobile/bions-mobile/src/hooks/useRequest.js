import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { NavigationContext } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import { readOptions, readResult } from '../query/read';
import { useAuthStore } from '../store/useAuthStore';

/**
 * Pola baca data (guide v1.3 §9.4): { data, error, isLoading, refetch, updatedAt }, ditambah `refreshQuietly` dan
 * `failures` untuk pembaruan otomatis (useAutoRefresh). Di bawahnya TanStack Query (src/query).
 *
 * - `key` adalah string primitif yang menggambarkan parameter (mis. "cash:1"); request diulang saat berubah. Layar lain
 *   dengan kunci yang sama memakai data yang sama, jadi kunci yang sama harus berarti bentuk data yang sama.
 * - `enabled` false menunda request (mis. menunggu accountId).
 * - Data lama tetap disimpan saat muat ulang gagal, supaya layar bisa menampilkan state basi
 *   ("per <jam>") alih-alih mengganti saldo dengan 0. Data yang masih tersimpan langsung tampil sambil dimuat ulang.
 * - Offline: request menunggu (`error.code` = OFFLINE) dan berjalan sendiri begitu tersambung.
 *
 * @template T
 * @param {(signal: AbortSignal) => Promise<T>} fetcher Fungsi async yang memanggil service.
 * @param {string} key
 * @param {{ enabled?: boolean, reloadKey?: number, isLocal?: boolean, isOneTime?: boolean, mayReuse?: boolean }} [options]
 *   reloadKey: naikkan untuk memuat ulang (mis. saat fokus). isLocal: dibaca dari HP, jadi juga jalan saat offline.
 *   isOneTime: jangan pakai hasil dari kunjungan sebelumnya (mis. estimasi order). mayReuse: data yang jarang berubah;
 *   yang berumur di bawah 30 detik tidak dimuat lagi.
 * @returns {{ data: T | null, error: any, isLoading: boolean, refetch: () => void, updatedAt: number | null,
 *   isSwitching: boolean, refreshQuietly: () => void, failures: number }} `refreshQuietly` memuat ulang tanpa menyalakan `isLoading`;
 *   `failures` jumlah kegagalan berturut-turut.
 */
export function useRequest(
  fetcher,
  key,
  { enabled = true, reloadKey = 0, isLocal = false, isOneTime = false, mayReuse = false } = {},
) {
  const userId = useAuthStore((s) => s.user?.userId ?? null);
  const navigation = useContext(NavigationContext);
  const isQuiet = useRef(false);
  const query = useQuery(
    readOptions({
      userId,
      key,
      fetcher,
      enabled,
      isLocal,
      isOneTime,
      isVisible: () => navigation?.isFocused() ?? true,
      isQuiet: () => isQuiet.current,
    }),
  );
  const { refetch: runQuery, errorUpdateCount } = query;

  const held = useRef({ data: null, updatedAt: null });
  if (query.data !== undefined) held.current = { data: query.data, updatedAt: query.dataUpdatedAt };

  /** Jumlah galat saat terakhir berhasil; selisihnya adalah kegagalan berturut-turut. */
  const goodAt = useRef({ key, count: errorUpdateCount });
  if (goodAt.current.key !== key || !query.error) goodAt.current = { key, count: errorUpdateCount - (query.error ? 1 : 0) };

  /** Berubah setiap kali sebuah pemuatan selesai. */
  const settled = `${query.dataUpdatedAt}/${errorUpdateCount}`;
  const [asked, setAsked] = useState({ key, settled });
  const latest = useRef({});
  latest.current = { enabled, key, settled };

  /** `isRestart`: jawaban yang sedang ditunggu mungkin lebih tua dari perubahan yang baru terjadi, jadi diganti. */
  const load = useCallback(
    (isRestart) => {
      const now = latest.current;
      if (!now.enabled) return;
      isQuiet.current = false;
      setAsked((last) => (last.key === now.key && last.settled === now.settled ? last : { key: now.key, settled: now.settled }));
      runQuery({ cancelRefetch: isRestart });
    },
    [runQuery],
  );

  const last = useRef({ key: null, reloadKey });
  useEffect(() => {
    if (!enabled) return;
    const isReload = last.current.reloadKey !== reloadKey;
    const isSame = last.current.key === key;
    last.current = { key, reloadKey };
    if (mayReuse && !isReload) return; // useQuery memuatnya sendiri bila belum ada atau sudah lama
    load(isSame && isReload);
  }, [key, enabled, reloadKey, mayReuse, load]);

  const refetch = useCallback(() => load(true), [load]);
  const refreshQuietly = useCallback(() => {
    if (!latest.current.enabled) return;
    isQuiet.current = true;
    setAsked({ key: latest.current.key, settled: null });
    runQuery();
  }, [runQuery]);

  const isAsked = asked.key !== key || asked.settled === settled;
  return {
    ...readResult(query, held.current, isAsked),
    failures: query.error ? errorUpdateCount - goodAt.current.count : 0,
    refetch,
    refreshQuietly,
  };
}
