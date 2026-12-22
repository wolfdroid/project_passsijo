import { useCallback, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import CommunityComposer from '../components/molecules/CommunityComposer';
import CommunityFeedState from '../components/molecules/CommunityFeedState';
import InfoNote from '../components/molecules/InfoNote';
import PageHeader from '../components/molecules/PageHeader';
import Pager from '../components/molecules/Pager';
import PostCard from '../components/molecules/PostCard';
import ReportSheet from '../components/molecules/ReportSheet';
import Screen from '../components/molecules/Screen';
import StaleNotice from '../components/molecules/StaleNotice';
import Toast from '../components/molecules/Toast';
import { COMMUNITY_PAGE_SIZE, useFeed, useInstrumentDirectory } from '../hooks/useCommunityData';
import { useFocusReload } from '../hooks/useFocusReload';
import { useUnreadCount } from '../hooks/useHomeData';
import { usePostActions } from '../hooks/usePostActions';
import { useCommunityStore } from '../store/useCommunityStore';
import { colors, space } from '../theme';
import { texts } from '../utils/texts';

/**
 * Tab Komunitas (frame C1): kotak "Bagikan ide atau pertanyaan", filter Terbaru | Diikuti, feed termoderasi.
 * Postingan saya yang masih ditinjau tampil paling atas dengan label (hanya saya yang melihatnya).
 * Urutan state: memuat → error → kosong → isi (+ basi). Params tab: { scope?, page?, toast? }.
 *
 * @returns {JSX.Element}
 */
export default function CommunityScreen({ navigation, route }) {
  const scope = route.params?.scope ?? 'all';
  const page = route.params?.page ?? 1;
  const toast = route.params?.toast ?? null;
  const focusTick = useFocusReload();
  const [pullTick, setPullTick] = useState(0);
  const [reportTarget, setReportTarget] = useState(null);
  const [localToast, setLocalToast] = useState(null);
  const profile = useCommunityStore((s) => s.profile);
  const unread = useUnreadCount(focusTick);
  const feed = useFeed(scope, page, focusTick + pullTick);
  const directory = useInstrumentDirectory();
  const data = feed.data;
  const actions = usePostActions(navigation, data);

  const posts = data ? [...data.held, ...data.page.data] : [];
  const openPost = (post) => navigation.navigate('PostDetail', { postId: post.postId });
  const compose = () =>
    actions.withProfile(() => navigation.navigate('Compose', { mode: 'post' }), {
      screen: 'Compose',
      params: { mode: 'post' },
    });
  const symbolAction = (symbol) => {
    const instrument = directory.data?.find((item) => item.symbol === symbol);
    return instrument
      ? () => navigation.navigate('StockDetail', { instrumentId: instrument.instrumentId, symbol })
      : null;
  };
  const hideToast = useCallback(() => {
    setLocalToast(null);
    navigation.setParams({ toast: undefined });
  }, [navigation]);

  const shownToast = localToast ?? toast;
  const header = (
    <View style={styles.header}>
      <CommunityComposer
        displayName={profile?.displayName}
        onCompose={compose}
        scope={scope}
        onChangeScope={(next) => navigation.setParams({ scope: next, page: 1 })}
      >
        {shownToast ? <Toast message={shownToast} onHide={hideToast} /> : null}
        {data && feed.error ? (
          <StaleNotice updatedAt={feed.updatedAt} error={feed.error} onRetry={feed.refetch} />
        ) : null}
      </CommunityComposer>
    </View>
  );

  const footer = data ? (
    <View style={styles.footer}>
      <Pager
        page={data.page.page}
        pageSize={data.page.pageSize ?? COMMUNITY_PAGE_SIZE}
        total={data.page.total}
        onChange={(next) => navigation.setParams({ page: next })}
      />
      <View style={styles.padded}>
        <InfoNote text={texts.communityNote} />
      </View>
    </View>
  ) : null;

  return (
    <Screen
      header={
        <PageHeader
          title={texts.communityTitle}
          action={{ icon: 'pencil-simple', label: texts.communityWrite, onPress: compose }}
          unreadCount={unread.data ?? 0}
          onPressNotifications={() => navigation.navigate('Notifications')}
        />
      }
      noBottomInset
      scroll={false}
    >
      <FlatList
        style={styles.list}
        data={posts}
        keyExtractor={(item) => String(item.postId)}
        renderItem={({ item }) => {
          const post = actions.apply(item);
          return (
            <PostCard
              post={post}
              onOpen={() => openPost(post)}
              onLike={() => actions.toggleLike(post)}
              likeBusy={actions.isLikeBusy(post.postId)}
              onReply={() => openPost(post)}
              onReport={() => setReportTarget({ postId: post.postId, revisionNo: post.revisionNo })}
              symbolAction={symbolAction}
            />
          );
        }}
        ItemSeparatorComponent={Gap}
        ListHeaderComponent={header}
        ListEmptyComponent={<CommunityFeedState feed={feed} scope={scope} onCompose={compose} />}
        ListFooterComponent={footer}
        refreshControl={
          <RefreshControl
            refreshing={pullTick > 0 && feed.isLoading}
            onRefresh={() => setPullTick((tick) => tick + 1)}
            tintColor={colors.tealDark}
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
function Gap() {
  return <View style={styles.gap} />;
}

const styles = StyleSheet.create({
  list: {
    backgroundColor: colors.canvas,
  },
  header: {
    paddingBottom: space.s16,
  },
  gap: {
    height: space.s12,
  },
  padded: {
    paddingHorizontal: space.s20,
  },
  footer: {
    paddingTop: space.s8,
    paddingBottom: space.s32,
    gap: space.s8,
  },
});
