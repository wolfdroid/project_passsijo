import { StyleSheet } from 'react-native';
import Animated from 'react-native-reanimated';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { radius, space, useTheme } from '../../theme';
import { TINT } from '../../theme/motion';
import Icon from './Icon';

/**
 * Gambar kotak centang 24 (frame A3). Barisnya yang bisa ditekan dan dibacakan pembaca layar.
 * @param {{ checked: boolean }} props
 */
export default function CheckBox({ checked }) {
  const { colors, styles } = useTheme(makeStyles);
  const isReduced = useReduceMotion();
  return (
    <Animated.View style={[styles.box, checked && styles.checked, !isReduced && TINT]}>
      {checked ? <Icon name="check" size={16} color={colors.panel} /> : null}
    </Animated.View>
  );
}

const makeStyles = (colors) => StyleSheet.create({
  box: {
    width: 24,
    height: 24,
    marginTop: space.s4,
    borderRadius: radius.r8 - 2,
    borderWidth: 2,
    borderColor: colors.ink2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checked: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
});
