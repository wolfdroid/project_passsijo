import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { texts } from '../../i18n/texts';
import { space, useTheme } from '../../theme';
import { entrance, TIME } from '../../theme/motion';
import AppText from '../atoms/AppText';

/**
 * Penanda langkah onboarding (frame A3/A4): "Langkah 1 dari 3" teal, lalu bilah 4 dp yang
 * melanjutkan isian langkah sebelumnya.
 *
 * @param {object} props
 * @param {number} props.step Mulai 1.
 * @param {number} props.total
 * @returns {JSX.Element}
 */
export default function StepProgress({ step, total }) {
  const { colors, styles } = useTheme(makeStyles);
  const isReduced = useReduceMotion();
  const label = texts.stepOf(step, total);
  const at = (done) => ({ transform: [{ translateX: `${(done / total - 1) * 100}%` }] });
  const motion = { ...entrance(at(step - 1), at(step), TIME.accent), animationDelay: TIME.panel }; // setelah layarnya masuk
  return (
    <View
      style={styles.wrapper}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: total, now: step }}
    >
      <AppText variant="small" color={colors.ink}>
        {label}
      </AppText>
      <View style={styles.track}>
        <Animated.View style={[styles.fill, at(step), !isReduced && motion]} />
      </View>
    </View>
  );
}

const makeStyles = (colors) => StyleSheet.create({
  wrapper: {
    gap: space.s8,
  },
  track: {
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.disabled,
    overflow: 'hidden',
  },
  fill: {
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.primary,
  },
});
