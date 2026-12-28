import { StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { cardMargin, space, useTheme } from '../../theme';
import { formatDateWib } from '../../utils/datetime';
import { formatInteger, formatPrice, formatRupiah } from '../../utils/money';
import { fillSettlementState, formatLots } from '../../utils/orders';
import AppText from '../atoms/AppText';
import DetailCard, { DetailRow } from './DetailCard';
import OrderTimeline from './OrderTimeline';

/** Teks status settle satu isian, atau null bila server belum mengirimnya. */
function settlementText(fill) {
  const state = fillSettlementState(fill);
  if (state === 'settled') return texts.settledOn(formatDateWib(fill.settlement.settledAt ?? fill.settlement.dueAt));
  if (state === 'pending') return texts.settleDue(formatDateWib(fill.settlement.dueAt));
  if (state === 'failed') return texts.settleFailed;
  return null;
}

/**
 * Isi Detail order di bawah kartu ringkasan (frame I13), dalam kartu yang sama dengan Tinjau order:
 * 1) "Rincian order" (harga limit, jumlah, rata-rata terisi, biaya, dana yang masih ditahan);
 * 2) "Settlement" per isian, hanya bila server mengirim statusnya; 3) "Riwayat".
 *
 * @param {object} props
 * @param {object} props.order Order dari GET /orders/{orderId}.
 * @param {number} props.lotSize
 * @param {string|null} props.average Harga rata-rata terisi, atau null.
 * @param {string|null} props.fees Total biaya isian dari server, atau null.
 * @param {{ label: string, value: string|null, isReleased: boolean, isMoney: boolean }|null} props.held Dana (Beli) atau saham (Jual) yang ditahan,
 *   sudah diformat, atau "Tidak ada lagi".
 * @param {Array<{ key: string, icon: string, text: string, time: string }>} props.timeline
 * @param {boolean} [props.hidden=false] Biaya dan dana yang ditahan disembunyikan bersama saldo.
 * @returns {JSX.Element}
 */
export default function OrderDetailCards({ order, lotSize, average, fees, held, timeline, hidden = false }) {
  const { colors } = useTheme();
  const fills = order.fills ?? [];
  // Status settle per fill hanya ada bila server mengirimnya.
  const hasSettlement = fills.some((fill) => fillSettlementState(fill) !== 'unknown');
  const lots = Math.floor(order.quantity / lotSize);

  return (
    <View style={styles.wrapper}>
      <DetailCard title={texts.reviewOrderSection}>
        <DetailRow label={texts.limitPriceLabel} value={formatPrice(order.limitPrice)} />
        <DetailRow
          label={texts.quantityLabel}
          value={texts.quantityValue(formatInteger(lots), formatInteger(order.quantity))}
        />
        {average ? <DetailRow label={texts.averageFill} value={formatPrice(average)} /> : null}
        {fees ? <DetailRow label={texts.feesRecorded} value={formatRupiah(fees)} hidden={hidden} /> : null}
        {held ? <DetailRow label={held.label} value={held.value} hidden={hidden && held.isMoney} strong={!held.isReleased} divided /> : null}
      </DetailCard>

      {hasSettlement ? (
        <View style={styles.section}>
          <DetailCard title={texts.settlementTitle}>
            {fills.map((fill) => (
              <DetailRow
                key={fill.fillId}
                label={texts.fillLabel(formatLots(fill.quantity))}
                value={settlementText(fill)}
              />
            ))}
          </DetailCard>
          {fills.some((fill) => fillSettlementState(fill) !== 'settled') ? (
            <View style={styles.note}>
              <AppText variant="caption" color={colors.ink3}>
                {order.side === 'SELL' ? texts.settlementSellNote : texts.settlementNote}
              </AppText>
            </View>
          ) : null}
        </View>
      ) : null}

      <DetailCard title={texts.historyTitle}>
        <OrderTimeline items={timeline} emptyText={texts.historyEmpty} />
      </DetailCard>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    paddingTop: space.s20,
    paddingBottom: space.s24,
    paddingHorizontal: cardMargin,
    gap: space.s20,
  },
  section: {
    gap: space.s8,
  },
  note: {
    paddingHorizontal: space.s8,
  },
});
