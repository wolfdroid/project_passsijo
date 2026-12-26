import { Fragment, useId, useRef, useState } from 'react';
import { Button, FormField, InlineNotice, ModalFrame, TextInput } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { emailProblem, passwordProblem, usernameProblem } from '../../utils/registerContract.js';
import { AUTH_MESSAGES } from './messages.js';
import { PasswordField } from './PasswordField.jsx';
import { checkPassword, isStrongPassword, PASSWORD_MIN_LENGTH, PASSWORD_RULES } from './passwordRules.js';
import { describeFormProblems, registerCopy } from './registerModel.js';
import { useRegister } from './useRegister.js';

const NOTICE_TONE = { uncertain: 'uncertain', fields: 'error', rateLimited: 'error', failed: 'error' };
const LEGAL_LINKS = Object.freeze({ terms: '/terms', privacy: '/privacy' }); // {terms} and {privacy} of register.agree

/** A small bubble under a field that says what its value should look like. It appears only while the value is wrong and the field has focus. */
function FieldTip({ id, children }) {
  return (
    <span id={id} role="status" className="mo-enter absolute left-0 top-full z-10 mt-2 w-full rounded-md bg-ink px-3 py-2 text-label text-panel shadow-lg">
      <span aria-hidden="true" className="absolute -top-1.5 left-5 size-3 rotate-45 bg-ink" />
      <span className="relative">{children}</span>
    </span>
  );
}

/** A tick, or an empty ring, in front of a password rule. */
function RuleMark({ met }) {
  return met ? (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="mo-fade size-4 shrink-0 text-gain"><circle cx="8" cy="8" r="8" fill="currentColor" /><path d="M4.5 8.2l2.3 2.3 4.7-4.9" fill="none" stroke="var(--color-panel)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
  ) : (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0 text-ink-2"><circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
  );
}

/** "I agree to the Terms of Service and the Privacy Policy", with the two names as links that open in a new tab (so what was typed stays). */
function AgreeText({ text, t }) {
  return text.split(/(\{terms\}|\{privacy\})/).map((part, index) => {
    const name = part.slice(1, -1);
    if (!Object.hasOwn(LEGAL_LINKS, name)) return <Fragment key={index}>{part}</Fragment>;
    return (
      <a key={index} href={LEGAL_LINKS[name]} target="_blank" rel="noopener noreferrer" className="mo-ulink focus-ring rounded-sm font-bold text-primary-ink underline">
        {t(`register.${name}`)}
        <span className="sr-only"> {t('register.newTab')}</span>
      </a>
    );
  });
}

/**
 * The registration form (organism, Batch 18b; reworked 2026-12-22 into a finished sign-up flow): username, email, password and the agreement tick.
 * Not here, on purpose: a display name (the contract has none, D-01).
 *
 * How it behaves:
 *  - a username or email that breaks its rule shows the rule in a bubble under the field while the field has focus, and a short error once it is left;
 *  - the password shows the strong-password checklist (passwordRules.js), each rule ticked as it is met;
 *  - "Buat akun" works only when all three fields pass and the agreement is ticked. The tick is NOT sent: the contract has no field for it, and the
 *    acceptance that counts is recorded in the set-up steps after signing in (D-03, D-04);
 *  - it sends ONE request (useRegister), shows the server's refusals next to the field they are about, and on success clears the password and opens a
 *    small window that says where sign-in codes will be sent; its button calls `onRegistered`.
 * After an answer of uncertain meaning it clears the password too, offers "Buka halaman masuk" first and keeps "Coba buat akun lagi" as the quieter second choice.
 * It never signs in, stores or logs the password, or puts it in an address.
 *
 * @param {object} props
 * @param {(input: { username: string, email: string, password: string, signal: AbortSignal }) => Promise<{ user: object }>} props.onSubmit
 * @param {(result: { username: string }) => void} props.onRegistered the account exists: the parent moves on (to the sign-in page)
 * @param {(result: { username: string | null }) => void} props.onGoToLogin the user chose to sign in without (or after an uncertain) registration
 */
export function RegisterForm({ onSubmit, onRegistered, onGoToLogin }) {
  const [username, setUsername] = useState('');
  const t = useT(AUTH_MESSAGES);
  const language = useLanguage();
  const copy = registerCopy(language);
  const id = useId();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [focused, setFocused] = useState(null);
  const [left, setLeft] = useState({});
  const [fieldErrors, setFieldErrors] = useState({});
  const [created, setCreated] = useState(null);
  const usernameRef = useRef(null);
  const emailRef = useRef(null);
  const passwordRef = useRef(null);
  const { submitting, status, failure, submit, clearFailure } = useRegister({ onSubmit });

  function edit(setter, field) {
    return (event) => {
      setter(event.target.value);
      if (fieldErrors[field]) setFieldErrors((current) => ({ ...current, [field]: undefined }));
      if (failure && failure.kind !== 'rateLimited' && failure.kind !== 'uncertain') clearFailure(); // a wait and an uncertain outcome stay true until the next request
    };
  }
  const focusOf = (field) => ({ onFocus: () => setFocused(field), onBlur: () => { setFocused(null); setLeft((current) => ({ ...current, [field]: true })); } });

  // What the client itself can see wrong, as the user types. An empty field is not "wrong" yet: it only keeps the button off.
  const problems = describeFormProblems({ username, email, password }, language);
  const usernameWrong = username !== '' && usernameProblem(username) !== null;
  const emailWrong = email !== '' && emailProblem(email) !== null;
  const passwordTooLong = passwordProblem(password) === 'tooLong';
  const rules = checkPassword(password);
  const ready = username !== '' && !usernameWrong && email !== '' && !emailWrong && password !== '' && !passwordTooLong && isStrongPassword(password) && agreed;

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting || status === 'created' || !ready) return;
    const refs = { username: usernameRef, email: emailRef, password: passwordRef };
    const result = await submit({ username, email, password });
    if (result.ok) {
      setPassword('');
      setCreated({ username, email });
      return;
    }
    if (result.ignored || result.failure.kind === 'aborted') return;
    if (result.failure.kind === 'uncertain') setPassword('');
    setFieldErrors(result.failure.fieldErrors);
    const firstServer = ['username', 'email', 'password'].find((field) => result.failure.fieldErrors[field]);
    if (firstServer) refs[firstServer].current?.focus();
  }

  const uncertain = failure?.kind === 'uncertain';
  // A refusal that names its field is said at the field (and announced there): a second notice above would only repeat it.
  const fieldsOnly = failure?.kind === 'fields' && Object.keys(failure.fieldErrors).length > 0;
  const statusText = submitting ? t('register.creating') : ''; // once the account exists, the window below says so
  // The error under a field: the server's, else the client's once the field was left with a wrong value (while it has focus, the bubble says it).
  const errorOf = (field, wrong) => fieldErrors[field] ?? (wrong && left[field] && focused !== field ? problems[field] : undefined);

  return (
    <>
      <form noValidate onSubmit={handleSubmit} aria-busy={submitting || status === 'created' ? 'true' : undefined} className="mt-8 flex flex-col gap-5">
        {failure && !fieldsOnly ? (
          <InlineNotice
            tone={NOTICE_TONE[failure.kind] ?? 'error'}
            action={uncertain ? { label: t('register.openLogin'), onClick: () => onGoToLogin({ username: username === '' ? null : username }) } : undefined}
          >
            {failure.message}
          </InlineNotice>
        ) : null}

        <FormField label={t('register.username')} required error={errorOf('username', usernameWrong)}>
          {(control) => (
            <div className="relative">
              <TextInput
                {...control}
                aria-describedby={usernameWrong && focused === 'username' ? `${id}-username-tip` : control['aria-describedby']}
                invalid={control.invalid || usernameWrong}
                ref={usernameRef}
                icon="person"
                name="username"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={username}
                onChange={edit(setUsername, 'username')}
                {...focusOf('username')}
              />
              {usernameWrong && focused === 'username' ? <FieldTip id={`${id}-username-tip`}>{copy.usernameHint}</FieldTip> : null}
            </div>
          )}
        </FormField>

        <FormField label={t('register.email')} required error={errorOf('email', emailWrong)}>
          {(control) => (
            <div className="relative">
              <TextInput
                {...control}
                aria-describedby={emailWrong && focused === 'email' ? `${id}-email-tip` : control['aria-describedby']}
                invalid={control.invalid || emailWrong}
                ref={emailRef}
                icon="mail"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder={t('register.emailExample')}
                value={email}
                onChange={edit(setEmail, 'email')}
                {...focusOf('email')}
              />
              {emailWrong && focused === 'email' ? <FieldTip id={`${id}-email-tip`}>{problems.email}</FieldTip> : null}
            </div>
          )}
        </FormField>

        <div className="flex flex-col gap-3">
          <PasswordField label={t('register.password')} value={password} onChange={edit(setPassword, 'password')} error={fieldErrors.password ?? (passwordTooLong ? problems.password : undefined)} inputRef={passwordRef} describedBy={`${id}-rules`} />
          <div id={`${id}-rules`} className="rounded-md bg-bg p-4">
            <p className="text-label text-ink-2">{t('register.rules')}</p>
            <ul className="mt-3 grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2">
              {PASSWORD_RULES.map((rule) => (
                <li key={rule.id} className={`mo-tint flex items-start gap-2 text-label ${rules[rule.id] ? 'text-ink' : 'text-ink-2'}`}>
                  <RuleMark met={rules[rule.id]} />
                  <span>{t(`register.rule.${rule.id}`, { min: PASSWORD_MIN_LENGTH })}</span>
                  <span className="sr-only">({t(rules[rule.id] ? 'register.rule.met' : 'register.rule.notMet')})</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <label className="mo-tint flex cursor-pointer items-start gap-3 rounded-md border border-line p-4 text-label text-ink hover:border-primary has-[:checked]:border-primary has-[:checked]:bg-primary-soft">
          <input type="checkbox" name="agree" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} className="focus-ring size-5 shrink-0 cursor-pointer rounded-sm accent-[var(--color-primary)]" />
          <span><AgreeText text={copy.agree} t={t} /></span>
        </label>

        <Button type="submit" fullWidth variant={uncertain ? 'secondary' : 'primary'} loading={submitting} loadingLabel={t('register.making')} disabled={!ready || status === 'created'}>
          {t(uncertain ? 'register.retry' : 'register.submit')}
        </Button>
        <p aria-live="polite" className="-mt-3 text-label text-ink-2 empty:hidden">{statusText}</p>
      </form>

      {created ? (
        <ModalFrame labelledBy={`${id}-done`} describedBy={`${id}-done-text`} onClose={() => onRegistered({ username: created.username })}>
          <h2 id={`${id}-done`} tabIndex={-1} className="text-section text-ink outline-none">{t('register.done.title')}</h2>
          <p id={`${id}-done-text`} className="-mt-2 text-body text-ink-2">{t('register.done.text', { email: created.email })}</p>
          <Button fullWidth onClick={() => onRegistered({ username: created.username })}>{t('register.done.action')}</Button>
        </ModalFrame>
      ) : null}
    </>
  );
}
