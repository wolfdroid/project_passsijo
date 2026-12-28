import { useState } from 'react';
import { StyleSheet } from 'react-native';
import Animated from 'react-native-reanimated';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { radius, useTheme } from '../../theme';
import { EASE, TIME } from '../../theme/motion';

/**
 * Tanda kecil di kiri nilai yang baru berganti, lalu memudar (ChangeMark di web). Nilainya sendiri digambar pemanggil,
 * langsung dan utuh. Nilai pertama, yang sama, dan yang kosong tidak ditandai. Beri `key` berisi identitasnya (kode saham)
 * supaya saham lain tidak dianggap perubahan.
 *
 * @param {object} props
 * @param {string|number|null|undefined} props.value
 * @param {boolean} [props.paused=false] Data lama: tidak dibandingkan sampai data baru datang.
 * @returns {JSX.Element | null}
 */
export default function ChangeMark({ value, paused = false }) {
  const { colors } = useTheme();
  const isReduced = useReduceMotion();
  const [seen, setSeen] = useState({ value: null, changes: 0 });
  if (!paused && value != null && value !== seen.value) {
    setSeen({ value, changes: seen.value === null ? 0 : seen.changes + 1 });
  }
  if (isReduced || seen.changes === 0) return null;
  return <Animated.View key={seen.changes} pointerEvents="none" style={[styles.mark, { backgroundColor: colors.primary }]} />;
}

const styles = StyleSheet.create({
  /** Di luar susunan, jadi tidak menggeser apa pun. */
  mark: {
    position: 'absolute',
    top: 2,
    bottom: 2,
    left: -8,
    width: 4,
    borderRadius: radius.pill,
    opacity: 0,
    animationName: { from: { opacity: 1 }, to: { opacity: 0 } },
    animationDuration: TIME.accent,
    animationTimingFunction: EASE.out,
  },
});
