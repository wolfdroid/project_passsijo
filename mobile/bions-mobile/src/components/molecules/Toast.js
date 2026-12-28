import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { radius, space, useTheme } from '../../theme';
import AppText from '../atoms/AppText';
import Appear from '../atoms/Appear';
import Icon from '../atoms/Icon';

const DURATION_MS = 3000;

/**
 * Toast konfirmasi (komponen "Umpan balik/Toast"): latar ink/900, ikon centang, teks putih.
 * Hilang sendiri setelah 3 detik; diumumkan ke pembaca layar.
 *
 * @param {object} props
 * @param {string|null} props.message Null menyembunyikan toast.
 * @param {() => void} props.onHide
 * @returns {JSX.Element | null}
 */
export default function Toast({ message, onHide }) {
  const { colors, styles } = useTheme(makeStyles);
  useEffect(() => {
    if (!message) return undefined;
    const timer = setTimeout(onHide, DURATION_MS);
    return () => clearTimeout(timer);
  }, [message, onHide]);

  if (!message) return null;
  return (
    <Appear key={message} style={styles.toast} accessibilityLiveRegion="polite" accessibilityRole="alert">
      <Icon name="check-circle" size={20} color={colors.panel} />
      <View style={styles.flex}>
        <AppText variant="small" color={colors.panel}>
          {message}
        </AppText>
      </View>
    </Appear>
  );
}

const makeStyles = (colors) => StyleSheet.create({
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s12,
    paddingVertical: space.s12,
    paddingHorizontal: space.s16,
    borderRadius: radius.r12,
    backgroundColor: colors.ink,
  },
  flex: {
    flex: 1,
  },
});
