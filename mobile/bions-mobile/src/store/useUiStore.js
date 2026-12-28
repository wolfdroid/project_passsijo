import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { immer } from 'zustand/middleware/immer';
import { displayStorage } from '../services/secureStorage';

/**
 * Keadaan tampilan yang hanya milik HP ini (panduan v1.3 §4.3 dan §9.1). Tidak pernah dikirim ke server.
 *
 * - `isCovered`: app sedang tidak aktif, jadi saldo ditutup sementara (hooks/usePrivacyGuard). Hanya di memori. Pilihan
 *   pengguna sendiri (tombol mata) disimpan di akun: usePreferencesStore `hideBalances`.
 * - `prefs.compactRows`: baris daftar lebih rapat. Diingat di HP, juga setelah keluar.
 * - `prefs.orderNotices`: beri tahu di HP saat order terisi atau berakhir (store/orderNotices). Diingat di HP.
 *
 * Ambil satu nilai per selector, mis. `useUiStore((s) => s.isCovered)`.
 */
export const useUiStore = create(
  persist(immer((set) => ({
    isCovered: false,
    prefs: { compactRows: false, orderNotices: false },

    /** @param {boolean} isCovered */
    setCovered: (isCovered) =>
      set((state) => {
        state.isCovered = isCovered;
      }),
    /** @param {boolean} compactRows */
    setCompactRows: (compactRows) =>
      set((state) => {
        state.prefs.compactRows = compactRows;
      }),
    /** @param {boolean} orderNotices */
    setOrderNotices: (orderNotices) =>
      set((state) => {
        state.prefs.orderNotices = orderNotices;
      }),
  })), {
    name: 'bions.compactRows',
    storage: displayStorage,
    partialize: ({ prefs }) => ({ prefs }),
    merge: (saved, current) => ({
      ...current,
      prefs: { compactRows: saved?.prefs?.compactRows === true, orderNotices: saved?.prefs?.orderNotices === true },
    }),
  }),
);
