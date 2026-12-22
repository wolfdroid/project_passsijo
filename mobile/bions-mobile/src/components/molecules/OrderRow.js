import { Pressable, StyleSheet, View } from 'react-native';
import { colors, radius, space } from '../../theme';
import { formatTimeWib } from '../../utils/datetime';
import { formatPrice, formatRupiah } from '../../utils/money';
import { fillProgress, formatLots, OPEN_STATUSES, orderValue } from '../../utils/orders';
import { texts } from '../../utils/texts';
import AppText from '../atoms/AppText';
import Icon from '../atoms/Icon';
import OrderStatusBadge from '../atoms/OrderStatusBadge';
import FillProgress from './FillProgress';

/** Label sisi: Beli teal lembut, Jual merah lembut. Teks selalu tampil, tidak hanya warna. */
const SIDE_TONES = {
  BUY: { bg: colors.tealTint, fg: colors.tealDark },
  SELL: { bg: colors.lossTint, fg: colors.loss },
};

/**
 * Kartu daftar order (frame I14). Kiri: label sisi + kode, "1 lot, limit 6.150,00", jam kirim.
 * Kanan: nilai order (limit × jumlah, BigInt) dan badge status (ikon + teks). Terisi sebagian →
 * bilah progres; Ditolak → alasan di baris merah. Order selesai memakai teks lebih redup supaya order
 * yang masih berjalan menonjol. Ditekan membuka Detail order. Tanggal ada di judul kelompok.
 *
 * @param {object} props
 * @param {import('../../services/orderService').OrderSummary & { queuedAt?: string|null, terminalReasonCode?: string|null }} props.order
 * @param {(order: any) => void} props.onPress
 * @returns {JSX.Element}
 */
export default function OrderRow({ order, onPress }) {
  const isOpen = OPEN_STATUSES.includes(order.status);
  const side = SIDE_TONES[order.side] ?? SIDE_TONES.BUY;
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
  const mainColor = isOpen ? colors.text : colors.textMuted;

  return (
    <Pressable
      onPress={() => onPress(order)}
      accessibilityRole="button"
      accessibilityLabel={[`${sideLabel} ${order.symbol}`, line, value, reason, time].filter(Boolean).join(', ')}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.row}>
        <View style={styles.flex}>
          <View style={styles.titleRow}>
            <View style={[styles.side, { backgroundColor: side.bg }]}>
              <AppText variant="captionStrong" color={side.fg}>
                {sideLabel}
              </AppText>
            </View>
            <AppText variant="bodyStrong" color={mainColor} numberOfLines={1}>
              {order.symbol}
            </AppText>
          </View>
          <AppText variant="small" color={colors.textSubtle}>
            {line}
          </AppText>
          {time ? (
            <View style={styles.time}>
              <Icon name="clock" size={14} color={colors.textSubtle} />
              <AppText variant="caption" color={colors.textSubtle}>
                {time}
              </AppText>
            </View>
          ) : null}
        </View>
        <View style={styles.right}>
          {value ? (
            <AppText variant="bodyStrong" color={mainColor} align="right">
              {value}
            </AppText>
          ) : null}
          <View style={styles.badge}>
            <OrderStatusBadge status={order.status} />
          </View>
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

const styles = StyleSheet.create({
  card: {
    gap: space.s8,
    padding: space.s16,
    borderRadius: radius.r16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  pressed: {
    backgroundColor: colors.canvas,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.s12,
  },
  flex: {
    flex: 1,
    gap: space.s4,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s8,
  },
  side: {
    paddingVertical: 2,
    paddingHorizontal: space.s8,
    borderRadius: radius.r8,
  },
  right: {
    alignItems: 'flex-end',
    gap: space.s8,
  },
  badge: {
    alignItems: 'flex-end',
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
