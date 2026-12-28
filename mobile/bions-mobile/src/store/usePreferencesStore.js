import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { LANGUAGES, setLanguage } from '../i18n/language';
import * as meService from '../services/meService';
import { displayStorage } from '../services/secureStorage';
import { useAuthStore } from './useAuthStore';

/**
 * Preferensi pengguna dari server (GET/PUT /me/preferences), jadi ikut ke HP lain dan ke web
 * (frontend/src/app/usePreferenceSync). Isinya tema, bahasa, ukuran teks, dan "Sembunyikan saldo".
 *
 * `hideBalances` adalah pilihan yang sama dengan tombol mata di web: yang dipilih terakhir berlaku lagi setelah masuk
 * ulang. Sampai pilihan itu terbaca (`isHideKnown`), saldo tetap tertutup; baca lewat `selectHidesBalances`.
 *
 * Tampilan (tema, bahasa, ukuran teks) langsung berganti saat dipilih, lalu disimpan; bila server menolak, kembali ke
 * nilai semula. Salinannya diingat di HP dan tetap dipakai setelah keluar. Pilihan di layar Masuk belum punya akun:
 * dicatat di `unsaved` lalu disimpan ke akun yang masuk berikutnya.
 *
 * status: 'idle' | 'loading' | 'ready' | 'error'
 */
const DISPLAY_DEFAULTS = { theme: 'SYSTEM', languageCode: 'id', textScale: 1 };
const VALID = {
  theme: (value) => ['SYSTEM', 'LIGHT', 'DARK'].includes(value),
  languageCode: (value) => LANGUAGES.includes(value),
  textScale: (value) => typeof value === 'number' && value >= 0.85 && value <= 1.5,
};
const DISPLAY_KEYS = Object.keys(DISPLAY_DEFAULTS);
const session = { status: 'idle', hideBalances: false, isHideKnown: false, isHideUnsaved: false, error: null };

/** Saldo tertutup karena pilihan pengguna, atau karena pilihannya belum terbaca. */
export const selectHidesBalances = (state) => state.hideBalances || !state.isHideKnown;

/** Hanya nilai tampilan yang dikenal; yang lain (atau rusak) diabaikan. */
function readDisplayValues(source) {
  const values = {};
  for (const key of DISPLAY_KEYS) if (VALID[key](source?.[key])) values[key] = source[key];
  return values;
}

let controller = null;
/** Naik setiap pengguna mengganti tampilan: jawaban GET yang lebih lama tidak boleh menimpanya. */
let displayChanges = 0;
/** Sama, untuk tombol mata; juga naik saat keluar, supaya pilihan yang masih antre tidak terkirim ke akun berikutnya. */
let hideChanges = 0;
let lastHideSave = Promise.resolve();

export const usePreferencesStore = create(persist((set, get) => {
  /** Bahasa diganti sebelum `set`, supaya layar yang digambar ulang membaca teks yang baru. */
  function show(display, unsaved = get().unsaved) {
    setLanguage(display.languageCode ?? get().languageCode);
    set({ ...display, unsaved });
  }

  return {
    ...session,
    ...DISPLAY_DEFAULTS,
    /** Pilihan tampilan yang belum tersimpan di akun. */
    unsaved: {},

    /** Tampilan terakhir di HP ini; dipanggil sekali sebelum layar pertama digambar (App.js). */
    restoreDisplay: () => {
      usePreferencesStore.persist.rehydrate();
      setLanguage(get().languageCode);
    },

    load: async () => {
      controller?.abort();
      const current = new AbortController();
      controller = current;
      const startedAt = displayChanges;
      const hideStartedAt = hideChanges;
      const wasHideUnsaved = get().isHideUnsaved;
      set({ status: 'loading', error: null });
      try {
        const preferences = await meService.getPreferences(current.signal);
        if (current !== controller) return;
        set({ status: 'ready', error: null });
        if (get().isHideUnsaved) get().saveHideBalances(get().hideBalances).catch(() => {}); // gagal tadi, atau masih dikirim
        else if (!wasHideUnsaved && hideStartedAt === hideChanges) {
          set({ hideBalances: Boolean(preferences.hideBalances), isHideKnown: true });
        }
        if (startedAt !== displayChanges) return;
        const { unsaved } = get();
        show({ ...readDisplayValues(preferences), ...unsaved });
        if (Object.keys(unsaved).length === 0) return;
        await meService.updatePreferences(unsaved, current.signal);
        if (current === controller && startedAt === displayChanges) show({}, {});
      } catch (failure) {
        if (failure.name === 'AbortError' || current !== controller) return;
        // Preferensi sudah terbaca, hanya pilihan dari layar Masuk yang belum tersimpan: dicoba lagi saat dimuat ulang.
        if (get().status === 'ready') return;
        set({ status: 'error', error: failure });
      }
    },

    /**
     * Ganti tema, bahasa, atau ukuran teks. Berlaku saat itu juga; dikembalikan bila server menolak.
     *
     * @param {Partial<{ theme: 'SYSTEM'|'LIGHT'|'DARK', languageCode: 'id'|'en', textScale: number }>} changes
     * @throws {import('../services/apiClient').ApiError}
     */
    saveDisplay: async (changes) => {
      const state = get();
      const before = Object.fromEntries(Object.keys(changes).map((key) => [key, state[key]]));
      displayChanges += 1;
      if (useAuthStore.getState().status !== 'signedIn') {
        show(changes, { ...state.unsaved, ...changes });
        return;
      }
      show(changes);
      try {
        await meService.updatePreferences(changes);
      } catch (failure) {
        // Hanya yang masih bernilai pilihan ini; pilihan yang lebih baru tidak ikut dibatalkan.
        const undo = Object.fromEntries(Object.entries(before).filter(([key]) => get()[key] === changes[key]));
        show(undo);
        throw failure;
      }
    },

    /**
     * Tutup atau buka saldo (tombol mata dan Pengaturan). Berlaku saat itu juga, lalu disimpan ke akun; bila gagal,
     * pilihannya tetap dipakai dan dikirim lagi saat preferensi dimuat berikutnya. Dikirim satu per satu dan hanya
     * pilihan terakhir, karena dua permintaan yang berbarengan bisa sampai terbalik.
     *
     * @param {boolean} hideBalances
     * @throws {import('../services/apiClient').ApiError}
     */
    saveHideBalances: (hideBalances) => {
      hideChanges += 1;
      const mine = hideChanges;
      set({ hideBalances, isHideKnown: true, isHideUnsaved: true });
      lastHideSave = lastHideSave.catch(() => {}).then(async () => {
        if (mine !== hideChanges) return;
        const saved = await meService.updatePreferences({ hideBalances });
        if (mine === hideChanges) set({ hideBalances: Boolean(saved.hideBalances), isHideUnsaved: false });
      });
      return lastHideSave;
    },

    /** Saat keluar: data akun dilupakan, tampilan tetap (layar Masuk memakai bahasa dan tema yang sama). */
    reset: () => {
      controller?.abort();
      controller = null;
      hideChanges += 1;
      set(session);
    },
  };
}, {
  name: 'bions.display',
  storage: displayStorage,
  skipHydration: true, // restoreDisplay() yang membacanya
  partialize: ({ theme, languageCode, textScale, unsaved }) => ({ theme, languageCode, textScale, unsaved }),
  merge: (saved, current) => ({ ...current, ...readDisplayValues(saved), unsaved: readDisplayValues(saved?.unsaved) }),
}));

useAuthStore.subscribe((state, previous) => {
  if (previous.status !== 'signedIn') return;
  if (state.status !== 'signedIn' || state.user?.userId !== previous.user?.userId) usePreferencesStore.getState().reset();
});
