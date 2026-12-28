import { StyleSheet } from 'react-native';
import Animated, { FadeOut } from 'react-native-reanimated';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { radius, useTheme } from '../../theme';
import { EASE, TIME } from '../../theme/motion';

/**
 * Kerangka pemuat (komponen "Umpan balik/Kerangka" di file v2): cahaya melintas dua kali lalu diam, dan batangnya memudar
 * saat isinya datang. Beberapa batang sekaligus dibungkus `Loading`, yang juga memberi tahu pembaca layar.
 *
 * @param {object} props
 * @param {number|`${number}%`} props.width
 * @param {number|`${number}%`} props.height
 * @returns {JSX.Element}
 */
export default function Skeleton({ width, height }) {
  const { scheme, colors } = useTheme();
  const isReduced = useReduceMotion();
  const light = scheme === 'dark' ? colors.line : colors.panel;
  const bone = { width, height, borderRadius: radius.badge, backgroundColor: colors.disabled, overflow: 'hidden' };
  return (
    <Animated.View style={bone} exiting={isReduced ? undefined : FadeOut.duration(TIME.enter)}>
      {isReduced ? null : (
        <Animated.View
          style={[styles.light, { backgroundImage: `linear-gradient(100deg, transparent 20%, ${light}, transparent 80%)` }]}
        />
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  light: {
    ...StyleSheet.absoluteFill,
    transform: [{ translateX: '-100%' }],
    animationName: { from: { transform: [{ translateX: '-100%' }] }, to: { transform: [{ translateX: '100%' }] } },
    animationDuration: TIME.sweep,
    animationDelay: TIME.enter,
    animationIterationCount: 2,
    animationTimingFunction: EASE.both,
  },
});
