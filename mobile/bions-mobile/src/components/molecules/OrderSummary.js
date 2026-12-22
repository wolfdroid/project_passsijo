import { StyleSheet, View } from 'react-native';
import { colors, radius, space } from '../../theme';
import { formatRupiah } from '../../utils/money';
import { texts } from '../../utils/texts';
import AppText from '../atoms/AppText';

/**
 * Ringkasan form order (frame I5/I12a "Ringkasan", S6): nilai order dan satu catatan. Dana yang tersedia
 * (daya beli atau saham yang bisa dijual) sudah tampil di bawah isian Jumlah, jadi tidak diulang di sini.
 * Biaya tidak dihitung di app (tarif tidak boleh di-hardcode, guide §13.4); angkanya ada di Tinjau.
 *
 * @param {object} props
 * @param {'BUY'|'SELL'} [props.side='BUY']
 * @param {string|null} props.value Nilai order = lembar × harga limit.
 * @param {boolean} props.isOverLimit Nilai melebihi daya beli atau batas: angka merah + pesan di isian Jumlah.
 * @returns {JSX.Element}
 */
export default function OrderSummary({ side = 'BUY', value, isOverLimit }) {
  const shown = formatRupiah(value) ?? formatRupiah('0.00');
  return (
    <View style={styles.wrapper}>
      <View style={styles.card} accessible accessibilityLabel={`${texts.orderValue}: ${shown}`}>
        <View style={styles.label}>
          <AppText color={colors.textSubtle}>{texts.orderValue}</AppText>
        </View>
        <AppText variant="bodyStrong" align="right" tabular color={isOverLimit ? colors.loss : colors.text}>
          {shown}
        </AppText>
      </View>
      <View style={styles.note}>
        <AppText variant="caption" color={colors.textSubtle}>
          {side === 'SELL' ? texts.sellHoldNote : texts.holdNote}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: space.s8,
  },
  card: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s12,
    paddingHorizontal: space.s16,
    borderRadius: radius.r16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  label: {
    flex: 1,
  },
  note: {
    paddingHorizontal: space.s4,
  },
});
