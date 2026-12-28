import { ActivityIndicator, Image, StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { radius, space, useTheme } from '../../theme';
import { uploadErrorMessage } from '../../utils/uploads';
import AppText from '../atoms/AppText';
import Appear from '../atoms/Appear';
import Button from '../atoms/Button';

const STATUS = {
  uploading: 'pictureUploading',
  checking: 'pictureChecking',
  waiting: 'pictureWaiting',
  ready: 'pictureReady',
  refused: 'pictureRefused',
  failed: 'pictureFailed',
};

/**
 * Satu gambar di formulir postingan: tambah, lihat keadaannya, ulangi, ganti, atau hapus. Ukuran pratinjau tetap,
 * supaya isian lain tidak bergeser.
 *
 * @param {object} props
 * @param {ReturnType<typeof import('../../hooks/usePicture').usePicture>} props.picture
 * @param {string} [props.error] Kenapa postingan belum bisa dikirim karena gambarnya.
 * @param {boolean} props.disabled Postingan sedang dikirim.
 * @param {string} [props.unavailable] Mode tanpa penyimpanan gambar: keterangan pengganti tombol.
 * @returns {JSX.Element}
 */
export default function PictureField({ picture, error, disabled, unavailable }) {
  const { colors, styles } = useTheme(makeStyles);
  const { stage, uri } = picture;
  const isBusy = stage === 'uploading' || stage === 'checking';
  const isBad = stage === 'refused' || stage === 'failed';
  return (
    <View style={styles.field}>
      <AppText variant="small" color={colors.ink2}>
        {texts.pictureLabel}
      </AppText>
      {unavailable ? (
        <AppText variant="small" color={colors.ink2}>
          {unavailable}
        </AppText>
      ) : stage === 'none' ? (
        <>
          <Button variant="secondary" title={texts.pictureAdd} onPress={picture.choose} disabled={disabled} />
          <AppText variant="caption" color={colors.ink3}>
            {texts.pictureHint}
          </AppText>
        </>
      ) : (
        <Appear style={styles.chosen}>
          <View style={styles.row}>
            <Image source={{ uri }} style={styles.preview} resizeMode="cover" accessibilityLabel={texts.pictureChosenAlt} />
            <View style={styles.status} accessibilityLiveRegion="polite">
              {isBusy ? <ActivityIndicator color={colors.primaryInk} /> : null}
              <View style={styles.flex}>
                <AppText variant="small" color={isBad ? colors.loss : stage === 'ready' ? colors.gain : colors.ink2}>
                  {texts[STATUS[stage]]}
                </AppText>
              </View>
            </View>
          </View>
          {picture.error ? (
            <AppText variant="small" color={colors.loss}>
              {uploadErrorMessage(picture.error)}
            </AppText>
          ) : null}
          <View style={styles.actions}>
            {stage === 'failed' ? (
              <Button variant="link" title={texts.pictureRetry} onPress={picture.retry} disabled={disabled} />
            ) : null}
            {stage === 'waiting' ? (
              <Button variant="link" title={texts.pictureCheckAgain} onPress={picture.checkAgain} disabled={disabled} />
            ) : null}
            {isBusy ? null : (
              <Button variant="link" title={texts.pictureChange} onPress={picture.choose} disabled={disabled} />
            )}
            <Button variant="link" title={texts.pictureRemove} onPress={picture.remove} disabled={disabled} />
          </View>
        </Appear>
      )}
      {error ? (
        <View accessibilityRole="alert">
          <AppText variant="small" color={colors.loss}>
            {error}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

const makeStyles = (colors) =>
  StyleSheet.create({
    field: {
      gap: space.s8,
    },
    chosen: {
      gap: space.s8,
      padding: space.s12,
      borderRadius: radius.r12,
      borderWidth: 1,
      borderColor: colors.line,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s12,
    },
    preview: {
      width: 64,
      height: 64,
      borderRadius: radius.r8,
      backgroundColor: colors.bg,
    },
    status: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s8,
    },
    flex: {
      flex: 1,
    },
    actions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      marginHorizontal: -space.s12, // tombol tautan punya jarak dalam sendiri
    },
  });
