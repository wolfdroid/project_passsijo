import { StyleSheet, View } from 'react-native';
import { space } from '../../theme';
import { texts } from '../../utils/texts';
import Skeleton from '../atoms/Skeleton';
import EmptyState from './EmptyState';
import InlineError from './InlineError';

/**
 * Isi feed Komunitas saat belum ada postingan (frame C1, S): memuat (kerangka), gagal (pesan + Coba lagi),
 * atau kosong (ajakan menulis; untuk Diikuti, ajakan mengikuti orang).
 *
 * @param {object} props
 * @param {{ data: any, isLoading: boolean, error: any, refetch: () => void }} props.feed
 * @param {'all'|'following'} props.scope
 * @param {() => void} props.onCompose
 * @returns {JSX.Element|null}
 */
export default function CommunityFeedState({ feed, scope, onCompose }) {
  if (!feed.data && feed.isLoading) {
    return (
      <View style={styles.padded}>
        {[0, 1].map((row) => (
          <View key={row} style={styles.skeleton}>
            <Skeleton width="40%" height={16} />
            <Skeleton width="90%" height={16} />
            <Skeleton width="70%" height={16} />
          </View>
        ))}
      </View>
    );
  }
  if (!feed.data && feed.error) {
    return (
      <View style={styles.padded}>
        <InlineError title={texts.communityErrorTitle} error={feed.error} onRetry={feed.refetch} />
      </View>
    );
  }
  if (!feed.data) return null;
  const following = scope === 'following';
  return (
    <EmptyState
      icon="users-three"
      title={following ? texts.communityFollowingEmptyTitle : texts.communityEmptyTitle}
      body={following ? texts.communityFollowingEmptyBody : texts.communityEmptyBody}
      actionLabel={following ? undefined : texts.communityWrite}
      onAction={following ? undefined : onCompose}
    />
  );
}

const styles = StyleSheet.create({
  padded: {
    paddingHorizontal: space.s20,
  },
  skeleton: {
    gap: space.s8,
    paddingVertical: space.s16,
  },
});
