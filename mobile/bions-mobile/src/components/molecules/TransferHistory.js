import { StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { space, useTheme } from '../../theme';
import { formatDayHeading, jakartaDayKey } from '../../utils/datetime';
import AppText from '../atoms/AppText';
import Card from '../atoms/Card';
import Loading from '../atoms/Loading';
import Skeleton from '../atoms/Skeleton';
import InlineError from './InlineError';
import TransferRow from './TransferRow';

/**
 * Riwayat singkat dana virtual di bawah form (Tahap 15 butir 4; tidak ada frame khusus).
 * Paling banyak 5 baris, jadi dirender langsung seperti pantauan di Beranda (bukan FlatList).
 * Baris dikelompokkan per tanggal WIB dengan judul tanggal bergaris bawah (mengikuti daftar transaksi wondr).
 * Urutan state: memuat → error → kosong → isi.
 *
 * @param {object} props
 * @param {{ data: import('../../services/transferService').Transfer[] | null, error: any, isLoading: boolean,
 *   refetch: () => void }} props.query Hasil useTransfers.
 * @param {boolean} [props.hidden=false] Nominal disembunyikan bersama saldo.
 * @returns {JSX.Element}
 */
export default function TransferHistory({ query, hidden = false }) {
  const { colors, styles } = useTheme(makeStyles);
  let body;
  if (!query.data && query.isLoading) {
    body = [0, 1].map((row) => (
      <Loading key={row} style={styles.skeleton}>
        <Skeleton width={40} height={40} />
        <Skeleton width="60%" height={18} />
      </Loading>
    ));
  } else if (!query.data && query.error) {
    body = <InlineError title={texts.transferHistoryErrorTitle} error={query.error} onRetry={query.refetch} />;
  } else if (!query.data?.length) {
    body = (
      <AppText variant="small" color={colors.ink3}>
        {texts.transferHistoryEmpty}
      </AppText>
    );
  } else {
    body = groupByDay(query.data).map((group) => (
      <View key={group.day} style={styles.group}>
        <View style={styles.dayHeading} accessibilityRole="header">
          <AppText variant="label">{formatDayHeading(group.day, texts.historyToday)}</AppText>
        </View>
        {group.items.map((transfer) => (
          <TransferRow key={transfer.transferId} transfer={transfer} hidden={hidden} />
        ))}
      </View>
    ));
  }

  return (
    <Card>
      <View accessibilityRole="header">
        <AppText variant="section">{texts.transferHistoryTitle}</AppText>
      </View>
      <View>{body}</View>
    </Card>
  );
}

/**
 * Kelompokkan transfer (sudah terbaru dulu) per tanggal WIB, urutan tetap.
 * @param {import('../../services/transferService').Transfer[]} transfers
 * @returns {{ day: string, items: import('../../services/transferService').Transfer[] }[]}
 */
function groupByDay(transfers) {
  const groups = [];
  for (const transfer of transfers) {
    const day = jakartaDayKey(transfer.completedAt ?? transfer.failedAt ?? transfer.createdAt) || 'unknown';
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.items.push(transfer);
    else groups.push({ day, items: [transfer] });
  }
  return groups;
}

const makeStyles = (colors) => StyleSheet.create({
  group: {
    paddingTop: space.s8,
  },
  dayHeading: {
    paddingBottom: space.s8,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  skeleton: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s12,
  },
});
