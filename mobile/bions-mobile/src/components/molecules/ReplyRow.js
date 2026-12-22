import { StyleSheet, View } from 'react-native';
import { colors, space } from '../../theme';
import { postModerationState, relativeTime } from '../../utils/community';
import { texts } from '../../utils/texts';
import AppText from '../atoms/AppText';
import Avatar from '../atoms/Avatar';

/**
 * Satu balasan (frame C2): avatar, "Nama, 1 jam lalu" tebal, isi.
 * Balasan yang disembunyikan moderator tampil sebagai keterangan, bukan isinya (lingkaran abu-abu).
 * Balasan saya yang masih ditinjau diberi keterangan amber.
 *
 * @param {object} props
 * @param {import('../../services/communityService').CommunityPost} props.reply
 * @returns {JSX.Element}
 */
export default function ReplyRow({ reply }) {
  const moderation = postModerationState(reply);
  if (moderation === 'hidden') {
    return (
      <View style={styles.row}>
        <View style={styles.placeholder} />
        <View style={styles.text}>
          <AppText variant="small" color={colors.textSubtle}>
            {texts.replyHiddenNote}
          </AppText>
        </View>
      </View>
    );
  }

  const name = reply.isMine ? texts.postYou : reply.author.displayName;
  const when = relativeTime(reply.publishedAt ?? reply.updatedAt);
  return (
    <View style={styles.row} accessible accessibilityLabel={`${name}, ${when}. ${reply.content.body}`}>
      <Avatar name={reply.author.displayName} />
      <View style={styles.text}>
        <AppText variant="label">{`${name}, ${when}`}</AppText>
        <AppText variant="small">{reply.content.body}</AppText>
        {moderation === 'review' ? (
          <AppText variant="caption" color={colors.amber}>
            {texts.replyInReviewNote}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  /** Frame C2 "Balasan" di dalam kotak putih (ListBoxRow): padding 12/20 (sejajar judul kotak), avatar 36, jarak 12. */
  row: {
    flexDirection: 'row',
    gap: space.s12,
    paddingVertical: space.s12,
    paddingHorizontal: space.s20,
  },
  placeholder: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.sunken,
  },
  text: {
    flex: 1,
    gap: space.s4,
  },
});
