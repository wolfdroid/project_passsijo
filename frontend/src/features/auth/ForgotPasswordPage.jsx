import { useEffect, useId, useRef, useState } from 'react';
import { Button, buttonClass, FormField, InlineNotice, TextInput } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { describeAuthError } from '../../services/authErrors.js';
import { emailProblem, passwordProblem } from '../../utils/registerContract.js';
import { AuthPage } from './AuthArt.jsx';
import { AUTH_MESSAGES } from './messages.js';
import { PasswordChecklist } from './PasswordChecklist.jsx';
import { PasswordField } from './PasswordField.jsx';
import { isStrongPassword } from './passwordRules.js';
import { describeFormProblems, describePasswordIssue } from './registerModel.js';

const CODE_LENGTH = 6;
const LINK = 'mo-ulink focus-ring inline-flex min-h-11 items-center rounded-sm px-1 font-bold text-ink underline';

/** A plain link, for when no router link is given (tests, a page drawn on its own). */
function PlainLink({ to, className, children }) {
  return <a href={to} className={className}>{children}</a>;
}

/** The other group of people: staff on the page of customers, customers on the page of staff. */
function OtherSteps({ Link, staff }) {
  const t = useT(AUTH_MESSAGES);
  return (
    <p className="mt-2 text-center text-label text-ink-2">
      {t(staff ? 'forgot.staff.notStaff' : 'forgot.staff.ask')}{' '}
      <Link to={staff ? '/forgot-password' : '/forgot-password/staff'} className={LINK}>{t(staff ? 'forgot.staff.toCustomer' : 'forgot.staff.open')}</Link>
    </p>
  );
}

/** Staff cannot reset a password themselves: only an admin can help them, and a new account from the register page would be a customer account. */
function StaffSteps({ Link }) {
  const t = useT(AUTH_MESSAGES);
  return (
    <AuthPage id="judul-lupa" icon="help" title={t('forgot.staff.title')} intro={t('forgot.staff.intro')}>
      <ol className="mt-5 flex flex-col gap-4">
        {['forgot.retry', 'forgot.staff.admin', 'forgot.staff.new'].map((step, index) => (
          <li key={step} className="flex gap-3">
            <span aria-hidden="true" className="inline-flex size-8 shrink-0 items-center justify-center rounded-pill bg-primary-soft text-label font-bold text-primary-ink">{index + 1}</span>
            <div className="min-w-0">
              <p className="text-body font-bold text-ink">{t(`${step}.title`)}</p>
              <p className="text-label text-ink-2">{t(`${step}.text`)}</p>
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-6"><Link to="/login" className={buttonClass('primary', 'w-full')}><span className="mo-face">{t('forgot.back')}</span></Link></div>
      <OtherSteps Link={Link} staff />
    </AuthPage>
  );
}

/**
 * The three steps of a customer: the e-mail address, then the code and a new password, then done. The step and what was typed live only here: nothing is
 * in the address, in storage or in the log. The page never says whether an address has an account, because the server does not say it either.
 */
function CustomerReset({ Link, onAsk, onReset }) {
  const t = useT(AUTH_MESSAGES);
  const language = useLanguage();
  const id = useId();
  const [step, setStep] = useState('email'); // email | code | done
  const [email, setEmail] = useState('');
  const [emailLeft, setEmailLeft] = useState(false);
  const [challengeId, setChallengeId] = useState(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState({}); // { notice, code, password }: at most one of them
  const [pending, setPending] = useState(false);
  const controller = useRef(null);
  const first = useRef(null);
  const moved = useRef(false);

  useEffect(() => () => controller.current?.abort(), []);
  // The step changed under the keyboard and the screen reader: go on at the first thing of the new one.
  useEffect(() => {
    if (moved.current) first.current?.focus();
  }, [step]);

  function goTo(next, notice) {
    moved.current = true;
    setStep(next);
    setProblem(notice ? { notice } : {});
    setCode('');
    setPassword('');
  }

  async function send(event, work, explain) {
    event.preventDefault();
    if (pending) return;
    controller.current = new AbortController();
    const { signal } = controller.current;
    setPending(true);
    setProblem({});
    try {
      await work(signal);
    } catch (error) {
      const info = describeAuthError(error, language);
      if (!signal.aborted && info.kind !== 'aborted') explain(info);
    } finally {
      if (!signal.aborted) setPending(false);
    }
  }

  const ask = (event) => send(event, async (signal) => {
    setChallengeId((await onAsk({ email: email.trim(), signal })).challengeId);
    goTo('code');
  }, (info) => setProblem({ notice: ['codeNotSent', 'uncertain'].includes(info.kind) ? t('forgot.notSent') : info.message }));

  const reset = (event) => send(event, async (signal) => {
    await onReset({ challengeId, code, newPassword: password, signal });
    goTo('done');
  }, (info) => {
    const refused = info.fieldErrors.find((item) => item.field === 'newPassword');
    if (info.restartLogin) goTo('email', t('forgot.ended'));
    else if (info.kind === 'codeInvalid') setProblem({ code: info.message });
    else if (refused) setProblem({ password: describePasswordIssue(refused.issue, language) });
    else setProblem({ notice: info.kind === 'uncertain' ? t('forgot.uncertain') : info.message });
  });

  if (step === 'done') {
    return (
      <AuthPage id="judul-lupa" icon="lock" title={t('forgot.done.title')} intro={t('forgot.done.text')}>
        <div ref={first} tabIndex={-1} role="group" aria-labelledby="judul-lupa" className="mt-6 outline-none">
          <Link to="/login" className={buttonClass('primary', 'w-full')}><span className="mo-face">{t('forgot.done.action')}</span></Link>
        </div>
      </AuthPage>
    );
  }

  const notice = problem.notice ? <InlineNotice tone="error">{problem.notice}</InlineNotice> : null;
  if (step === 'code') {
    const tooLong = passwordProblem(password) === 'tooLong';
    return (
      <AuthPage id="judul-lupa" icon="lock" title={t('forgot.new.title')} intro={t('forgot.sent', { email: email.trim(), count: CODE_LENGTH })}>
        <form noValidate onSubmit={reset} aria-busy={pending ? 'true' : undefined} className="mt-5 flex flex-col gap-4">
          {notice}
          <FormField label={t('verify.label')} required error={problem.code}>
            {(control) => (
              <TextInput
                {...control}
                ref={first}
                icon="mail"
                name="code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(event) => { setCode(event.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH)); setProblem({}); }}
              />
            )}
          </FormField>
          <div className="flex flex-col gap-2">
            <PasswordField label={t('forgot.new.password')} value={password} onChange={(event) => { setPassword(event.target.value); setProblem({}); }} error={problem.password ?? (tooLong ? describePasswordIssue('TOO_LONG', language) : undefined)} describedBy={`${id}-rules`} />
            <PasswordChecklist id={`${id}-rules`} value={password} />
          </div>
          <Button type="submit" fullWidth loading={pending} loadingLabel={t('checking')} disabled={code.length !== CODE_LENGTH || tooLong || !isStrongPassword(password)}>{t('forgot.new.submit')}</Button>
        </form>
        <p className="mt-2 text-center text-label text-ink-2">
          {t('verify.noCode')}{' '}
          <button type="button" onClick={() => goTo('email')} className={LINK}>{t('forgot.askAgain')}</button>
        </p>
      </AuthPage>
    );
  }

  const wrong = email !== '' && emailProblem(email.trim()) !== null;
  return (
    <AuthPage id="judul-lupa" icon="lock" title={t('forgot.title')} intro={t('forgot.intro', { count: CODE_LENGTH })}>
      <form noValidate onSubmit={ask} aria-busy={pending ? 'true' : undefined} className="mt-5 flex flex-col gap-4">
        {notice}
        <FormField label={t('register.email')} required error={wrong && emailLeft ? describeFormProblems({ email: email.trim() }, language).email : undefined}>
          {(control) => (
            <TextInput
              {...control}
              ref={first}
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
              onBlur={() => setEmailLeft(true)}
              onChange={(event) => { setEmail(event.target.value); setProblem({}); }}
            />
          )}
        </FormField>
        <Button type="submit" fullWidth loading={pending} loadingLabel={t('forgot.sending')} disabled={email === '' || wrong}>{t('forgot.send')}</Button>
      </form>
      <p className="mt-2 text-center text-label"><Link to="/login" className={LINK}>{t('forgot.back')}</Link></p>
      <OtherSteps Link={Link} />
    </AuthPage>
  );
}

/**
 * "Lupa sandi?" (/forgot-password): a customer sets a new password with a code from their e-mail. Staff have their own page (/forgot-password/staff).
 *
 * @param {object} props
 * @param {(props: { to: string, className?: string, children: React.ReactNode }) => React.ReactNode} [props.Link] the router's link, from the route
 * @param {boolean} [props.staff=false] the steps for staff
 * @param {(input: { email: string, signal: AbortSignal }) => Promise<{ challengeId: string }>} [props.onAsk]
 * @param {(input: { challengeId: string, code: string, newPassword: string, signal: AbortSignal }) => Promise<unknown>} [props.onReset]
 */
export function ForgotPasswordPage({ Link = PlainLink, staff = false, onAsk, onReset }) {
  return staff ? <StaffSteps Link={Link} /> : <CustomerReset Link={Link} onAsk={onAsk} onReset={onReset} />;
}
