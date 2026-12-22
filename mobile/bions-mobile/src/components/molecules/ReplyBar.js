import { Pressable, StyleSheet, View } from 'react-native';
import { colors, minTouchSize, radius, space } from '../../theme';
import { texts } from '../../utils/texts';
import AppText from '../atoms/AppText';

/**
 * Frame C2 "Tulis balasan": kolom kapsul 48 yang menempel di bawah Detail postingan, dengan garis atas.
 * Bukan kolom ketik sungguhan: ketukan membuka layar tulis balasan.
 *
 * @param {{ onPress: () => void }} props
 * @returns {JSX.Element}
 */
export default function ReplyBar({ onPress }) {
  return (
    <View style={styles.bar}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={texts.writeReply}
        style={({ pressed }) => [styles.field, pressed && styles.pressed]}
      >
        <AppText color={colors.textSubtle}>{texts.writeReply}</AppText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    paddingVertical: space.s8,
    paddingHorizontal: space.s20,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    backgroundColor: colors.surface,
  },
  field: {
    minHeight: minTouchSize,
    justifyContent: 'center',
    paddingHorizontal: space.s16,
    borderRadius: radius.pill,
    backgroundColor: colors.canvas,
  },
  pressed: {
    opacity: 0.7,
  },
});
