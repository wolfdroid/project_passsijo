import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { texts } from '../../i18n/texts';
import { space, useTheme } from '../../theme';
import { chartLayout, indexAt } from '../../utils/chart';
import { formatShortDate } from '../../utils/datetime';
import { formatInteger, formatPrice, fromCents, toCents } from '../../utils/money';
import AppText from '../atoms/AppText';
import Icon from '../atoms/Icon';
import Skeleton from '../atoms/Skeleton';
import InlineError from './InlineError';

const PLOT_TOP = 12;
const PLOT_BOTTOM = 188;
const VOLUME_HEIGHT = 36;
const VOLUME_BOTTOM = PLOT_BOTTOM + space.s12 + VOLUME_HEIGHT;
const HEIGHT = VOLUME_BOTTOM + 28;
const LABEL_WIDTH = 60;
const INFO_HEIGHT = 64;

/**
 * Grafik harga harian seperti di web: lilin atau garis penutupan, batang volume di bawahnya, dan sumbu harga di kanan.
 * Digambar dengan react-native-svg, tanpa library chart (MB-D12). Naik memakai warna untung dan lilin terbuka, turun
 * warna rugi dan lilin penuh, jadi arahnya tidak hanya dibedakan warna. Kurang dari 2 hari → pesan "Riwayat harga
 * belum tersedia" (frame S5), bukan kurva karangan.
 *
 * Sentuh/geser grafik → garis penanda + keterangan hari itu di baris atas. Pilihan disimpan per tanggal: tetap ada
 * saat jenis grafik, tema, atau bahasa berganti, dan hilang bila periodenya tidak memuat tanggal itu. Tanpa library
 * gesture: memakai responder bawaan React Native. Pembaca layar: role "adjustable", geser atas/bawah untuk pindah hari.
 *
 * @param {object} props
 * @param {ReturnType<typeof import('../../utils/market').chartPoints>|null} props.points
 * @param {'candle'|'line'} [props.kind='candle']
 * @param {string|null} [props.lastPrice] Harga terakhir dari quote: garis putus-putus, bukan harga salah satu hari.
 * @param {boolean} props.isLoading
 * @param {any} props.error
 * @param {() => void} props.onRetry
 * @param {string} props.accessibilityLabel
 * @returns {JSX.Element}
 */
export default function PriceChart({
  points,
  kind = 'candle',
  lastPrice = null,
  isLoading,
  error,
  onRetry,
  accessibilityLabel,
}) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const [selectedDate, setSelectedDate] = useState(/** @type {string|null} */ (null));

  if (!points && isLoading) {
    return (
      <View style={styles.box} accessibilityState={{ busy: true }}>
        <Skeleton width="100%" height={HEIGHT} />
      </View>
    );
  }
  if (!points && error) {
    return <InlineError title={texts.chartErrorTitle} error={error} onRetry={onRetry} />;
  }
  if (!points || points.length < 2) {
    return (
      <View style={[styles.box, styles.empty]}>
        <Icon name="chart-line-up" size={28} color={colors.ink3} />
        <AppText variant="label" color={colors.ink2} align="center">
          {texts.chartEmptyTitle}
        </AppText>
        <AppText variant="caption" color={colors.ink3} align="center">
          {texts.chartEmptyBody}
        </AppText>
      </View>
    );
  }

  const plotWidth = Math.max(0, width - LABEL_WIDTH);
  const layout = chartLayout(points, {
    kind,
    width: plotWidth,
    top: PLOT_TOP,
    bottom: PLOT_BOTTOM,
    volumeHeight: VOLUME_HEIGHT,
    lastCents: toCents(lastPrice),
  });
  const foundIndex = selectedDate ? points.findIndex((point) => point.date === selectedDate) : -1;
  const selectedIndex = foundIndex >= 0 ? foundIndex : null;
  const marker = selectedIndex !== null ? layout.items[selectedIndex] : null;

  const selectAt = (x) => {
    if (plotWidth > 0) setSelectedDate(points[indexAt(x, layout.slot, points.length)].date);
  };

  /** Pembaca layar: geser atas/bawah pindah satu hari; mulai dari hari terakhir. */
  const stepBy = (delta) => {
    const from = selectedIndex ?? points.length;
    setSelectedDate(points[Math.min(points.length - 1, Math.max(0, from + delta))].date);
  };

  const day = selectedIndex !== null ? describeDay(points[selectedIndex]) : null;

  return (
    <View>
      <DayInfo day={day} />
      <View
        style={styles.box}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={texts.chartAdjustHint}
        accessibilityValue={
          day ? { text: texts.chartDayLabel(day.date, day.close, day.high, day.low) } : { text: texts.chartHint }
        }
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(event) => stepBy(event.nativeEvent.actionName === 'increment' ? 1 : -1)}
      >
        {width > 0 ? (
          <>
            {/* Area sentuh hanya selebar plot; Svg tidak menerima sentuhan supaya locationX relatif ke area ini. */}
            <View
              style={[styles.touch, { width: plotWidth }]}
              onStartShouldSetResponder={() => true}
              onMoveShouldSetResponder={() => true}
              onResponderGrant={(event) => selectAt(event.nativeEvent.locationX)}
              onResponderMove={(event) => selectAt(event.nativeEvent.locationX)}
              // Gulir vertikal halaman tetap boleh mengambil alih sentuhan.
              onResponderTerminationRequest={() => true}
            >
              <Svg width={plotWidth} height={HEIGHT} pointerEvents="none">
                {layout.ticks.map(({ y }, index) => (
                  <Line key={index} x1={0} x2={plotWidth} y1={y} y2={y} stroke={colors.line} strokeWidth={1} />
                ))}
                {layout.lastY !== null ? (
                  <Line
                    x1={0}
                    x2={plotWidth}
                    y1={layout.lastY}
                    y2={layout.lastY}
                    stroke={colors.gain}
                    strokeWidth={1}
                    strokeDasharray="4 3"
                  />
                ) : null}
                {marker ? (
                  <Line
                    x1={marker.x}
                    x2={marker.x}
                    y1={0}
                    y2={VOLUME_BOTTOM}
                    stroke={colors.ink3}
                    strokeWidth={1}
                    strokeDasharray="4 4"
                  />
                ) : null}
                {kind === 'line' ? <CloseLine layout={layout} marker={marker} /> : <Candles layout={layout} />}
                {layout.items.map((item) =>
                  item.volumeHeight > 0 ? (
                    <Rect
                      key={item.x}
                      x={item.x - layout.candleWidth / 2}
                      y={VOLUME_BOTTOM - item.volumeHeight}
                      width={layout.candleWidth}
                      height={item.volumeHeight}
                      fill={item.isUp ? colors.gainSoft : colors.lossSoft}
                      stroke={item.isUp ? colors.gain : colors.loss}
                      strokeWidth={1}
                    />
                  ) : null,
                )}
              </Svg>
            </View>
            {layout.ticks.map(({ cents, y }, index) => (
              <View key={index} style={[styles.axisLabel, { top: y - 9 }]} pointerEvents="none">
                <AppText variant="caption" color={colors.ink2} align="right" maxScale={1.15} fit>
                  {formatPrice(fromCents(cents - (cents % 100n)), { cents: false })}
                </AppText>
              </View>
            ))}
            <View style={[styles.axisLabel, { top: VOLUME_BOTTOM - VOLUME_HEIGHT }]} pointerEvents="none">
              <AppText variant="caption" color={colors.ink2} align="right" maxScale={1.15} fit>
                {texts.chartVolume}
              </AppText>
            </View>
            <View style={[styles.dates, { width: plotWidth }]} pointerEvents="none">
              <AppText variant="caption" color={colors.ink2}>
                {formatShortDate(points[0].date)}
              </AppText>
              <AppText variant="caption" color={colors.ink2}>
                {formatShortDate(points[points.length - 1].date)}
              </AppText>
            </View>
          </>
        ) : null}
      </View>
      <Legend kind={kind} isUp={layout.isUp} hasLast={Boolean(lastPrice)} />
    </View>
  );
}

/** Arti tanda grafik: gambar kecil dengan satu kata. */
function Legend({ kind, isUp, hasLast }) {
  const { colors } = useTheme();
  const marks = [
    ...(kind === 'candle'
      ? [
          { label: texts.chartMarkUp, style: [styles.markCandle, { borderColor: colors.gain }] },
          { label: texts.chartMarkDown, style: [styles.markCandle, { borderColor: colors.loss, backgroundColor: colors.loss }] },
        ]
      : [{ label: texts.chartClose, style: [styles.markLine, { borderColor: isUp ? colors.gain : colors.loss }] }]),
    ...(hasLast ? [{ label: texts.lastPrice, style: [styles.markLine, styles.markDashed, { borderColor: colors.gain }] }] : []),
  ];
  return (
    <View style={styles.legend}>
      {marks.map((mark) => (
        <View key={mark.label} style={styles.mark}>
          <View style={mark.style} />
          <AppText variant="caption" color={colors.ink2}>
            {mark.label}
          </AppText>
        </View>
      ))}
    </View>
  );
}

/** Teks untuk satu hari; harga yang tidak ada bernilai null. */
function describeDay(point) {
  return {
    date: `${formatShortDate(point.date)} ${point.date.slice(0, 4)}`,
    open: formatPrice(point.open),
    high: formatPrice(point.high),
    low: formatPrice(point.low),
    close: formatPrice(point.close) ?? texts.notAvailable,
    volume: formatInteger(point.volume),
  };
}

/** Keterangan hari terpilih, atau ajakan menyentuh grafik. */
function DayInfo({ day }) {
  const { colors } = useTheme();
  if (!day) {
    return (
      <View style={styles.info}>
        <AppText variant="small" color={colors.ink3}>
          {texts.chartTouchPrompt}
        </AppText>
      </View>
    );
  }
  const parts = [
    [texts.chartOpen, day.open],
    [texts.chartHigh, day.high],
    [texts.chartLow, day.low],
    [texts.chartVolume, day.volume],
  ].filter(([, value]) => value);
  return (
    <View style={styles.info} accessibilityLiveRegion="polite">
      <AppText variant="label">{`${day.date}: ${texts.chartClose} ${day.close}`}</AppText>
      <AppText variant="caption" color={colors.ink2}>
        {parts.map(([label, value]) => `${label} ${value}`).join(' · ')}
      </AppText>
    </View>
  );
}

function Candles({ layout }) {
  const { colors } = useTheme();
  return layout.items.map((item) => {
    const color = item.isUp ? colors.gain : colors.loss;
    return (
      <Path
        key={item.x}
        d={candlePath(item, layout.candleWidth)}
        fill={item.isUp ? colors.panel : color}
        stroke={color}
        strokeWidth={1.5}
      />
    );
  });
}

/** Sumbu di atas dan di bawah badan, lalu badan lilin. */
function candlePath(item, width) {
  const left = item.x - width / 2;
  const right = item.x + width / 2;
  const bottom = item.bodyTop + item.bodyHeight;
  return [
    `M${item.x} ${item.highY}L${item.x} ${item.bodyTop}`,
    `M${item.x} ${bottom}L${item.x} ${Math.max(bottom, item.lowY)}`,
    `M${left} ${item.bodyTop}L${right} ${item.bodyTop}L${right} ${bottom}L${left} ${bottom}Z`,
  ].join('');
}

function CloseLine({ layout, marker }) {
  const { colors } = useTheme();
  const { items, isUp } = layout;
  const color = isUp ? colors.gain : colors.loss;
  const line = items.map((item, index) => `${index === 0 ? 'M' : 'L'}${item.x} ${item.y}`).join('');
  const last = items[items.length - 1];
  const point = marker ?? last;
  return (
    <>
      <Path
        d={`${line}L${last.x} ${PLOT_BOTTOM}L${items[0].x} ${PLOT_BOTTOM}Z`}
        fill={isUp ? colors.gainSoft : colors.lossSoft}
      />
      <Path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx={point.x} cy={point.y} r={5} fill={color} stroke={colors.panel} strokeWidth={2} />
    </>
  );
}

const styles = StyleSheet.create({
  box: {
    height: HEIGHT,
  },
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.s8,
    paddingHorizontal: space.s32,
  },
  /** Tinggi tetap supaya grafik tidak melompat saat disentuh. */
  info: {
    minHeight: INFO_HEIGHT,
    justifyContent: 'center',
    gap: 2,
  },
  touch: {
    height: HEIGHT,
  },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: space.s16,
    rowGap: space.s4,
    paddingTop: space.s8,
  },
  mark: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s8,
  },
  markCandle: {
    width: 8,
    height: 14,
    borderWidth: 1.5,
  },
  markLine: {
    width: 16,
    borderTopWidth: 2,
  },
  markDashed: {
    borderTopWidth: 1,
    borderStyle: 'dashed',
  },
  axisLabel: {
    position: 'absolute',
    right: 0,
    width: LABEL_WIDTH - space.s8,
  },
  dates: {
    position: 'absolute',
    top: VOLUME_BOTTOM + space.s8,
    left: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
});
