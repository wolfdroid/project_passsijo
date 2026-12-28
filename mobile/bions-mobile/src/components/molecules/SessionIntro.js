import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { texts } from '../../i18n/texts';
import { radius, space, useTheme } from '../../theme';
import { entrance } from '../../theme/motion';
import AppText from '../atoms/AppText';
import Button from '../atoms/Button';

const SIZE = 320;
const BARS = [
  { height: 24, color: 'primary', delay: 0 },
  { height: 44, color: 'orange', delay: 60 },
  { height: 32, color: 'proposal', delay: 120 },
];

/**
 * Pembuka selama sesi diperiksa pertama kali, sama dengan web: tiga batang masuk bergantian dan busur tipis berputar
 * sekali, lalu diam. Pemeriksaannya tidak menunggu gambar ini. "Lewati animasi" hanya menyembunyikan gambarnya.
 *
 * @returns {JSX.Element}
 */
export default function SessionIntro() {
  const { colors } = useTheme();
  const isReduced = useReduceMotion();
  const [isSkipped, setSkipped] = useState(false);
  return (
    <View style={styles.intro}>
      {isSkipped ? null : (
        <>
          <Animated.View
            pointerEvents="none"
            style={[styles.orbit, !isReduced && styles.turn]}
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
          >
            <Svg width={SIZE} height={SIZE} viewBox="0 0 320 320" fill="none" stroke={colors.primary}>
              <Circle cx={160} cy={160} r={128} opacity={0.22} />
              <Circle cx={160} cy={160} r={154} opacity={0.14} />
              <Path d="M32 160a128 128 0 0 1 128-128" strokeWidth={2} strokeLinecap="round" />
              <Circle cx={32} cy={160} r={4} fill={colors.primary} stroke="none" />
              <Circle cx={293} cy={238} r={4} fill={colors.orange} stroke="none" />
            </Svg>
          </Animated.View>
          <View style={styles.bars} testID="session-intro-mark">
            {BARS.map(({ height, color, delay }) => (
              <Animated.View
                key={height}
                style={[styles.bar, { height, backgroundColor: colors[color] }, !isReduced && [styles.piece, { animationDelay: delay }]]}
              />
            ))}
          </View>
        </>
      )}
      <AppText variant="page">{texts.appName}</AppText>
      <View accessibilityLiveRegion="polite">
        <AppText align="center" color={colors.ink2}>
          {texts.loading}
        </AppText>
      </View>
      <Button
        variant="link"
        title={isSkipped ? texts.introWaiting : texts.introSkip}
        disabled={isSkipped}
        onPress={() => setSkipped(true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  intro: {
    minHeight: SIZE + space.s32 * 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.s16,
    overflow: 'hidden',
  },
  orbit: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: SIZE,
    height: SIZE,
    marginTop: -SIZE / 2,
    marginLeft: -SIZE / 2,
  },
  turn: entrance({ opacity: 0.15, transform: [{ rotate: '-38deg' }] }, { opacity: 1, transform: [{ rotate: '0deg' }] }, 720),
  bars: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.s8,
  },
  bar: {
    width: 12,
    borderRadius: radius.pill,
  },
  piece: entrance(
    { opacity: 0, transform: [{ translateX: -4 }, { translateY: 8 }] },
    { opacity: 1, transform: [{ translateX: 0 }, { translateY: 0 }] },
    320,
  ),
});
