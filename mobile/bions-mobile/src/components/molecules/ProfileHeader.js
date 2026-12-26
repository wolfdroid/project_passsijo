import { StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { radius, space, useTheme } from '../../theme';
import { formatDateWib } from '../../utils/datetime';
import AppText from '../atoms/AppText';
import Avatar from '../atoms/Avatar';
import Badge from '../atoms/Badge';
import Card from '../atoms/Card';
import ProfileCover from './ProfileCover';
import ProfileStats from './ProfileStats';

/**
 * Bagian atas halaman profil, seperti di web: sampul, inisial, nama dengan labelnya, handle, tanggal bergabung, bio,
 * tiga angka, lalu tombolnya. Backend tidak menyimpan foto profil, jadi yang tampil selalu inisial.
 * Bio ditulis orang lain: tampilkan sebagai teks saja.
 *
 * @param {object} props
 * @param {import('../../services/communityService').PublicProfile} props.profile
 * @param {import('../../services/communityService').Relation|null} props.relation
 * @param {(kind: 'followers'|'following') => void} props.onOpenList
 * @param {import('react').ReactNode} [props.children] Tombol: Ikuti dan Blokir, atau Edit profil.
 * @returns {JSX.Element}
 */
export default function ProfileHeader({ profile, relation, onOpenList, children }) {
  const { colors, styles } = useTheme(makeStyles);
  const badge = texts.postAuthorBadge[profile.badge] ?? null;
  return (
    <Card flush inset>
      <ProfileCover handle={profile.handle} coverCode={profile.coverCode} size="page" />
      <View style={styles.identity}>
        <View style={styles.avatar}>
          <Avatar name={profile.displayName} size={80} />
        </View>
        <View accessibilityRole="header">
          <AppText variant="page" fit={!profile.displayName.includes(' ')}>
            {profile.displayName}
          </AppText>
        </View>
        <AppText color={colors.ink2}>{`@${profile.handle}`}</AppText>
        <AppText variant="small" color={colors.ink2}>
          {texts.profileJoined(formatDateWib(profile.joinedAt))}
        </AppText>
        {badge || relation?.followedBy ? (
          <View style={styles.badges}>
            {badge ? <Badge label={badge} tone="active" /> : null}
            {relation?.followedBy ? <Badge label={texts.profileFollowsYou} /> : null}
          </View>
        ) : null}
        {profile.bio ? <AppText>{profile.bio}</AppText> : null}
        <View style={styles.stats}>
          <ProfileStats stats={profile.stats} onOpen={onOpenList} />
        </View>
        {children}
      </View>
    </Card>
  );
}

const makeStyles = (colors) =>
  StyleSheet.create({
    identity: {
      gap: space.s8,
      paddingBottom: space.s20,
      paddingHorizontal: space.s20,
    },
    /** Avatar menutup tepi bawah sampul, dengan cincin sewarna kartu. */
    avatar: {
      alignSelf: 'flex-start',
      marginTop: -44,
      padding: space.s4,
      borderRadius: radius.pill,
      backgroundColor: colors.panel,
    },
    badges: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: space.s8,
    },
    stats: {
      paddingVertical: space.s8,
    },
  });
