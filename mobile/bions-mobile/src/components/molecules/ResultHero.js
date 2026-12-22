import { StyleSheet, View } from 'react-native';
import { colors, radius, space } from '../../theme';
import AppText from '../atoms/AppText';
import Icon from '../atoms/Icon';

const TONES = {
  success: { bg: colors.tealTint, fg: colors.tealDark, icon: 'check-circle' },
  failed: { bg: colors.lossTint, fg: colors.loss, icon: 'x-circle' },
  confirming: { bg: colors.amberTint, fg: colors.amber, icon: 'hourglass-medium' },
};

/**
 * Kepala layar hasil (frame I9, S7, S8b): lingkaran ikon 72, judul 20 tebal, penjelasan,
 * lalu badge status. Hasil diumumkan ke pembaca layar.
 *
 * @param {object} props
 * @param {'success'|'failed'|'confirming'} props.tone
 * @param {string} props.title
 * @param {string} props.body
 * @param {import('react').ReactNode} [props.badge]
 * @param {boolean} [props.announce=true] false untuk layar tinjau: bukan hasil, tidak perlu diumumkan.
 * @param {boolean} [props.centered=false] Rata tengah (layar hasil dana, gaya struk).
 * @param {string|null} [props.figure] Angka utama besar di bawah judul, mis. "+Rp5.000.000,00".
 * @returns {JSX.Element}
 */
export default function ResultHero({ tone, title, body, badge, announce = true, centered = false, figure = null }) {
  const style = TONES[tone];
  const align = centered ? 'center' : 'left';
  return (
    <View style={[styles.wrapper, centered && styles.centered]} accessibilityLiveRegion={announce ? 'polite' : 'none'}>
      <View style={[styles.circle, { backgroundColor: style.bg }]}>
        <Icon name={style.icon} size={48} color={style.fg} />
      </View>
      <View
        style={[styles.text, centered && styles.centered]}
        accessible
        accessibilityRole={announce ? 'alert' : 'header'}
      >
        <AppText variant="title" align={align}>
          {title}
        </AppText>
        {figure ? (
          <AppText variant="figure" align={align} fit>
            {figure}
          </AppText>
        ) : null}
        <AppText color={colors.textMuted} align={align}>
          {body}
        </AppText>
      </View>
      {badge ? <View>{badge}</View> : null}
    </View>
  );
}

/** Badge kecil berikon (komponen "Nada=*"): mis. "Ditolak", "Hasil belum pasti". */
export function ToneBadge({ tone, label }) {
  const style = TONES[tone];
  return (
    <View style={[styles.badge, { backgroundColor: style.bg }]}>
      <Icon name={style.icon} size={16} color={style.fg} />
      <AppText variant="caption" color={style.fg}>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    paddingTop: space.s24,
    paddingHorizontal: space.s20,
    paddingBottom: space.s12,
    gap: space.s12,
  },
  centered: {
    alignItems: 'center',
  },
  circle: {
    width: 72,
    height: 72,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    gap: space.s8,
  },
  badge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s4,
    paddingVertical: space.s4,
    paddingHorizontal: space.s8,
    borderRadius: radius.pill,
  },
});
