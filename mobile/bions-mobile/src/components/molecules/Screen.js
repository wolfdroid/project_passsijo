import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { cardMargin, space, useTheme } from '../../theme';
import Card from '../atoms/Card';
import AppHeader from './AppHeader';
import OfflineBar from './OfflineBar';
import SimulationBanner from './SimulationBanner';

/**
 * Kerangka layar sesuai file v2: status bar, label Simulasi, header (opsional),
 * lalu isi yang bisa digulir di atas keyboard.
 * Header bawaan navigator dimatikan supaya urutan ini sama dengan desain.
 *
 * @param {object} props
 * @param {string} [props.title] Judul header standar. Tanpa title dan header, tidak ada header (frame A1).
 * @param {() => void} [props.onBack] Tombol kembali di header standar.
 * @param {import('react').ReactNode} [props.header] Header khusus (mis. Beranda), menggantikan header standar.
 * @param {boolean} [props.fullWidth=false] Isi tanpa margin dan jarak bawaan; bagian mengatur padding sendiri.
 * @param {boolean} [props.noBottomInset=false] Tepi bawah diurus elemen lain (bilah tab atau bilah aksi).
 * @param {boolean} [props.card=false] Isi di dalam satu kartu, untuk formulir dan langkah (seperti di web).
 * @param {number} [props.contentTop=28] Jarak atas isi. Frame A1 memakai 28.
 * @param {import('react').ReactElement} [props.refreshControl] Gestur tarik untuk memuat ulang.
 * @param {import('react').ReactNode} [props.footer] Isi tetap di bawah, di luar area gulir.
 * @param {boolean} [props.scroll=true] false: isi mengurus gulirnya sendiri (FlatList), supaya FlatList
 *   tidak bersarang di ScrollView vertikal (guide §5.1). fullWidth, contentTop, dan refreshControl diabaikan.
 * @param {import('react').ReactNode} props.children
 * @returns {JSX.Element}
 */
export default function Screen({
  title,
  onBack,
  header,
  fullWidth = false,
  noBottomInset = false,
  card = false,
  contentTop = 28,
  refreshControl,
  footer,
  scroll = true,
  children,
}) {
  const { styles } = useTheme(makeStyles);
  // Bukan SafeAreaView: jaraknya diukur ulang selama layar membesar (GrowScreen), jadi isinya melompat di akhir gerakan.
  const { top, right, bottom, left } = useSafeAreaInsets();
  const edges = { paddingTop: top, paddingRight: right, paddingBottom: noBottomInset ? 0 : bottom, paddingLeft: left };
  return (
    <View style={[styles.frame, edges]}>
      <SimulationBanner />
      <OfflineBar />
      {header ?? (title ? <AppHeader title={title} onBack={onBack} /> : null)}
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        {scroll ? (
          <ScrollView
            contentContainerStyle={
              card ? styles.cardContent : fullWidth ? styles.fullWidth : [styles.content, { paddingTop: contentTop }]
            }
            keyboardShouldPersistTaps="handled"
            refreshControl={refreshControl}
          >
            {card ? (
              <Card>
                <View style={styles.cardBody}>{children}</View>
              </Card>
            ) : (
              children
            )}
          </ScrollView>
        ) : (
          <View style={styles.fill}>{children}</View>
        )}
        {footer ?? null}
      </KeyboardAvoidingView>
    </View>
  );
}

const makeStyles = (colors) => StyleSheet.create({
  /** Area di atas header dan di bawah bilah tombol sewarna header, seperti app bar biasa. */
  frame: {
    flex: 1,
    backgroundColor: colors.panel,
  },
  fill: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  content: {
    paddingHorizontal: cardMargin,
    paddingBottom: space.s32,
    gap: space.s16,
  },
  fullWidth: {
    paddingBottom: space.s32,
  },
  cardContent: {
    paddingTop: space.s12,
    paddingBottom: space.s32,
    paddingHorizontal: cardMargin,
  },
  cardBody: {
    gap: space.s16,
  },
});
