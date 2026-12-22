import { StyleSheet, View } from 'react-native';
import { colors, radius, space } from '../../theme';
import { formatPrice, formatRupiah, moneySign, percentOf } from '../../utils/money';
import { formatLots } from '../../utils/orders';
import { texts } from '../../utils/texts';
import AppText from '../atoms/AppText';
import Icon from '../atoms/Icon';

/**
 * Kartu "Posisi Anda" di Detail saham (frame I3): lot dan lot yang bisa dijual, nilai pasar,
 * harga rata-rata, dan chip laba/rugi belum terealisasi (tanda + ikon arah + persen dari biaya
 * perolehan, tidak hanya warna). Harga rata-rata dan laba/rugi masing-masing satu baris label–nilai supaya
 * angka tidak terpotong di layar sempit. Gaya sama dengan kartu posisi di Portofolio.
 *
 * @param {object} props
 * @param {import('../../services/accountService').Position} props.position
 * @param {import('../../services/accountService').Holding|null} props.holding Nilai dari /performance.
 * @returns {JSX.Element}
 */
export default function PositionSummary({ position, holding }) {
  const pnl = holding?.unrealizedProfitLoss ?? null;
  const sign = moneySign(pnl);
  const color = sign === 1 ? colors.gain : sign === -1 ? colors.loss : colors.textMuted;
  const tint = sign === 1 ? colors.gainTint : sign === -1 ? colors.lossTint : colors.sunken;
  const percent = percentOf(pnl, holding?.carryingCost ?? null);
  const average = formatPrice(position.averageCost);
  const marketValue = formatRupiah(holding?.marketValue) ?? texts.notAvailable;
  const lots = texts.positionLine(formatLots(position.totalQuantity), formatLots(position.sellableQuantity));
  const pnlText = sign !== null ? `${formatRupiah(pnl, { signed: true })}${percent ? ` (${percent.text})` : ''}` : null;

  return (
    <View
      style={styles.card}
      accessible
      accessibilityLabel={[texts.yourPosition, lots, marketValue, pnlText].filter(Boolean).join(', ')}
    >
      <View style={styles.row}>
        <View style={styles.flex}>
          <AppText variant="label" color={colors.textMuted}>
            {texts.yourPosition}
          </AppText>
          <AppText variant="small" color={colors.textSubtle}>
            {lots}
          </AppText>
        </View>
        <AppText variant="bodyStrong" align="right" tabular>
          {marketValue}
        </AppText>
      </View>
      <View style={styles.rule} />
      {average ? (
        <View style={styles.row}>
          <View style={styles.flex}>
            <AppText variant="small" color={colors.textSubtle}>
              {texts.averagePriceLabel}
            </AppText>
          </View>
          <AppText variant="valueStrong" tabular>
            {average}
          </AppText>
        </View>
      ) : null}
      {pnlText ? (
        <View style={styles.row}>
          <View style={styles.flex}>
            <AppText variant="small" color={colors.textSubtle}>
              {texts.profitChipLabel(sign)}
            </AppText>
          </View>
          <View style={[styles.chip, { backgroundColor: tint }]}>
            {sign === 1 || sign === -1 ? (
              <Icon name={sign === 1 ? 'caret-up-fill' : 'caret-down-fill'} size={14} color={color} />
            ) : null}
            <AppText variant="label" color={color} tabular>
              {pnlText}
            </AppText>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: space.s20,
    padding: space.s16,
    gap: space.s12,
    borderRadius: radius.r16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s12,
  },
  flex: {
    flex: 1,
    gap: space.s4,
  },
  rule: {
    height: 1,
    backgroundColor: colors.line,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s4,
    paddingVertical: space.s4,
    paddingHorizontal: space.s8,
    borderRadius: radius.pill,
  },
});
