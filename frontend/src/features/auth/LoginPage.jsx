import { useEffect, useRef, useState } from 'react';
import { Button, FormField, TextInput } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { translate } from '../../i18n/translate.js';
import { describeAuthError } from '../../services/authErrors.js';
import { formatTime } from '../../utils/dates.js';
import { AuthCard, AuthIllustration } from './AuthArt.jsx';
import { AUTH_MESSAGES } from './messages.js';
import { PasswordField } from './PasswordField.jsx';

const FIELD_MAX = 200; // the same limit as services/authApi.js

const NOTICE_STYLES = {
  error: 'bg-loss-soft text-loss font-bold',
  warning: 'bg-warning-soft text-warning',
  info: 'bg-primary-soft text-primary-ink',
};

function Notice({ tone, children }) {
  return (
    <p role={tone === 'info' ? 'status' : 'alert'} className={`rounded-md px-4 py-3 text-body ${NOTICE_STYLES[tone]}`}>
      {children}
    </p>
  );
}

/** What the user sees for a failed sign-in attempt. The server's own text is never shown (authErrors.js). */
function presentFailure(error, now, language) {
  const info = describeAuthError(error, language);
  if (info.kind === 'aborted' || info.message === null) return null;
  const rateLimited = info.kind === 'tooManyRequests';
  const seconds = Number.isInteger(info.retryAfterSeconds) && info.retryAfterSeconds > 0 ? info.retryAfterSeconds : null;
  const retryAt = rateLimited && seconds !== null ? now + seconds * 1000 : null;
  let message = info.message;
  if (rateLimited) {
    message = retryAt === null
      ? translate(AUTH_MESSAGES, language, 'login.tooMany')
      : translate(AUTH_MESSAGES, language, 'login.tooManyUntil', { time: formatTime(new Date(retryAt).toISOString(), { language }).replace(' WIB', '') });
  }
  return {
    tone: rateLimited ? 'warning' : 'error',
    message,
    // The prototype marks the password box when the credentials are refused.
    passwordInvalid: info.kind === 'invalidCredentials',
    retryAt,
    requestId: info.requestId,
  };
}

/** A plain link, for when no router link is given (tests, the page drawn on its own). */
function PlainLink({ to, className, children }) {
  return <a href={to} className={className}>{children}</a>;
}

/**
 * Sign-in screen (prototype "Masuk"; Batch 8e-1: the screen and its local form behaviour).
 *
 * It does not sign anybody in by itself. The page asks its parent to do the work through `onSubmit`; Batch 8e-2 will pass the
 * handler that calls the authentication service and updates the store. Without `onSubmit` (the state of the app in 8e-1) a valid
 * form shows a neutral notice, creates no session and sends no request.
 *
 * @param {object} props
 * @param {{ tone: 'info' | 'warning', title: string, detail?: string } | null} [props.notice] what happened before this screen (prototype s33: "Anda sudah keluar"); application copy only
 * @param {string} [props.initialUsername] a user name to start with (Batch 18b: the one just registered; never a password)
 * @param {(credentials: { username: string, password: string, signal: AbortSignal }) => Promise<unknown>} [props.onSubmit]
 *   rejects with the AppError of the failed attempt; resolves when the parent took over (for example by navigating away)
 * @param {(props: { to: string, className?: string, children: React.ReactNode }) => React.ReactNode} [props.ForgotLink] the router's link to "Lupa kata sandi?", from the route (a plain link without it)
 */
export function LoginPage({ onSubmit, notice = null, initialUsername = '', ForgotLink = PlainLink }) {
  const t = useT(AUTH_MESSAGES);
  const language = useLanguage();
  const [username, setUsername] = useState(initialUsername);
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [failure, setFailure] = useState(null);
  const [unconnected, setUnconnected] = useState(false);
  const [pending, setPending] = useState(false);
  const usernameRef = useRef(null);
  const passwordRef = useRef(null);
  const inFlight = useRef(false);
  const controller = useRef(null);

  useEffect(() => () => controller.current?.abort(), []);

  // Set when the attempt is refused with a wait time. The clock is read only inside event handlers (a render stays pure).
  const rateLimited = failure?.retryAt != null;

  function edit(setter, field) {
    return (event) => {
      setter(event.target.value);
      if (fieldErrors[field]) setFieldErrors((current) => ({ ...current, [field]: undefined }));
      // An edit lifts a finished wait; an unfinished wait stays until its time is over (no timers: the next edit re-checks).
      if (failure && (failure.retryAt === null || Date.now() >= failure.retryAt)) setFailure(null);
      if (unconnected) setUnconnected(false);
    };
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (inFlight.current || rateLimited) return;

    const errors = {};
    if (username.trim() === '') errors.username = t('login.usernameRequired');
    if (password === '') errors.password = t('login.passwordRequired');
    setFieldErrors(errors);
    if (errors.username || errors.password) {
      setFailure(null);
      setUnconnected(false);
      (errors.username ? usernameRef : passwordRef).current?.focus();
      return;
    }

    setFailure(null);
    if (typeof onSubmit !== 'function') {
      setPassword('');
      setUnconnected(true);
      return;
    }

    inFlight.current = true;
    setPending(true);
    controller.current = new AbortController();
    const { signal } = controller.current;
    try {
      await onSubmit({ username, password, signal });
    } catch (error) {
      if (!signal.aborted) {
        const shown = presentFailure(error, Date.now(), language);
        setFailure(shown);
        if (shown?.passwordInvalid) passwordRef.current?.focus();
      }
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setPending(false);
    }
  }

  // Quiet unless something is happening: the code step after a new device explains itself.
  let status = '';
  if (pending) status = t('login.pending');
  else if (rateLimited) status = t('login.waiting');

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-stretch gap-8 lg:grid-cols-[minmax(0,736fr)_minmax(0,478fr)] lg:gap-16">
      <AuthIllustration />

      <AuthCard id="judul-masuk" icon="lock" title={t('login.title')} intro={t('login.intro')}>
        <form noValidate onSubmit={handleSubmit} aria-busy={pending ? 'true' : undefined} className="mt-8 flex flex-col gap-5">
          {notice ? (
            <div role="status" className={`rounded-md px-4 py-3 text-body ${NOTICE_STYLES[notice.tone] ?? NOTICE_STYLES.info}`}>
              <p>{notice.title}</p>
              {notice.detail ? <p>{notice.detail}</p> : null}
            </div>
          ) : null}
          {failure ? <Notice tone={failure.tone}>{failure.message}</Notice> : null}
          {unconnected ? <Notice tone="info">{t('login.unconnected')}</Notice> : null}

          <FormField label={t('login.username')} required error={fieldErrors.username}>
            {(control) => (
              <TextInput
                {...control}
                icon="person"
                name="username"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                maxLength={FIELD_MAX}
                value={username}
                onChange={edit(setUsername, 'username')}
                ref={usernameRef}
              />
            )}
          </FormField>

          <PasswordField
            label={t('login.password')}
            value={password}
            onChange={edit(setPassword, 'password')}
            error={fieldErrors.password}
            invalid={Boolean(failure?.passwordInvalid)}
            autoComplete="current-password"
            maxLength={FIELD_MAX}
            inputRef={passwordRef}
          />
          <p className="-my-2 text-right">
            <ForgotLink to="/forgot-password" className="mo-ulink focus-ring inline-flex min-h-11 items-center rounded-sm text-label font-bold text-primary-ink underline">{t('login.forgot')}</ForgotLink>
          </p>

          {/* off until both fields are filled (and during a wait); the checks in handleSubmit stay as a second line */}
          <Button type="submit" fullWidth loading={pending} loadingLabel={t('checking')} disabled={rateLimited || username.trim() === '' || password === ''}>
            {t('login.submit')}
          </Button>
          <p aria-live="polite" className="-mt-3 text-label text-ink-2 empty:hidden">{status}</p>
        </form>
      </AuthCard>
    </div>
  );
}
