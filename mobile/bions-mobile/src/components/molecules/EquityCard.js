import { StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { largeTextRow, space, useTheme } from '../../theme';
import { moneySign, toCents } from '../../utils/money';
import AppText from '../atoms/AppText';
import Button from '../atoms/Button';
import Card from '../atoms/Card';
import MoneyText from '../atoms/MoneyText';
import Skeleton from '../atoms/Skeleton';
import CompositionBar from './CompositionBar';
import Divider from './Divider';
import DoubleTapArea from './DoubleTapArea';
import EquityFigure from './EquityFigure';
import InlineError from './InlineError';

/**
 * Kartu "Total ekuitas" di Beranda, dengan isi dan urutan seperti di web: ekuitas dan laba bersih, komposisi kas dan
 * saham, daya beli, lalu modal bersih dan laba/rugi terealisasi. "Dana ditahan" hanya ada di HP: tanpa itu
 * daya beli tampak tidak cocok dengan kas. Nilai yang tidak dikirim server tampil "Belum tersedia", bukan nol.
 *
 * @param {object} props
 * @param {{ cash: import('../../services/accountService').Cash,
 *   performance: import('../../services/accountService').Performance } | null} props.balance
 * @param {any} props.error
 * @param {boolean} props.isLoading
 * @param {boolean} props.hidden Saldo disembunyikan (hooks/useBalanceVisibility).
 * @param {() => void} props.onToggleHidden
 * @param {() => void} props.onRetry
 * @param {() => void} props.onAddFunds
 * @param {() => void} props.onExplore
 * @returns {JSX.Element}
 */
export default function EquityCard({
  balance,
  error,
  isLoading,
  hidden,
  onToggleHidden,
  onRetry,
  onAddFunds,
  onExplore,
}) {
  const { colors } = useTheme();
  if (!balance && error && !isLoading) {
    return (
      <InlineError title={texts.balanceErrorTitle} body={texts.balanceErrorBody} error={error} onRetry={onRetry} />
    );
  }
  if (!balance) {
    return (
      <Card>
        <View style={styles.loading} accessibilityState={{ busy: true }} accessibilityLabel={texts.balanceLoading}>
          <Skeleton width={96} height={18} />
          <Skeleton width={240} height={36} />
          <Skeleton width="80%" height={18} />
          <Skeleton width="100%" height={10} />
          <Skeleton width="100%" height={18} />
          <Skeleton width="100%" height={18} />
        </View>
      </Card>
    );
  }

  const { cash, performance } = balance;
  const hasHeld = (toCents(cash.reservedForBuyOrders) ?? 0n) > 0n;
  const realizedSign = moneySign(performance.realizedProfitLoss);
  const realizedColor = realizedSign === 1 ? colors.gain : realizedSign === -1 ? colors.loss : colors.ink;
  return (
    <Card>
      <EquityFigure performance={performance} hidden={hidden} onToggleHidden={onToggleHidden} />

      <DoubleTapArea onDoubleTap={onToggleHidden} style={styles.section}>
        <AppText>{texts.equityComposition}</AppText>
        <CompositionBar cash={performance.settledCash} stocks={performance.marketValue} hidden={hidden} />
      </DoubleTapArea>

      <Divider kind="line" />
      <View>
        <View style={styles.power}>
          <AppText color={colors.ink2}>{texts.buyingPower}</AppText>
          <View style={styles.link}>
            <Button variant="link" title={texts.addVirtualFunds} onPress={onAddFunds} />
          </View>
        </View>
        <MoneyText value={cash.buyingPower} variant="heading" hidden={hidden} />
      </View>
      {hasHeld ? <Figure label={texts.heldShortLabel} value={cash.reservedForBuyOrders} hidden={hidden} /> : null}

      <Divider kind="line" />
      <DoubleTapArea onDoubleTap={onToggleHidden} style={styles.figures}>
        <Figure label={texts.equityNetCapital} value={performance.netContributions} hidden={hidden} />
        <Figure
          label={texts.equityRealized}
          value={performance.realizedProfitLoss}
          color={realizedColor}
          signed
          hidden={hidden}
        />
      </DoubleTapArea>

      <Button title={texts.exploreMarket} onPress={onExplore} />
    </Card>
  );
}

/** Satu baris keterangan dan jumlah uangnya. */
function Figure({ label, value, color, signed = false, hidden = false }) {
  const { colors, layoutScale } = useTheme();
  const isLarge = layoutScale > 1.1;
  return (
    <View style={[styles.figure, isLarge && largeTextRow.row]}>
      <View style={isLarge ? largeTextRow.label : styles.flex}>
        <AppText color={colors.ink2}>{label}</AppText>
      </View>
      <MoneyText value={value} variant="body" color={color} signed={signed} hidden={hidden} />
    </View>
  );
}

const styles = StyleSheet.create({
  loading: {
    gap: space.s16,
  },
  section: {
    gap: space.s8,
    paddingTop: space.s8,
  },
  power: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: space.s12,
  },
  /** Teks tautan rata dengan tepi isi kartu; tinggi sentuh 48 dari Button tidak merenggangkan barisnya. */
  link: {
    marginHorizontal: -space.s12,
    marginVertical: -space.s12,
  },
  figures: {
    gap: space.s8,
    paddingBottom: space.s8,
  },
  figure: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: space.s16,
  },
  flex: {
    flex: 1,
  },
});
