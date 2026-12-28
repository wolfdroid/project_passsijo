import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import AppText from '../components/atoms/AppText';
import Avatar from '../components/atoms/Avatar';
import Dimmed from '../components/atoms/Dimmed';
import Loading from '../components/atoms/Loading';
import Skeleton from '../components/atoms/Skeleton';
import EmptyState from '../components/molecules/EmptyState';
import InlineError from '../components/molecules/InlineError';
import AppBar from '../components/molecules/AppBar';
import ChipGroup from '../components/molecules/ChipGroup';
import Card from '../components/atoms/Card';
import PageHero from '../components/molecules/PageHero';
import SectionHeader from '../components/molecules/SectionHeader';
import Pager from '../components/molecules/Pager';
import PostCard from '../components/molecules/PostCard';
import ReportSheet from '../components/molecules/ReportSheet';
import Screen from '../components/molecules/Screen';
import StaleNotice from '../components/molecules/StaleNotice';
import Toast from '../components/molecules/Toast';
import { COMMUNITY_PAGE_SIZE, useFeed } from '../hooks/useCommunityData';
import { useFocusReload } from '../hooks/useFocusReload';
import { useAppBar } from '../hooks/useAppBar';
import { usePostActions } from '../hooks/usePostActions';
import { usePostLinks } from '../hooks/usePostLinks';
import { texts } from '../i18n/texts';
import { useCommunityStore } from '../store/useCommunityStore';
import { assistantClearance, cardMargin, radius, space, useTheme } from '../theme';
import { formatInteger } from '../utils/money';

/**
 * Tab Komunitas, dengan susunan seperti di web: panel judul, kartu tulis postingan, lalu "Postingan" dengan pilihan
 * Terbaru | Diikuti dan satu kartu per postingan (feed termoderasi).
 * Postingan saya yang masih ditinjau tampil paling atas dengan label (hanya saya yang melihatnya).
 * Urutan state: memuat → error → kosong → isi (+ basi). Params tab: { scope?, page?, toast? }.
 *
 * @returns {JSX.Element}
 */
export default function CommunityScreen({ navigation, route }) {
  const { colors, styles } = useTheme(makeStyles);
  const scope = route.params?.scope ?? 'all';
  const page = route.params?.page ?? 1;
  const toast = route.params?.toast ?? null;
  const focusTick = useFocusReload();
  const [pullTick, setPullTick] = useState(0);
  const [reportTarget, setReportTarget] = useState(null);
  const [localToast, setLocalToast] = useState(null);
  const profile = useCommunityStore((s) => s.profile);
  const appBar = useAppBar(navigation, focusTick);
  const feed = useFeed(scope, page, focusTick + pullTick);
  const links = usePostLinks(navigation);
  const data = feed.data;
  const actions = usePostActions(navigation, data);

  const posts = data ? [...data.held, ...data.page.data] : [];
  const openPost = (post) => navigation.navigate('PostDetail', { postId: post.postId });
  const compose = () =>
    actions.withProfile(() => navigation.navigate('Compose', { mode: 'post' }), {
      screen: 'Compose',
      params: { mode: 'post' },
    });
  const hideToast = useCallback(() => {
    setLocalToast(null);
    navigation.setParams({ toast: undefined });
  }, [navigation]);

  const shownToast = localToast ?? toast;
  const header = (
    <View>
      <PageHero title={texts.communityTitle} intro={texts.heroCommunity} surface="surfaceBlush" />
      <View style={styles.top}>
        {shownToast ? <Toast message={shownToast} onHide={hideToast} /> : null}
        <Card>
          <View style={styles.composer}>
            <Avatar name={profile?.displayName} />
            <Pressable
              onPress={compose}
              accessibilityRole="button"
              accessibilityLabel={texts.communityComposerPrompt}
              style={({ pressed }) => [styles.prompt, pressed && styles.pressed]}
            >
              <AppText color={colors.ink3}>{texts.communityComposerPrompt}</AppText>
            </Pressable>
          </View>
        </Card>
        <View style={styles.heading}>
          <SectionHeader
            title={texts.communityPosts}
            meta={data ? formatInteger(data.page.total) : undefined}
          />
        </View>
        <ChipGroup
          label={texts.communityFilterLabel}
          items={[
            { key: 'all', label: texts.communityLatest },
            { key: 'following', label: texts.communityFollowing },
          ]}
          value={scope}
          onChange={(next) => navigation.setParams({ scope: next, page: 1 })}
        />
        {data && feed.error ? (
          <StaleNotice updatedAt={feed.updatedAt} error={feed.error} onRetry={feed.refetch} />
        ) : null}
      </View>
    </View>
  );

  let empty = null;
  if (!data && feed.isLoading) {
    empty = (
      <Loading>
        {[0, 1].map((row) => (
          <View key={row} style={styles.skeleton}>
            <Card>
              <Skeleton width="40%" height={16} />
              <Skeleton width="90%" height={16} />
              <Skeleton width="70%" height={16} />
            </Card>
          </View>
        ))}
      </Loading>
    );
  } else if (!data && feed.error) {
    empty = (
      <View style={styles.padded}>
        <InlineError title={texts.communityErrorTitle} error={feed.error} onRetry={feed.refetch} />
      </View>
    );
  } else if (data) {
    const following = scope === 'following';
    empty = (
      <View style={styles.emptyState}>
        <EmptyState
          icon="users-three"
          title={following ? texts.communityFollowingEmptyTitle : texts.communityEmptyTitle}
          body={following ? texts.communityFollowingEmptyBody : texts.communityEmptyBody}
          actionLabel={following ? undefined : texts.communityWrite}
          onAction={following ? undefined : compose}
        />
      </View>
    );
  }

  const footer = data ? (
    <View>
      <Pager
        page={data.page.page}
        pageSize={data.page.pageSize ?? COMMUNITY_PAGE_SIZE}
        total={data.page.total}
        onChange={(next) => navigation.setParams({ page: next })}
      />
      <View style={styles.note}>
        <AppText variant="caption" color={colors.ink3}>
          {texts.communityNote}
        </AppText>
      </View>
    </View>
  ) : null;

  return (
    <Screen
      header={
        <AppBar {...appBar} action={{ icon: 'pencil-simple', label: texts.communityWrite, onPress: compose }} />
      }
      noBottomInset
      scroll={false}
    >
      <FlatList
        data={posts}
        keyExtractor={(item) => String(item.postId)}
        renderItem={({ item }) => {
          const post = actions.apply(item);
          return (
            <Dimmed isBusy={feed.isSwitching}>
              <PostCard
                post={post}
                onOpen={() => openPost(post)}
                onOpenAuthor={links.openAuthor}
                onLike={() => actions.toggleLike(post)}
                likeBusy={actions.isLikeBusy(post.postId)}
                onReply={() => openPost(post)}
                onReport={() => setReportTarget({ postId: post.postId, revisionNo: post.revisionNo })}
                symbolAction={links.symbolAction}
                onOpenResearch={links.openResearch}
              />
            </Dimmed>
          );
        }}
        ItemSeparatorComponent={PostGap}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        refreshControl={
          <RefreshControl
            refreshing={pullTick > 0 && feed.isLoading}
            onRefresh={() => setPullTick((tick) => tick + 1)}
            tintColor={colors.primaryInk}
          />
        }
      />
      <ReportSheet
        target={reportTarget}
        onClose={() => setReportTarget(null)}
        onReported={(message) => {
          setReportTarget(null);
          setLocalToast(message);
        }}
      />
    </Screen>
  );
}

/** Jarak antarkartu postingan. */
function PostGap() {
  return <View style={{ height: space.s12 }} />;
}

const makeStyles = (colors) => StyleSheet.create({
  top: {
    paddingVertical: space.s12,
    paddingHorizontal: cardMargin,
    gap: space.s12,
  },
  /** Judul di luar kartu mulai 20 dari tepi layar, sama dengan teks lain di luar kartu. */
  heading: {
    marginHorizontal: -cardMargin,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s12,
  },
  prompt: {
    flex: 1,
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: space.s16,
    borderRadius: radius.pill,
    backgroundColor: colors.bg,
  },
  pressed: {
    opacity: 0.7,
  },
  padded: {
    paddingHorizontal: cardMargin,
  },
  skeleton: {
    paddingBottom: space.s12,
    paddingHorizontal: cardMargin,
  },
  emptyState: {
    paddingTop: space.s32,
  },
  note: {
    paddingTop: space.s12,
    paddingBottom: assistantClearance,
    paddingHorizontal: space.s20,
  },
});
