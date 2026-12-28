import Animated from 'react-native-reanimated';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { entrance } from '../../theme/motion';

const from = (transform, still) => entrance({ opacity: 0, transform: [transform] }, { opacity: 1, transform: [still] });
const WAYS = {
  rise: from({ translateY: 8 }, { translateY: 0 }),
  next: from({ translateX: 32 }, { translateX: 0 }),
  prev: from({ translateX: -32 }, { translateX: 0 }),
  // Tanpa pudar: layar yang memakainya sudah memudar masuk sendiri (native-stack).
  grow: entrance({ transform: [{ scale: 0.9 }] }, { transform: [{ scale: 1 }] }),
  swap: from({ scale: 0.5 }, { scale: 1 }),
  fade: entrance({ opacity: 0 }, { opacity: 1 }),
  sheet: entrance({ transform: [{ translateY: '100%' }] }, { transform: [{ translateY: '0%' }] }),
};

/**
 * Isi yang masuk dengan gerakan singkat saat dipasang. Ganti `key` untuk memutarnya lagi.
 *
 * @param {object} props Props View lainnya diteruskan.
 * @param {keyof typeof WAYS|null} [props.way='rise'] null = tanpa gerakan, next = maju (dari kanan), prev = mundur (dari kiri), grow = membesar dari
 *   `transformOrigin` di style.
 * @returns {JSX.Element}
 */
export default function Appear({ way = 'rise', style, ...props }) {
  const isReduced = useReduceMotion();
  return <Animated.View {...props} style={[style, !isReduced && WAYS[way]]} />;
}
