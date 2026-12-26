import { useEffect, useId, useRef, useState } from 'react';
import { Button, Icon, RequiredMark } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { describeAuthError } from '../../services/authErrors.js';
import { useAuthStore } from '../../stores/useAuthStore.js';
import { parseUtcInstant } from '../../utils/dates.js';
import { AUTH_MESSAGES } from './messages.js';

/** The contract (openapi CodeRequired / authApi.verifyCode): a code is exactly 6 digits. */
const CODE_LENGTH = 6;
const EMPTY = Object.freeze(Array.from({ length: CODE_LENGTH }, () => ''));

const NOTICE_STYLES = {
  error: 'bg-loss-soft text-loss font-bold',
  info: 'bg-primary-soft text-primary-ink',
};

function Notice({ tone, children }) {
  return (
    <p role={tone === 'info' ? 'status' : 'alert'} className={`rounded-md px-4 py-3 text-body ${NOTICE_STYLES[tone]}`}>
      {children}
    </p>
  );
}

const CARD = 'mx-auto w-full max-w-[478px] rounded-[40px] border border-line bg-panel p-4 shadow-card min-[420px]:p-6 sm:p-10';
const LOGIN_LINK = 'mo-control mo-tint focus-ring inline-flex min-h-11 items-center justify-center rounded-pill bg-action px-5 text-body font-bold text-on-bright hover:bg-action-hover';

/** The code screen can not continue (no challenge, ended, expired): the way out is the password step. Nothing is assumed signed in. */
function Unavailable({ message, LoginLink }) {
  const t = useT(AUTH_MESSAGES);
  return (
    <section aria-labelledby="judul-verifikasi" className={CARD}>
      <h1 id="judul-verifikasi" className="text-section font-bold text-ink">{t('verify.cannot')}</h1>
      <p role="status" className="mt-2 text-body text-ink-2">{message}</p>
      <LoginLink to="/login" className={`${LOGIN_LINK} mt-6 w-full`}><span className="mo-face">{t('verify.backToLogin')}</span></LoginLink>
    </section>
  );
}

/** Default link: a plain anchor. Only src/app may use the router (architecture rule), so the route passes its own <Link>. */
function PlainLink({ to, ...rest }) {
  return <a href={to} {...rest} />;
}

/** Whether the challenge's end has passed. Called only from the submit handler: a render never reads the clock. */
function hasEnded(expiresAt) {
  const end = parseUtcInstant(expiresAt);
  return end !== null && Date.now() >= end.getTime();
}

const digitsOf = (text) => String(text ?? '').replace(/\D/g, '');

/** Why a code is asked for; another purpose says nothing. */
const PURPOSES = ['NEW_DEVICE_SIGN_IN', 'STAFF_SIGN_IN'];

/**
 * Device verification screen (prototype "Masukkan kode dari email", s5-s7; Batch 8e-2: the screen and its local form behaviour).
 *
 * It verifies nobody by itself. The page asks its parent to do the work through `onSubmit`; Batch 8e-3 will pass the handler that
 * calls getAuthApi().verifyCode and updates the store. Without `onSubmit` (the state of the app in 8e-2) a complete code shows a
 * neutral notice, creates no session and sends no request. The page only READS the store (the challenge a sign-in left there); it
 * never writes to it.
 *
 * @param {object} props
 * @param {ReturnType<typeof import('../../utils/authContract.js').normalizeChallenge> | null} [props.challenge] the challenge to
 *   answer; default: the one in the auth store while its status is "verificationRequired"; none: the "can not continue" screen
 * @param {React.ElementType} [props.LoginLink] link component taking `to` (the route passes the router's <Link>; default: <a>)
 * @param {(input: { challengeId: string, code: string, signal: AbortSignal }) => Promise<unknown>} [props.onSubmit]
 *   rejects with the AppError of the failed attempt; resolves when the parent took over (for example by navigating away)
 */
export function VerifyDevicePage({ challenge: challengeProp, onSubmit, LoginLink = PlainLink }) {
  const t = useT(AUTH_MESSAGES);
  const language = useLanguage();
  const fromStore = useAuthStore((state) => (state.status === 'verificationRequired' ? state.challenge : null));
  const challenge = challengeProp === undefined ? fromStore : challengeProp;
  const [digits, setDigits] = useState(EMPTY);
  const [fieldError, setFieldError] = useState('');
  const [failure, setFailure] = useState(null); // { message, attemptsLeft }
  const [attemptsLeft, setAttemptsLeft] = useState(challenge?.attemptsLeft ?? null);
  const [ended, setEnded] = useState(null); // text of the "can not continue" screen after a failure
  const [unconnected, setUnconnected] = useState(false);
  const [pending, setPending] = useState(false);
  const boxes = useRef([]);
  const inFlight = useRef(false);
  const controller = useRef(null);
  const groupId = useId();

  useEffect(() => () => controller.current?.abort(), []);

  const challengeId = challenge?.challengeId ?? null;
  // A challenge is a different one: start with an empty code and its own attempts.
  const [shownFor, setShownFor] = useState(challengeId);
  if (shownFor !== challengeId) {
    setShownFor(challengeId);
    setDigits(EMPTY);
    setAttemptsLeft(challenge?.attemptsLeft ?? null);
    setFailure(null);
    setEnded(null);
    setFieldError('');
  }

  if (challenge === null || challenge === undefined) {
    return <Unavailable LoginLink={LoginLink} message={t('verify.noChallenge')} />;
  }
  if (ended) return <Unavailable LoginLink={LoginLink} message={ended} />;

  const code = digits.join('');

  function clearMessages() {
    if (fieldError) setFieldError('');
    if (failure) setFailure(null);
    if (unconnected) setUnconnected(false);
  }

  function focusBox(index) {
    const target = boxes.current[Math.max(0, Math.min(CODE_LENGTH - 1, index))];
    target?.focus();
    target?.select();
  }

  /** Put `text` (digits only) in the boxes from `start`; returns the index to focus next. */
  function spread(text, start) {
    const typed = digitsOf(text).slice(0, CODE_LENGTH - start);
    if (typed === '') return start;
    setDigits((current) => {
      const next = [...current];
      for (let i = 0; i < typed.length; i += 1) next[start + i] = typed[i];
      return next;
    });
    return Math.min(start + typed.length, CODE_LENGTH - 1);
  }

  function handleChange(index, event) {
    clearMessages();
    const typed = digitsOf(event.target.value);
    if (typed === '') {
      setDigits((current) => current.map((d, i) => (i === index ? '' : d)));
      return;
    }
    // One digit replaces the box (it is selected on focus); more than one is a paste or an autofill of the whole code.
    focusBox(spread(typed, typed.length >= CODE_LENGTH ? 0 : index));
  }

  function handlePaste(index, event) {
    event.preventDefault();
    clearMessages();
    const typed = digitsOf(event.clipboardData.getData('text'));
    if (typed === '') return;
    focusBox(spread(typed, typed.length >= CODE_LENGTH ? 0 : index));
  }

  function handleKeyDown(index, event) {
    if (event.key === 'Backspace' && digits[index] === '' && index > 0) {
      event.preventDefault();
      clearMessages();
      setDigits((current) => current.map((d, i) => (i === index - 1 ? '' : d)));
      focusBox(index - 1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      focusBox(index - 1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      focusBox(index + 1);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (inFlight.current) return;

    if (code === '') {
      setFieldError(t('verify.required'));
      setFailure(null);
      setUnconnected(false);
      focusBox(0);
      return;
    }
    if (code.length !== CODE_LENGTH) {
      setFieldError(t('verify.length', { count: CODE_LENGTH }));
      setFailure(null);
      setUnconnected(false);
      focusBox(code.length);
      return;
    }

    if (hasEnded(challenge.expiresAt)) {
      setEnded(t('verify.expired'));
      return;
    }

    setFieldError('');
    setFailure(null);
    if (typeof onSubmit !== 'function') {
      setDigits(EMPTY);
      setUnconnected(true);
      focusBox(0);
      return;
    }

    inFlight.current = true;
    setPending(true);
    controller.current = new AbortController();
    const { signal } = controller.current;
    try {
      await onSubmit({ challengeId: challenge.challengeId, code, signal });
    } catch (error) {
      if (!signal.aborted) {
        const info = describeAuthError(error, language);
        if (info.kind !== 'aborted' && info.message !== null) {
          if (info.restartLogin) {
            setEnded(info.message);
          } else {
            const left = info.kind === 'codeInvalid' && info.attemptsLeft !== null ? info.attemptsLeft : attemptsLeft;
            setAttemptsLeft(left);
            // The typed code stays so that one wrong digit can be fixed; the focus goes to the last box.
            setFailure({ message: info.message, wrongCode: info.kind === 'codeInvalid' });
            focusBox(CODE_LENGTH - 1);
          }
        }
      }
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setPending(false);
    }
  }

  const invalid = Boolean(fieldError) || Boolean(failure?.wrongCode);
  const hintId = `${groupId}-hint`;
  const errorId = `${groupId}-error`;
  const describedBy = [fieldError ? errorId : null, hintId].filter(Boolean).join(' ');
  let status = attemptsLeft === null ? '' : t('verify.attempts', { count: attemptsLeft });
  if (pending) status = t('verify.pending');

  return (
    <section aria-labelledby="judul-verifikasi" className={CARD}>
      <div className="flex items-center gap-4">
        <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-ink"><Icon name="mail" /></span>
        <h1 id="judul-verifikasi" className="min-w-0 text-section font-bold text-ink">{t('verify.title')}</h1>
      </div>
      <p className="mt-4 break-words text-body text-ink-2">
        {PURPOSES.includes(challenge.purpose) ? t(`verify.${challenge.purpose}`) : ''}
        {challenge.sentTo ? t('verify.sentTo', { count: CODE_LENGTH, to: challenge.sentTo }) : t('verify.sent', { count: CODE_LENGTH })}
      </p>

      <form noValidate onSubmit={handleSubmit} aria-busy={pending ? 'true' : undefined} className="mt-8 flex flex-col gap-5">
        {failure ? <Notice tone="error">{failure.message}</Notice> : null}
        {unconnected ? <Notice tone="info">{t('verify.unconnected')}</Notice> : null}

        <div role="group" aria-labelledby={`${groupId}-label`} aria-describedby={describedBy} className="flex flex-col gap-2">
          <span id={`${groupId}-label`} className="text-label text-ink">
            {t('verify.label')}<RequiredMark />
          </span>
          <div className="grid grid-cols-3 gap-2 min-[360px]:grid-cols-6 min-[360px]:gap-1 sm:gap-3">
            {digits.map((digit, index) => (
              <input
                // The six boxes are one field: their position is their identity.
                key={index}
                ref={(node) => { boxes.current[index] = node; }}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete={index === 0 ? 'one-time-code' : 'off'}
                aria-label={t('verify.digit', { n: index + 1, count: CODE_LENGTH })}
                aria-invalid={invalid ? 'true' : undefined}
                aria-required="true"
                value={digit}
                readOnly={pending}
                onFocus={(event) => event.target.select()}
                onChange={(event) => handleChange(index, event)}
                onKeyDown={(event) => handleKeyDown(index, event)}
                onPaste={(event) => handlePaste(index, event)}
                className={`mo-tint focus-ring h-14 min-w-0 flex-1 rounded-md border bg-panel text-center text-section font-bold text-ink ${invalid ? 'border-loss outline-2 -outline-offset-2 outline-loss' : 'border-ink-3'}`}
              />
            ))}
          </div>
          {fieldError ? <p id={errorId} role="alert" className="text-label text-loss">{fieldError}</p> : null}
          <p id={hintId} className="text-caption text-ink-2">{t('verify.secret')}</p>
        </div>

        <Button type="submit" fullWidth loading={pending} loadingLabel={t('checking')}>
          {t('verify.submit')}
        </Button>
        <p aria-live="polite" className="-mt-2 min-h-[18px] text-label text-ink-2">{status}</p>
      </form>

      <p className="mt-2 text-body text-ink-2">
        {t('verify.noCode')} <LoginLink to="/login" className="mo-ulink focus-ring rounded-sm font-bold text-primary-ink underline">{t('verify.again')}</LoginLink> {t('verify.newCode')}
      </p>

      <p className="mt-6 border-t border-line pt-6 text-body text-ink-2">{t('verify.noEmail')}</p>
    </section>
  );
}
