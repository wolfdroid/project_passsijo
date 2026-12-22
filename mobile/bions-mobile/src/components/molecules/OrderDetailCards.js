import { StyleSheet, View } from 'react-native';
import { colors, space } from '../../theme';
import { formatDateWib } from '../../utils/datetime';
import { formatInteger, formatPrice, formatRupiah } from '../../utils/money';
import { fillSettlementState, formatLots } from '../../utils/orders';
import { texts } from '../../utils/texts';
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
 * 1) "Rincian order" (harga limit, jumlah, rata-rata terisi, nilai terisi/terjual, biaya, yang ditahan);
 * 2) "Jadwal settle" per isian, hanya bila server mengirim statusnya; 3) "Riwayat".
 * Yang ditahan mengikuti sisi: dana untuk Beli, saham untuk Jual (orderHold). Catatan settle juga:
 * Beli = saham baru bisa dijual, Jual = dana hasil jual baru bisa dipakai.
 *
 * @param {object} props
 * @param {object} props.order Order dari GET /orders/{orderId}.
 * @param {number} props.lotSize
 * @param {string|null} props.average Harga rata-rata terisi, atau null.
 * @param {string|null} props.filled Nilai terisi (string uang server), atau null bila belum ada isian.
 * @param {string|null} props.fees Total biaya isian dari server, atau null.
 * @param {{ label: string, value: string|null }|null} props.held Dana (Beli) atau saham (Jual) yang ditahan,
 *   sudah diformat, atau "Sudah dilepas".
 * @param {Array<{ key: string, icon: string, text: string, time: string }>} props.timeline
 * @returns {JSX.Element}
 */
export default function OrderDetailCards({ order, lotSize, average, filled, fees, held, timeline }) {
  const isSell = order.side === 'SELL';
  const fills = order.fills ?? [];
  // Status settle per fill hanya ada bila server mengirimnya; repo utama belum, jadi bagiannya disembunyikan.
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
        {order.filledQuantity > 0 && filled ? (
          <DetailRow label={isSell ? texts.filledValueSell : texts.filledValueBuy} value={formatRupiah(filled)} />
        ) : null}
        {fees ? <DetailRow label={texts.feesRecorded} value={formatRupiah(fees)} /> : null}
        {held ? (
          <DetailRow label={held.label} value={held.value} strong={held.value !== texts.holdReleased} divided />
        ) : null}
      </DetailCard>

      {hasSettlement ? (
        <View style={styles.section}>
          <DetailCard title={texts.settlementTitle}>
            {fills.map((fill) => (
              <DetailRow key={fill.fillId} label={formatLots(fill.quantity)} value={settlementText(fill)} />
            ))}
          </DetailCard>
          <View style={styles.note}>
            <AppText variant="caption" color={colors.textSubtle}>
              {isSell ? texts.settlementSellNote : texts.settlementNote}
            </AppText>
          </View>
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
    paddingTop: space.s16,
    paddingBottom: space.s24,
    paddingHorizontal: space.s20,
    gap: space.s16,
  },
  section: {
    gap: space.s8,
  },
  note: {
    paddingHorizontal: space.s4,
  },
});
