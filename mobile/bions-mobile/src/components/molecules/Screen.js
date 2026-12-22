import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, screenMargin, space } from '../../theme';
import AppHeader from './AppHeader';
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
 * @param {number} [props.contentTop=28] Jarak atas isi. Frame A1 memakai 28.
 * @param {import('react').ReactElement} [props.refreshControl] Gestur tarik untuk memuat ulang.
 * @param {import('react').ReactNode} [props.footer] Isi tetap di bawah, di luar area gulir.
 * @param {string} [props.background] Warna latar area gulir, mis. colors.canvas untuk layar berkartu.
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
  contentTop = 28,
  refreshControl,
  footer,
  scroll = true,
  background,
  children,
}) {
  const edges = noBottomInset ? ['top', 'left', 'right'] : ['top', 'left', 'right', 'bottom'];
  return (
    <SafeAreaView style={styles.fill} edges={edges}>
      <SimulationBanner />
      {header ?? (title ? <AppHeader title={title} onBack={onBack} /> : null)}
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        {scroll ? (
          <ScrollView
            style={background ? { backgroundColor: background } : undefined}
            contentContainerStyle={fullWidth ? styles.fullWidth : [styles.content, { paddingTop: contentTop }]}
            keyboardShouldPersistTaps="handled"
            refreshControl={refreshControl}
          >
            {children}
          </ScrollView>
        ) : (
          <View style={styles.fill}>{children}</View>
        )}
        {footer ?? null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  content: {
    paddingHorizontal: screenMargin,
    paddingBottom: space.s32,
    gap: space.s16,
  },
  fullWidth: {
    paddingBottom: space.s32,
  },
});
