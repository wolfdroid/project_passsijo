import { StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { radius, space, useTheme } from '../../theme';
import { formatInteger, formatPrice, toCents } from '../../utils/money';
import AppText from '../atoms/AppText';
import Card from '../atoms/Card';
import FactGrid from './FactGrid';
import SectionHeader from './SectionHeader';

/**
 * "Harga hari ini", lima angka seperti di web: rentang harian (terendah–tertinggi) dengan penanda harga terakhir, lalu
 * pembukaan, penutupan lalu, dan volume. Tanpa harga hari ini, isinya hari bursa terakhir dan judulnya menyebut
 * tanggalnya.
 *
 * @param {object} props
 * @param {import('../../services/instrumentService').Bar|null} props.dayBar Dari latestPricedBar().
 * @param {string|null} props.dayLabel Tanggal `dayBar` bila bukan hari ini, mis. "10 Des".
 * @param {boolean} props.isRunning Sesi hari ini masih berjalan, jadi angkanya masih bisa berubah.
 * @param {string|null} [props.lastPrice] Untuk penanda di bilah rentang harian.
 * @param {import('react').ReactNode} [props.children] Isi tambahan di bawah angka, di kartu yang sama.
 * @returns {JSX.Element}
 */
export default function TodayStats({ dayBar, dayLabel, isRunning, lastPrice = null, children }) {
  const { styles } = useTheme(makeStyles);
  return (
    <Card flush>
      <SectionHeader
        title={dayLabel ? texts.statsTitleOn(dayLabel) : texts.statsTitle}
        meta={isRunning && !dayLabel ? texts.statsRunning : undefined}
      />
      <View style={styles.card}>
        <DayRange low={dayBar?.low ?? null} high={dayBar?.high ?? null} last={lastPrice ?? dayBar?.close} />
        <View style={styles.rule} />
        <FactGrid
          facts={[
            { label: texts.statOpen, value: formatPrice(dayBar?.open) },
            { label: texts.statPrevClose, value: formatPrice(dayBar?.previousClose) },
            { label: texts.statVolume, value: dayBar ? formatInteger(dayBar.volume) : null },
          ]}
        />
      </View>
      {children}
    </Card>
  );
}

/** Bilah terendah–tertinggi hari itu; penanda harga terakhir bila ketiganya terbaca dan rentangnya > 0. */
function DayRange({ low, high, last }) {
  const { styles } = useTheme(makeStyles);
  const lowCents = toCents(low);
  const highCents = toCents(high);
  const lastCents = toCents(last);
  let position = null;
  if (lowCents !== null && highCents !== null && lastCents !== null && highCents > lowCents) {
    const clamped = lastCents < lowCents ? lowCents : lastCents > highCents ? highCents : lastCents;
    // Hanya untuk posisi gambar (persen), bukan perhitungan uang.
    position = Number(((clamped - lowCents) * 1000n) / (highCents - lowCents)) / 10;
  }

  return (
    <View style={styles.range}>
      <View style={styles.rangeLabels}>
        <Cell label={texts.statLow} value={formatPrice(low)} />
        <Cell label={texts.statHigh} value={formatPrice(high)} alignRight />
      </View>
      {position !== null ? (
        <View style={styles.track} accessible={false} importantForAccessibility="no-hide-descendants">
          <View style={[styles.fill, { width: `${position}%` }]} />
          <View style={[styles.marker, { left: `${position}%` }]} />
        </View>
      ) : null}
    </View>
  );
}

function Cell({ label, value, alignRight = false }) {
  const { colors, styles } = useTheme(makeStyles);
  const align = alignRight ? 'right' : 'left';
  return (
    <View
      style={[styles.cell, alignRight && styles.right]}
      accessible
      accessibilityLabel={`${label}: ${value ?? texts.notAvailable}`}
    >
      <AppText variant="caption" color={colors.ink2} align={align}>
        {label}
      </AppText>
      <AppText color={value ? colors.ink : colors.ink3} align={align} tabular fit>
        {value ?? texts.notAvailable}
      </AppText>
    </View>
  );
}

const MARKER = 14;

const makeStyles = (colors) => StyleSheet.create({
  card: {
    gap: space.s16,
    paddingTop: space.s8,
    paddingBottom: space.s20,
    paddingHorizontal: space.s20,
  },
  range: {
    gap: space.s12,
  },
  /** Tanpa gap: dua sel 50% sudah memenuhi lebar; gap membuat kolom Tertinggi keluar dari kartu. */
  rangeLabels: {
    flexDirection: 'row',
  },
  track: {
    height: 6,
    marginHorizontal: MARKER / 2,
    borderRadius: radius.pill,
    backgroundColor: colors.disabled,
  },
  fill: {
    height: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
  },
  marker: {
    position: 'absolute',
    top: -(MARKER - 6) / 2,
    width: MARKER,
    height: MARKER,
    marginLeft: -MARKER / 2,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.panel,
    backgroundColor: colors.primary,
  },
  rule: {
    height: 1,
    backgroundColor: colors.line,
  },
  cell: {
    width: '50%',
    gap: space.s4,
    paddingRight: space.s8,
  },
  right: {
    alignItems: 'flex-end',
    paddingRight: 0,
    paddingLeft: space.s8,
  },
});
