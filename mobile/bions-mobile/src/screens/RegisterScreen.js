import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import AppText from '../components/atoms/AppText';
import Button from '../components/atoms/Button';
import Input from '../components/atoms/Input';
import AgreeRow from '../components/molecules/AgreeRow';
import LegalLinks from '../components/molecules/LegalLinks';
import Notice from '../components/molecules/Notice';
import PasswordRules from '../components/molecules/PasswordRules';
import Screen from '../components/molecules/Screen';
import { isFirebaseBackend } from '../firebase/config';
import { texts } from '../i18n/texts';
import { register } from '../services/onboardingService';
import { useAuthStore } from '../store/useAuthStore';
import { useTheme } from '../theme';
import { errorMessage } from '../utils/errors';
import { checkRegister, refusedFields, tidyUsername } from '../utils/onboarding';

/**
 * Daftar akun baru (Tahap 20, sebelum frame A3). Setelah server membuat pengguna, app langsung masuk dengan
 * data yang sama; perangkat baru selalu diminta kode email (frame A2). Kata sandi hanya ada di memori layar ini.
 *
 * @returns {JSX.Element}
 */
export default function RegisterScreen({ navigation }) {
  const { colors } = useTheme();
  const login = useAuthStore((s) => s.login);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  /** Hanya untuk layar ini, seperti di web: persetujuan yang dicatat ada di langkah onboarding. */
  const [isAgreed, setAgreed] = useState(false);
  const [issues, setIssues] = useState({});
  const [failure, setFailure] = useState(null);
  const [isSubmitting, setSubmitting] = useState(false);
  const controller = useRef(null);
  /** Pengguna sudah dibuat server: percobaan berikutnya hanya mengulang langkah masuk. */
  const registered = useRef(false);

  useEffect(() => () => controller.current?.abort(), []);

  async function submit() {
    if (isSubmitting || !isAgreed) return;
    const input = { username, email: email.trim(), password };
    const found = checkRegister(input);
    setIssues(found);
    if (Object.keys(found).length) return;
    controller.current = new AbortController();
    setSubmitting(true);
    setFailure(null);
    try {
      if (!registered.current) {
        await register(input, controller.current.signal);
        registered.current = true;
      }
      const challenge = await login(
        { username: input.username, password, deviceLabel: `BIONS ${Platform.OS}` },
        controller.current.signal,
      );
      setPassword('');
      if (challenge) navigation.replace('VerifyCode', { challenge });
    } catch (error) {
      if (error.name === 'AbortError') return;
      if (error.code === 'USERNAME_TAKEN') setIssues({ username: errorMessage(error, { includeReference: false }) });
      else if (error.code === 'EMAIL_TAKEN') setIssues({ email: errorMessage(error, { includeReference: false }) });
      else {
        const refused = refusedFields(error);
        if (Object.keys(refused).length) setIssues(refused);
        else setFailure(error);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Screen title={texts.registerTitle} onBack={() => navigation.goBack()} card>
      <AppText color={colors.ink2}>{texts.registerIntro}</AppText>
      {failure ? <Notice kind="error" title={texts.registerFailed} body={errorMessage(failure)} /> : null}
      <Input
        label={texts.username}
        value={username}
        onChangeText={(text) => setUsername(tidyUsername(text))}
        editable={!isSubmitting && !registered.current}
        autoCapitalize="none"
        hint={texts.registerUsernameHelp}
        error={issues.username}
      />
      <Input
        label={texts.registerEmail}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        placeholder={texts.registerEmailExample}
        editable={!isSubmitting}
        error={issues.email}
      />
      <Input
        label={texts.password}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoCapitalize="none"
        editable={!isSubmitting}
        onSubmitEditing={submit}
        error={issues.password}
      />
      <PasswordRules password={password} />
      <AppText variant="caption" color={colors.ink3}>
        {(isFirebaseBackend ? texts.firebase : texts).registerNote}
      </AppText>
      <AgreeRow label={texts.registerAgree} checked={isAgreed} onChange={setAgreed} disabled={isSubmitting} />
      <LegalLinks navigation={navigation} />
      <Button
        title={texts.registerButton}
        onPress={submit}
        disabled={!isAgreed}
        loading={isSubmitting}
        loadingTitle={texts.registerSending}
      />
    </Screen>
  );
}
