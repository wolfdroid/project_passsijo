import { useEffect, useRef, useState } from 'react';
import AppText from '../components/atoms/AppText';
import Button from '../components/atoms/Button';
import Input from '../components/atoms/Input';
import TextArea from '../components/atoms/TextArea';
import Notice from '../components/molecules/Notice';
import Screen from '../components/molecules/Screen';
import { useDiscardGuard } from '../hooks/useDiscardGuard';
import { texts } from '../i18n/texts';
import { saveMyProfile } from '../services/communityService';
import { useCommunityStore } from '../store/useCommunityStore';
import { useTheme } from '../theme';
import { checkProfile, tidyHandle } from '../utils/community';
import { errorMessage } from '../utils/errors';

/**
 * Buat atau ubah profil komunitas (PUT /me/profile). Tidak ada frame khusus di desain; dibutuhkan karena
 * menulis, menyukai, dan mengikuti ditolak server tanpa profil (409 PROFILE_REQUIRED).
 * Params: { then?: { screen: string, params?: object } } = layar yang dibuka setelah profil tersimpan.
 * PUT aman diulang (hasilnya sama), jadi tidak perlu Idempotency-Key.
 *
 * @returns {JSX.Element}
 */
export default function CommunityProfileScreen(props) {
  // Profil yang baru datang setelah layar terbuka: formulirnya dibuat ulang, supaya isinya tidak kosong.
  const handle = useCommunityStore((s) => s.profile?.handle);
  return <ProfileForm key={handle ?? 'new'} {...props} />;
}

function ProfileForm({ navigation, route }) {
  const { colors } = useTheme();
  const then = route.params?.then ?? null;
  const current = useCommunityStore((s) => s.profile);
  const setProfile = useCommunityStore((s) => s.setProfile);
  const [handle, setHandle] = useState(current?.handle ?? '');
  const [displayName, setDisplayName] = useState(current?.displayName ?? '');
  const [bio, setBio] = useState(current?.bio ?? '');
  const [issues, setIssues] = useState({});
  const [failure, setFailure] = useState(null);
  const [isSaving, setSaving] = useState(false);
  const controller = useRef(null);
  const isDirty =
    handle !== (current?.handle ?? '') ||
    displayName !== (current?.displayName ?? '') ||
    bio !== (current?.bio ?? '');
  const allowLeaving = useDiscardGuard(navigation, isDirty, isSaving);

  useEffect(() => () => controller.current?.abort(), []);

  async function save() {
    if (isSaving) return;
    const input = { handle: tidyHandle(handle), displayName, bio };
    const found = checkProfile(input);
    setIssues(found);
    if (Object.keys(found).length) return;
    controller.current = new AbortController();
    setSaving(true);
    setFailure(null);
    try {
      const saved = await saveMyProfile(
        { handle: input.handle, displayName: displayName.trim(), bio: bio.trim() || null },
        controller.current.signal,
      );
      allowLeaving();
      if (then) navigation.replace(then.screen, then.params);
      else navigation.goBack();
      setProfile(saved);
    } catch (error) {
      if (error.name === 'AbortError') return;
      if (error.code === 'HANDLE_TAKEN' || error.code === 'HANDLE_NOT_ALLOWED') {
        setIssues({ handle: errorMessage(error, { includeReference: false }) });
      } else setFailure(error);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen title={current ? texts.editProfile : texts.profileSetupTitle} onBack={() => navigation.goBack()} card>
      <AppText color={colors.ink2}>{current ? texts.profileEditIntro : texts.profileSetupIntro}</AppText>
      {failure ? <Notice kind="error" title={texts.postActionFailed} body={errorMessage(failure)} /> : null}
      <Input
        label={texts.profileHandleLabel}
        value={handle}
        onChangeText={(text) => setHandle(text.toLowerCase())}
        autoCapitalize="none"
        hint={texts.profileHandleHelp}
        editable={!isSaving}
        error={issues.handle}
      />
      <Input
        label={texts.profileNameLabel}
        value={displayName}
        onChangeText={setDisplayName}
        editable={!isSaving}
        error={issues.displayName}
      />
      <TextArea
        showLabel
        minHeight={96}
        label={texts.profileBioLabel}
        value={bio}
        onChangeText={setBio}
        error={issues.bio}
        editable={!isSaving}
      />
      <Button title={texts.profileSave} onPress={save} loading={isSaving} />
    </Screen>
  );
}
