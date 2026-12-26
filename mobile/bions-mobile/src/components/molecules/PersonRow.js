import { Pressable, StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { minTouchSize, space, useTheme } from '../../theme';
import AppText from '../atoms/AppText';
import Avatar from '../atoms/Avatar';
import FollowButton from './FollowButton';

/**
 * Satu orang di daftar pengikut atau mengikuti: membuka profilnya, dengan tombol ikuti bila hubungannya diketahui.
 *
 * @param {object} props
 * @param {{ handle: string, displayName: string, badge: string, relation: import('../../services/communityService').Relation|null }} props.person
 * @param {() => void} props.onPress
 * @param {() => void} props.onNeedProfile
 * @returns {JSX.Element}
 */
export default function PersonRow({ person, onPress, onNeedProfile }) {
  const { colors, ripple } = useTheme();
  const detail = [`@${person.handle}`, texts.postAuthorBadge[person.badge]].filter(Boolean).join(' · ');
  return (
    <View style={styles.row}>
      <Pressable
        android_ripple={ripple}
        onPress={onPress}
        accessibilityRole="link"
        accessibilityLabel={`${person.displayName}, ${detail}`}
        style={({ pressed }) => [styles.person, pressed && styles.pressed]}
      >
        <Avatar name={person.displayName} size={40} />
        <View style={styles.text}>
          <AppText variant="bodyStrong" numberOfLines={2}>
            {person.displayName}
          </AppText>
          <AppText variant="small" color={colors.ink2} numberOfLines={2}>
            {detail}
          </AppText>
        </View>
      </Pressable>
      {person.relation ? (
        <FollowButton author={person} enabled known={person.relation} onNeedProfile={onNeedProfile} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: space.s20,
  },
  person: {
    flex: 1,
    minHeight: minTouchSize,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s12,
    paddingVertical: space.s12,
    paddingLeft: space.s20,
  },
  text: {
    flex: 1,
  },
  pressed: {
    opacity: 0.7,
  },
});
