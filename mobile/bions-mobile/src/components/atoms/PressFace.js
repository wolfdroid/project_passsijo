import { useState } from 'react';
import { Pressable } from 'react-native';
import Animated from 'react-native-reanimated';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { EASE, TIME } from '../../theme/motion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * Pengganti `Pressable` untuk tombol: mengecil sedikit saat ditekan, lalu memegas kembali. Latar dan garis tepi yang
 * berganti karena dipilih berubah halus; tombol yang dimatikan berubah seketika.
 *
 * @param {import('react-native').PressableProps & { flat?: boolean }} props flat: tidak mengecil, untuk baris selebar layar.
 * @returns {JSX.Element}
 */
export default function PressFace({ style, flat = false, ...props }) {
  const isReduced = useReduceMotion();
  const [isDown, setDown] = useState(false);
  const pressed = isDown && !props.disabled;
  const tint = props.disabled ? 0 : TIME.fast;
  const motion = {
    transform: [{ scale: pressed && !flat ? 0.94 : 1 }],
    transitionProperty: ['transform', 'backgroundColor', 'borderColor'],
    transitionDuration: [pressed ? TIME.press : TIME.panel, tint, tint],
    transitionTimingFunction: [pressed ? EASE.out : EASE.spring, EASE.out, EASE.out],
  };
  return (
    <AnimatedPressable
      {...props}
      onPressIn={() => setDown(true)}
      onPressOut={() => setDown(false)}
      style={[typeof style === 'function' ? style({ pressed }) : style, !isReduced && motion]}
    />
  );
}
