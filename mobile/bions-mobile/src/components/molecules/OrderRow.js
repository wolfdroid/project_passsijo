import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { useUiStore } from '../../store/useUiStore';
import { radius, space, useTheme } from '../../theme';
import { formatTimeWib } from '../../utils/datetime';
import { formatPrice, formatRupiah } from '../../utils/money';
import { fillProgress, formatLots, OPEN_STATUSES, orderValue } from '../../utils/orders';
import AppText from '../atoms/AppText';
import Icon from '../atoms/Icon';
import OrderStatusBadge from '../atoms/OrderStatusBadge';
import StockLogo from '../atoms/StockLogo';
import FillProgress from './FillProgress';

/**
 * Kartu daftar order (frame I14). Kiri: "Beli BNSA" (jingga) atau "Jual BNSA" (hijau) seperti di web,
 * "1 lot · limit 6.150,00", jam kirim.
 * Kanan: nilai order (limit × jumlah, BigInt) dan badge status (ikon + teks). Terisi sebagian →
 * bilah progres; Ditolak → alasan di baris merah. Order selesai memakai teks lebih redup supaya order
 * yang masih berjalan menonjol. Ditekan membuka Detail order. Tanggal ada di judul kelompok.
 *
 * @param {object} props
 * @param {import('../../services/orderService').OrderSummary & { queuedAt?: string|null, terminalReasonCode?: string|null }} props.order
 * @param {(order: any) => void} props.onPress
 * @returns {JSX.Element}
 */
function OrderRow({ order, onPress }) {
  const { colors, ripple, styles } = useTheme(makeStyles);
  const isCompact = useUiStore((s) => s.prefs.compactRows);
  const isOpen = OPEN_STATUSES.includes(order.status);
  const sideColor = order.side === 'SELL' ? colors.primaryInk : colors.orangeInk;
  const sideLabel = texts.orderSide(order.side);
  const line = texts.orderLotsLine(formatLots(order.quantity), formatPrice(order.limitPrice) ?? texts.notAvailable);
  const value = formatRupiah(orderValue(order.limitPrice, order.quantity));
  const sentIso = order.submittedAt ?? order.queuedAt ?? null;
  const time = sentIso ? formatTimeWib(sentIso) : '';
  const progress =
    order.status === 'PARTIALLY_FILLED' && order.filledQuantity > 0
      ? fillProgress(order.quantity, order.filledQuantity)
      : null;
  const reason = order.status === 'REJECTED' ? texts.orderReason[order.terminalReasonCode] : null;
  const mainColor = isOpen ? colors.ink : colors.ink2;

  return (
    <Pressable
      android_ripple={ripple}
      onPress={() => onPress(order)}
      accessibilityRole="button"
      accessibilityLabel={[`${sideLabel} ${order.symbol}`, line, value, reason, time].filter(Boolean).join(', ')}
      style={({ pressed }) => [styles.card, isCompact && styles.compact, pressed && styles.pressed]}
    >
      <View style={styles.main}>
        <View style={styles.row}>
          <View style={styles.identity}>
            <StockLogo symbol={order.symbol} size={24} />
            <AppText variant="bodyStrong" color={sideColor}>
              {`${sideLabel} ${order.symbol}`}
            </AppText>
          </View>
          {value ? (
            <AppText color={mainColor}>{value}</AppText>
          ) : null}
        </View>
        <AppText variant="small" color={colors.ink3}>
          {line}
        </AppText>
        <View style={styles.row}>
          {time ? (
            <View style={styles.time}>
              <Icon name="clock" size={14} color={colors.ink3} />
              <AppText variant="caption" color={colors.ink3}>
                {time}
              </AppText>
            </View>
          ) : null}
          <OrderStatusBadge status={order.status} />
        </View>
      </View>

      {progress ? <FillProgress progress={progress} /> : null}

      {reason ? (
        <View style={styles.reason}>
          <Icon name="warning-circle" size={14} color={colors.loss} />
          <View style={styles.flex}>
            <AppText variant="caption" color={colors.loss}>
              {reason}
            </AppText>
          </View>
        </View>
      ) : null}
    </Pressable>
  );
}

export default memo(OrderRow);

const makeStyles = (colors) => StyleSheet.create({
  card: {
    gap: space.s8,
    padding: space.s20,
    borderRadius: radius.card,
    overflow: 'hidden',
    backgroundColor: colors.panel,
  },
  compact: {
    gap: space.s4,
    paddingVertical: space.s8,
  },
  pressed: {
    backgroundColor: colors.bg,
  },
  main: {
    gap: space.s4,
  },
  /** Dua isi di kiri dan kanan; yang kanan turun bila tidak muat. */
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: space.s12,
    rowGap: space.s4,
  },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s8,
  },
  flex: {
    flex: 1,
  },
  reason: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s4,
  },
  time: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s4,
  },
});
