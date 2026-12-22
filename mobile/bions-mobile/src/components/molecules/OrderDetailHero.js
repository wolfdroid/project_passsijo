import { StyleSheet, View } from 'react-native';
import { colors, radius, space } from '../../theme';
import { texts } from '../../utils/texts';
import AppText from '../atoms/AppText';
import Badge from '../atoms/Badge';
import OrderStatusBadge from '../atoms/OrderStatusBadge';
import FillProgress from './FillProgress';

/**
 * Ringkasan teratas Detail order (frame I13), satu gaya dengan kartu Tinjau order: sisi + kode saham,
 * status di kanan, nomor dan waktu kirim, lalu progres isian di bawah garis.
 *
 * @param {object} props
 * @param {'BUY'|'SELL'} props.side
 * @param {string} props.symbol
 * @param {string} props.status Status order dari server.
 * @param {string} props.meta Mis. "#123, dikirim 21 Des 2026, 09.05 WIB".
 * @param {{ filledLots: number, totalLots: number, percent: number }} props.progress
 * @param {string|null} [props.note] Keterangan sisa lot.
 * @returns {JSX.Element}
 */
export default function OrderDetailHero({ side, symbol, status, meta, progress, note = null }) {
  const isSell = side === 'SELL';
  return (
    <View style={styles.card}>
      <View style={styles.titleRow}>
        <Badge label={isSell ? texts.sideSell : texts.sideBuy} tone={isSell ? 'sell' : 'buy'} />
        <View style={styles.symbol} accessibilityRole="header">
          <AppText variant="title" numberOfLines={1}>
            {symbol}
          </AppText>
        </View>
        <OrderStatusBadge status={status} />
      </View>
      <AppText variant="small" color={colors.textSubtle}>
        {meta}
      </AppText>
      <View style={styles.rule} />
      <FillProgress progress={progress} note={note} />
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
  symbol: {
    flex: 1,
  },
  rule: {
    height: 1,
    marginVertical: space.s4,
    backgroundColor: colors.line,
  },
});
