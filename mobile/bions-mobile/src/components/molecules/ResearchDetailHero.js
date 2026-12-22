import { StyleSheet, View } from 'react-native';
import { colors, radius, space } from '../../theme';
import { formatFileSize, researchVersionLine } from '../../utils/research';
import { texts } from '../../utils/texts';
import AppText from '../atoms/AppText';
import Avatar from '../atoms/Avatar';
import Button from '../atoms/Button';
import Icon from '../atoms/Icon';
import { ResearchTypePill } from './ResearchRow';

/**
 * Kepala Detail riset (frame L2): jenis, judul, penerbit dengan tanggal dan versi, lalu tombol utama
 * "Buka riset (PDF)". Isi riset hanya ada di PDF, jadi tombol itu tampil di atas, bukan di bawah data lain.
 * Bila PDF belum tersedia, tombol tidak ditampilkan (tombol mati terlihat rusak); gantinya catatan abu-abu.
 *
 * @param {object} props
 * @param {import('../../services/researchService').ResearchDocument} props.doc
 * @param {boolean} props.isBusy Sedang mengunduh PDF.
 * @param {() => void} props.onOpenPdf
 * @returns {JSX.Element}
 */
export default function ResearchDetailHero({ doc, isBusy, onOpenPdf }) {
  const file = doc.currentVersion?.file;
  const isReady = Boolean(file?.available);
  return (
    <View style={styles.hero}>
      <ResearchTypePill documentType={doc.documentType} />
      <View accessibilityRole="header">
        <AppText variant="title">{doc.title}</AppText>
      </View>
      <View style={styles.author}>
        <Avatar name={doc.publisher} />
        <View style={styles.flex}>
          <AppText variant="label">{doc.publisher}</AppText>
          <AppText variant="caption" color={colors.textSubtle}>
            {researchVersionLine(doc)}
          </AppText>
        </View>
      </View>
      {isReady ? (
        <View style={styles.action}>
          <Button
            title={texts.researchOpenPdf}
            onPress={onOpenPdf}
            loading={isBusy}
            loadingTitle={texts.researchDownloading}
          />
          <AppText variant="caption" color={colors.textSubtle}>
            {texts.researchPdfReady(formatFileSize(file.sizeBytes))}
          </AppText>
        </View>
      ) : (
        <View style={styles.missing}>
          <Icon name="file-pdf" size={20} color={colors.textSubtle} />
          <View style={styles.flex}>
            <AppText variant="small" color={colors.textMuted}>
              {texts.researchPdfMissing}
            </AppText>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    paddingTop: space.s16,
    paddingBottom: space.s20,
    paddingHorizontal: space.s20,
    gap: space.s12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    backgroundColor: colors.surface,
  },
  author: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s12,
  },
  flex: {
    flex: 1,
  },
  action: {
    paddingTop: space.s4,
    gap: space.s8,
  },
  missing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s12,
    padding: space.s12,
    borderRadius: radius.r12,
    backgroundColor: colors.sunken,
  },
});
