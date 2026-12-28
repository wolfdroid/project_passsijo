import Button from '../components/atoms/Button';
import InlineError from '../components/molecules/InlineError';
import Screen from '../components/molecules/Screen';
import SessionIntro from '../components/molecules/SessionIntro';
import { texts } from '../i18n/texts';
import { useAuthStore } from '../store/useAuthStore';
import { useLanguage } from '../theme';

/**
 * Status "checking", atau gagal memulihkan sesi (mis. tanpa jaringan).
 * @returns {JSX.Element}
 */
export default function SessionScreen() {
  useLanguage();
  const status = useAuthStore((s) => s.status);
  const restoreError = useAuthStore((s) => s.restoreError);
  const restore = useAuthStore((s) => s.restore);
  const logout = useAuthStore((s) => s.logout);

  return (
    <Screen>
      {status === 'restoreFailed' ? (
        <>
          <InlineError title={texts.sessionRestoreFailed} error={restoreError} onRetry={restore} />
          <Button title={texts.logoutButton} variant="secondary" onPress={logout} />
        </>
      ) : (
        <SessionIntro />
      )}
    </Screen>
  );
}
