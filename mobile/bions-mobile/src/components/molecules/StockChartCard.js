import { StyleSheet, View } from 'react-native';
import { colors, radius, space } from '../../theme';
import { CHART_PERIODS, chartPoints } from '../../utils/market';
import { texts } from '../../utils/texts';
import PeriodSelector from './PeriodSelector';
import PriceChart from './PriceChart';

/**
 * Kartu grafik Detail saham (frame I3): grafik harga penutupan dan pilihan periode dalam satu kartu putih.
 *
 * @param {object} props
 * @param {{ data: any[]|null, isLoading: boolean, error: any, refetch: () => void }} props.bars
 * @param {string} props.symbol
 * @param {string} props.period Kunci CHART_PERIODS.
 * @param {string} props.periodLabel
 * @param {(key: string) => void} props.onChangePeriod
 * @returns {JSX.Element}
 */
export default function StockChartCard({ bars, symbol, period, periodLabel, onChangePeriod }) {
  return (
    <View style={styles.card}>
      <PriceChart
        points={bars.data ? chartPoints(bars.data) : null}
        isLoading={bars.isLoading}
        error={bars.error}
        onRetry={bars.refetch}
        accessibilityLabel={texts.chartLabel(symbol, periodLabel)}
      />
      <PeriodSelector
        options={CHART_PERIODS}
        value={period}
        onChange={onChangePeriod}
        accessibilityLabel={texts.periodLabel}
      />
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
});
