import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { radius, space, useTheme } from '../../theme';

const OFFSETS = [0, 90, 180];

/**
 * Tiga titik di samping tulisan "sedang …": naik bergantian tiga kali, lalu diam. Hanya hiasan; tulisannya yang
 * menjelaskan selama pekerjaannya berjalan.
 *
 * @returns {JSX.Element}
 */
export default function PendingDots() {
  const { colors } = useTheme();
  const isReduced = useReduceMotion();
  return (
    <View style={styles.row} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {OFFSETS.map((offset) => (
        <Animated.View
          key={offset}
          style={[styles.dot, { backgroundColor: colors.primary }, !isReduced && [styles.think, { animationDelay: offset }]]}
        />
      ))}
    </View>
  );
}

const REST = { opacity: 0.6, transform: [{ translateY: 0 }] };
const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s4,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: radius.pill,
    ...REST,
  },
  think: {
    animationName: { '0%': REST, '35%': { opacity: 1, transform: [{ translateY: -3 }] }, '70%': REST, '100%': REST },
    animationDuration: 800,
    animationIterationCount: 3,
    animationTimingFunction: 'ease-in-out',
  },
});
