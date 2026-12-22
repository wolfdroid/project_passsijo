import { StyleSheet, View } from 'react-native';
import { colors, radius, space } from '../../theme';
import { formatInteger, formatPrice, formatRupiah } from '../../utils/money';
import { texts } from '../../utils/texts';
import AppText from '../atoms/AppText';
import Badge from '../atoms/Badge';
import Skeleton from '../atoms/Skeleton';

/**
 * Ringkasan teratas Tinjau order (frame I7): sisi + kode saham, nama, kalimat order, lalu angka utama
 * (dana yang akan ditahan untuk Beli, estimasi dana bersih untuk Jual) dalam ukuran besar.
 * Angka utama berasal dari GET /orders/estimate; tanpa estimasi tampil "Belum tersedia", bukan nol.
 * Kartu putih bergaris di atas latar canvas, sama dengan kartu rincian di bawahnya.
 *
 * @param {object} props
 * @param {'BUY'|'SELL'} props.side
 * @param {string} props.symbol
 * @param {string|null} [props.name]
 * @param {number} props.lots
 * @param {string} props.limitPrice
 * @param {string|null} props.total `estimatedTotal` dari estimasi.
 * @param {boolean} [props.isLoading=false] Estimasi sedang dimuat (skeleton).
 * @returns {JSX.Element}
 */
export default function ReviewHero({ side, symbol, name = null, lots, limitPrice, total, isLoading = false }) {
  const isSell = side === 'SELL';
  const totalLabel = isSell ? texts.netProceeds : texts.reservedCash;
  const totalText = formatRupiah(total);

  return (
    <View style={styles.card}>
      <View style={styles.titleRow}>
        <Badge label={isSell ? texts.sideSell : texts.sideBuy} tone={isSell ? 'sell' : 'buy'} />
        <AppText variant="title">{symbol}</AppText>
      </View>
      {name ? (
        <AppText variant="small" color={colors.textSubtle} numberOfLines={1}>
          {name}
        </AppText>
      ) : null}
      <AppText color={colors.textMuted}>{texts.orderHeadline(formatInteger(lots), formatPrice(limitPrice))}</AppText>

      <View style={styles.rule} />

      <View style={styles.total} accessible accessibilityLabel={`${totalLabel}: ${totalText ?? texts.notAvailable}`}>
        <AppText variant="caption" color={colors.textSubtle}>
          {totalLabel}
        </AppText>
        {isLoading && !total ? (
          <Skeleton width={180} height={30} />
        ) : totalText ? (
          <AppText variant="figure" fit>
            {totalText}
          </AppText>
        ) : (
          <AppText color={colors.textSubtle}>{texts.notAvailable}</AppText>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: space.s8,
    padding: space.s16,
    borderRadius: radius.r16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s12,
  },
  rule: {
    height: 1,
    marginVertical: space.s4,
    backgroundColor: colors.line,
  },
  total: {
    gap: space.s4,
  },
});
