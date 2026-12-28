import { StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { radius, space, useTheme } from '../../theme';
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
  const { colors, styles } = useTheme(makeStyles);
  const isSell = side === 'SELL';
  return (
    <View style={styles.card}>
      <View style={styles.titleRow}>
        <View style={styles.symbol}>
          <Badge label={isSell ? texts.sideSell : texts.sideBuy} tone={isSell ? 'sell' : 'buy'} />
          <View accessibilityRole="header">
            <AppText variant="title">{symbol}</AppText>
          </View>
        </View>
        <OrderStatusBadge status={status} changeValue={`${status}:${progress.filledLots}`} />
      </View>
      <AppText variant="small" color={colors.ink3}>
        {meta}
      </AppText>
      <View style={styles.rule} />
      <FillProgress progress={progress} note={note} />
    </View>
  );
}

const makeStyles = (colors) => StyleSheet.create({
  card: {
    gap: space.s8,
    padding: space.s20,
    borderRadius: radius.card,
    backgroundColor: colors.panel,
  },
  /** Label status turun ke baris berikutnya bila tidak muat; kode saham tidak dipotong. */
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: space.s12,
    rowGap: space.s8,
  },
  symbol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s12,
  },
  rule: {
    height: 1,
    marginVertical: space.s4,
    backgroundColor: colors.line,
  },
});
