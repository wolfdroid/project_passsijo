import { Pressable, StyleSheet, View } from 'react-native';
import { space, useTheme } from '../../theme';
import AppText from '../atoms/AppText';

/**
 * Judul bagian dengan keterangan atau tautan di kanannya, yang turun ke baris berikutnya bila tidak muat. Area tekan
 * tautan diperbesar ke 48 lewat hitSlop.
 *
 * @param {object} props
 * @param {string} props.title
 * @param {string} [props.linkLabel]
 * @param {() => void} [props.onPressLink]
 * @param {string} [props.meta] Teks kecil di kanan sebelum tautan (mis. "4 saham", frame I2).
 * @param {import('react').ReactNode} [props.children] Tombol di kanan (mis. tombol mata).
 * @returns {JSX.Element}
 */
export default function SectionHeader({ title, linkLabel, onPressLink, meta, children }) {
  const { colors } = useTheme();
  return (
    <View style={styles.wrapper}>
      <View style={styles.title} accessibilityRole="header">
        <AppText variant="section">{title}</AppText>
      </View>
      {meta ? (
        <AppText variant="small" color={colors.ink3}>
          {meta}
        </AppText>
      ) : null}
      {linkLabel && onPressLink ? (
        <Pressable
          onPress={onPressLink}
          hitSlop={15}
          accessibilityRole="link"
          accessibilityLabel={`${linkLabel}, ${title}`}
          style={({ pressed }) => pressed && styles.pressed}
        >
          <AppText variant="label" color={colors.ink} underline>
            {linkLabel}
          </AppText>
        </Pressable>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    paddingTop: space.s20,
    paddingBottom: space.s8,
    paddingHorizontal: space.s20,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: space.s12,
    rowGap: space.s4,
  },
  title: {
    flexShrink: 1,
  },
  pressed: {
    opacity: 0.6,
  },
});
