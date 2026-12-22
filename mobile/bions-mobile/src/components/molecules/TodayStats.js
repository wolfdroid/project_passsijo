import { StyleSheet, View } from 'react-native';
import { colors, radius, space } from '../../theme';
import { TRADING_STATUS_LABEL, priceRange } from '../../utils/market';
import { formatPrice, toCents } from '../../utils/money';
import { formatLots } from '../../utils/orders';
import { texts } from '../../utils/texts';
import AppText from '../atoms/AppText';
import StatusPill from '../atoms/StatusPill';
import SectionHeader from './SectionHeader';

/** Warna titik status perdagangan; status tetap tertulis, tidak hanya warna. */
const STATUS_TONE = { TRADING: 'done', HALTED: 'waiting', SUSPENDED: 'error', CLOSED: 'neutral' };

/**
 * "Statistik hari ini" (frame I3b) dalam satu kartu: rentang harian (terendah–tertinggi) dengan penanda
 * harga terakhir, lalu kisi dua kolom: pembukaan, tutup sebelumnya, volume, status, dan rentang periode grafik.
 * Tanpa harga hari ini, isinya hari bursa terakhir dan judulnya menyebut tanggalnya.
 * Nilai yang belum ada → "Belum tersedia".
 *
 * @param {object} props
 * @param {import('../../services/instrumentService').Bar|null} props.dayBar Dari latestPricedBar().
 * @param {string|null} props.dayLabel Tanggal `dayBar` bila bukan hari ini, mis. "10 Des".
 * @param {import('../../services/instrumentService').Bar[]|null} props.bars Bar periode grafik.
 * @param {string} props.periodLabel
 * @param {string|undefined} props.tradingStatus
 * @param {string|null} [props.lastPrice] Untuk penanda di bilah rentang harian.
 * @returns {JSX.Element}
 */
export default function TodayStats({ dayBar, dayLabel, bars, periodLabel, tradingStatus, lastPrice = null }) {
  const statusLabel = TRADING_STATUS_LABEL[tradingStatus] ?? null;
  return (
    <View>
      <SectionHeader title={dayLabel ? texts.statsTitleOn(dayLabel) : texts.statsTitle} />
      <View style={styles.outer}>
        <View style={styles.card}>
          <DayRange low={dayBar?.low ?? null} high={dayBar?.high ?? null} last={lastPrice ?? dayBar?.close} />
          <View style={styles.rule} />
          <View style={styles.grid}>
            <Cell label={texts.statOpen} value={formatPrice(dayBar?.open)} />
            <Cell label={texts.statPrevClose} value={formatPrice(dayBar?.previousClose)} />
            <Cell label={texts.statVolume} value={dayBar ? formatLots(dayBar.volume) : null} />
            <Cell label={texts.statTradingStatus} value={statusLabel} tone={STATUS_TONE[tradingStatus] ?? 'neutral'} />
            <Cell label={texts.statRange(periodLabel)} value={priceRange(bars)} wide />
          </View>
        </View>
      </View>
    </View>
  );
}

/** Bilah terendah–tertinggi hari itu; penanda harga terakhir bila ketiganya terbaca dan rentangnya > 0. */
function DayRange({ low, high, last }) {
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

function Cell({ label, value, tone = null, wide = false, alignRight = false }) {
  const align = alignRight ? 'right' : 'left';
  return (
    <View
      style={[styles.cell, wide && styles.wide, alignRight && styles.right]}
      accessible
      accessibilityLabel={`${label}: ${value ?? texts.notAvailable}`}
    >
      <AppText variant="caption" color={colors.textSubtle} align={align}>
        {label}
      </AppText>
      {tone && value ? (
        <StatusPill label={value} tone={tone} />
      ) : (
        <AppText variant="valueStrong" color={value ? colors.text : colors.textSubtle} align={align} fit tabular>
          {value ?? texts.notAvailable}
        </AppText>
      )}
    </View>
  );
}

const MARKER = 14;

const styles = StyleSheet.create({
  outer: {
    paddingHorizontal: space.s20,
  },
  card: {
    padding: space.s16,
    gap: space.s16,
    borderRadius: radius.r16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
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
    backgroundColor: colors.sunken,
  },
  fill: {
    height: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.tealSoft,
  },
  marker: {
    position: 'absolute',
    top: -(MARKER - 6) / 2,
    width: MARKER,
    height: MARKER,
    marginLeft: -MARKER / 2,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.surface,
    backgroundColor: colors.tealDark,
  },
  rule: {
    height: 1,
    backgroundColor: colors.line,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: space.s16,
  },
  cell: {
    width: '50%',
    gap: space.s4,
    paddingRight: space.s8,
  },
  wide: {
    width: '100%',
  },
  right: {
    alignItems: 'flex-end',
    paddingRight: 0,
    paddingLeft: space.s8,
  },
});
