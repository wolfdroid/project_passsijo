import { StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { cardMargin, largeTextRow, space, useTheme } from '../../theme';
import { formatRupiah, HIDDEN_MONEY, moneySign, signedPercent } from '../../utils/money';
import AppText from '../atoms/AppText';
import Button from '../atoms/Button';
import Card from '../atoms/Card';
import Skeleton from '../atoms/Skeleton';
import CompositionBar from './CompositionBar';
import Divider from './Divider';
import EquityFigure from './EquityFigure';
import InlineError from './InlineError';
import StaleNotice from './StaleNotice';

/**
 * Dua kartu pertama Portofolio, seperti di web: "Total ekuitas" dengan kelompok Kas, Saham, dan Laba/rugi, lalu
 * "Komposisi aset" dengan tombol tambah dan tarik dana. Ekuitas dan kas dari dua permintaan; bila salah satu gagal,
 * bagian yang lain tetap tampil dan angka yang hilang tertulis "Belum tersedia". Imbal hasil dihitung server
 * (laba bersih ÷ dana yang disetor); null berarti belum tersedia, bukan 0%.
 *
 * @param {object} props
 * @param {{ data: import('../../services/accountService').Performance|null, error: any, updatedAt: number|null,
 *   refetch: () => void }} props.performance
 * @param {{ data: import('../../services/accountService').Cash|null, error: any, updatedAt: number|null,
 *   refetch: () => void }} props.cash
 * @param {boolean} props.hidden Nilai rupiah disembunyikan; porsi (%) komposisi tetap tampil.
 * @param {() => void} props.onToggleHidden
 * @param {(direction: 'TOP_UP'|'WITHDRAW') => void} props.onMoveFunds
 * @returns {JSX.Element}
 */
export default function PortfolioSummary({ performance, cash, hidden, onToggleHidden, onMoveFunds }) {
  const { colors } = useTheme();
  const perf = performance.data;
  const money = cash.data;
  const isCashPending = !money && !cash.error;

  if (!perf && performance.error) {
    return (
      <View style={styles.wrapper}>
        <InlineError title={texts.portfolioErrorTitle} error={performance.error} onRetry={performance.refetch} />
      </View>
    );
  }
  if (!perf) {
    return (
      <View style={styles.wrapper}>
        <Card>
          <View style={styles.loading} accessibilityState={{ busy: true }}>
            <Skeleton width={96} height={18} />
            <Skeleton width={240} height={36} />
            <Skeleton width="80%" height={18} />
            <Skeleton width="100%" height={18} />
            <Skeleton width="100%" height={18} />
          </View>
        </Card>
      </View>
    );
  }

  return (
    <View style={styles.wrapper}>
      <Card>
        <EquityFigure performance={perf} hidden={hidden} onToggleHidden={onToggleHidden} />
        <Divider kind="line" />
        {!money && cash.error ? (
          <InlineError title={texts.cashLoadErrorTitle} error={cash.error} onRetry={cash.refetch} />
        ) : (
          <Group title={texts.cashTitle}>
            <Row label={texts.settledCash} value={formatRupiah(perf.settledCash)} hidden={hidden} />
            <Row
              label={texts.buyingPower}
              value={formatRupiah(money?.buyingPower)}
              pending={isCashPending}
              hidden={hidden}
            />
            <Row
              label={texts.reservedForBuy}
              value={formatRupiah(money?.reservedForBuyOrders)}
              pending={isCashPending}
              hidden={hidden}
            />
            <Row
              label={texts.withdrawable}
              value={formatRupiah(money?.withdrawableCash)}
              pending={isCashPending}
              hidden={hidden}
            />
          </Group>
        )}
        <Group title={texts.stocksTitle}>
          <Row label={texts.marketValue} value={formatRupiah(perf.marketValue)} hidden={hidden} />
          <Row label={texts.unsettledBuy} value={formatRupiah(perf.unsettledBuyPayables)} hidden={hidden} />
          <Row label={texts.unsettledSell} value={formatRupiah(perf.unsettledSellReceivables)} hidden={hidden} />
        </Group>
        <Group title={texts.pnlTitle}>
          <Row label={texts.unrealizedPnl} {...signedMoney(perf.unrealizedProfitLoss)} hidden={hidden} />
          <Row label={texts.realizedPnl} {...signedMoney(perf.realizedProfitLoss)} hidden={hidden} />
          <Row label={texts.returnPercent} {...signedFigure(signedPercent(perf.returnPercent))} hidden={hidden} />
          <AppText variant="small" color={colors.ink3}>
            {texts.returnPercentNote}
          </AppText>
        </Group>
        {performance.error ? (
          <StaleNotice updatedAt={performance.updatedAt} error={performance.error} onRetry={performance.refetch} />
        ) : null}
        {money && cash.error ? (
          <StaleNotice updatedAt={cash.updatedAt} error={cash.error} onRetry={cash.refetch} />
        ) : null}
      </Card>

      <Card>
        <View accessibilityRole="header">
          <AppText variant="section">{texts.compositionTitle}</AppText>
        </View>
        <CompositionBar cash={perf.settledCash} stocks={perf.marketValue} hidden={hidden} />
        <View style={styles.actions}>
          <Button title={texts.addVirtualFunds} onPress={() => onMoveFunds('TOP_UP')} />
          <Button variant="secondary" title={texts.withdrawFunds} onPress={() => onMoveFunds('WITHDRAW')} />
        </View>
      </Card>
    </View>
  );
}

/** Tanda dan teks untuk Row laba/rugi. */
const signedMoney = (value) => ({ sign: moneySign(value), value: formatRupiah(value, { signed: true }) });
const signedFigure = (figure) => ({ sign: figure?.sign ?? null, value: figure?.text ?? null });

/** Kelompok angka dengan judul: Kas, Saham, Laba/rugi. */
function Group({ title, children }) {
  return (
    <View style={styles.group}>
      <View accessibilityRole="header">
        <AppText variant="headerTitle">{title}</AppText>
      </View>
      {children}
    </View>
  );
}

/** Satu angka. `sign` memberi warna untung/rugi; tandanya selalu ikut tertulis di angkanya. */
function Row({ label, value, sign = null, pending = false, hidden }) {
  const { colors, layoutScale } = useTheme();
  const isLarge = layoutScale > 1.1;
  const color = sign === 1 ? colors.gain : sign === -1 ? colors.loss : colors.ink;
  const text = value ?? texts.notAvailable;
  return (
    <View
      style={[styles.row, isLarge && largeTextRow.row]}
      accessible
      accessibilityLabel={`${label}: ${hidden ? texts.balanceHidden : text}`}
    >
      <View style={isLarge ? largeTextRow.label : styles.flex}>
        <AppText color={colors.ink2}>{label}</AppText>
      </View>
      {pending ? (
        <Skeleton width={112} height={16} />
      ) : (
        <AppText align="right" color={value ? color : colors.ink3}>
          {hidden ? HIDDEN_MONEY : text}
        </AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: space.s12,
    paddingTop: space.s12,
    paddingHorizontal: cardMargin,
  },
  loading: {
    gap: space.s16,
  },
  group: {
    gap: space.s8,
    paddingTop: space.s8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: space.s16,
  },
  flex: {
    flex: 1,
  },
  actions: {
    gap: space.s8,
    paddingTop: space.s12,
  },
});
