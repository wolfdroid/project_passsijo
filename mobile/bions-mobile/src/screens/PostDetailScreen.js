import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import AppText from '../components/atoms/AppText';
import Dimmed from '../components/atoms/Dimmed';
import Loading from '../components/atoms/Loading';
import Skeleton from '../components/atoms/Skeleton';
import AppHeader from '../components/molecules/AppHeader';
import { ListBoxBottom, ListBoxLine, ListBoxRow, ListBoxTop } from '../components/molecules/ListBox';
import FollowButton from '../components/molecules/FollowButton';
import InlineError from '../components/molecules/InlineError';
import Pager from '../components/molecules/Pager';
import PostCard from '../components/molecules/PostCard';
import ReplyRow from '../components/molecules/ReplyRow';
import ReportSheet from '../components/molecules/ReportSheet';
import Screen from '../components/molecules/Screen';
import StaleNotice from '../components/molecules/StaleNotice';
import Toast from '../components/molecules/Toast';
import { usePost, useReplies } from '../hooks/useCommunityData';
import { useFocusReload } from '../hooks/useFocusReload';
import { usePostActions } from '../hooks/usePostActions';
import { usePostLinks } from '../hooks/usePostLinks';
import { texts } from '../i18n/texts';
import { useCommunityStore } from '../store/useCommunityStore';
import { cardMargin, radius, space, useTheme } from '../theme';

/**
 * Detail postingan (frame C2, C2c, C3, C3b): postingan dengan versi, tombol Ikuti, balasan per halaman dengan
 * Suka dan Laporkan (yang disembunyikan moderator tampil sebagai keterangan), lalu kolom "Tulis balasan" yang
 * menempel di bawah. Pesan singkat ada di atas daftar supaya terlihat dari posisi gulir mana pun.
 * Params: { postId, toast?, repliesPage?: number|'last' }.
 *
 * @returns {JSX.Element}
 */
export default function PostDetailScreen({ navigation, route }) {
  const { colors, styles } = useTheme(makeStyles);
  const { postId } = route.params;
  const toast = route.params?.toast ?? null;
  const repliesPage = route.params?.repliesPage ?? 1;
  const focusTick = useFocusReload();
  const [pullTick, setPullTick] = useState(0);
  const [reportTarget, setReportTarget] = useState(null);
  const [localToast, setLocalToast] = useState(null);
  const reloadKey = focusTick + pullTick;
  const profileStatus = useCommunityStore((s) => s.status);
  const postQuery = usePost(postId, reloadKey);
  const replies = useReplies(postId, repliesPage, reloadKey);
  const links = usePostLinks(navigation);
  const actions = usePostActions(navigation, postQuery.data);
  const replyActions = usePostActions(navigation, replies.data);
  const list = useRef(null);
  const shownPage = replies.data?.page ?? null;
  const lastShownPage = useRef(null);
  const repliesTop = useRef(0);

  // Setelah pindah halaman, mulai lagi dari judul balasan. (scrollToIndex belum tahu letak baris yang baru datang.)
  useEffect(() => {
    if (lastShownPage.current != null && shownPage !== lastShownPage.current) {
      list.current?.scrollToOffset({ offset: repliesTop.current, animated: false });
    }
    lastShownPage.current = shownPage;
  }, [shownPage]);

  const post = postQuery.data ? actions.apply(postQuery.data) : null;
  const canReply = post?.status === 'PUBLISHED';
  const replyParams = { mode: 'reply', postId };
  const writeReply = () =>
    actions.withProfile(() => navigation.navigate('Compose', replyParams), { screen: 'Compose', params: replyParams });
  const hideToast = useCallback(() => {
    setLocalToast(null);
    navigation.setParams({ toast: undefined });
  }, [navigation]);

  const header = (
    <AppHeader title={texts.postTitle} onBack={() => navigation.goBack()} />
  );

  if (!post) {
    return (
      <Screen header={header}>
        {postQuery.error ? (
          <InlineError title={texts.postErrorTitle} error={postQuery.error} onRetry={postQuery.refetch} />
        ) : (
          <Loading style={styles.skeleton}>
            <Skeleton width="40%" height={16} />
            <Skeleton width="100%" height={16} />
            <Skeleton width="80%" height={16} />
          </Loading>
        )}
      </Screen>
    );
  }

  const shownToast = localToast ?? toast;
  const replyList = replies.data?.data ?? [];
  const listHeader = (
    <View>
      {postQuery.error ? (
        <View style={styles.notices}>
          <StaleNotice updatedAt={postQuery.updatedAt} error={postQuery.error} onRetry={postQuery.refetch} />
        </View>
      ) : null}
      <PostCard
        post={post}
        variant="detail"
        onOpenAuthor={links.openAuthor}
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
        symbolAction={links.symbolAction}
        onOpenResearch={links.openResearch}
      />
      <View style={styles.gap} />
      <View
        onLayout={({ nativeEvent }) => {
          repliesTop.current = nativeEvent.layout.y;
        }}
      >
        {replies.data ? <ListBoxTop title={texts.repliesTitle(replies.data.total ?? post.replyCount ?? 0)} /> : null}
      </View>
      {replies.error && !replies.data ? (
        <View style={styles.padded}>
          <InlineError title={texts.repliesErrorTitle} error={replies.error} onRetry={replies.refetch} />
        </View>
      ) : null}
    </View>
  );

  const listFooter = replies.data ? (
    <View>
      <ListBoxBottom />
      {replies.error ? (
        <View style={styles.notices}>
          <StaleNotice updatedAt={replies.updatedAt} error={replies.error} onRetry={replies.refetch} />
        </View>
      ) : null}
      <Pager
        page={replies.data.page}
        pageSize={replies.data.pageSize}
        total={replies.data.total}
        onChange={(next) => navigation.setParams({ repliesPage: next })}
      />
    </View>
  ) : null;

  const footer = canReply ? (
    <View style={styles.replyBar}>
      <Pressable
        onPress={writeReply}
        accessibilityRole="button"
        accessibilityLabel={texts.writeReply}
        style={({ pressed }) => [styles.replyField, pressed && styles.pressed]}
      >
        <AppText color={colors.ink3}>{texts.writeReply}</AppText>
      </Pressable>
    </View>
  ) : null;

  return (
    <Screen header={header} scroll={false} footer={footer}>
      {shownToast ? (
        <View style={styles.toast}>
          <Toast message={shownToast} onHide={hideToast} />
        </View>
      ) : null}
      <FlatList
        ref={list}
        data={replyList}
        keyExtractor={(item) => String(item.postId)}
        renderItem={({ item }) => {
          const reply = replyActions.apply(item);
          return (
            <Dimmed isBusy={replies.isSwitching}>
              <ListBoxRow>
                <ReplyRow
                  reply={reply}
                  onLike={() => replyActions.toggleLike(reply)}
                  likeBusy={replyActions.isLikeBusy(reply.postId)}
                  onReport={() => setReportTarget({ postId: reply.postId, revisionNo: reply.revisionNo, isReply: true })}
                  onOpenAuthor={links.openAuthor}
                />
              </ListBoxRow>
            </Dimmed>
          );
        }}
        ItemSeparatorComponent={ListBoxLine}
        ListFooterComponent={listFooter}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          replies.data ? (
            <ListBoxRow>
              <View style={styles.padded}>
                <AppText variant="small" color={colors.ink3}>
                  {texts.repliesEmpty}
                </AppText>
              </View>
            </ListBoxRow>
          ) : null
        }
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={pullTick > 0 && postQuery.isLoading}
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

const makeStyles = (colors) => StyleSheet.create({
  skeleton: {
    gap: space.s8,
  },
  notices: {
    paddingBottom: space.s12,
    paddingHorizontal: cardMargin,
    gap: space.s8,
  },
  toast: {
    paddingVertical: space.s12,
    paddingHorizontal: cardMargin,
  },
  gap: {
    height: space.s12,
  },
  padded: {
    paddingHorizontal: space.s20,
    paddingVertical: space.s12,
  },
  list: {
    paddingTop: space.s12,
    paddingBottom: space.s24,
  },
  /** Frame C2 "Tulis balasan": kolom kapsul 48 yang menempel di bawah, garis atas. */
  replyBar: {
    paddingVertical: space.s8,
    paddingHorizontal: space.s20,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    backgroundColor: colors.panel,
  },
  replyField: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: space.s16,
    borderRadius: radius.pill,
    backgroundColor: colors.bg,
  },
  pressed: {
    opacity: 0.7,
  },
});
