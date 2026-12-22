import { Pressable, StyleSheet, View } from 'react-native';
import { colors, radius, space } from '../../theme';
import { texts } from '../../utils/texts';
import AppText from '../atoms/AppText';

const SIDES = [
  { key: 'BUY', label: texts.sideBuy, active: colors.tealDark },
  { key: 'SELL', label: texts.sideSell, active: colors.loss },
];

/**
 * Pilih sisi order (frame I12a "Pilih sisi"): bingkai putih bergaris di atas latar canvas (sunken terlalu
 * samar di canvas), padding 4; sisi aktif terisi (Beli teal gelap, Jual merah) dengan teks putih tebal.
 * Tinggi segmen 40 + bingkai 4 + garis = 50.
 *
 * @param {object} props
 * @param {'BUY'|'SELL'} props.value
 * @param {(side: 'BUY'|'SELL') => void} props.onChange
 * @param {boolean} [props.disabled=false]
 * @returns {JSX.Element}
 */
export default function SideSwitch({ value, onChange, disabled = false }) {
  return (
    <View style={styles.frame} accessibilityRole="radiogroup" accessibilityLabel={texts.sideLabel}>
      {SIDES.map((side) => {
        const isActive = side.key === value;
        return (
          <Pressable
            key={side.key}
            onPress={() => onChange(side.key)}
            disabled={disabled || isActive}
            hitSlop={{ top: space.s4, bottom: space.s4 }}
            accessibilityRole="radio"
            accessibilityState={{ selected: isActive, disabled }}
            accessibilityLabel={side.label}
            style={({ pressed }) => [
              styles.segment,
              isActive && { backgroundColor: side.active },
              pressed && styles.pressed,
            ]}
          >
            <AppText variant={isActive ? 'bodyStrong' : 'body'} color={isActive ? colors.onPrimary : colors.textMuted}>
              {side.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    flexDirection: 'row',
    gap: space.s4,
    padding: space.s4,
    borderRadius: radius.r12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  segment: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.r8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
});
