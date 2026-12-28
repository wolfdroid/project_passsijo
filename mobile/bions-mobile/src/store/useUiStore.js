import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { immer } from 'zustand/middleware/immer';
import { displayStorage } from '../services/secureStorage';
import { useAuthStore } from './useAuthStore';
import { usePreferencesStore } from './usePreferencesStore';

/**
 * Keadaan tampilan yang hanya milik HP ini (panduan v1.3 §4.3 dan §9.1). Tidak pernah dikirim ke server.
 *
 * - `balanceVisible`: saldo sedang dibuka, untuk Beranda, Portofolio, Order, dan Detail saham. Hanya di memori:
 *   selalu mulai tertutup, dan hanya pengguna yang membukanya (tombol mata atau ketuk dua kali di kartu saldo). Tertutup lagi saat
 *   app tidak aktif (hooks/usePrivacyGuard), saat keluar atau berganti pengguna, dan saat pengaturan "Sembunyikan
 *   saldo" dinyalakan. Jawaban server yang datang belakangan tidak pernah membuka saldo.
 * - `prefs.compactRows`: baris daftar lebih rapat. Diingat di HP, juga setelah keluar.
 * - `prefs.orderNotices`: beri tahu di HP saat order terisi atau berakhir (store/orderNotices). Diingat di HP.
 *
 * Ambil satu nilai per selector, mis. `useUiStore((s) => s.balanceVisible)`.
 */
export const useUiStore = create(
  persist(immer((set) => ({
    balanceVisible: false,
    prefs: { compactRows: false, orderNotices: false },

    toggleBalance: () =>
      set((state) => {
        state.balanceVisible = !state.balanceVisible;
      }),
    hideBalance: () =>
      set((state) => {
        state.balanceVisible = false;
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

const { hideBalance } = useUiStore.getState();

useAuthStore.subscribe((state, previous) => {
  if (state.status !== previous.status || state.user?.userId !== previous.user?.userId) hideBalance();
});

usePreferencesStore.subscribe((state, previous) => {
  if (state.hideBalances && !previous.hideBalances) hideBalance();
});
