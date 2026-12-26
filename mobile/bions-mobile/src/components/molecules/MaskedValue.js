import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAppActive } from '../../hooks/useAppActive';
import { texts } from '../../i18n/texts';
import { space, useTheme } from '../../theme';
import AppText from '../atoms/AppText';
import Button from '../atoms/Button';

/** Sama dengan web (frontend/src/components/molecules/MaskedValue.jsx). */
const HIDE_AFTER_MS = 30_000;

/**
 * Data masuk (nama pengguna, email) yang tertutup sampai pemiliknya menekan "Tampilkan". Tertutup lagi setelah 30 detik
 * atau saat app ditinggalkan. Nilai penuhnya tidak pernah ada di layar maupun teks pembaca layar selama tertutup.
 *
 * @param {object} props
 * @param {string} props.value Nilai penuh.
 * @param {(value: string) => string} props.mask Topengnya (utils/credentialMask).
 * @param {string} props.label Nama datanya, untuk label tombol di pembaca layar.
 * @returns {JSX.Element}
 */
export default function MaskedValue({ value, mask, label }) {
  const { styles } = useTheme(makeStyles);
  const isActive = useAppActive();
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!shown) return undefined;
    if (!isActive) {
      setShown(false);
      return undefined;
    }
    const timer = setTimeout(() => setShown(false), HIDE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [shown, isActive]);

  return (
    <View style={styles.row}>
      <AppText>{shown ? value : mask(value)}</AppText>
      <Button
        variant="link"
        title={shown ? texts.maskHide : texts.maskShow}
        accessibilityLabel={`${shown ? texts.maskHide : texts.maskShow} ${label}`}
        onPress={() => setShown((current) => !current)}
      />
    </View>
  );
}

const makeStyles = () =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: space.s4,
    },
  });
