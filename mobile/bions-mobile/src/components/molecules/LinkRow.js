import { Pressable, StyleSheet, View } from 'react-native';
import { colors, radius, space } from '../../theme';
import AppText from '../atoms/AppText';
import Icon from '../atoms/Icon';

/**
 * Kartu baris yang membuka layar atau lembar lain (mis. "Aturan perdagangan", frame I3b): ikon opsional,
 * judul 15, keterangan 13, panah kanan 20. Tinggi minimal 76.
 *
 * @param {object} props
 * @param {string} props.title
 * @param {string} [props.subtitle]
 * @param {() => void} props.onPress
 * @param {string} [props.icon] Ikon di kotak teal lembut di kiri.
 * @returns {JSX.Element}
 */
export default function LinkRow({ title, subtitle, onPress, icon }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {icon ? (
        <View style={styles.icon}>
          <Icon name={icon} size={20} color={colors.tealDark} />
        </View>
      ) : null}
      <View style={styles.text}>
        <AppText variant="bodyStrong">{title}</AppText>
        {subtitle ? (
          <AppText variant="small" color={colors.textSubtle}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      <Icon name="caret-right" size={20} color={colors.textSubtle} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s12,
    marginHorizontal: space.s20,
    paddingVertical: space.s16,
    paddingHorizontal: space.s16,
    borderRadius: radius.r16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  icon: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.r12,
    backgroundColor: colors.tealTint,
  },
  pressed: {
    backgroundColor: colors.canvas,
  },
  text: {
    flex: 1,
    gap: space.s4,
  },
});
