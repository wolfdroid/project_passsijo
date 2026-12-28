import { StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { radius, space, useTheme } from '../../theme';
import { formatPriceTimeWib } from '../../utils/datetime';
import { formatPrice } from '../../utils/money';
import AppText from '../atoms/AppText';
import ChangeMark from '../atoms/ChangeMark';
import Loading from '../atoms/Loading';
import Skeleton from '../atoms/Skeleton';

/**
 * Kotak "Harga terakhir" di form order (frame I5). Persen harian tidak ditampilkan di sini:
 * guide §13.5 membatasinya ke layar Detail saham. Data lama ditandai teks "Data <jam>", tidak hanya warna.
 *
 * @param {object} props
 * @param {string|null} props.lastPrice
 * @param {string|null} props.observedAt
 * @param {boolean} props.isLoading Harga pertama belum datang.
 * @param {boolean} props.isOld Harga terlambat (isPriceDelayed) atau muat ulang gagal.
 * @returns {JSX.Element}
 */
export default function LastPriceBox({ lastPrice, observedAt, isLoading, isOld }) {
  const { colors, styles } = useTheme(makeStyles);
  const time = observedAt ? formatPriceTimeWib(observedAt) : null;
  return (
    <View style={styles.box}>
      <View style={styles.left}>
        <AppText variant="caption" color={colors.ink3}>
          {texts.lastPrice}
        </AppText>
        {isLoading ? (
          <Loading>
            <Skeleton width={88} height={24} />
          </Loading>
        ) : (
          <View>
            <ChangeMark value={lastPrice} paused={isOld} />
            <AppText variant="bodyStrong">{formatPrice(lastPrice, { cents: false }) ?? texts.notAvailable}</AppText>
          </View>
        )}
      </View>
      {time ? (
        <AppText variant="caption" color={isOld ? colors.warning : colors.ink3}>
          {isOld ? texts.dataAt(time) : time}
        </AppText>
      ) : null}
    </View>
  );
}

const makeStyles = (colors) => StyleSheet.create({
  box: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: space.s12,
    rowGap: space.s4,
    paddingVertical: space.s12,
    paddingHorizontal: space.s20,
    borderRadius: radius.card,
    backgroundColor: colors.panel,
  },
  /** Harga tidak pernah terpotong; di teks besar, jamnya yang turun ke baris berikutnya. */
  left: {
    flexGrow: 1,
    gap: space.s4,
  },
});
