import { Pressable, StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { minTouchSize, radius, screenMargin, space, useTheme } from '../../theme';
import { formatPrice } from '../../utils/money';
import AppText from '../atoms/AppText';
import Icon from '../atoms/Icon';
import Loading from '../atoms/Loading';
import Skeleton from '../atoms/Skeleton';
import StockLogo from '../atoms/StockLogo';
import RunningLine from './RunningLine';

/**
 * Pita "Pantauan" di atas Beranda, seperti di web: saham dari semua daftar pantauan dengan harga dan perubahan
 * hariannya, berjalan sendiri bila tidak muat dan bisa digeser. Kosong atau gagal dimuat cukup satu baris; daftar
 * lengkap dan pencarian ada di Pasar.
 *
 * @param {object} props
 * @param {ReturnType<typeof import('../../hooks/useHomeData').useWatchlists>} props.query
 * @param {Array<any>} props.items Saham yang ditampilkan.
 * @param {(item: any) => { sign: 1|-1|0, percent: string }|null} props.changeOf
 * @param {(item: any) => void} props.onSelect
 * @param {() => void} props.onManage Ke daftar pantauan di Pasar.
 * @param {boolean} [props.isActive] false saat Beranda tertutup layar lain: pitanya berhenti.
 * @returns {JSX.Element}
 */
export default function WatchStrip({ query, items, changeOf, onSelect, onManage, isActive }) {
  const { colors, styles } = useTheme(makeStyles);
  const isWaiting = query.updatedAt == null && !query.error;
  let content;
  if (isWaiting) {
    content = (
      <Loading style={styles.waiting}>
        <Skeleton width={104} height={18} />
        <Skeleton width={104} height={18} />
      </Loading>
    );
  } else if (items.length === 0) {
    content = (
      <AppText variant="small" color={colors.ink2}>
        {query.updatedAt == null ? texts.watchlistErrorTitle : texts.watchlistEmptyTitle}
      </AppText>
    );
  } else {
    content = items.map((item) => {
      const change = changeOf(item);
      const price = formatPrice(item.quote?.lastPrice) ?? texts.priceNotAvailable;
      return (
        <Pressable
          key={item.instrumentId}
          onPress={() => onSelect(item)}
          accessibilityRole="button"
          accessibilityLabel={[item.symbol, item.name, price, change?.percent].filter(Boolean).join(', ')}
          style={({ pressed }) => [styles.item, pressed && styles.pressed]}
        >
          <StockLogo symbol={item.symbol} size={24} />
          <AppText variant="label">{item.symbol}</AppText>
          <AppText variant="small" color={colors.ink2} tabular>
            {price}
          </AppText>
          {change ? <Change change={change} /> : null}
        </Pressable>
      );
    });
  }

  return (
    <View style={styles.strip}>
      <RunningLine label={texts.watchlistTitle} isActive={isActive}>
        <View style={styles.content}>
          <AppText variant="small" color={colors.ink3}>
            {texts.watchlistTitle}
          </AppText>
          {content}
          <Pressable
            onPress={onManage}
            accessibilityRole="link"
            style={({ pressed }) => [styles.item, pressed && styles.pressed]}
          >
            <AppText variant="label" underline>
              {texts.watchStripManage}
            </AppText>
          </Pressable>
        </View>
      </RunningLine>
    </View>
  );
}

/** Persen harian: ikon arah dan tanda, tidak hanya warna. */
export function Change({ change }) {
  const { colors, styles } = useTheme(makeStyles);
  const color = change.sign === 1 ? colors.gain : change.sign === -1 ? colors.loss : colors.ink2;
  return (
    <View style={styles.change}>
      {change.sign ? (
        <Icon name={change.sign === 1 ? 'caret-up-fill' : 'caret-down-fill'} size={12} color={color} />
      ) : null}
      <AppText variant="small" color={color} tabular>
        {change.percent}
      </AppText>
    </View>
  );
}

const makeStyles = (colors) =>
  StyleSheet.create({
    strip: {
      backgroundColor: colors.panel,
      borderTopWidth: 1,
      borderBottomWidth: 1,
      borderColor: colors.line,
    },
    content: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s12,
      paddingHorizontal: screenMargin,
    },
    waiting: {
      flexDirection: 'row',
      gap: space.s12,
    },
    item: {
      minHeight: minTouchSize,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s8,
      paddingHorizontal: space.s4,
      borderRadius: radius.r8,
    },
    change: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
    },
    pressed: {
      opacity: 0.6,
    },
  });
