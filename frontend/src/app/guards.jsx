import { useEffect, useRef } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { LoadingState, UnavailableState } from '../components/index.js';
import { useT } from '../i18n/index.js';
import { useAuthStore } from '../stores/useAuthStore.js';
import { SHELL_MESSAGES } from './layouts/messages.js';
import { SessionEndedScreen } from './SessionEndedScreen.jsx';
import { SessionIntro } from './SessionIntro.jsx';
import { StandaloneScreen } from './StandaloneScreen.jsx';
import { canAccess, returnPathOf, staffRolesLoaded } from './routePolicy.js';

/** To /login. The page to return to (`next`, or null) goes along in the navigation state, so the address stays plain and shows nobody where the last person was. */
function LoginRedirect({ next }) {
  const navigate = useNavigate();
  const sent = useRef(undefined); // not null: null is a value of `next`

  useEffect(() => {
    if (sent.current === next) return;
    sent.current = next;
    navigate('/login', { replace: true, state: next === null ? null : { next } });
  }, [navigate, next]);

  return null;
}

/**
 * Route guard for the private areas (FE guide §6, §9.1, §9.5). It reads the session that the auth store holds and
 * decides what to render; it never creates, assumes or fakes a session:
 *
 *   checking                "Memeriksa sesi…" (the session has not been checked yet; no private page renders)
 *   temporarilyUnavailable  "layanan belum dapat dihubungi" (the check got no answer; not the same as signed out)
 *   verificationRequired    to /verify-device (a code was e-mailed and must be entered)
 *   anonymous               acknowledge a current session-ended notice, or redirect directly to login
 *   authenticated           the page, if the role fits the area; otherwise "no access"
 *
 * For staff, the roles come with GET /me: until they are loaded the guard keeps showing "Memeriksa sesi…".
 * The API still enforces authorization; this only shapes the interface.
 *
 * @param {object} props
 * @param {'customer' | 'staff'} props.area
 * @param {string[]} [props.staffRoles] staff pages: at least one of these ACTIVE role codes is required (none: any)
 */
export function RequireSession({ area, staffRoles }) {
  const t = useT(SHELL_MESSAGES);
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const notice = useAuthStore((state) => (
    state.sessionNotice?.kind === 'sessionEnded' && state.sessionNotice.generation === state.generation
      ? state.sessionNotice
      : null
  ));
  const signedOut = useAuthStore((state) => (
    state.sessionNotice !== null && state.sessionNotice.kind !== 'sessionEnded' && state.sessionNotice.generation === state.generation
  ));
  const location = useLocation();

  if (status === 'checking') {
    return (
      <StandaloneScreen>
        <SessionIntro />
      </StandaloneScreen>
    );
  }
  if (status === 'temporarilyUnavailable') {
    return (
      <StandaloneScreen>
        <UnavailableState title={t('guard.unreachable')} message={t('guard.unreachableText')} />
      </StandaloneScreen>
    );
  }
  if (status === 'verificationRequired') return <Navigate to="/verify-device" replace />;
  if (status !== 'authenticated') {
    // Somebody who chose to sign out is done: the next person at this browser does not see or get their last page.
    const next = signedOut ? null : returnPathOf(location);
    if (status === 'anonymous' && notice) {
      const confirm = () => {
        const state = useAuthStore.getState();
        if (state.sessionNotice === notice) state.consumeSessionNotice(notice.generation);
      };
      return (
        <SessionEndedScreen
          key={notice.generation}
          notice={notice}
          remembersPage={next !== null}
          onConfirm={confirm}
        />
      );
    }
    return <LoginRedirect next={next} />;
  }
  if (area === 'staff' && user?.role === 'STAFF' && !staffRolesLoaded(user)) {
    return (
      <StandaloneScreen>
        <LoadingState label={t('checking')} />
      </StandaloneScreen>
    );
  }
  if (!canAccess(area, user, staffRoles ?? [])) {
    return (
      <StandaloneScreen>
        <div role="alert" className="flex flex-col items-start gap-3 rounded-card bg-panel p-6 shadow-card md:p-8">
          <h1 className="text-section text-ink">{t('guard.forbidden')}</h1>
          <p className="text-body text-ink-2">{t('guard.forbiddenText')}</p>
          <Link to="/" className="mo-ulink focus-ring inline-flex min-h-11 items-center rounded-sm font-bold text-ink underline">
            {t('backHome')}
          </Link>
        </div>
      </StandaloneScreen>
    );
  }
  return <Outlet />;
}
