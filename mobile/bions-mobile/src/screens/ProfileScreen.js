import { useEffect } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import AppText from '../components/atoms/AppText';
import Avatar from '../components/atoms/Avatar';
import Badge from '../components/atoms/Badge';
import Button from '../components/atoms/Button';
import Card from '../components/atoms/Card';
import Skeleton from '../components/atoms/Skeleton';
import AppBar from '../components/molecules/AppBar';
import DisplaySettings from '../components/molecules/DisplaySettings';
import Divider from '../components/molecules/Divider';
import InlineError from '../components/molecules/InlineError';
import MaskedValue from '../components/molecules/MaskedValue';
import MenuRow from '../components/molecules/MenuRow';
import ProfileCover from '../components/molecules/ProfileCover';
import ProfileStats from '../components/molecules/ProfileStats';
import Screen from '../components/molecules/Screen';
import SectionCard from '../components/molecules/SectionCard';
import { useAppBar } from '../hooks/useAppBar';
import { useFocusReload } from '../hooks/useFocusReload';
import { usePublicProfile } from '../hooks/useProfileData';
import { texts } from '../i18n/texts';
import { useAccountStore } from '../store/useAccountStore';
import { useAuthStore } from '../store/useAuthStore';
import { useCommunityStore } from '../store/useCommunityStore';
import { cardMargin, radius, space, useTheme } from '../theme';
import { maskEmail, maskUsername } from '../utils/credentialMask';
import { formatDateWib } from '../utils/datetime';

/**
 * Profil, dengan isi dan urutan seperti menu akun di web: kartu profil (sampul, avatar, nama, email), menu, pilihan tema
 * dan bahasa, lalu Keluar. Data: pengguna dari GET /me (sudah dimuat saat masuk), profil komunitas dari
 * GET /me/profile, jumlah pengikut dan postingannya dari GET /profiles/{handle}, akun dan run aktif dari GET /accounts. Keluar meminta konfirmasi dulu karena menghapus sesi di
 * perangkat ini.
 *
 * @param {object} props
 * @param {any} props.navigation
 * @returns {JSX.Element}
 */
export default function ProfileScreen({ navigation }) {
  const { colors, styles } = useTheme(makeStyles);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const profile = useCommunityStore((s) => s.profile);
  const profileStatus = useCommunityStore((s) => s.status);
  const profileError = useCommunityStore((s) => s.error);
  const loadProfile = useCommunityStore((s) => s.loadProfile);
  const focusTick = useFocusReload();
  const appBar = useAppBar(navigation, focusTick);
  const publicProfile = usePublicProfile(profile?.handle ?? null, focusTick);

  useEffect(() => {
    if (profileStatus === 'idle') loadProfile();
  }, [profileStatus, loadProfile]);

  const confirmLogout = () =>
    Alert.alert(texts.logoutConfirmTitle, texts.logoutConfirmBody, [
      { text: texts.cancel, style: 'cancel' },
      { text: texts.logoutButton, style: 'destructive', onPress: () => logout() },
    ]);

  const name = profile?.displayName ?? user?.username ?? '';
  const hasVerification = typeof user?.emailVerified === 'boolean';
  const menu = [
    {
      key: 'watchlist',
      icon: 'star',
      title: texts.watchlistTitle,
      subtitle: texts.menuWatchlistSub,
      onPress: () => navigation.navigate('Invest', { tab: 'market', list: 'watchlist' }),
    },
    {
      key: 'funds',
      icon: 'arrow-circle-down',
      title: texts.menuFunds,
      subtitle: texts.menuFundsSub,
      onPress: () => navigation.navigate('Funds'),
    },
    {
      key: 'documents',
      icon: 'file-text',
      title: texts.menuDocuments,
      subtitle: texts.menuDocumentsSub,
      onPress: () => navigation.navigate('Documents'),
    },
    {
      key: 'help',
      icon: 'lifebuoy',
      title: texts.menuHelp,
      subtitle: texts.menuHelpSub,
      onPress: () => navigation.navigate('Help'),
    },
    {
      key: 'settings',
      icon: 'gear-six',
      title: texts.menuSettings,
      subtitle: texts.menuSettingsSub,
      onPress: () => navigation.navigate('Settings'),
    },
  ];

  return (
    <Screen header={<AppBar {...appBar} onPressProfile={undefined} />} fullWidth noBottomInset>
      <View style={styles.sections}>
        <Card flush>
          <ProfileCover handle={profile?.handle} coverCode={profile?.coverCode} />
          <View style={styles.identity}>
            <View style={styles.avatar}>
              <Avatar name={name} size={64} />
            </View>
            <View accessibilityRole="header">
              <AppText variant="section">{profile?.displayName ?? maskUsername(user?.username)}</AppText>
            </View>
            {profile ? (
              <AppText variant="small" color={colors.ink2}>
                {`@${profile.handle}`}
              </AppText>
            ) : null}
            {profile?.bio ? <AppText>{profile.bio}</AppText> : null}
            {profileStatus === 'error' ? (
              <InlineError title={texts.profileErrorTitle} error={profileError} onRetry={loadProfile} />
            ) : null}
            {profileStatus === 'none' ? <AppText color={colors.ink2}>{texts.menuCommunitySub}</AppText> : null}
            {profile ? (
              <>
                <ProfileStats
                  stats={publicProfile.data?.stats}
                  onOpen={(kind) => navigation.navigate('FollowList', { handle: profile.handle, kind })}
                />
                <View style={styles.buttons}>
                  <Button flex title={texts.profileSee} onPress={() => navigation.navigate('PublicProfile')} />
                  <Button
                    flex
                    variant="secondary"
                    title={texts.editProfile}
                    onPress={() => navigation.navigate('CommunityProfile')}
                  />
                </View>
              </>
            ) : null}
            {profileStatus === 'none' ? (
              <Button title={texts.createProfile} onPress={() => navigation.navigate('CommunityProfile')} />
            ) : null}
            <Divider kind="line" />
            <AppText variant="small" color={colors.ink2}>
              {texts.username}
            </AppText>
            <MaskedValue value={user?.username ?? ''} mask={maskUsername} label={texts.username} />
            {user?.email ? (
              <>
                <AppText variant="small" color={colors.ink2}>
                  {texts.emailLabel}
                </AppText>
                <View style={styles.email}>
                  <MaskedValue value={user.email} mask={maskEmail} label={texts.emailLabel} />
                  {hasVerification ? (
                    <Badge
                      tone={user.emailVerified ? 'gain' : 'warning'}
                      label={user.emailVerified ? texts.emailVerified : texts.emailUnverified}
                    />
                  ) : null}
                </View>
              </>
            ) : null}
          </View>
        </Card>

        <Card flush>
          <View style={styles.rows}>
            <AccountRow navigation={navigation} />
            {menu.map((row) => (
              <View key={row.key}>
                <Divider kind="menu" />
                <MenuRow icon={row.icon} title={row.title} subtitle={row.subtitle} onPress={row.onPress} />
              </View>
            ))}
          </View>
        </Card>

        <SectionCard title={texts.menuDisplay} inset={false}>
          <DisplaySettings />
        </SectionCard>

        <Card flush>
          <View style={styles.rows}>
            <MenuRow icon="sign-out" title={texts.logoutButton} danger onPress={confirmLogout} />
          </View>
        </Card>
      </View>
    </Screen>
  );
}

/** Akun simulasi dan run aktif; ditekan membuka Portofolio. */
function AccountRow({ navigation }) {
  const { styles } = useTheme(makeStyles);
  const status = useAccountStore((s) => s.status);
  const label = useAccountStore((s) => s.accountLabel);
  const runNumber = useAccountStore((s) => s.activeRunNumber);
  const runStartedAt = useAccountStore((s) => s.runStartedAt);
  const error = useAccountStore((s) => s.error);
  const load = useAccountStore((s) => s.load);

  if (status === 'ready') {
    return (
      <MenuRow
        icon="wallet"
        title={label ?? texts.simulationAccount}
        subtitle={texts.runSince(runNumber, runStartedAt ? formatDateWib(runStartedAt) : '')}
        accessibilityHint={texts.openPortfolioHint}
        onPress={() => navigation.navigate('Invest', { tab: 'portfolio' })}
      />
    );
  }
  if (status === 'error') {
    return (
      <View style={styles.padded}>
        <InlineError title={texts.accountErrorTitle} error={error} onRetry={load} />
      </View>
    );
  }
  if (status === 'empty') {
    return (
      <MenuRow
        icon="wallet"
        title={texts.onboardingCta}
        subtitle={texts.accountEmpty}
        onPress={() => navigation.navigate('OnboardingConsent')}
      />
    );
  }
  return (
    <View style={styles.skeletonRow} accessibilityState={{ busy: true }} accessibilityLabel={texts.accountLoading}>
      <Skeleton width={24} height={24} />
      <View style={styles.skeletonText}>
        <Skeleton width={160} height={16} />
        <Skeleton width={120} height={12} />
      </View>
    </View>
  );
}

const makeStyles = (colors) =>
  StyleSheet.create({
    sections: {
      gap: space.s12,
      paddingTop: space.s12,
      paddingHorizontal: cardMargin,
    },
    identity: {
      gap: space.s8,
      paddingBottom: space.s20,
      paddingHorizontal: space.s20,
    },
    /** Avatar menutup tepi bawah sampul, dengan cincin sewarna kartu. */
    avatar: {
      alignSelf: 'flex-start',
      marginTop: -36,
      padding: space.s4,
      borderRadius: radius.pill,
      backgroundColor: colors.panel,
    },
    buttons: {
      flexDirection: 'row',
      gap: space.s12,
      paddingVertical: space.s4,
    },
    email: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: space.s8,
    },
    rows: {
      paddingVertical: space.s8,
      borderRadius: radius.card,
      overflow: 'hidden',
    },
    padded: {
      padding: space.s12,
    },
    skeletonRow: {
      minHeight: 76,
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s16,
      paddingHorizontal: space.s20,
    },
    skeletonText: {
      gap: space.s8,
    },
  });
