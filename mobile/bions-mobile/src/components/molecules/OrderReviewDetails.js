import { StyleSheet, View } from 'react-native';
import { space } from '../../theme';
import { formatShortDate } from '../../utils/datetime';
import { jakartaDate } from '../../utils/market';
import { formatInteger, formatPrice, formatRupiah } from '../../utils/money';
import { texts } from '../../utils/texts';
import DetailCard, { DetailRow } from './DetailCard';

/**
 * Rincian Tinjau order (frame I7), mengikuti review web. Nilai order, estimasi biaya, dan total berasal dari
 * GET /orders/estimate; app tidak menghitung biaya atau total. Selama estimasi dimuat tampil skeleton;
 * tanpa estimasi (ditolak atau gagal) angka tampil "Belum tersedia", bukan nol.
 *
 * Dua kartu yang dibaca berurutan:
 * 1) "Rincian order": apa yang dikirim dan dari akun mana;
 * 2) "Biaya dan dana", disusun seperti struk: nilai order + biaya = total (dana ditahan untuk Beli, dana bersih
 *    untuk Jual), lalu sisa daya beli atau sisa saham yang bisa dijual bila order ini diterima.
 *
 * @param {object} props
 * @param {'BUY'|'SELL'} [props.side='BUY']
 * @param {string} props.limitPrice
 * @param {number} props.quantity Lembar.
 * @param {number} props.lotSize
 * @param {string|null} props.accountLine Mis. "Akun Simulasi Budi, Run 1".
 * @param {import('../../services/orderService').OrderEstimate|null} props.estimate
 * @param {boolean} [props.isLoading=false] Estimasi sedang dimuat (skeleton).
 * @param {string|null} [props.remaining] Sisa daya beli (Beli) atau sisa lot bisa dijual (Jual), sudah diformat.
 * @returns {JSX.Element}
 */
export default function OrderReviewDetails({
  side = 'BUY',
  limitPrice,
  quantity,
  lotSize,
  accountLine,
  estimate,
  isLoading = false,
  remaining = null,
}) {
  const isSell = side === 'SELL';
  const lots = Math.floor(quantity / lotSize);
  const pending = isLoading && !estimate;
  const sessionDate = estimate?.sessionDate ?? null;
  let validity = texts.validityToday;
  if (sessionDate && sessionDate !== jakartaDate()) validity = texts.validitySession(formatShortDate(sessionDate));

  return (
    <View style={styles.wrapper}>
      <DetailCard title={texts.reviewOrderSection}>
        <DetailRow label={texts.orderTypeLabel} value={texts.reviewOrderType} />
        <DetailRow label={texts.validity} value={validity} />
        <DetailRow label={texts.limitPriceLabel} value={formatPrice(limitPrice)} />
        <DetailRow
          label={texts.quantityLabel}
          value={texts.quantityValue(formatInteger(lots), formatInteger(quantity))}
        />
        <DetailRow label={texts.accountLabel} value={accountLine} divided />
      </DetailCard>

      <DetailCard title={texts.reviewMoneySection}>
        <DetailRow label={texts.orderValue} value={formatRupiah(estimate?.grossValue ?? null)} pending={pending} />
        <DetailRow label={texts.feeEstimate} value={formatRupiah(estimate?.estimatedFees ?? null)} pending={pending} />
        <DetailRow
          label={isSell ? texts.netProceeds : texts.reservedCash}
          value={formatRupiah(estimate?.estimatedTotal ?? null)}
          strong
          pending={pending}
          divided
        />
        <DetailRow
          label={isSell ? texts.remainingSellable : texts.remainingBuyingPower}
          value={remaining}
          pending={pending}
        />
      </DetailCard>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: space.s16,
  },
});
