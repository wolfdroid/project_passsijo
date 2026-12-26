import { Navigate, useLocation } from 'react-router';
import { useAuthStore } from '../../stores/useAuthStore.js';
import { REDIRECT_PARAM, signedInDestination } from '../routePolicy.js';

/**
 * Around the sign-in pages (/login, /verify-device): a user who already has a session never sees them, and goes to the area the
 * route policy gives them (a valid `next` of their own area in the navigation state, else the home of the area). `replace`, so Back does not return to
 * a finished step. Only the `authenticated` status redirects; `checking` and `temporarilyUnavailable` are not treated as signed in
 * or signed out. A user without an area (SYSTEM, suspended, staff without an active role) stays: no loop, no private content.
 * An old link with `?next=` ends on the plain address, and what it asked for is not followed.
 */
export function SignedInRedirect({ children }) {
  const user = useAuthStore((state) => (state.status === 'authenticated' ? state.user : null));
  const { pathname, search, state } = useLocation();
  const destination = user ? signedInDestination(user, state?.next) : null;
  if (destination !== null) return <Navigate to={destination} replace />;
  if (new URLSearchParams(search).has(REDIRECT_PARAM)) return <Navigate to={pathname} replace state={state} />;
  return children;
}
