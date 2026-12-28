import { StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { cardMargin, space, useLanguage } from '../../theme';
import { formatShortDate } from '../../utils/datetime';
import { jakartaDate } from '../../utils/market';
import { formatInteger, formatPrice, formatRupiah } from '../../utils/money';
import DetailCard, { DetailRow } from './DetailCard';

/**
 * Rincian Tinjau order (frame I7), mengikuti review web. Nilai order, estimasi biaya, dan total berasal dari
 * GET /orders/estimate; app tidak menghitung biaya atau total. Selama estimasi dimuat tampil skeleton;
 * tanpa estimasi (ditolak atau gagal) angka tampil "Belum tersedia", bukan nol.
 *
 * Disusun dalam tiga kartu yang dibaca berurutan (sama dengan kartu di form order):
 * 1) "Rincian order", ditutup Nilai order; 2) "Biaya dan dana": biaya, dana yang tersedia sekarang, dan sisanya (total
 * ada di ReviewHero);
 * 3) dari akun mana.
 *
 * @param {object} props
 * @param {'BUY'|'SELL'} [props.side='BUY'] Jual: dana = saham yang bisa dijual.
 * @param {string} props.limitPrice
 * @param {number} props.quantity Lembar.
 * @param {number} props.lotSize
 * @param {string|null} props.accountLine Mis. "Akun Simulasi Budi, Run 1".
 * @param {import('../../services/orderService').OrderEstimate|null} props.estimate
 * @param {boolean} [props.isLoading=false] Estimasi sedang dimuat (skeleton).
 * @param {string|null} [props.funds] Daya beli (Beli) atau saham bisa dijual (Jual) saat ini, sudah diformat.
 * @param {string|null} [props.remaining] Sisanya bila order ini diterima, sudah diformat.
 * @param {boolean} [props.hidden=false] Daya beli dan sisanya disembunyikan; syarat order ini tetap terbaca.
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
  funds = null,
  remaining = null,
  hidden = false,
}) {
  useLanguage();
  const isSell = side === 'SELL';
  const lots = Math.floor(quantity / lotSize);
  const pending = isLoading && !estimate;
  const sessionDate = estimate?.sessionDate ?? null;
  const type =
    sessionDate && sessionDate !== jakartaDate()
      ? texts.orderTypeSession(formatShortDate(sessionDate))
      : texts.orderTypeValue;

  return (
    <View style={styles.wrapper}>
      <DetailCard title={texts.reviewOrderSection}>
        <DetailRow label={texts.orderTypeLabel} value={type} />
        <DetailRow label={texts.limitPriceLabel} value={formatPrice(limitPrice)} />
        <DetailRow
          label={texts.quantityLabel}
          value={texts.quantityValue(formatInteger(lots), formatInteger(quantity))}
        />
        <DetailRow
          label={texts.orderValue}
          value={formatRupiah(estimate?.grossValue ?? null)}
          strong
          pending={pending}
          divided
        />
      </DetailCard>

      <DetailCard title={texts.reviewMoneySection}>
        <DetailRow label={texts.feeEstimate} value={formatRupiah(estimate?.estimatedFees ?? null)} pending={pending} />
        <DetailRow label={isSell ? texts.sellableLabel : texts.buyingPower} value={funds} hidden={hidden && !isSell} divided />
        <DetailRow
          label={isSell ? texts.remainingSellable : texts.remainingBuyingPower}
          value={remaining}
          hidden={hidden && !isSell}
          pending={pending}
        />
      </DetailCard>

      <DetailCard>
        <DetailRow label={texts.accountLabel} value={accountLine} />
      </DetailCard>
    </View>
  );
}

const styles = StyleSheet.create({
  /** Ruang bawah 24 supaya kartu Akun tidak menempel ke jeda bagian abu di bawahnya. */
  wrapper: {
    paddingTop: space.s20,
    paddingBottom: space.s24,
    paddingHorizontal: cardMargin,
    gap: space.s20,
  },
});
