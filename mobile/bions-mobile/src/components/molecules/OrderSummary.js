import { StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { largeTextRow, radius, space, useTheme } from '../../theme';
import { formatRupiah, HIDDEN_MONEY } from '../../utils/money';
import AppText from '../atoms/AppText';
import Skeleton from '../atoms/Skeleton';
import OrderTypeField from './OrderTypeField';

/**
 * Ringkasan form order (frame I5/I12a "Ringkasan", S6): jenis order, daya beli (Beli) atau saham yang bisa dijual
 * (Jual), nilai order, estimasi biaya.
 * Biaya tidak dihitung di app (tarif tidak boleh di-hardcode, guide §13.4); angkanya ada di Tinjau.
 *
 * @param {object} props
 * @param {'BUY'|'SELL'} [props.side='BUY']
 * @param {string|null} [props.buyingPower] Beli.
 * @param {string|null} [props.sellableText] Jual: mis. "10 lot (settled)"; null bila belum dimuat.
 * @param {boolean} props.isLoading Daya beli atau saham yang bisa dijual belum datang.
 * @param {string|null} props.value Nilai order = lembar × harga limit.
 * @param {boolean} props.isOverLimit Nilai melebihi daya beli atau batas: angka merah + pesan di isian Jumlah.
 * @param {boolean} [props.hidden=false] Daya beli disembunyikan; nilai order yang sedang diisi tetap terbaca.
 * @returns {JSX.Element}
 */
export default function OrderSummary({ side = 'BUY', buyingPower, sellableText, isLoading, value, isOverLimit, hidden = false }) {
  const { colors, styles } = useTheme(makeStyles);
  const isSell = side === 'SELL';
  return (
    <View style={styles.wrapper}>
      <View style={styles.card}>
        <OrderTypeField />
        {isSell ? (
          <Row label={texts.sellableLabel} value={sellableText ?? texts.notAvailable} isLoading={isLoading} />
        ) : (
          <Row
            label={texts.buyingPower}
            value={hidden ? HIDDEN_MONEY : (formatRupiah(buyingPower) ?? texts.notAvailable)}
            spoken={hidden ? texts.balanceHidden : undefined}
            isLoading={isLoading}
          />
        )}
        <View style={styles.valueRow}>
          <Row
            label={texts.orderValue}
            value={formatRupiah(value) ?? formatRupiah('0.00')}
            strong
            color={isOverLimit ? colors.loss : colors.ink}
          />
        </View>
        <Row label={texts.feeEstimate} value={texts.feeAtReview} color={colors.ink3} />
      </View>
      <View style={styles.note}>
        <AppText variant="caption" color={colors.ink3}>
          {isSell ? texts.sellHoldNote : texts.holdNote}
        </AppText>
      </View>
    </View>
  );
}

function Row({ label, value, spoken = value, isLoading = false, strong = false, color }) {
  const { colors, styles, layoutScale } = useTheme(makeStyles);
  const isLarge = layoutScale > 1.1;
  return (
    <View style={[styles.row, isLarge && largeTextRow.row]} accessible accessibilityLabel={`${label}: ${isLoading ? texts.loadingShort : spoken}`}>
      <View style={isLarge ? largeTextRow.label : styles.label}>
        <AppText color={colors.ink3}>{label}</AppText>
      </View>
      {isLoading ? (
        <Skeleton width={112} height={18} />
      ) : (
        <AppText variant={strong ? 'bodyStrong' : 'body'} align="right" color={color}>
          {value}
        </AppText>
      )}
    </View>
  );
}

const makeStyles = (colors) => StyleSheet.create({
  wrapper: {
    gap: space.s8,
  },
  card: {
    paddingHorizontal: space.s20,
    paddingVertical: space.s4,
    borderRadius: radius.card,
    backgroundColor: colors.panel,
  },
  note: {
    paddingHorizontal: space.s8,
  },
  valueRow: {
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.line,
    paddingVertical: space.s8,
  },
  row: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s12,
    paddingVertical: space.s8,
  },
  label: {
    flex: 1,
  },
});
