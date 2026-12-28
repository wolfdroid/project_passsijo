import { useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { usePreferencesStore } from '../store/usePreferencesStore';
import { useUiStore } from '../store/useUiStore';

/**
 * Tampilan saldo untuk layar yang menampilkan kekayaan pengguna (Beranda, Portofolio, Order, Detail saham). Bila
 * pengaturan "Sembunyikan saldo" menyala, saldo ditutup lagi setiap kali layarnya ditinggalkan.
 *
 * @returns {{ hidden: boolean, toggle: () => void }}
 */
export function useBalanceVisibility() {
  const isVisible = useUiStore((s) => s.balanceVisible);
  const toggle = useUiStore((s) => s.toggleBalance);

  useFocusEffect(
    useCallback(
      () => () => {
        if (usePreferencesStore.getState().hideBalances) useUiStore.getState().hideBalance();
      },
      [],
    ),
  );

  return { hidden: !isVisible, toggle };
}
