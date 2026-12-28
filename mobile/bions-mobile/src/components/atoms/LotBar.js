import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { radius, space, useTheme } from '../../theme';
import { entrance, TIME } from '../../theme/motion';

/** Lebih banyak lot dari ini terlalu sempit untuk dihitung, jadi satu bilah menunjukkan bagian yang sama. */
const MAX_BLOCKS = 10;

/**
 * Bagian order yang terisi, satu blok per lot seperti di web: "2 dari 5 lot" = dua dari lima blok. Hanya gambar;
 * pemanggil menulis jumlahnya sebagai teks. Isinya tumbuh sekali dari kiri.
 *
 * @param {object} props
 * @param {{ filledLots: number, totalLots: number }} props.progress Dari fillProgress().
 * @returns {JSX.Element}
 */
export default function LotBar({ progress: { filledLots, totalLots } }) {
  const { styles } = useTheme(makeStyles);
  const isReduced = useReduceMotion();
  const blocks = totalLots >= 1 && totalLots <= MAX_BLOCKS ? totalLots : 1;
  return (
    <View style={styles.bar} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {Array.from({ length: blocks }, (_, block) => {
        const share = Math.min(1, Math.max(0, (filledLots * blocks) / Math.max(1, totalLots) - block));
        return (
          <View key={block} style={styles.block}>
            {share > 0 ? <Animated.View style={[styles.fill, { width: `${share * 100}%` }, !isReduced && styles.grow]} /> : null}
          </View>
        );
      })}
    </View>
  );
}

const makeStyles = (colors) =>
  StyleSheet.create({
    bar: {
      flexDirection: 'row',
      gap: space.s4,
    },
    block: {
      flex: 1,
      height: space.s8,
      borderRadius: radius.pill,
      backgroundColor: colors.disabled,
      overflow: 'hidden',
    },
    fill: {
      height: '100%',
      borderRadius: radius.pill,
      backgroundColor: colors.primary,
    },
    grow: {
      transformOrigin: 'left',
      ...entrance({ transform: [{ scaleX: 0 }] }, { transform: [{ scaleX: 1 }] }, TIME.accent),
    },
  });
