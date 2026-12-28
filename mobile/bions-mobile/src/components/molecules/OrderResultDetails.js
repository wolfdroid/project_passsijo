import { StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { cardMargin, space, useLanguage } from '../../theme';
import { formatInteger, formatPrice, formatRupiah, fromCents, toCents } from '../../utils/money';
import DetailCard, { DetailRow } from './DetailCard';

/**
 * Rincian layar Hasil order (frame I9, I12c, S7, S8b), dalam kartu yang sama dengan Tinjau order:
 * 1) "Rincian order" ditutup Nilai order (harga limit x jumlah lembar, tanpa biaya);
 * 2) "Status permintaan": yang ditahan, waktu kirim, dan cara pemeriksaan bila hasil belum pasti.
 *
 * @param {object} props
 * @param {'BUY'|'SELL'} props.side
 * @param {string} props.symbol
 * @param {string|null} [props.name]
 * @param {number|null} [props.orderId]
 * @param {string} props.limitPrice
 * @param {number} props.quantity Lembar.
 * @param {number} props.lotSize
 * @param {string|null} [props.held] Dana (Beli) atau saham (Jual) yang ditahan, sudah diformat.
 * @param {boolean} [props.hidden=false] Dana yang ditahan disembunyikan bersama saldo.
 * @param {string|null} [props.sentAt] Jam kirim, sudah diformat.
 * @param {string|null} [props.checking] Keterangan pemeriksaan; null bila hasil sudah pasti.
 * @returns {JSX.Element}
 */
export default function OrderResultDetails({
  side,
  symbol,
  name = null,
  orderId = null,
  limitPrice,
  quantity,
  lotSize,
  held = null,
  hidden = false,
  sentAt = null,
  checking = null,
}) {
  useLanguage();
  const priceCents = toCents(limitPrice);
  const value = priceCents === null ? null : fromCents(priceCents * BigInt(quantity));
  const lots = formatInteger(Math.floor(quantity / lotSize));

  return (
    <View style={styles.wrapper}>
      <DetailCard title={texts.reviewOrderSection}>
        {orderId ? <DetailRow label={texts.orderNumber} value={`#${orderId}`} /> : null}
        <DetailRow label={texts.stockRow} value={name ? `${symbol}, ${name}` : symbol} />
        <DetailRow label={texts.limitPriceLabel} value={formatPrice(limitPrice)} />
        <DetailRow label={texts.quantityLabel} value={texts.quantityValue(lots, formatInteger(quantity))} />
        <DetailRow label={texts.orderValue} value={formatRupiah(value)} strong divided />
      </DetailCard>
      <DetailCard title={texts.statusSection}>
        {held ? (
          <DetailRow label={side === 'SELL' ? texts.sharesHeld : texts.heldShort} value={held} hidden={hidden && side !== 'SELL'} strong />
        ) : null}
        <DetailRow label={texts.sentAt} value={sentAt} />
        {checking ? <DetailRow label={texts.checking} value={checking} /> : null}
      </DetailCard>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    paddingTop: space.s8,
    paddingBottom: space.s16,
    paddingHorizontal: cardMargin,
    gap: space.s20,
  },
});
