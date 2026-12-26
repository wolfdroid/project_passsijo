import { useLanguage } from '../../i18n/index.js';
import { AuthPage } from './AuthArt.jsx';
import { RegisterForm } from './RegisterForm.jsx';
import { registerCopy } from './registerModel.js';

/**
 * Registration screen (prototype s8 "Daftar"; Batch 18b): the same illustration as the sign-in page on the left (large screens), the "Buat akun" card on
 * the right. It only lays the page out; the form does the work (including the agreement tick and its links). Not from s8, on purpose: the display name.
 *
 * @param {object} props
 * @param {Parameters<typeof RegisterForm>[0]['onSubmit']} props.onSubmit
 * @param {Parameters<typeof RegisterForm>[0]['onRegistered']} props.onRegistered
 * @param {Parameters<typeof RegisterForm>[0]['onGoToLogin']} props.onGoToLogin
 */
export function RegisterPage({ onSubmit, onRegistered, onGoToLogin }) {
  const copy = registerCopy(useLanguage());
  return (
    <AuthPage id="judul-daftar" icon="person" title={copy.title} intro={copy.intro}>
      <RegisterForm onSubmit={onSubmit} onRegistered={onRegistered} onGoToLogin={onGoToLogin} />
    </AuthPage>
  );
}
