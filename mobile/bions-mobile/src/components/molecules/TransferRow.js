import { StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { radius, space, useTheme } from '../../theme';
import { formatTimeWib } from '../../utils/datetime';
import { formatRupiah, HIDDEN_MONEY } from '../../utils/money';
import AppText from '../atoms/AppText';
import Icon from '../atoms/Icon';

/** Warna teks status; status selalu tertulis, tidak hanya warna. */
const STATUS_COLOR = { FAILED: 'loss', REQUESTED: 'warning' };

/**
 * Satu baris riwayat dana virtual (tidak ada frame khusus; susunan mengikuti daftar transaksi wondr):
 * ikon bulat, jenis + jam (tanggal ada di judul kelompok), nominal tebal di kanan, dan status bila belum atau tidak berhasil.
 * Tambah dana bertanda +, tarik dana −; yang gagal tanpa tanda karena kas tidak berubah.
 *
 * @param {object} props
 * @param {import('../../services/transferService').Transfer} props.transfer
 * @param {boolean} [props.hidden=false] Nominal disembunyikan bersama saldo, juga dari label pembaca layar.
 * @returns {JSX.Element}
 */
export default function TransferRow({ transfer, hidden = false }) {
  const { colors, styles } = useTheme(makeStyles);
  const isTopUp = transfer.direction === 'TOP_UP';
  const isFailed = transfer.status === 'FAILED';
  const time = formatTimeWib(transfer.completedAt ?? transfer.failedAt ?? transfer.createdAt);
  // Hanya jam: nama dompet simulasi sama untuk semua baris.
  const subtitle = time;
  const amount = formatRupiah(transfer.amount);
  const amountText = isFailed ? amount : `${isTopUp ? '+' : '−'}${amount}`;
  const status = texts.transferStatus[transfer.status] ?? null;
  const title = isTopUp ? texts.topUpLabel : texts.withdrawLabel;

  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={[title, subtitle, hidden ? texts.balanceHidden : amountText, status].filter(Boolean).join(', ')}
    >
      <View style={[styles.circle, isFailed && styles.circleFailed]}>
        <Icon name={isTopUp ? 'plus' : 'minus'} size={20} color={isFailed ? colors.loss : colors.primaryInk} />
      </View>
      <View style={styles.text}>
        <View style={styles.line}>
          <AppText>{title}</AppText>
          <AppText variant="bodyStrong" color={isFailed ? colors.ink3 : colors.ink} fit>
            {hidden ? HIDDEN_MONEY : amountText}
          </AppText>
        </View>
        <View style={styles.line}>
          <AppText variant="caption" color={colors.ink3}>
            {subtitle}
          </AppText>
          {status && transfer.status !== 'COMPLETED' ? (
            <AppText variant="captionStrong" color={colors[STATUS_COLOR[transfer.status]] ?? colors.ink3}>
              {status}
            </AppText>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const makeStyles = (colors) => StyleSheet.create({
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s12,
    paddingVertical: space.s12,
  },
  circle: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleFailed: {
    backgroundColor: colors.lossSoft,
  },
  text: {
    flex: 1,
    gap: space.s4,
  },
  /** Jumlah yang panjang turun ke baris berikutnya, supaya judul dan jam tidak terpotong. */
  line: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: space.s12,
  },
});
