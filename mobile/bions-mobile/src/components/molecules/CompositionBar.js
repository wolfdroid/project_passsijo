import { StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { radius, space, useTheme } from '../../theme';
import { formatRupiah, HIDDEN_MONEY, shareOf } from '../../utils/money';
import AppText from '../atoms/AppText';

/**
 * Pembagian kas dan saham: bilah dua warna, lalu satu baris per jenis dengan porsi dan jumlahnya. Porsi dihitung dari
 * kas settle dan nilai saham (sama dengan web); tidak ditebak bila salah satunya belum ada.
 *
 * @param {object} props
 * @param {string|null} props.cash Kas settle.
 * @param {string|null} props.stocks Nilai pasar saham.
 * @param {boolean} props.hidden Jumlah rupiah disembunyikan; porsinya tetap tampil.
 * @returns {JSX.Element}
 */
export default function CompositionBar({ cash, stocks, hidden }) {
  const { colors, styles } = useTheme(makeStyles);
  const shares = cash == null || stocks == null ? null : shareOf([cash, stocks]);
  if (!shares) {
    return <AppText color={colors.ink2}>{texts.equityNoSplit}</AppText>;
  }
  const parts = [
    { key: 'cash', label: texts.cashTitle, value: cash, share: shares[0], color: colors.tealDeep },
    { key: 'stocks', label: texts.stocksTitle, value: stocks, share: shares[1], color: colors.brandTeal },
  ];
  /** Koma desimal di kedua bahasa, sama dengan angka perdagangan lain. */
  const percent = (part) => `${(part.share / 10).toFixed(1).replace('.', ',')}%`;
  return (
    <View style={styles.wrapper}>
      <View
        style={styles.bar}
        accessible
        accessibilityRole="image"
        accessibilityLabel={texts.equityCompositionLabel(percent(parts[0]), percent(parts[1]))}
      >
        {parts.map((part) =>
          part.share > 0 ? (
            <View key={part.key} style={[styles.segment, { flex: part.share, backgroundColor: part.color }]} />
          ) : null,
        )}
      </View>
      {parts.map((part) => (
        <View
          key={part.key}
          style={styles.row}
          accessible
          accessibilityLabel={[part.label, percent(part), hidden ? texts.balanceHidden : formatRupiah(part.value)].join(
            ', ',
          )}
        >
          <View style={[styles.swatch, { backgroundColor: part.color }]} />
          <View style={styles.label}>
            <AppText>{part.label}</AppText>
          </View>
          <AppText color={colors.ink2}>{percent(part)}</AppText>
          <View style={styles.amount}>
            <AppText align="right" fit>
              {hidden ? HIDDEN_MONEY : formatRupiah(part.value)}
            </AppText>
          </View>
        </View>
      ))}
    </View>
  );
}

const makeStyles = (colors) =>
  StyleSheet.create({
    wrapper: {
      gap: space.s8,
    },
    bar: {
      flexDirection: 'row',
      gap: space.s4,
      height: 10,
      marginBottom: space.s4,
    },
    segment: {
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.ink3,
    },
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      columnGap: space.s12,
    },
    swatch: {
      width: 12,
      height: 12,
      borderRadius: 3,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.ink3,
    },
    /** Nama tidak pernah dipenggal: pada teks besar jumlahnya yang pindah ke baris berikutnya. */
    label: {
      flexGrow: 1,
      flexShrink: 0,
    },
    amount: {
      minWidth: 132,
      flexShrink: 1,
      marginLeft: 'auto',
    },
  });
