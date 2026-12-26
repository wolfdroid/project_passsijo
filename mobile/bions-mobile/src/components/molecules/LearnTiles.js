import { Pressable, StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { minTouchSize, radius, space, useTheme } from '../../theme';
import AppText from '../atoms/AppText';
import Icon from '../atoms/Icon';

/**
 * "Pelajari dan diskusi" di Detail saham: dua petak berwarna ke Riset dan Komunitas, seperti di web.
 *
 * @param {{ onResearch: () => void, onCommunity: () => void }} props
 * @returns {JSX.Element}
 */
export default function LearnTiles({ onResearch, onCommunity }) {
  const { colors, layoutScale } = useTheme();
  const tiles = [
    { label: texts.researchLatest, color: colors.pillarLearn, onPress: onResearch },
    { label: texts.communityLatestTitle, color: colors.pillarConnect, onPress: onCommunity },
  ];
  return (
    <View style={layoutScale > 1.1 ? styles.column : styles.row}>
      {tiles.map((tile) => (
        <Pressable
          key={tile.label}
          onPress={tile.onPress}
          accessibilityRole="link"
          style={({ pressed }) => [
            styles.tile,
            layoutScale <= 1.1 && styles.flex,
            { backgroundColor: tile.color },
            pressed && styles.pressed,
          ]}
        >
          <View style={styles.flex}>
            <AppText variant="label">{tile.label}</AppText>
          </View>
          <Icon name="caret-right" size={16} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: space.s12,
  },
  column: {
    gap: space.s12,
  },
  tile: {
    minHeight: minTouchSize + space.s16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s8,
    padding: space.s16,
    borderRadius: radius.card,
  },
  flex: {
    flex: 1,
  },
  pressed: {
    opacity: 0.7,
  },
});
