import { useCallback, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import AppText from '../components/atoms/AppText';
import Skeleton from '../components/atoms/Skeleton';
import AppHeader from '../components/molecules/AppHeader';
import FollowButton from '../components/molecules/FollowButton';
import InlineError from '../components/molecules/InlineError';
import { ListBoxBottom, ListBoxLine, ListBoxRow, ListBoxTop } from '../components/molecules/ListBox';
import PostCard from '../components/molecules/PostCard';
import ReplyBar from '../components/molecules/ReplyBar';
import ReplyRow from '../components/molecules/ReplyRow';
import ReportSheet from '../components/molecules/ReportSheet';
import Screen from '../components/molecules/Screen';
import StaleNotice from '../components/molecules/StaleNotice';
import Toast from '../components/molecules/Toast';
import { useInstrumentDirectory, usePost, useReplies } from '../hooks/useCommunityData';
import { useFocusReload } from '../hooks/useFocusReload';
import { usePostActions } from '../hooks/usePostActions';
import { useCommunityStore } from '../store/useCommunityStore';
import { colors, space } from '../theme';
import { texts } from '../utils/texts';

/**
 * Detail postingan (frame C2, C2c, C3, C3b) di atas latar canvas: kartu postingan dengan tombol Ikuti, kotak putih
 * berisi balasan (yang disembunyikan moderator tampil sebagai keterangan), lalu kolom "Tulis balasan" yang menempel
 * di bawah. Laporkan hanya ada di baris aksi kartu, sama seperti di feed (tidak ada menu titik tiga).
 * Params: { postId, toast? }.
 *
 * @returns {JSX.Element}
 */
export default function PostDetailScreen({ navigation, route }) {
  const { postId } = route.params;
  const toast = route.params?.toast ?? null;
  const focusTick = useFocusReload();
  const [pullTick, setPullTick] = useState(0);
  const [reportTarget, setReportTarget] = useState(null);
  const [localToast, setLocalToast] = useState(null);
  const reloadKey = focusTick + pullTick;
  const profileStatus = useCommunityStore((s) => s.status);
  const postQuery = usePost(postId, reloadKey);
  const replies = useReplies(postId, reloadKey);
  const directory = useInstrumentDirectory();
  const actions = usePostActions(navigation, postQuery.data);

  const post = postQuery.data ? actions.apply(postQuery.data) : null;
  const canReply = post?.status === 'PUBLISHED';
  const replyParams = { mode: 'reply', postId };
  const writeReply = () =>
    actions.withProfile(() => navigation.navigate('Compose', replyParams), { screen: 'Compose', params: replyParams });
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

  const header = <AppHeader title={texts.postTitle} onBack={() => navigation.goBack()} />;

  if (!post) {
    return (
      <Screen header={header}>
        {postQuery.error ? (
          <InlineError title={texts.postErrorTitle} error={postQuery.error} onRetry={postQuery.refetch} />
        ) : (
          <View style={styles.skeleton} accessibilityState={{ busy: true }}>
            <Skeleton width="40%" height={16} />
            <Skeleton width="100%" height={16} />
            <Skeleton width="80%" height={16} />
          </View>
        )}
      </Screen>
    );
  }

  const shownToast = localToast ?? toast;
  const replyList = replies.data?.data ?? [];
  const listHeader = (
    <View>
      {shownToast || postQuery.error ? (
        <View style={styles.notices}>
          {shownToast ? <Toast message={shownToast} onHide={hideToast} /> : null}
          {postQuery.error ? (
            <StaleNotice updatedAt={postQuery.updatedAt} error={postQuery.error} onRetry={postQuery.refetch} />
          ) : null}
        </View>
      ) : null}
      <PostCard
        post={post}
        variant="detail"
        authorAction={
          <FollowButton
            author={post.author}
            enabled={!post.isMine && (profileStatus === 'ready' || profileStatus === 'none')}
            needsProfile={profileStatus === 'none'}
            reloadKey={reloadKey}
            onNeedProfile={() => actions.askProfile()}
          />
        }
        onLike={() => actions.toggleLike(post)}
        likeBusy={actions.isLikeBusy(post.postId)}
        onReply={writeReply}
        onReport={() => setReportTarget({ postId, revisionNo: post.revisionNo })}
        symbolAction={symbolAction}
      />
      <View style={styles.repliesGap} />
      <ListBoxTop title={texts.repliesTitle(replies.data?.total ?? post.replyCount ?? 0)} />
      {replies.error && !replies.data ? (
        <ListBoxRow>
          <View style={styles.padded}>
            <InlineError title={texts.repliesErrorTitle} error={replies.error} onRetry={replies.refetch} />
          </View>
        </ListBoxRow>
      ) : null}
    </View>
  );

  const footer = canReply ? <ReplyBar onPress={writeReply} /> : null;

  return (
    <Screen header={header} scroll={false} footer={footer}>
      <FlatList
        data={replyList}
        keyExtractor={(item) => String(item.postId)}
        renderItem={({ item }) => (
          <ListBoxRow>
            <ReplyRow reply={item} />
          </ListBoxRow>
        )}
        ItemSeparatorComponent={ListBoxLine}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          replies.data ? (
            <ListBoxRow>
              <View style={styles.padded}>
                <AppText variant="small" color={colors.textSubtle}>
                  {texts.repliesEmpty}
                </AppText>
              </View>
            </ListBoxRow>
          ) : null
        }
        ListFooterComponent={ListBoxBottom}
        style={styles.canvas}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={pullTick > 0 && postQuery.isLoading}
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

const styles = StyleSheet.create({
  skeleton: {
    gap: space.s8,
  },
  notices: {
    paddingBottom: space.s12,
    paddingHorizontal: space.s20,
    gap: space.s8,
  },
  repliesGap: {
    height: space.s16,
  },
  padded: {
    paddingHorizontal: space.s20,
    paddingVertical: space.s12,
  },
  canvas: {
    backgroundColor: colors.canvas,
  },
  list: {
    paddingTop: space.s16,
    paddingBottom: space.s24,
  },
});
