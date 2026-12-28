import { texts } from '../../i18n/texts';
import { minTouchSize, useTheme } from '../../theme';
import Icon from '../atoms/Icon';
import PressFace from '../atoms/PressFace';

/**
 * Tombol mata: menutup atau membuka semua nilai rupiah di layar (hooks/useBalanceVisibility).
 *
 * @param {object} props
 * @param {boolean} props.hidden
 * @param {() => void} props.onToggle
 * @param {string} [props.color] Untuk latar gelap; tanpa ini memakai warna teks kedua.
 * @returns {JSX.Element}
 */
export default function BalanceToggle({ hidden, onToggle, color }) {
  const { colors } = useTheme();
  return (
    <PressFace
      onPress={onToggle}
      hitSlop={(minTouchSize - 24) / 2}
      accessibilityRole="button"
      accessibilityLabel={hidden ? texts.showBalance : texts.hideBalance}
    >
      <Icon name={hidden ? 'eye-slash' : 'eye'} size={24} color={color ?? colors.ink2} />
    </PressFace>
  );
}
