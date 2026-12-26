import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet } from 'react-native';
import { useAuthorRelation } from '../../hooks/useCommunityData';
import { texts } from '../../i18n/texts';
import { setFollow } from '../../services/communityService';
import { minTouchSize, space, useTheme } from '../../theme';
import { errorMessage } from '../../utils/errors';
import AppText from '../atoms/AppText';

/**
 * Tombol teks "Ikuti" / "Mengikuti" (frame C1/C2) untuk penulis postingan.
 * Status awal dari GET /profiles/{handle}; setelah ditekan, status dari jawaban PUT/DELETE /follow
 * (tanpa optimistic update). Tidak tampil sampai status diketahui, atau bila saya memblokir penulis.
 *
 * @param {object} props
 * @param {{ handle: string, displayName: string }} props.author
 * @param {boolean} props.enabled false bila ini tulisan saya atau profil saya belum jelas.
 * @param {boolean} [props.needsProfile=false] Saya belum punya profil: "Ikuti" tampil dan mengarahkan ke pembuatan profil.
 * @param {import('../../services/communityService').Relation} [props.known] Hubungan yang sudah diketahui dari daftar; profilnya tidak dibaca lagi.
 * @param {number} [props.reloadKey]
 * @param {() => void} props.onNeedProfile
 * @returns {JSX.Element | null}
 */
export default function FollowButton({ author, enabled, needsProfile = false, known, reloadKey, onNeedProfile }) {
  const { colors } = useTheme();
  const relationQuery = useAuthorRelation(author.handle, enabled && !needsProfile && !known, reloadKey);
  const [relation, setRelation] = useState(known ?? null);
  const [isBusy, setBusy] = useState(false);
  const lock = useRef(false);

  useEffect(() => setRelation(known ?? relationQuery.data), [known, relationQuery.data]);

  if (enabled && needsProfile) {
    return (
      <Pressable
        onPress={onNeedProfile}
        accessibilityRole="button"
        accessibilityLabel={texts.follow}
        accessibilityHint={texts.followHint(author.displayName)}
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      >
        <AppText variant="small" color={colors.ink}>
          {texts.follow}
        </AppText>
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
      <AppText variant="small" color={following ? colors.ink3 : colors.ink}>
        {following ? texts.following : texts.follow}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: minTouchSize,
    minWidth: minTouchSize,
    justifyContent: 'center',
    alignItems: 'flex-end',
    paddingLeft: space.s8,
  },
  pressed: {
    opacity: 0.5,
  },
});
