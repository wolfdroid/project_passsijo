import { StyleSheet, View } from 'react-native';
import { colors, radius, space } from '../../theme';
import { formatPriceTimeWib, formatTimeWib } from '../../utils/datetime';
import { formatDuration } from '../../utils/market';
import { formatPrice } from '../../utils/money';
import { texts } from '../../utils/texts';
import AppText from '../atoms/AppText';
import Icon from '../atoms/Icon';

const CHANGE_STYLE = {
  1: { color: colors.gain, tint: colors.gainTint, icon: 'caret-up-fill' },
  [-1]: { color: colors.loss, tint: colors.lossTint, icon: 'caret-down-fill' },
  0: { color: colors.textMuted, tint: colors.sunken, icon: null },
};

const UNKNOWN_SESSION = { kind: 'unknown' };

const SESSION_DOT = { open: colors.gain, before: colors.amber, after: colors.textSubtle, holiday: colors.textSubtle };

/**
 * Kepala Detail saham (frame I3): nama, harga terakhir, chip perubahan di hari bursa terakhir, lalu baris
 * status sesi dan jam data. Setelah sesi hari ini selesai, perubahan diberi label "penutupan hari ini".
 * Jam data amber hanya bila harga terlambat (isPriceDelayed) atau muat ulang gagal (frame S4).
 *
 * @param {object} props
 * @param {string} props.name
 * @param {string|null} props.lastPrice
 * @param {{ sign: 1|-1|0, absolute: string, percent: string } | null} props.change Dari dayChange().
 * @param {string} props.changeDay "hari ini", atau tanggal hari bursa terakhir.
 * @param {string|null} props.observedAt
 * @param {boolean} props.isOld Harga terlambat atau offline.
 * @param {ReturnType<typeof import('../../utils/market').sessionState>} props.session
 * @returns {JSX.Element}
 */
export default function StockSummary({
  name,
  lastPrice,
  change,
  changeDay,
  observedAt,
  isOld,
  session = UNKNOWN_SESSION,
}) {
  const style = change ? CHANGE_STYLE[change.sign] : null;
  const time = observedAt ? formatPriceTimeWib(observedAt) : '';
  const warnTime = isOld;
  const changeLabel = session.kind === 'after' && changeDay === texts.today ? texts.closingChange : changeDay;
  const sessionText = sessionLine(session);

  return (
    <View style={styles.wrapper}>
      <AppText variant="small" color={colors.textSubtle} numberOfLines={1}>
        {name}
      </AppText>
      <AppText variant="figure" tabular>
        {formatPrice(lastPrice) ?? texts.notAvailable}
      </AppText>

      {change ? (
        <View style={styles.changeRow}>
          <View style={[styles.chip, { backgroundColor: style.tint }]}>
            {style.icon ? <Icon name={style.icon} size={14} color={style.color} /> : null}
            <AppText variant="label" color={style.color} tabular>
              {`${change.absolute} (${change.percent})`}
            </AppText>
          </View>
          <AppText variant="small" color={colors.textSubtle}>
            {changeLabel}
          </AppText>
        </View>
      ) : (
        <AppText variant="small" color={colors.textSubtle}>
          {texts.changeNotAvailable}
        </AppText>
      )}

      <View style={styles.metaRow}>
        {sessionText ? (
          <View style={styles.session}>
            <View style={[styles.dot, { backgroundColor: SESSION_DOT[session.kind] ?? colors.lineStrong }]} />
            <AppText variant="caption" color={colors.textMuted} numberOfLines={1}>
              {sessionText}
            </AppText>
          </View>
        ) : (
          <View style={styles.session} />
        )}
        {time ? (
          <View style={[styles.time, warnTime && styles.timeWarn]}>
            <Icon
              name={warnTime ? 'clock-counter-clockwise' : 'clock'}
              size={12}
              color={warnTime ? colors.amber : colors.textSubtle}
            />
            <AppText variant="caption" color={warnTime ? colors.amber : colors.textSubtle}>
              {texts.dataAt(time)}
            </AppText>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/**
 * @param {ReturnType<typeof import('../../utils/market').sessionState>} session
 * @returns {string|null}
 */
function sessionLine(session) {
  if (session.kind === 'open') return texts.sessionLineOpen(formatDuration(session.minutesLeft));
  if (session.kind === 'before') return texts.sessionLineBefore(formatTimeWib(session.opensAt));
  if (session.kind === 'after') return texts.sessionAfter;
  if (session.kind === 'holiday') return texts.sessionHoliday;
  return null;
}

const styles = StyleSheet.create({
  wrapper: {
    gap: space.s8,
    paddingTop: space.s16,
    paddingBottom: space.s20,
    paddingHorizontal: space.s20,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  changeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: space.s8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s4,
    paddingVertical: space.s4,
    paddingHorizontal: space.s8,
    borderRadius: radius.pill,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s8,
    paddingTop: space.s4,
  },
  session: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s8,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: radius.pill,
  },
  time: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s4,
    paddingVertical: space.s4,
    paddingHorizontal: space.s8,
    borderRadius: radius.pill,
    backgroundColor: colors.canvas,
  },
  timeWarn: {
    backgroundColor: colors.amberTint,
  },
});
