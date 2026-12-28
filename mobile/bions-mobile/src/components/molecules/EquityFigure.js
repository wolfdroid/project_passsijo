import { Pressable, StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { radius, space, useTheme } from '../../theme';
import { formatWhenWib } from '../../utils/datetime';
import { moneySign } from '../../utils/money';
import AppText from '../atoms/AppText';
import Badge from '../atoms/Badge';
import Icon from '../atoms/Icon';
import MoneyText from '../atoms/MoneyText';
import BalanceToggle from './BalanceToggle';
import DoubleTapArea from './DoubleTapArea';

/**
 * Bagian atas kartu "Total ekuitas" (Beranda dan Portofolio), hijau tua seperti di web: total, laba/rugi run dalam
 * kapsul, dan jam hitungnya. Menutupi padding Card tempatnya berdiri. Tombol mata menutup semua nilai rupiah; selama
 * tertutup, kapsulnya juga tidak menyebut untung atau rugi.
 *
 * @param {object} props
 * @param {import('../../services/accountService').Performance} props.performance
 * @param {boolean} props.hidden
 * @param {() => void} props.onToggleHidden
 * @returns {JSX.Element}
 */
export default function EquityFigure({ performance, hidden, onToggleHidden }) {
  const { colors, styles, layoutScale } = useTheme(makeStyles);
  // Dengan teks besar, jumlah puluhan juta ke atas tidak muat memakai ukuran judul halaman.
  const variant = layoutScale > 1.25 ? 'heading' : layoutScale > 1.1 ? 'figure' : 'page';
  const sign = moneySign(performance.netProfitLoss);
  const shownSign = hidden ? 0 : sign;
  // Hari ini cukup jamnya ("Per 21.11 WIB"); hari lain lengkap dengan tanggal.
  const when = performance.asOf ? formatWhenWib(performance.asOf, (time) => time) : null;
  return (
    <View style={styles.head}>
      <View style={styles.row}>
        <View style={styles.flex}>
          <AppText color={colors.navInk}>{texts.totalEquity}</AppText>
        </View>
        <BalanceToggle hidden={hidden} onToggle={onToggleHidden} color={colors.navInk} />
      </View>
      <DoubleTapArea onDoubleTap={onToggleHidden} style={styles.figures}>
        <MoneyText
          value={performance.totalEquity}
          variant={variant}
          color={colors.onDeep}
          hiddenColor={colors.onDeep}
          hidden={hidden}
        />
        {performance.valuationComplete === false ? (
          <AppText variant="small" color={colors.navInk}>
            {texts.valuationIncomplete}
          </AppText>
        ) : null}
        <View style={styles.foot}>
          {sign !== null ? (
            <View style={styles.pill}>
              {shownSign !== 0 ? (
                <Icon
                  name={shownSign === 1 ? 'caret-up-fill' : 'caret-down-fill'}
                  size={14}
                  color={shownSign === 1 ? colors.sim : colors.onDeep}
                />
              ) : null}
              <AppText variant="small" color={colors.navInk}>
                {texts.profitLabel(shownSign)}
              </AppText>
              <MoneyText
                value={performance.netProfitLoss}
                variant="small"
                color={shownSign === 1 ? colors.sim : colors.onDeep}
                hiddenColor={colors.onDeep}
                signed
                hidden={hidden}
              />
            </View>
          ) : null}
          {when ? (
            <AppText variant="small" color={colors.navInk}>
              {texts.asOf(when)}
            </AppText>
          ) : null}
        </View>
      </DoubleTapArea>
      {performance.valuationStale ? (
        <Badge tone="warning" icon="clock-counter-clockwise" label={texts.valuationStale} />
      ) : null}
    </View>
  );
}

const makeStyles = (colors) =>
  StyleSheet.create({
    /** Margin negatif sebesar padding Card, supaya warnanya sampai ke tepi kartu. */
    head: {
      gap: space.s8,
      margin: -space.s20,
      marginBottom: space.s4,
      padding: space.s20,
      borderTopLeftRadius: radius.card,
      borderTopRightRadius: radius.card,
      backgroundColor: colors.tealDeep,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s8,
    },
    flex: {
      flex: 1,
    },
    figures: {
      gap: space.s8,
    },
    foot: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: space.s8,
    },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s8,
      paddingVertical: space.s4,
      paddingHorizontal: space.s12,
      borderRadius: radius.pill,
      backgroundColor: colors.navActive,
    },
  });
