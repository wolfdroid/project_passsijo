import { useEffect, useState } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { scrollTo, useAnimatedRef, useFrameCallback, useScrollOffset, useSharedValue } from 'react-native-reanimated';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { texts } from '../../i18n/texts';
import { minTouchSize, useTheme } from '../../theme';
import Icon from '../atoms/Icon';

const AnimatedScrollView = Animated.createAnimatedComponent(ScrollView);
/** Kecepatan (dp per detik), sama dengan web. */
const SPEED = 40;
/** Lama diam (ms) setelah jari diangkat dan geserannya berhenti. */
const REST = 800;
/** Bingkai yang lebih lama dari ini (app baru kembali dibuka) tidak membuat barisnya melompat. */
const LONGEST_FRAME = 64;

/**
 * Satu baris yang berjalan sendiri ke kiri tanpa putus, seperti pita Pantauan di web: salinannya menyusul di belakang.
 * Diam selama disentuh, dan dihentikan dengan tombolnya. Hanya bisa digeser tangan bila isinya muat, pengguna mengurangi
 * gerakan, atau pembaca layar menyala.
 *
 * @param {object} props
 * @param {string} props.label Untuk pembaca layar.
 * @param {boolean} [props.isActive=true] false saat layarnya tertutup layar lain.
 * @param {import('react').ReactNode} props.children Digambar dua kali selama berjalan.
 * @returns {JSX.Element}
 */
export default function RunningLine({ label, isActive = true, children }) {
  const { colors, styles } = useTheme(makeStyles);
  const isReduced = useReduceMotion();
  const [isReading, setReading] = useState(false);
  const [boxWidth, setBoxWidth] = useState(0);
  const [lineWidth, setLineWidth] = useState(0);
  const [isPaused, setPaused] = useState(false);
  const canRun = !isReduced && !isReading && boxWidth > 0 && lineWidth > boxWidth;
  const isRunning = canRun && isActive && !isPaused;

  useEffect(() => {
    AccessibilityInfo.isScreenReaderEnabled().then(setReading).catch(() => {});
    const listener = AccessibilityInfo.addEventListener('screenReaderChanged', setReading);
    return () => listener.remove();
  }, []);

  const list = useAnimatedRef();
  const offset = useScrollOffset(list);
  const place = useSharedValue(0);
  const isTouched = useSharedValue(false);
  const restUntil = useSharedValue(0);
  const frames = useFrameCallback(({ timestamp, timeSincePreviousFrame }) => {
    const isResting = timestamp < restUntil.value;
    if (isTouched.value || (isResting && offset.value !== place.value)) restUntil.value = timestamp + REST;
    if (timeSincePreviousFrame === null || isTouched.value || isResting) {
      place.value = offset.value;
      return;
    }
    place.value = (place.value + (SPEED * Math.min(timeSincePreviousFrame, LONGEST_FRAME)) / 1000) % lineWidth;
    scrollTo(list, place.value, 0, false);
  }, false);
  useEffect(() => frames.setActive(isRunning), [frames, isRunning]);

  return (
    <View style={styles.row} onLayout={({ nativeEvent }) => setBoxWidth(nativeEvent.layout.width)}>
      <View
        style={styles.box}
        onTouchStart={() => { isTouched.value = true; }}
        onTouchEnd={() => { isTouched.value = false; }}
        onTouchCancel={() => { isTouched.value = false; }}
      >
        <AnimatedScrollView ref={list} horizontal showsHorizontalScrollIndicator={false} accessibilityLabel={label}>
          <View onLayout={({ nativeEvent }) => setLineWidth(nativeEvent.layout.width)}>{children}</View>
          {canRun ? (
            <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
              {children}
            </View>
          ) : null}
        </AnimatedScrollView>
      </View>
      {canRun ? (
        <Pressable
          onPress={() => setPaused((paused) => !paused)}
          accessibilityRole="button"
          accessibilityLabel={isPaused ? texts.watchStripRun : texts.watchStripPause}
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        >
          <Icon name={isPaused ? 'play' : 'pause'} size={20} color={colors.ink2} />
        </Pressable>
      ) : null}
    </View>
  );
}

const makeStyles = (colors) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
    },
    box: {
      flex: 1,
    },
    button: {
      width: minTouchSize,
      minHeight: minTouchSize,
      alignItems: 'center',
      justifyContent: 'center',
      borderLeftWidth: 1,
      borderLeftColor: colors.line,
    },
    pressed: {
      opacity: 0.6,
    },
  });
