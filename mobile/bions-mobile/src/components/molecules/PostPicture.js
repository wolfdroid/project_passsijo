import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { usePostPicture } from '../../hooks/useCommunityData';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { texts } from '../../i18n/texts';
import { radius, space, useTheme } from '../../theme';
import { EASE, TIME } from '../../theme/motion';
import { pictureState } from '../../utils/community';
import AppText from '../atoms/AppText';
import Button from '../atoms/Button';
import Skeleton from '../atoms/Skeleton';

/** Perbandingan lebar : tinggi selama ukuran gambar belum diketahui, dan batas untuk gambar yang sangat tinggi. */
const WAITING_RATIO = 16 / 9;
const TALLEST_RATIO = 4 / 5;

/**
 * Gambar postingan, dari tepi ke tepi kartu dan tidak pernah terpotong. Gambar yang masih diperiksa atau ditolak
 * hanya pernah dilihat penulisnya, dan dijelaskan dengan kata-kata.
 *
 * @param {object} props
 * @param {number} props.postId
 * @param {import('../../services/communityService').PostAttachment} props.picture
 * @param {string} props.authorName
 * @param {() => void} [props.onPress] Feed: membuka postingan.
 * @returns {JSX.Element}
 */
export default function PostPicture({ postId, picture, authorName, onPress }) {
  const { colors, styles } = useTheme(makeStyles);
  const state = pictureState(picture);
  const { data: uri, error, isLoading, refetch } = usePostPicture(postId, picture, state === 'ready');
  const [ratio, setRatio] = useState(null);
  const [isBroken, setBroken] = useState(false);
  const [isShown, setShown] = useState(false);
  const isReduced = useReduceMotion();

  if (state !== 'ready') {
    const isRefused = state === 'refused';
    return (
      <View style={[styles.note, isRefused && styles.refused]}>
        <AppText variant="small" color={isRefused ? colors.warning : colors.ink2}>
          {isRefused ? texts.postPictureRefused : texts.postPictureScanning}
        </AppText>
      </View>
    );
  }

  if (isBroken || (error && !uri && !isLoading)) {
    return (
      <View style={styles.note}>
        <AppText variant="small" color={colors.ink2}>
          {texts.postPictureFailed}
        </AppText>
        <Button
          variant="link"
          title={texts.postPictureReload}
          onPress={() => {
            setBroken(false);
            refetch();
          }}
        />
      </View>
    );
  }

  if (!uri) {
    return (
      <View
        style={[styles.frame, { aspectRatio: WAITING_RATIO }]}
        accessible
        accessibilityLabel={texts.postPictureLoading}
        accessibilityState={{ busy: true }}
      >
        <Skeleton width="100%" height="100%" />
      </View>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'imagebutton' : 'image'}
      accessibilityLabel={texts.postPictureAlt(authorName)}
      style={styles.frame}
    >
      <Animated.Image
        source={{ uri }}
        resizeMode="contain"
        onLoad={({ nativeEvent }) => {
          const { width, height } = nativeEvent.source ?? {};
          if (width > 0 && height > 0) setRatio(width / height);
          setShown(true);
        }}
        onError={() => setBroken(true)}
        style={[
          styles.image,
          { aspectRatio: Math.max(ratio ?? WAITING_RATIO, TALLEST_RATIO), opacity: isShown ? 1 : 0 },
          !isReduced && styles.fade,
        ]}
      />
    </Pressable>
  );
}

const makeStyles = (colors) =>
  StyleSheet.create({
    frame: {
      backgroundColor: colors.bg,
    },
    image: {
      width: '100%',
    },
    fade: {
      transitionProperty: 'opacity',
      transitionDuration: TIME.fast,
      transitionTimingFunction: EASE.out,
    },
    note: {
      marginHorizontal: space.s20,
      padding: space.s12,
      gap: space.s4,
      borderRadius: radius.r8,
      backgroundColor: colors.bg,
    },
    refused: {
      backgroundColor: colors.warningSoft,
    },
  });
