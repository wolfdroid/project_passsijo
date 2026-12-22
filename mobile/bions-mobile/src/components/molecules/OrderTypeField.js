import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { colors, minTouchSize, space } from '../../theme';
import { texts } from '../../utils/texts';
import AppText from '../atoms/AppText';
import Icon from '../atoms/Icon';
import BottomSheet from './BottomSheet';

/**
 * Satu baris kecil "Limit, berlaku hari ini" dengan tombol info yang membuka lembar penjelasan
 * (frame I5, I5b, I12a). Hanya LIMIT + DAY yang didukung, jadi bukan isian: tanpa label "Jenis order".
 *
 * @returns {JSX.Element}
 */
export default function OrderTypeField() {
  const [isOpen, setOpen] = useState(false);
  return (
    <>
      <View style={styles.row}>
        <View style={styles.flex}>
          <AppText variant="small" color={colors.textMuted}>
            {texts.orderTypeValue}
          </AppText>
        </View>
        <Pressable
          onPress={() => setOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={texts.orderTypeInfo}
          style={({ pressed }) => [styles.infoButton, pressed && styles.pressed]}
        >
          <Icon name="info" size={20} color={colors.link} />
        </Pressable>
      </View>

      <BottomSheet
        visible={isOpen}
        onClose={() => setOpen(false)}
        title={texts.orderTypeValue}
        closeLabel={texts.understood}
      >
        <AppText>{texts.orderTypeBody}</AppText>
        <AppText color={colors.textMuted}>{texts.orderTypeDetail}</AppText>
        <AppText variant="small" color={colors.textSubtle}>
          {texts.orderTypeOnly}
        </AppText>
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  flex: {
    flex: 1,
    paddingLeft: space.s4,
  },
  infoButton: {
    width: minTouchSize,
    height: minTouchSize,
    marginRight: -space.s12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.5,
  },
});
