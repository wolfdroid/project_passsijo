import { StyleSheet, View } from 'react-native';
import { colors, radius, space } from '../../theme';
import { HIDDEN_MONEY } from '../../utils/money';
import { texts } from '../../utils/texts';
import AppText from '../atoms/AppText';
import Skeleton from '../atoms/Skeleton';

/**
 * Kartu rincian: judul kecil (opsional) + kartu putih bergaris tepi berisi baris label–nilai.
 * Dipakai Tinjau order, Tinjau dana, dan layar hasil supaya rincian angka tampil seragam.
 *
 * @param {object} props
 * @param {string|null} [props.title]
 * @param {import('react').ReactNode} props.children Baris `DetailRow`.
 * @returns {JSX.Element}
 */
export default function DetailCard({ title = null, children }) {
  return (
    <View style={styles.section}>
      {title ? (
        <View accessibilityRole="header" style={styles.title}>
          <AppText variant="label" color={colors.textMuted}>
            {title}
          </AppText>
        </View>
      ) : null}
      <View style={styles.card}>{children}</View>
    </View>
  );
}

/**
 * Satu baris label–nilai di DetailCard. Nilai kosong tampil "Belum tersedia", bukan nol.
 *
 * @param {object} props
 * @param {string} props.label
 * @param {string|null} props.value
 * @param {boolean} [props.strong=false] Nilai tebal (mis. total).
 * @param {boolean} [props.pending=false] Nilai sedang dimuat (skeleton).
 * @param {boolean} [props.divided=false] Baris penutup, dipisah garis tipis dari baris di atasnya.
 * @param {boolean} [props.hidden=false] Nilai uang disembunyikan, juga dari label pembaca layar.
 * @param {string} [props.color=colors.text]
 * @returns {JSX.Element}
 */
export function DetailRow({
  label,
  value,
  strong = false,
  pending = false,
  divided = false,
  hidden = false,
  color = colors.text,
}) {
  return (
    <View
      style={[styles.row, divided && styles.divided]}
      accessible
      accessibilityLabel={`${label}: ${hidden ? texts.balanceHidden : (value ?? texts.notAvailable)}`}
    >
      <View style={styles.label}>
        <AppText color={colors.textSubtle}>{label}</AppText>
      </View>
      {pending ? (
        <Skeleton width={112} height={16} />
      ) : (
        <View style={styles.value}>
          <AppText variant={strong ? 'bodyStrong' : 'body'} align="right" color={value ? color : colors.textSubtle}>
            {hidden ? HIDDEN_MONEY : (value ?? texts.notAvailable)}
          </AppText>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: space.s8,
  },
  title: {
    paddingHorizontal: space.s4,
  },
  card: {
    paddingHorizontal: space.s16,
    paddingVertical: space.s4,
    borderRadius: radius.r16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  row: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s16,
    paddingVertical: space.s8,
  },
  divided: {
    marginTop: space.s4,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  label: {
    flex: 1,
  },
  /** Nilai panjang (mis. nama akun) membungkus ke baris baru, tidak mendesak label. */
  value: {
    flexShrink: 1,
    maxWidth: '70%',
  },
});
