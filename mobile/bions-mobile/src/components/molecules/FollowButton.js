import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { useAuthorRelation } from '../../hooks/useCommunityData';
import { setFollow } from '../../services/communityService';
import { colors, minTouchSize, radius, space } from '../../theme';
import { errorMessage } from '../../utils/errors';
import { texts } from '../../utils/texts';
import AppText from '../atoms/AppText';
import Icon from '../atoms/Icon';

/**
 * Tombol kapsul "Ikuti" / "Mengikuti" (frame C1/C2) untuk penulis postingan. "Ikuti" berlatar teal muda dengan
 * ikon tambah; "Mengikuti" bergaris tepi dengan ikon centang, supaya status dan aksinya sama-sama terbaca.
 * Area tekan tetap 48 dp; kapsulnya 28.
 * Status awal dari GET /profiles/{handle}; setelah ditekan, status dari jawaban PUT/DELETE /follow
 * (tanpa optimistic update). Tidak tampil sampai status diketahui, atau bila saya memblokir penulis.
 *
 * @param {object} props
 * @param {{ handle: string, displayName: string }} props.author
 * @param {boolean} props.enabled false bila ini tulisan saya atau profil saya belum jelas.
 * @param {boolean} [props.needsProfile=false] Saya belum punya profil: "Ikuti" tampil dan mengarahkan ke pembuatan profil.
 * @param {number} props.reloadKey
 * @param {() => void} props.onNeedProfile
 * @returns {JSX.Element | null}
 */
export default function FollowButton({ author, enabled, needsProfile = false, reloadKey, onNeedProfile }) {
  const relationQuery = useAuthorRelation(author.handle, enabled && !needsProfile, reloadKey);
  const [relation, setRelation] = useState(null);
  const [isBusy, setBusy] = useState(false);
  const lock = useRef(false);

  useEffect(() => setRelation(relationQuery.data), [relationQuery.data]);

  if (enabled && needsProfile) {
    return (
      <Pressable
        onPress={onNeedProfile}
        accessibilityRole="button"
        accessibilityLabel={texts.follow}
        accessibilityHint={texts.followHint(author.displayName)}
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      >
        <Pill following={false} />
      </Pressable>
    );
  }
  if (!enabled || !relation || relation.blocking) return null;
  const following = relation.following;

  async function toggle() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      setRelation(await setFollow(author.handle, !following));
    } catch (failure) {
      if (failure.code === 'PROFILE_REQUIRED') onNeedProfile();
      else Alert.alert(texts.postActionFailed, errorMessage(failure));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <Pressable
      onPress={toggle}
      disabled={isBusy}
      accessibilityRole="button"
      accessibilityLabel={following ? texts.following : texts.follow}
      accessibilityHint={following ? texts.unfollowHint(author.displayName) : texts.followHint(author.displayName)}
      accessibilityState={{ selected: following, disabled: isBusy }}
      style={({ pressed }) => [styles.button, (pressed || isBusy) && styles.pressed]}
    >
      <Pill following={following} />
    </Pressable>
  );
}

/** @param {{ following: boolean }} props */
function Pill({ following }) {
  const color = following ? colors.textMuted : colors.tealDark;
  return (
    <View style={[styles.pill, following ? styles.pillFollowing : styles.pillFollow]}>
      <Icon name={following ? 'check' : 'plus'} size={14} color={color} />
      <AppText variant="captionStrong" color={color}>
        {following ? texts.following : texts.follow}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: minTouchSize,
    minWidth: minTouchSize,
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  pill: {
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s4,
    paddingHorizontal: space.s8,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  pillFollow: {
    borderColor: colors.tealTint,
    backgroundColor: colors.tealTint,
  },
  pillFollowing: {
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
  },
  pressed: {
    opacity: 0.5,
  },
});
