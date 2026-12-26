import { StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { space, useTheme } from '../../theme';
import { formatPrice, formatRupiah, moneySign } from '../../utils/money';
import { formatLots } from '../../utils/orders';
import Card from '../atoms/Card';
import FactGrid from './FactGrid';
import SectionHeader from './SectionHeader';

/**
 * Kartu "Posisi Anda" di Detail saham, lima fakta: dimiliki, bisa dijual, harga rata-rata, nilai pasar, dan laba/rugi
 * belum terealisasi.
 *
 * @param {object} props
 * @param {import('../../services/accountService').Position} props.position
 * @param {{ marketValue: string, unrealizedProfitLoss: string } | null} props.holding Dari /performance.
 * @returns {JSX.Element}
 */
export default function PositionSummary({ position, holding }) {
  const { colors } = useTheme();
  const profit = holding?.unrealizedProfitLoss;
  const sign = moneySign(profit);
  return (
    <Card flush>
      <SectionHeader title={texts.yourPosition} />
      <View style={styles.body}>
        <FactGrid
          facts={[
            { label: texts.positionHeld, value: formatLots(position.totalQuantity) },
            { label: texts.sellableLabel, value: formatLots(position.sellableQuantity) },
            { label: texts.positionAverage, value: formatPrice(position.averageCost) },
            { label: texts.marketValue, value: formatRupiah(holding?.marketValue) },
            {
              label: texts.pnlTitle,
              value: formatRupiah(profit, { signed: true }),
              color: sign === 1 ? colors.gain : sign === -1 ? colors.loss : undefined,
            },
          ]}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  body: {
    paddingTop: space.s8,
    paddingBottom: space.s20,
    paddingHorizontal: space.s20,
  },
});
