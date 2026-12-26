import { Pressable, StyleSheet, View } from 'react-native';
import { radius, space, useTheme } from '../../theme';
import AppText from './AppText';
import Icon from './Icon';

/**
 * Chip kode saham di postingan (frame C1): latar tealTint, teks 12 tealDark.
 * Dengan `onPress` membuka Detail saham; dengan `onRemove` (penulis C4) tampil tombol hapus.
 * Area sentuh diperluas ke 48 dp lewat hitSlop.
 *
 * @param {object} props
 * @param {string} props.symbol
 * @param {() => void} [props.onPress]
 * @param {() => void} [props.onRemove]
 * @param {string} [props.accessibilityLabel]
 * @returns {JSX.Element}
 */
export default function SymbolChip({ symbol, onPress, onRemove, accessibilityLabel }) {
  const { colors, styles } = useTheme(makeStyles);
  const content = (
    <View style={styles.chip}>
      <AppText variant="caption" color={colors.primaryInk}>
        {symbol}
      </AppText>
      {onRemove ? <Icon name="x" size={14} color={colors.primaryInk} /> : null}
    </View>
  );
  const action = onRemove ?? onPress;
  if (!action) return content;
  return (
    <Pressable
      onPress={action}
      hitSlop={{ top: 12, bottom: 12, left: 4, right: 4 }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? symbol}
      style={({ pressed }) => pressed && styles.pressed}
    >
      {content}
    </Pressable>
  );
}

const makeStyles = (colors) => StyleSheet.create({
  chip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s4,
    minHeight: 24,
    paddingHorizontal: space.s12,
    paddingVertical: space.s4,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
  },
  pressed: {
    opacity: 0.6,
  },
});
