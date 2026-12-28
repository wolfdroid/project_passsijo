import { useEffect, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import Animated from 'react-native-reanimated';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { useTheme } from '../../theme';
import { palettes } from '../../theme/colors';
import { EASE, TIME } from '../../theme/motion';
import { pressPoint } from '../../utils/pressPoint';

/**
 * Tema baru terbuka dalam lingkaran dari titik yang ditekan, seperti di web. Layarnya sudah digambar dengan tema baru;
 * di atasnya ada warna latar tema lama yang lubangnya membesar. Tema yang diganti oleh HP sendiri berganti langsung.
 *
 * @returns {JSX.Element | null}
 */
export default function ThemeCircle() {
  const { scheme } = useTheme();
  const isReduced = useReduceMotion();
  const { width, height } = useWindowDimensions();
  const [seen, setSeen] = useState({ scheme, circle: null });
  if (seen.scheme !== scheme) {
    const at = isReduced ? null : pressPoint();
    setSeen({ scheme, circle: at ? { x: at[0], y: at[1], color: palettes[seen.scheme].bg } : null });
  }
  const { circle } = seen;

  useEffect(() => {
    if (!circle) return undefined;
    const timer = setTimeout(() => setSeen((now) => ({ ...now, circle: null })), TIME.accent + TIME.enter);
    return () => clearTimeout(timer);
  }, [circle]);

  if (!circle) return null;
  // Dari titik mana pun, lingkaran sebesar diagonal menutup seluruh layar. Garis tepinya yang menipis membuka lubangnya.
  const reach = Math.hypot(width, height);
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: circle.x - reach,
        top: circle.y - reach,
        width: reach * 2,
        height: reach * 2,
        borderRadius: reach,
        borderColor: circle.color,
        borderWidth: reach,
        animationName: { from: { borderWidth: reach }, to: { borderWidth: 0 } },
        animationDuration: TIME.accent,
        animationTimingFunction: EASE.both,
        animationFillMode: 'forwards',
      }}
    />
  );
}
