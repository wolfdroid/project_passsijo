import { StyleSheet, View } from 'react-native';
import { minTouchSize, radius, space, useTheme } from '../../theme';
import AppText from '../atoms/AppText';
import PressFace from '../atoms/PressFace';

/**
 * Satu pilihan radio.
 * - `plain` (frame C3 "Laporkan postingan"): lingkaran + teks, baris setinggi 48.
 * - `card` (frame A4 "Profil risiko"): kotak bergaris; terpilih = garis tebal teal + latar tealTint + radio terisi.
 *
 * @param {object} props
 * @param {string} props.label
 * @param {boolean} props.selected
 * @param {() => void} props.onPress
 * @param {'plain'|'card'} [props.variant='plain']
 * @param {boolean} [props.disabled=false]
 * @returns {JSX.Element}
 */
export default function RadioRow({ label, selected, onPress, variant = 'plain', disabled = false }) {
  const { colors, styles } = useTheme(makeStyles);
  const isCard = variant === 'card';
  return (
    <PressFace
      flat
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled }}
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.row,
        isCard && styles.card,
        isCard && selected && styles.cardSelected,
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.circle, selected && styles.circleSelected]}>
        {selected ? <View style={styles.dot} /> : null}
      </View>
      <View style={styles.text}>
        <AppText color={disabled ? colors.ink3 : colors.ink}>{label}</AppText>
      </View>
    </PressFace>
  );
}

const makeStyles = (colors) => StyleSheet.create({
  row: {
    minHeight: minTouchSize,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s12,
  },
  card: {
    minHeight: 56,
    paddingVertical: space.s12,
    paddingHorizontal: space.s16,
    borderWidth: 1,
    borderColor: colors.ink3,
    borderRadius: radius.r12,
    backgroundColor: colors.panel,
  },
  cardSelected: {
    borderWidth: 2,
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  pressed: {
    opacity: 0.7,
  },
  circle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.ink3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleSelected: {
    borderColor: colors.primary,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.primary,
  },
  text: {
    flex: 1,
  },
});
