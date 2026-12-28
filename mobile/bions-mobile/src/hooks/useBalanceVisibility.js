import { useIsFocused } from '@react-navigation/native';
import { texts } from '../i18n/texts';
import { selectHidesBalances, usePreferencesStore } from '../store/usePreferencesStore';
import { useUiStore } from '../store/useUiStore';
import { useLanguage } from '../theme';
import { useScreenShield } from './useScreenShield';

/** Menyimpan pilihan yang gagal diulang oleh usePreferencesStore.load(), jadi tidak perlu pesan di sini. */
function toggle() {
  const state = usePreferencesStore.getState();
  state.saveHideBalances(!selectHidesBalances(state)).catch(() => {});
}

/**
 * Tampilan saldo untuk semua layar yang menampilkan uang pengguna. Pilihannya disimpan di akun, seperti di web, jadi
 * tidak berubah saat pindah layar atau masuk ulang. Selama app tidak aktif saldo ditutup sementara; Android memotret app
 * sebelum sempat digambar ulang, jadi di sana layarnya dilindungi selama saldonya terbuka. Layar tanpa uang tetap bisa
 * dipotret.
 *
 * @returns {{ hidden: boolean, toggle: () => void, eye: { icon: string, label: string, onPress: () => void } }}
 *   `eye`: tombol mata untuk `rightAction` di AppHeader.
 */
export function useBalanceVisibility() {
  useLanguage();
  const isChosen = usePreferencesStore(selectHidesBalances);
  const isCovered = useUiStore((s) => s.isCovered);
  const hidden = isChosen || isCovered;
  useScreenShield(useIsFocused() && !isChosen);
  const eye = {
    icon: hidden ? 'eye-slash' : 'eye',
    label: hidden ? texts.showBalance : texts.hideBalance,
    onPress: toggle,
  };
  return { hidden, toggle, eye };
}
