import { Pressable, StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { space, useTheme } from '../../theme';
import { formatDateTimeWib } from '../../utils/datetime';
import { formatPrice } from '../../utils/money';
import { fillProgress, formatLots } from '../../utils/orders';
import AppText from '../atoms/AppText';
import LotBar from '../atoms/LotBar';
import OrderStatusBadge from '../atoms/OrderStatusBadge';
import StockLogo from '../atoms/StockLogo';

/**
 * Baris order di Beranda: "Beli BNSA", "1 lot, limit 5.350,00", waktu kirim, status, dan
 * lot yang sudah terisi. Ditekan membuka Detail order.
 *
 * @param {object} props
 * @param {import('../../services/orderService').OrderSummary} props.order
 * @param {(order: import('../../services/orderService').OrderSummary) => void} props.onPress
 * @returns {JSX.Element}
 */
export default function OrderLine({ order, onPress }) {
  const { colors, styles } = useTheme(makeStyles);
  const title = `${texts.orderSide(order.side)} ${order.symbol}`;
  const line = texts.orderLine(formatLots(order.quantity), formatPrice(order.limitPrice) ?? texts.notAvailable);
  const progress = fillProgress(order.quantity, order.filledQuantity);
  const filled = texts.fillProgress(progress.filledLots, progress.totalLots);
  const when = formatDateTimeWib(order.submittedAt ?? order.queuedAt);
  return (
    <Pressable
      onPress={() => onPress(order)}
      accessibilityRole="button"
      accessibilityLabel={[title, line, texts.orderStatus[order.status], filled, when].filter(Boolean).join(', ')}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <StockLogo symbol={order.symbol} />
      <View style={styles.lines}>
        <View style={styles.head}>
          <AppText variant="bodyStrong">{title}</AppText>
          <OrderStatusBadge status={order.status} />
        </View>
        <AppText variant="small" color={colors.ink2}>
          {line}
        </AppText>
        <LotBar progress={progress} />
        <AppText variant="caption" color={colors.ink3}>
          {[filled, when].filter(Boolean).join(' · ')}
        </AppText>
      </View>
    </Pressable>
  );
}

const makeStyles = (colors) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      gap: space.s12,
      paddingVertical: space.s12,
      paddingHorizontal: space.s20,
    },
    lines: {
      flex: 1,
      gap: space.s4,
    },
    pressed: {
      backgroundColor: colors.bg,
    },
    /** Label status yang panjang turun ke baris berikutnya, tidak menyempitkan rincian di bawahnya. */
    head: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      columnGap: space.s12,
      rowGap: space.s4,
    },
  });
