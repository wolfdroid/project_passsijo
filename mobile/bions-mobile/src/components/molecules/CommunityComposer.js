import { Pressable, StyleSheet, View } from 'react-native';
import { colors, radius, space } from '../../theme';
import { texts } from '../../utils/texts';
import AppText from '../atoms/AppText';
import Avatar from '../atoms/Avatar';
import ChipGroup from './ChipGroup';

/**
 * Kepala feed Komunitas (frame C1): penulis cepat (avatar + ajakan menulis) dan pilihan Terbaru/Diikuti,
 * di bidang putih yang menutup ke latar canvas di bawahnya.
 *
 * @param {object} props
 * @param {string|null|undefined} props.displayName
 * @param {() => void} props.onCompose
 * @param {'all'|'following'} props.scope
 * @param {(scope: string) => void} props.onChangeScope
 * @param {import('react').ReactNode} [props.children] Isi tambahan di bawah chip (toast, pemberitahuan basi).
 * @returns {JSX.Element}
 */
export default function CommunityComposer({ displayName, onCompose, scope, onChangeScope, children }) {
  return (
    <View style={styles.wrapper}>
      <View style={styles.composer}>
        <Avatar name={displayName} />
        <Pressable
          onPress={onCompose}
          accessibilityRole="button"
          accessibilityLabel={texts.communityComposerPrompt}
          style={({ pressed }) => [styles.prompt, pressed && styles.pressed]}
        >
          <AppText color={colors.textSubtle}>{texts.communityComposerPrompt}</AppText>
        </Pressable>
      </View>
      <ChipGroup
        label={texts.communityFilterLabel}
        items={[
          { key: 'all', label: texts.communityLatest },
          { key: 'following', label: texts.communityFollowing },
        ]}
        value={scope}
        onChange={onChangeScope}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  /** Frame C1: padding 8/20/16, jarak 12. */
  wrapper: {
    paddingTop: space.s8,
    paddingBottom: space.s16,
    paddingHorizontal: space.s20,
    gap: space.s12,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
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
    backgroundColor: colors.canvas,
  },
  pressed: {
    opacity: 0.7,
  },
});
