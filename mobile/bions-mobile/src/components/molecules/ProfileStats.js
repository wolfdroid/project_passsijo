import { Pressable, StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { radius, space, useTheme } from '../../theme';
import AppText from '../atoms/AppText';

const STATS = ['followers', 'following', 'posts'];

/**
 * Tiga angka publik sebuah profil: pengikut, mengikuti, dan postingan terbit. Selama belum diketahui tampil "–",
 * bukan 0. Pengikut dan mengikuti membuka daftar orangnya.
 *
 * @param {object} props
 * @param {{ followers: number, following: number, posts: number }|null|undefined} props.stats
 * @param {(kind: 'followers'|'following') => void} props.onOpen
 * @returns {JSX.Element}
 */
export default function ProfileStats({ stats, onOpen }) {
  const { colors, styles } = useTheme(makeStyles);
  return (
    <View style={styles.row}>
      {STATS.map((key) => {
        const value = stats ? texts.profileCount(stats[key]) : '–';
        const label = texts.profileStats[key];
        const isLink = Boolean(stats) && key !== 'posts';
        const content = (
          <>
            <AppText variant="headerTitle" align="center" fit>
              {value}
            </AppText>
            <AppText variant="caption" color={colors.ink2} align="center" underline={isLink} fit>
              {label}
            </AppText>
          </>
        );
        return isLink ? (
          <Pressable
            key={key}
            onPress={() => onOpen(key)}
            accessibilityRole="link"
            accessibilityLabel={texts.profileOpenList(label, value)}
            style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
          >
            {content}
          </Pressable>
        ) : (
          <View
            key={key}
            style={styles.tile}
            accessible
            accessibilityLabel={`${label}: ${stats ? value : texts.profileCountUnknown}`}
          >
            {content}
          </View>
        );
      })}
    </View>
  );
}

const makeStyles = (colors) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      gap: space.s8,
    },
    tile: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: space.s12,
      paddingHorizontal: space.s4,
      borderRadius: radius.r12,
      backgroundColor: colors.bg,
    },
    pressed: {
      opacity: 0.7,
    },
  });
