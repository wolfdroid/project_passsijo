import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useUiStore } from '../store/useUiStore';

/**
 * Guard privasi, dipasang sekali di atas semua layar: saldo ditutup selama app tidak aktif (background, pengalih
 * aplikasi, layar terkunci) dan kembali ke pilihan pengguna saat app dibuka lagi. Panduan v1.3 §4.3 meminta saldo tetap
 * tertutup setelah kembali; pemilik memilih perilaku web pada 28 Des 2026 (docs/UJI-ALUR.md 3a).
 */
export function usePrivacyGuard() {
  const setCovered = useUiStore((s) => s.setCovered);

  useEffect(() => {
    const change = AppState.addEventListener('change', (next) => setCovered(next !== 'active'));
    return () => change.remove();
  }, [setCovered]);
}
