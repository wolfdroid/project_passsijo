import { StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { space, useTheme } from '../../theme';
import { formatPriceTimeWib } from '../../utils/datetime';
import { formatPrice } from '../../utils/money';
import AppText from '../atoms/AppText';
import Badge from '../atoms/Badge';
import ChangeMark from '../atoms/ChangeMark';
import Icon from '../atoms/Icon';
import Loading from '../atoms/Loading';
import Skeleton from '../atoms/Skeleton';
import StockLogo from '../atoms/StockLogo';

const CHANGE_STYLE = {
  1: { color: 'gain', icon: 'caret-up-fill' },
  [-1]: { color: 'loss', icon: 'caret-down-fill' },
  0: { color: 'ink2', icon: null },
};

/**
 * Ringkasan harga seperti di web: logo, kode dan nama saham, keadaan sesi, harga terakhir, dan perubahan di hari bursa
 * terakhir. Jam data hanya tampil saat datanya lama (offline/terlambat): "Data 14.05 WIB" berwarna amber (frame S4).
 *
 * @param {object} props
 * @param {{ tone: 'gain'|'neutral'|'warning'|'loss', label: string }|null} props.session
 * @param {string} props.symbol
 * @param {string} props.name
 * @param {string|null} props.lastPrice
 * @param {{ sign: 1|-1|0, absolute: string, percent: string } | null} props.change Dari dayChange().
 * @param {string} props.changeDay "hari ini", atau tanggal hari bursa terakhir.
 * @param {string|null} props.observedAt
 * @param {boolean} props.isLoading Harga pertama belum datang.
 * @param {boolean} props.isOld Data lama: harga terlambat (isPriceDelayed) atau muat ulang gagal.
 * @returns {JSX.Element}
 */
export default function StockSummary({ session, symbol, name, lastPrice, change, changeDay, observedAt, isLoading, isOld }) {
  const { colors } = useTheme();
  const time = isOld && observedAt ? formatPriceTimeWib(observedAt) : '';
  const style = change ? CHANGE_STYLE[change.sign] : null;
  return (
    <View style={styles.wrapper}>
      <View style={styles.head}>
        <StockLogo symbol={symbol} size={56} />
        <View style={styles.flex}>
          <AppText variant="section">{symbol}</AppText>
          <AppText variant="small" color={colors.ink2}>
            {name}
          </AppText>
        </View>
      </View>
      {session ? <Badge tone={session.tone} label={session.label} /> : null}
      {!session && isLoading ? <Skeleton width={72} height={24} /> : null}
      {isLoading ? (
        <Loading style={styles.price}>
          <Skeleton width={176} height={32} />
        </Loading>
      ) : (
        <View>
          <ChangeMark key={symbol} value={lastPrice} paused={isOld} />
          <AppText variant="page" fit>
            {formatPrice(lastPrice) ?? texts.notAvailable}
          </AppText>
        </View>
      )}
      <View style={styles.changeRow}>
        {isLoading ? (
          <Skeleton width={144} height={18} />
        ) : change ? (
          <View style={styles.change}>
            {style.icon ? <Icon name={style.icon} size={14} color={colors[style.color]} /> : null}
            <AppText variant="small" color={colors[style.color]}>
              {`${change.absolute} (${change.percent})`}
            </AppText>
            <AppText variant="small" color={colors.ink3}>
              {changeDay}
            </AppText>
          </View>
        ) : (
          <View style={styles.change}>
            <AppText variant="small" color={colors.ink3}>
              {texts.changeNotAvailable}
            </AppText>
          </View>
        )}
        {time ? (
          <View style={styles.time}>
            <Icon name="clock" size={12} color={colors.warning} />
            <AppText variant="caption" color={colors.warning}>
              {texts.dataAt(time)}
            </AppText>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: space.s8,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s12,
    paddingBottom: space.s4,
  },
  flex: {
    flex: 1,
  },
  /** Setinggi teks harganya, supaya kartu tidak bergeser saat harganya datang. */
  price: {
    minHeight: 40,
    justifyContent: 'center',
  },
  changeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: space.s8,
  },
  /** Selebar isinya: bila jamnya tidak muat, jam yang turun baris, bukan angka perubahannya yang terbelah. */
  change: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    columnGap: 6,
    rowGap: space.s4,
  },
  time: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s4,
  },
});
