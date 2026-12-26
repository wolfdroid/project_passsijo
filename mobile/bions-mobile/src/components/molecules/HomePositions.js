import { Fragment } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { largeTextRow, space, useTheme } from '../../theme';
import { formatPrice, formatRupiah, HIDDEN_MONEY, moneySign } from '../../utils/money';
import { formatLots } from '../../utils/orders';
import AppText from '../atoms/AppText';
import StockLogo from '../atoms/StockLogo';
import Divider from './Divider';
import SectionCard from './SectionCard';

/** Baris di Beranda; selengkapnya di Portofolio. */
const MAX_ROWS = 5;

/**
 * Kartu "Posisi saham" di Beranda, dari `holdings` GET /performance. Kolom tabel web diringkas jadi dua baris per saham:
 * kode dengan jumlah dan harga terakhir, lalu nilai pasar dengan laba/rugi belum terealisasi.
 *
 * @param {object} props
 * @param {import('../../services/accountService').Holding[]} props.holdings
 * @param {boolean} props.hidden
 * @param {(holding: import('../../services/accountService').Holding) => void} props.onSelect
 * @param {() => void} props.onSeeAll
 * @returns {JSX.Element}
 */
export default function HomePositions({ holdings, hidden, onSelect, onSeeAll }) {
  const { colors, styles, layoutScale } = useTheme(makeStyles);
  const isLarge = layoutScale > 1.1;
  const rows = holdings.slice(0, MAX_ROWS);
  return (
    <SectionCard
      title={texts.positionsTitle}
      pillar={{ tone: 'invest', label: texts.pillarInvest }}
      linkLabel={texts.positionsOpen}
      onPressLink={onSeeAll}
    >
      {rows.length === 0 ? (
        <View style={styles.empty}>
          <AppText>{texts.positionsEmptyTitle}</AppText>
          <AppText variant="small" color={colors.ink2}>
            {texts.positionsEmptyBody}
          </AppText>
        </View>
      ) : null}
      {rows.map((holding, index) => {
        const sign = moneySign(holding.unrealizedProfitLoss);
        const profitColor = sign === 1 ? colors.gain : sign === -1 ? colors.loss : colors.ink2;
        const lots = formatLots(holding.totalQuantity);
        const price = formatPrice(holding.price);
        const value = formatRupiah(holding.marketValue) ?? texts.notAvailable;
        const profit = formatRupiah(holding.unrealizedProfitLoss, { signed: true });
        const money = hidden ? texts.balanceHidden : [value, profit].filter(Boolean).join(', ');
        return (
          <Fragment key={holding.instrumentId}>
            {index > 0 ? <Divider /> : null}
            <Pressable
              onPress={() => onSelect(holding)}
              accessibilityRole="button"
              accessibilityLabel={[holding.symbol, lots, price, money].filter(Boolean).join(', ')}
              accessibilityHint={texts.positionHint}
              style={({ pressed }) => [styles.row, isLarge && largeTextRow.row, pressed && styles.pressed]}
            >
              <View style={[styles.identity, isLarge ? largeTextRow.label : styles.flex]}>
                <StockLogo symbol={holding.symbol} />
                <View style={[styles.flex, styles.lines]}>
                  <AppText variant="bodyStrong">{holding.symbol}</AppText>
                  <AppText variant="small" color={colors.ink2}>
                    {[lots, price].filter(Boolean).join(' · ')}
                  </AppText>
                  {holding.isStale ? (
                    <AppText variant="caption" color={colors.warning}>
                      {texts.marketPriceStale}
                    </AppText>
                  ) : null}
                </View>
              </View>
              <View style={styles.right}>
                <AppText align="right">
                  {hidden ? HIDDEN_MONEY : value}
                </AppText>
                {profit ? (
                  <AppText variant="small" color={profitColor} align="right">
                    {hidden ? HIDDEN_MONEY : profit}
                  </AppText>
                ) : null}
              </View>
            </Pressable>
          </Fragment>
        );
      })}
    </SectionCard>
  );
}

const makeStyles = (colors) =>
  StyleSheet.create({
    row: {
      minHeight: 68,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s12,
      paddingVertical: space.s12,
      paddingHorizontal: space.s20,
    },
    empty: {
      gap: space.s4,
      paddingVertical: space.s8,
      paddingHorizontal: space.s20,
    },
    identity: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s12,
    },
    flex: {
      flex: 1,
    },
    lines: {
      gap: 2,
    },
    right: {
      alignItems: 'flex-end',
      gap: 2,
    },
    pressed: {
      backgroundColor: colors.bg,
    },
  });
