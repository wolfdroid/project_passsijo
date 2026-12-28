import { Link, Outlet, useLocation } from 'react-router';
import { Button, buttonClass, ChoiceGroup, SimulationNote } from '../../components/index.js';
import { leaveVerification } from '../../features/auth/authActions.js';
import { LANGUAGES, useT } from '../../i18n/index.js';
import { useAuthStore } from '../../stores/useAuthStore.js';
import { usePreferencesStore } from '../../stores/usePreferencesStore.js';
import { maskEmail, maskUsername } from '../../utils/credentialMask.js';
import { usePageEntrance } from '../usePageEntrance.js';
import { growFromPress } from '../../hooks/pressPoint.js';
import { useRouteFocus } from '../useRouteFocus.js';
import { BrandLogo } from './BrandLogo.jsx';
import { SHELL_MESSAGES } from './messages.js';
import { SiteFooter } from './SiteFooter.jsx';
import { useExit } from './useExit.js';

const PILL = buttonClass('secondary');

/**
 * Layout of the pages a visitor sees before signing in (landing, sign in, register, verify device).
 * Prototype "Masuk": logo, "Belum punya akun? Daftar", content, disclaimer. The simulation strip is not drawn (2026-12-22, at the owner's request).
 * The landing page offers both ways in: "Daftar", the one filled button, and "Masuk". On a phone "Daftar" is left to the page itself, so the header stays one row.
 */
export function PublicLayout() {
  const { pathname } = useLocation();
  const t = useT(SHELL_MESSAGES);
  const language = usePreferencesStore((state) => state.language);
  const setPreferences = usePreferencesStore((state) => state.setPreferences);
  const mainRef = useRouteFocus();
  const page = usePageEntrance();
  const onLanding = pathname === '/';
  const onRegister = pathname === '/register';
  const onVerify = pathname === '/verify-device';
  // Batch 18c: /onboarding is a signed-in page in this layout (prototype s9: "Masuk sebagai ... Keluar"). "Keluar" is the same sign-out service as the account menu (useExit): no new lifecycle.
  const onOnboarding = pathname === '/onboarding';
  // masked: the header is in view on every step, so the sign-in data is never drawn in full there (utils/credentialMask.js)
  const who = useAuthStore((state) => {
    if (!onOnboarding || state.status !== 'authenticated') return null;
    if (state.user?.email) return maskEmail(state.user.email);
    return state.user?.username ? maskUsername(state.user.username) : null;
  });
  const exit = useExit();

  return (
    <>
    <div className="flex min-h-screen flex-col bg-bg">
      {/* no jump by the browser: its history entry is one the router can not count, and the back guard (src/app/LeaveGuard.jsx) needs the count */}
      <a href="#konten-utama" onClick={(event) => { event.preventDefault(); mainRef.current?.focus(); }} className="focus-ring sr-only rounded-sm bg-panel px-4 py-2 font-bold focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50">
        {t('skip')}
      </a>
      <header className="bg-panel">
        <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 sm:gap-y-2 sm:py-3 md:px-6 xl:px-20">
          {/* on a phone the note gets its own line under the buttons */}
          <div className="contents sm:-my-1.5 sm:flex sm:shrink-0 sm:flex-col sm:items-start">
            <Link to="/" aria-label={t('public.home')} className="focus-ring inline-flex min-h-11 items-center rounded-sm">
              <BrandLogo />
            </Link>
            <SimulationNote className="order-last basis-full sm:order-none sm:-mt-1.5 sm:basis-auto" />
          </div>
          <div className="flex flex-wrap items-center gap-3">
          <ChoiceGroup
            hideLegend
            legend={t('language')}
            value={language}
            onChange={(value) => setPreferences({ language: value })}
            options={LANGUAGES.map((value) => ({ value, label: value.toUpperCase(), lang: value }))}
            className="w-28"
          />
          <nav aria-label={t('public.account')} className="flex flex-wrap items-center gap-3 text-body text-ink-2">
            {onOnboarding ? (
              <>
                {who ? <span className="max-w-[60vw] truncate" title={who}>{t('public.signedInAs', { who })}</span> : null}
                <Button variant="secondary" onClick={exit.exit} disabled={exit.pending}>
                  {exit.pending ? t('public.exiting') : t('public.exit')}
                </Button>
              </>
            ) : onVerify ? (
              <>
                <span className="hidden sm:inline">{t('public.notYou')}</span>
                <Link to="/login" onClick={leaveVerification} className={PILL}>
                  <span className="mo-face">{t('public.switch')}</span>
                </Link>
              </>
            ) : onLanding ? (
              <>
                <Link to="/register" className={buttonClass('primary', 'max-sm:hidden')}>
                  <span className="mo-face">{t('public.register')}</span>
                </Link>
                <Link to="/login" className={PILL}>
                  <span className="mo-face">{t('public.login')}</span>
                </Link>
              </>
            ) : onRegister ? (
              <>
                <span className="hidden sm:inline">{t('public.haveAccount')}</span>
                <Link to="/login" className={PILL}>
                  <span className="mo-face">{t('public.login')}</span>
                </Link>
              </>
            ) : (
              <>
                <span className="hidden sm:inline">{t('public.noAccount')}</span>
                <Link to="/register" className={PILL}>
                  <span className="mo-face">{t('public.register')}</span>
                </Link>
              </>
            )}
          </nav>
          </div>
        </div>
      </header>
      {exit.message ? <p role="alert" className="mx-auto w-full max-w-[1440px] px-4 pt-3 text-label text-loss md:px-6 xl:px-20">{exit.message}</p> : null}
      <main id="konten-utama" ref={mainRef} tabIndex={-1} className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-8 focus:outline-none md:px-6 xl:px-20">
        <div key={page.key} ref={growFromPress} className={page.className}>
          <Outlet />
        </div>
      </main>
    </div>
    <SiteFooter frameClass="mx-auto w-full max-w-[1440px] px-4 md:px-6 xl:px-20" disclaimer={t('public.disclaimer')} />
    </>
  );
}
