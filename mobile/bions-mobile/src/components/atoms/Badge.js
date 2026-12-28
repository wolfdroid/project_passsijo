import { StyleSheet, View } from 'react-native';
import { radius, space, useTheme } from '../../theme';
import AppText from './AppText';
import ChangeMark from './ChangeMark';
import Icon from './Icon';

/** Nada label (StatusBadge di web): latar lembut dengan teks senada, terbaca di tema terang dan gelap. */
const makeTones = (colors) => ({
  neutral: { bg: colors.disabled, fg: colors.ink2 },
  simulasi: { bg: colors.sim, fg: colors.onBright },
  /** Berjalan atau perlu dibaca, mis. "Menunggu", "Sedang dibuat". */
  active: { bg: colors.primarySoft, fg: colors.primaryInk },
  gain: { bg: colors.gainSoft, fg: colors.gain },
  loss: { bg: colors.lossSoft, fg: colors.loss },
  warning: { bg: colors.warningSoft, fg: colors.warning },
  /** Sisi order: Beli jingga, Jual hijau, sama dengan daftar order di web. */
  buy: { bg: colors.orangeSoft, fg: colors.orangeInk },
  sell: { bg: colors.primarySoft, fg: colors.primaryInk },
  /** Topik postingan. */
  connect: { bg: colors.pillarConnect, fg: colors.ink },
});

/**
 * Label status kecil. Teks selalu tampil, jadi status tidak hanya dibedakan warna.
 *
 * Jebakan: jangan tulis `{count && <Badge />}`. Bila count = 0, React Native
 * akan menampilkan angka 0 di luar Text. Pakai `count > 0 ? <Badge /> : null`.
 *
 * @param {object} props
 * @param {string} props.label Teks label, mis. "Simulasi" atau "Antre".
 * @param {keyof ReturnType<typeof makeTones>} [props.tone='neutral'] Warna latar dan teks.
 * @param {string} [props.icon] Nama ikon 14 dp.
 * @param {boolean} [props.pill=false] Bentuk kapsul, untuk topik postingan.
 * @param {string|number|null} [props.changeValue] Keadaan di balik teksnya: bila berganti, tanda di sampingnya memudar sekali.
 * @param {string} [props.accessibilityLabel]
 * @returns {JSX.Element}
 */
export default function Badge({ label, tone = 'neutral', icon, pill = false, changeValue = null, accessibilityLabel }) {
  const { colors } = useTheme();
  const tones = makeTones(colors);
  const { bg, fg } = tones[tone] ?? tones.neutral;
  return (
    <View style={[styles.badge, pill && styles.pill, { backgroundColor: bg }]} accessibilityLabel={accessibilityLabel}>
      <ChangeMark value={changeValue} />
      {icon ? <Icon name={icon} size={14} color={fg} /> : null}
      <View style={styles.label}>
        <AppText variant="caption" color={fg}>
          {label}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s4,
    paddingVertical: space.s4,
    paddingHorizontal: space.s8,
    borderRadius: radius.badge,
  },
  /** Label panjang (mis. nama sponsor) membungkus, tidak keluar dari kartu. */
  label: {
    flexShrink: 1,
  },
  pill: {
    paddingHorizontal: space.s12,
    borderRadius: radius.pill,
  },
});
