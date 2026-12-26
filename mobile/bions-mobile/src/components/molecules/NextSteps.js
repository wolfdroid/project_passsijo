import { Image, Pressable, StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { radius, cardMargin, space, useTheme } from '../../theme';
import AppText from '../atoms/AppText';
import Icon from '../atoms/Icon';

/** Gambar yang sama dengan Beranda web (frontend/public/assets/illustrations). */
const STEPS = [
  {
    key: 'learn',
    surface: 'surfaceLavender',
    image: require('../../../assets/illustrations/beranda-pelajari.webp'),
    title: 'stepLearnTitle',
    action: 'stepLearnAction',
  },
  {
    key: 'order',
    surface: 'surfacePeach',
    image: require('../../../assets/illustrations/beranda-latih-order.webp'),
    title: 'stepOrderTitle',
    action: 'stepOrderAction',
  },
  {
    key: 'review',
    surface: 'surfaceButter',
    image: require('../../../assets/illustrations/beranda-evaluasi.webp'),
    title: 'stepReviewTitle',
    action: 'stepReviewAction',
  },
];

/**
 * Tiga langkah berikutnya di Beranda: belajar, latih order, evaluasi. Gambarnya hiasan; judul membawa artinya.
 * Seluruh kartu bisa ditekan.
 *
 * @param {object} props
 * @param {(step: 'learn'|'order'|'review') => void} props.onOpen
 * @returns {JSX.Element}
 */
export default function NextSteps({ onOpen }) {
  const { colors, styles } = useTheme(makeStyles);
  return (
    <View style={styles.list}>
      {STEPS.map((step) => (
        <Pressable
          key={step.key}
          onPress={() => onOpen(step.key)}
          accessibilityRole="button"
          accessibilityLabel={texts[step.title]}
          accessibilityHint={texts[step.action]}
          style={({ pressed }) => [styles.step, pressed && styles.pressed]}
        >
          <View style={[styles.picture, { backgroundColor: colors[step.surface] }]}>
            <Image source={step.image} style={styles.image} resizeMode="cover" accessible={false} />
          </View>
          <View style={styles.text}>
            <AppText variant="section">{texts[step.title]}</AppText>
            <View style={styles.action}>
              <AppText variant="label">{texts[step.action]}</AppText>
              <Icon name="caret-right" size={16} />
            </View>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

const makeStyles = (colors) =>
  StyleSheet.create({
    list: {
      gap: space.s24,
      paddingVertical: space.s12,
      paddingHorizontal: cardMargin,
    },
    step: {
      gap: space.s12,
    },
    text: {
      gap: space.s8,
      paddingHorizontal: space.s8,
    },
    picture: {
      aspectRatio: 410 / 200,
      borderRadius: radius.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.line,
      overflow: 'hidden',
    },
    image: {
      width: '100%',
      height: '100%',
    },
    action: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s4,
      paddingTop: space.s4,
    },
    pressed: {
      opacity: 0.7,
    },
  });
