import { useEffect, useRef, useState } from 'react';
import { Alert, FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import AppText from '../components/atoms/AppText';
import Button from '../components/atoms/Button';
import Dimmed from '../components/atoms/Dimmed';
import Card from '../components/atoms/Card';
import Loading from '../components/atoms/Loading';
import Skeleton from '../components/atoms/Skeleton';
import AppHeader from '../components/molecules/AppHeader';
import BlockSheet from '../components/molecules/BlockSheet';
import EmptyState from '../components/molecules/EmptyState';
import InlineError from '../components/molecules/InlineError';
import Pager from '../components/molecules/Pager';
import PostCard from '../components/molecules/PostCard';
import ProfileHeader from '../components/molecules/ProfileHeader';
import ReportSheet from '../components/molecules/ReportSheet';
import Screen from '../components/molecules/Screen';
import SectionHeader from '../components/molecules/SectionHeader';
import StaleNotice from '../components/molecules/StaleNotice';
import Toast from '../components/molecules/Toast';
import { useFocusReload } from '../hooks/useFocusReload';
import { usePostActions } from '../hooks/usePostActions';
import { usePostLinks } from '../hooks/usePostLinks';
import { useProfilePosts, useProfileRelation, usePublicProfile } from '../hooks/useProfileData';
import { texts } from '../i18n/texts';
import { useCommunityStore } from '../store/useCommunityStore';
import { cardMargin, space, useLanguage, useTheme } from '../theme';
import { errorMessage } from '../utils/errors';
import { profilePostsState } from '../utils/profile';

/**
 * Halaman profil komunitas, seperti di web: kartu identitas dengan Ikuti dan Blokir (atau Edit profil untuk profil
 * saya), lalu postingan terbitnya per halaman.
 * Params: { handle?, page? }. Tanpa handle: profil saya, dari store, supaya tetap benar setelah handle diganti.
 *
 * @returns {JSX.Element}
 */
export default function PublicProfileScreen({ navigation, route }) {
  const { colors } = useTheme();
  const myHandle = useCommunityStore((s) => s.profile?.handle ?? null);
  const handle = route.params?.handle ?? myHandle;
  const page = route.params?.page ?? 1;
  const focusTick = useFocusReload();
  const [pullTick, setPullTick] = useState(0);
  const [isBlockOpen, setBlockOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState(null);
  const [toast, setToast] = useState(null);
  const reloadKey = focusTick + pullTick;

  const profileQuery = usePublicProfile(handle, reloadKey);
  const profile = profileQuery.data;
  const { relation, busy, follow, block } = useProfileRelation(profile, profileQuery.refreshQuietly);
  const isBlocked = relation?.blocking ?? false;
  const posts = useProfilePosts(handle, page, { enabled: !isBlocked, reloadKey });
  const actions = usePostActions(navigation, posts.data);
  const links = usePostLinks(navigation);
  const list = useRef(null);
  const postsTop = useRef(0);
  const shownPage = posts.data?.page ?? null;
  const lastShownPage = useRef(null);

  // Setelah pindah halaman, mulai lagi dari judul "Postingan".
  useEffect(() => {
    if (lastShownPage.current != null && shownPage !== lastShownPage.current) {
      list.current?.scrollToOffset({ offset: postsTop.current, animated: false });
    }
    lastShownPage.current = shownPage;
  }, [shownPage]);

  const header = <AppHeader title={texts.profileTitle} onBack={() => navigation.goBack()} />;

  if (profileQuery.error?.status === 404) {
    return (
      <Screen header={header}>
        <EmptyState icon="users-three" title={texts.profileNotFoundTitle} body={texts.profileNotFoundBody} />
      </Screen>
    );
  }
  if (!profile) {
    return (
      <Screen header={header}>
        {profileQuery.error ? (
          <InlineError title={texts.profileOpenError} error={profileQuery.error} onRetry={profileQuery.refetch} />
        ) : (
          <Loading style={styles.skeleton}>
            <Skeleton width={88} height={88} />
            <Skeleton width="60%" height={24} />
            <Skeleton width="40%" height={16} />
            <Skeleton width="100%" height={64} />
          </Loading>
        )}
      </Screen>
    );
  }

  const makeProfile = () => navigation.navigate('CommunityProfile');
  const editProfile = () => {
    navigation.setParams({ handle: undefined }); // handle bisa berubah di layar berikutnya
    makeProfile();
  };
  async function change(action, on) {
    const failure = await action(on);
    if (!failure) return;
    if (failure.code === 'PROFILE_REQUIRED') actions.askProfile();
    else Alert.alert(texts.postActionFailed, errorMessage(failure));
  }

  let buttons;
  if (profile.isMe) {
    buttons = <Button variant="secondary" title={texts.editProfile} onPress={editProfile} />;
  } else if (!relation) {
    buttons = (
      <>
        <AppText variant="small" color={colors.ink2}>
          {texts.profileNeededBody}
        </AppText>
        <Button title={texts.profileCreate} onPress={makeProfile} />
      </>
    );
  } else if (relation.blocking) {
    buttons = (
      <Button
        variant="secondary"
        title={texts.profileUnblock}
        onPress={() => change(block, false)}
        loading={busy === 'block'}
      />
    );
  } else {
    buttons = (
      <View style={styles.buttons}>
        <Button
          flex
          variant={relation.following ? 'secondary' : 'primary'}
          title={relation.following ? texts.profileUnfollow : texts.follow}
          onPress={() => change(follow, !relation.following)}
          loading={busy === 'follow'}
        />
        <Button
          flex
          variant="secondary"
          title={texts.profileBlock}
          onPress={() => setBlockOpen(true)}
          disabled={busy !== null}
        />
      </View>
    );
  }

  const postsState = profilePostsState({ blocking: isBlocked, data: posts.data, error: posts.error });
  const isReady = postsState === 'ready';
  const listHeader = (
    <View style={styles.header}>
      {profileQuery.error ? (
        <View style={styles.padded}>
          <StaleNotice
            updatedAt={profileQuery.updatedAt}
            error={profileQuery.error}
            onRetry={profileQuery.refetch}
          />
        </View>
      ) : null}
      <ProfileHeader
        profile={profile}
        relation={relation}
        onOpenList={(kind) => navigation.push('FollowList', { handle: profile.handle, kind })}
      >
        {buttons}
      </ProfileHeader>
      <View
        onLayout={({ nativeEvent }) => {
          postsTop.current = nativeEvent.layout.y;
        }}
      >
        <SectionHeader title={texts.communityPosts} />
        {isReady && posts.error ? (
          <View style={styles.padded}>
            <StaleNotice updatedAt={posts.updatedAt} error={posts.error} onRetry={posts.refetch} />
          </View>
        ) : null}
      </View>
    </View>
  );

  return (
    <Screen header={header} scroll={false}>
      {toast ? (
        <View style={styles.toast}>
          <Toast message={toast} onHide={() => setToast(null)} />
        </View>
      ) : null}
      <FlatList
        ref={list}
        data={isReady ? posts.data.data : []}
        keyExtractor={(item) => String(item.postId)}
        renderItem={({ item }) => {
          const post = actions.apply(item);
          const open = () => navigation.navigate('PostDetail', { postId: post.postId });
          return (
            <Dimmed isBusy={posts.isSwitching}>
              <PostCard
                post={post}
                onOpen={open}
                onLike={() => actions.toggleLike(post)}
                likeBusy={actions.isLikeBusy(post.postId)}
                onReply={open}
                onReport={() => setReportTarget({ postId: post.postId, revisionNo: post.revisionNo })}
                symbolAction={links.symbolAction}
                onOpenResearch={links.openResearch}
              />
            </Dimmed>
          );
        }}
        ItemSeparatorComponent={PostGap}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={<NoPosts state={postsState} isMe={profile.isMe} query={posts} />}
        ListFooterComponent={
          isReady ? (
            <Pager
              page={posts.data.page}
              pageSize={posts.data.pageSize}
              total={posts.data.total}
              onChange={(next) => navigation.setParams({ page: next })}
            />
          ) : null
        }
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={pullTick > 0 && profileQuery.isLoading}
            onRefresh={() => setPullTick((tick) => tick + 1)}
            tintColor={colors.primaryInk}
          />
        }
      />
      <BlockSheet
        visible={isBlockOpen}
        name={profile.displayName}
        isBlocking={busy === 'block'}
        onBlock={() => block(true)}
        onClose={() => setBlockOpen(false)}
      />
      <ReportSheet
        target={reportTarget}
        onClose={() => setReportTarget(null)}
        onReported={(message) => {
          setReportTarget(null);
          setToast(message);
        }}
      />
    </Screen>
  );
}

/** Pengganti daftar postingan: diblokir, memuat, gagal, atau memang belum ada. */
function NoPosts({ state, isMe, query }) {
  useLanguage();
  if (state === 'blocked') {
    return <EmptyState icon="users-three" title={texts.profilePostsHidden} body={texts.profilePostsHiddenBody} />;
  }
  if (state === 'error') {
    return (
      <View style={styles.padded}>
        <InlineError title={texts.profilePostsError} error={query.error} onRetry={query.refetch} />
      </View>
    );
  }
  if (state === 'loading') {
    return (
      <Loading style={styles.padded}>
        <Card>
          <Skeleton width="40%" height={16} />
          <Skeleton width="90%" height={16} />
          <Skeleton width="70%" height={16} />
        </Card>
      </Loading>
    );
  }
  return (
    <EmptyState
      icon="users-three"
      title={isMe ? texts.profileNoPostsMine : texts.profileNoPosts}
      body={texts.profileNoPostsBody}
    />
  );
}

/** Jarak antarkartu postingan. */
function PostGap() {
  return <View style={styles.gap} />;
}

const styles = StyleSheet.create({
  buttons: {
    flexDirection: 'row',
    gap: space.s12,
  },
  skeleton: {
    gap: space.s12,
  },
  header: {
    gap: space.s16,
    paddingBottom: space.s12,
  },
  padded: {
    gap: space.s12,
    paddingHorizontal: cardMargin,
  },
  toast: {
    paddingVertical: space.s12,
    paddingHorizontal: cardMargin,
  },
  gap: {
    height: space.s12,
  },
  list: {
    paddingTop: space.s12,
    paddingBottom: space.s32,
  },
});
