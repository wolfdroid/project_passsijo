import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { useUiStore } from '../../store/useUiStore';
import { minTouchSize, radius, space, useTheme } from '../../theme';
import { formatPrice } from '../../utils/money';
import AppText from '../atoms/AppText';
import Icon from '../atoms/Icon';
import StockLogo from '../atoms/StockLogo';

/**
 * Baris saham (komponen "Pantau=Tanpa/Ya", tinggi 68). Dipakai di Pasar dan pemilih saham.
 * Ditekan membuka Detail saham. Bila `watch` diisi, ada tombol bintang 44 di kanan (frame I1).
 * Mode Pasar (`market`): harga berangka tabular, persen harian di bawah harga (keputusan pemilik
 * 22 Des 2026), label kuning untuk saham disuspensi/dihentikan, dan ikon jam bila harga terlambat.
 *
 * @param {object} props
 * @param {{ instrumentId: number, symbol: string, name: string, quote: { lastPrice: string|null }|null }} props.item
 * @param {(item: any) => void} props.onPress
 * @param {{ isSaved: boolean, isBusy: boolean, onToggle: () => void }} [props.watch]
 * @param {boolean} [props.market=false]
 * @param {{ sign: 1|-1|0, percent: string }|null} [props.change] Dari dayChange(); null = tidak tampil.
 * @param {boolean} [props.isDelayed=false] Dari isPriceDelayed().
 * @returns {JSX.Element}
 */
export default function StockRow({ item, onPress, watch, market = false, change = null, isDelayed = false }) {
  const { colors, ripple, styles } = useTheme(makeStyles);
  const isCompact = useUiStore((s) => s.prefs.compactRows);
  const price = formatPrice(item.quote?.lastPrice);
  const tradingStatus = item.quote?.tradingStatus;
  const isPaused =
    market && (item.status === 'SUSPENDED' || tradingStatus === 'SUSPENDED' || tradingStatus === 'HALTED');
  const pausedLabel = isPaused ? texts.tradingStatus[tradingStatus === 'HALTED' ? 'HALTED' : 'SUSPENDED'] : null;
  const changeColor = change?.sign === 1 ? colors.gain : change?.sign === -1 ? colors.loss : colors.ink3;
  const label = [
    item.symbol,
    item.name,
    price ?? texts.priceNotAvailable,
    change?.percent,
    pausedLabel,
    isDelayed ? texts.marketPriceStale : null,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <View style={styles.wrapper}>
      <Pressable
        android_ripple={ripple}
        onPress={() => onPress(item)}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={({ pressed }) => [
          styles.row,
          isCompact && styles.compact,
          watch && styles.rowWithWatch,
          pressed && styles.pressed,
        ]}
      >
        <StockLogo symbol={item.symbol} size={isCompact ? 24 : 40} />
        <View style={[styles.identity, isCompact && styles.tight]}>
          <View style={styles.symbolRow}>
            <AppText variant="label" numberOfLines={1}>
              {item.symbol}
            </AppText>
            {pausedLabel ? (
              <View style={styles.paused}>
                <AppText variant="captionStrong" color={colors.warning}>
                  {pausedLabel}
                </AppText>
              </View>
            ) : null}
          </View>
          <AppText variant="small" color={colors.ink3} numberOfLines={2}>
            {item.name}
          </AppText>
        </View>
        <View style={[styles.priceCol, isCompact && styles.tight]}>
          {price ? (
            <View style={styles.priceRow}>
              {isDelayed ? <Icon name="clock-counter-clockwise" size={14} color={colors.warning} /> : null}
              <AppText align="right" tabular={market} color={isPaused ? colors.ink3 : colors.ink}>
                {price}
              </AppText>
            </View>
          ) : (
            <AppText variant="small" color={colors.ink3} align="right">
              {texts.priceNotAvailable}
            </AppText>
          )}
          {change ? (
            <AppText variant="captionStrong" color={changeColor} align="right" tabular>
              {change.percent}
            </AppText>
          ) : null}
        </View>
      </Pressable>
      {watch ? (
        <Pressable
          onPress={watch.onToggle}
          disabled={watch.isBusy}
          accessibilityRole="button"
          accessibilityLabel={texts.watchToggle(watch.isSaved, item.symbol)}
          accessibilityState={{ selected: watch.isSaved, busy: watch.isBusy }}
          style={({ pressed }) => [styles.star, pressed && styles.starPressed]}
        >
          {watch.isBusy ? (
            <ActivityIndicator color={colors.primaryInk} />
          ) : (
            <Icon
              name={watch.isSaved ? 'star-fill' : 'star'}
              size={24}
              color={watch.isSaved ? colors.orange : colors.ink2}
            />
          )}
        </Pressable>
      ) : null}
    </View>
  );
}

const makeStyles = (colors) => StyleSheet.create({
  wrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.panel,
  },
  row: {
    flex: 1,
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s12,
    paddingVertical: space.s12,
    paddingHorizontal: space.s20,
  },
  compact: {
    minHeight: 52,
    paddingVertical: space.s4,
  },
  tight: {
    gap: 0,
  },
  rowWithWatch: {
    paddingRight: space.s4,
  },
  pressed: {
    backgroundColor: colors.bg,
  },
  identity: {
    flex: 1,
    gap: space.s4,
  },
  symbolRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s8,
  },
  paused: {
    paddingVertical: 1,
    paddingHorizontal: space.s8,
    borderRadius: radius.r8,
    backgroundColor: colors.warningSoft,
  },
  priceCol: {
    alignItems: 'flex-end',
    gap: 2,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s4,
  },
  star: {
    width: minTouchSize,
    height: minTouchSize,
    marginRight: space.s8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  starPressed: {
    opacity: 0.5,
  },
});
