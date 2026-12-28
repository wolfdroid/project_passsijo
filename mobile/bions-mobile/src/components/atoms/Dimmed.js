import Animated from 'react-native-reanimated';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { EASE, TIME } from '../../theme/motion';

/**
 * Isi lama yang masih tampil selama halaman atau pilihan lain dimuat: meredup dan tidak bisa ditekan. Jawaban yang cepat
 * tidak sempat meredupkannya, supaya tidak terlihat berkedip.
 *
 * @param {{ isBusy: boolean, children: import('react').ReactNode }} props
 * @returns {JSX.Element}
 */
export default function Dimmed({ isBusy, children }) {
  const isReduced = useReduceMotion();
  const motion = {
    transitionProperty: 'opacity',
    transitionDuration: TIME.fast,
    transitionDelay: isBusy ? 160 : 0,
    transitionTimingFunction: EASE.out,
  };
  return (
    <Animated.View pointerEvents={isBusy ? 'none' : 'auto'} style={[{ opacity: isBusy ? 0.6 : 1 }, !isReduced && motion]}>
      {children}
    </Animated.View>
  );
}
