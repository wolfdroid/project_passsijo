import { Pressable, StyleSheet, View } from 'react-native';
import { colors, minTouchSize, radius, space } from '../../theme';
import { likeLabel, postDetailLine, postModerationState, postTimeLine } from '../../utils/community';
import { texts } from '../../utils/texts';
import AppText from '../atoms/AppText';
import Avatar from '../atoms/Avatar';
import Icon from '../atoms/Icon';
import StatusPill from '../atoms/StatusPill';
import SymbolChip from '../atoms/SymbolChip';

/**
 * Kartu postingan (frame C1 feed, C2 detail) di atas latar canvas: avatar + nama + waktu, label "Bersponsor"
 * bila ada sponsor, isi teks biasa, chip saham, lalu Suka · Balas · Laporkan (ikon + teks).
 * - Postingan saya yang ditinjau: label "Menunggu tinjauan" + kotak keterangan, tanpa aksi.
 * - Postingan saya yang disembunyikan moderator: keterangan, tanpa aksi.
 * - Tulisan sendiri tidak punya tombol Laporkan (server menolak CANNOT_REPORT_OWN_POST).
 *
 * @param {object} props
 * @param {import('../../services/communityService').CommunityPost} props.post
 * @param {'feed'|'detail'} [props.variant='feed']
 * @param {import('react').ReactNode} [props.authorAction] Mis. tombol "Ikuti" (detail).
 * @param {() => void} [props.onOpen] Feed: ketuk isi untuk membuka detail.
 * @param {() => void} props.onLike
 * @param {boolean} [props.likeBusy=false] Kunci tombol suka sampai server menjawab.
 * @param {() => void} props.onReply
 * @param {() => void} props.onReport
 * @param {(symbol: string) => (() => void) | null} props.symbolAction Aksi chip saham; null bila saham tidak dikenal.
 * @returns {JSX.Element}
 */
export default function PostCard({
  post,
  variant = 'feed',
  authorAction,
  onOpen,
  onLike,
  likeBusy = false,
  onReply,
  onReport,
  symbolAction,
}) {
  const moderation = postModerationState(post);
  const name = post.isMine ? texts.postYou : post.author.displayName;
  const when = variant === 'detail' ? postDetailLine(post) : postTimeLine(post);
  const liked = post.myReaction === 'LIKE';
  const sponsor = post.sponsorship?.sponsored ? texts.postSponsored(post.sponsorship.sponsorName) : null;

  const head = (
    <View style={styles.top}>
      <View style={styles.author}>
        <Avatar name={post.author.displayName} />
        <View style={styles.flex}>
          <AppText variant="label" numberOfLines={1}>
            {name}
          </AppText>
          <AppText variant="caption" color={colors.textSubtle}>
            {when}
          </AppText>
        </View>
        {moderation === 'review' ? (
          <StatusPill label={texts.postInReview} tone="waiting" icon="hourglass-medium" />
        ) : null}
        {moderation ? null : authorAction}
      </View>
      {sponsor ? <StatusPill label={sponsor} tone="neutral" /> : null}
      <AppText>{post.content.body}</AppText>
      {moderation ? (
        <View style={styles.note}>
          <AppText variant="small" color={colors.amber}>
            {moderation === 'review' ? texts.postInReviewNote : texts.postHiddenNote}
          </AppText>
        </View>
      ) : null}
      {variant === 'detail' && post.content.conflictDisclosure ? (
        <AppText variant="small" color={colors.textSubtle}>
          {texts.postDisclosure(post.content.conflictDisclosure)}
        </AppText>
      ) : null}
    </View>
  );

  return (
    <View style={[styles.card, moderation && styles.cardEnd]}>
      {onOpen ? (
        <Pressable
          onPress={onOpen}
          accessibilityRole="button"
          accessibilityLabel={texts.postCardLabel(name, when, post.content.body)}
          style={({ pressed }) => pressed && styles.pressed}
        >
          {head}
        </Pressable>
      ) : (
        head
      )}

      {post.symbols?.length ? (
        <View style={styles.chips}>
          {post.symbols.map((symbol) => {
            const action = symbolAction(symbol);
            return (
              <SymbolChip
                key={symbol}
                symbol={symbol}
                onPress={action ?? undefined}
                accessibilityLabel={texts.postOpenStock(symbol)}
              />
            );
          })}
        </View>
      ) : null}

      {moderation ? null : (
        <View style={styles.actions}>
          <Action
            icon={liked ? 'heart-fill' : 'heart'}
            iconColor={liked ? colors.loss : colors.textMuted}
            label={likeLabel(post)}
            onPress={onLike}
            disabled={likeBusy}
            selected={liked}
            hint={texts.postLikeHint}
          />
          <Action icon="chat-circle" label={texts.postReply(post.replyCount ?? 0)} onPress={onReply} />
          <View style={styles.flex} />
          {post.isMine ? null : <Action icon="flag" label={texts.postReport} onPress={onReport} />}
        </View>
      )}
    </View>
  );
}

function Action({ icon, iconColor = colors.textMuted, label, onPress, disabled = false, selected, hint }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={selected === undefined ? { disabled } : { disabled, selected }}
      style={({ pressed }) => [styles.action, (pressed || disabled) && styles.pressed]}
    >
      <Icon name={icon} size={20} color={iconColor} />
      <AppText variant="small" color={colors.textMuted}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  /** Kartu terpisah di atas latar canvas (feed dan detail): margin 20, padding 16, jarak 12. */
  card: {
    marginHorizontal: space.s20,
    paddingTop: space.s16,
    paddingHorizontal: space.s16,
    gap: space.s12,
    borderRadius: radius.r16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  cardEnd: {
    paddingBottom: space.s16,
  },
  top: {
    gap: space.s12,
  },
  author: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s12,
  },
  flex: {
    flex: 1,
  },
  note: {
    padding: space.s12,
    borderRadius: radius.r8,
    backgroundColor: colors.amberTint,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.s8,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s16,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  action: {
    minHeight: minTouchSize,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s8,
  },
  pressed: {
    opacity: 0.6,
  },
});
