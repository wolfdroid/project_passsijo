import { StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { radius, space, useTheme } from '../../theme';
import { formatRupiah, HIDDEN_MONEY } from '../../utils/money';
import AppText from '../atoms/AppText';
import Icon from '../atoms/Icon';
import Skeleton from '../atoms/Skeleton';

/**
 * Kas sebelum → sesudah (komponen "Sebelum sesudah", frame I17): kotak canvas, dua kolom, panah di tengah.
 *
 * @param {object} props
 * @param {string} props.beforeLabel
 * @param {string|null} props.before String uang dari server.
 * @param {string} props.afterLabel
 * @param {string|null} props.after Null: belum ada jumlah, tampil "—".
 * @param {boolean} [props.isLoading=false]
 * @param {boolean} [props.hidden=false] Saldo disembunyikan, juga dari label pembaca layar.
 * @returns {JSX.Element}
 */
export default function CashChange({ beforeLabel, before, afterLabel, after, isLoading = false, hidden = false }) {
  const { colors, styles, layoutScale } = useTheme(makeStyles);
  // Dengan teks besar, dua jumlah tidak muat sebaris tanpa terpotong, jadi disusun ke bawah.
  const stacked = layoutScale > 1.1;
  return (
    <View style={[styles.box, stacked && styles.stacked]}>
      <Column label={beforeLabel} value={formatRupiah(before)} isLoading={isLoading} hidden={hidden} stacked={stacked} />
      {stacked ? null : <Icon name="caret-right" size={16} color={colors.ink3} />}
      <Column label={afterLabel} value={formatRupiah(after)} isLoading={isLoading} hidden={hidden && after !== null} stacked={stacked} />
    </View>
  );
}

function Column({ label, value, isLoading, hidden, stacked }) {
  const { colors, styles } = useTheme(makeStyles);
  return (
    <View
      style={[styles.column, !stacked && styles.half]}
      accessible
      accessibilityLabel={`${label}: ${hidden ? texts.balanceHidden : (value ?? texts.notAvailable)}`}
    >
      <AppText variant="caption" color={colors.ink3}>
        {label}
      </AppText>
      {isLoading ? (
        <Skeleton width="90%" height={22} />
      ) : (
        <AppText variant="bodyStrong" fit>
          {hidden ? HIDDEN_MONEY : (value ?? '—')}
        </AppText>
      )}
    </View>
  );
}

const makeStyles = (colors) => StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s8,
    paddingVertical: space.s16,
    paddingHorizontal: space.s20,
    borderRadius: radius.card,
    backgroundColor: colors.panel,
  },
  stacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: space.s12,
  },
  half: {
    flex: 1,
  },
  column: {
    gap: space.s4,
  },
});
