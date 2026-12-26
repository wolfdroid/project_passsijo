import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { AppProviders } from '../app/providers.jsx';
import { AppRoutes } from '../app/routes.jsx';
import { resetAuthStoreForTests, useAuthStore } from '../stores/useAuthStore.js';
import { createSession, findMockUserById, issueAccessToken } from '../mocks/auth/index.js';
import { sessionOf } from './authFixtures.js';
import { LocationProbe } from './LocationProbe.jsx';

/**
 * The session of a fixture user for the tests. When the AUTH MOCK knows that very user (same id, username and role), the access token is one the mock really issued for a session of its own lifecycle: the mock of the Research is
 * fail-closed like the backend (Batch 20b-R, RES-02), and a token the mock never issued is 401 TOKEN_INVALID. A fixture user the mock does not know keeps the plain made-up token of `sessionOf`: it has no mock identity and nothing here grants one.
 */
export function sessionFor(user) {
  const known = findMockUserById(user.userId);
  if (!known || known.role !== user.role || known.username !== user.username) return sessionOf(user);
  const issued = issueAccessToken(createSession({ userId: user.userId, mfaVerified: true }).sessionId);
  return sessionOf(user, { accessToken: issued.token, accessTokenExpiresAt: issued.expiresAt });
}

/**
 * Render the real route tree at `path` (an address, or a location with its navigation state), inside a MemoryRouter (the app itself uses BrowserRouter).
 * `user` null/omitted: the auth store stays in its initial state ("checking"). With a user, the session is set the
 * way the auth batch will set it. Tests only: nothing in the application does this.
 */
export function renderApp(path, { user = null, status, accessToken } = {}) {
  resetAuthStoreForTests();
  if (user) useAuthStore.getState().setSession(accessToken ? sessionOf(user, { accessToken }) : sessionFor(user)); // `accessToken`: the SAME token again, for a test of a page reload (the auth mock still holds it)
  if (status === 'anonymous') useAuthStore.getState().markAnonymous();
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppProviders>
        <AppRoutes />
      </AppProviders>
      <LocationProbe />
    </MemoryRouter>,
  );
}

export const currentLocation = () => screen.getByTestId('location').textContent;

/** The page the sign-in screen will return to, or null. */
export const rememberedPage = () => screen.getByTestId('location').getAttribute('data-next');

/** The Authorization header the app must send for the CURRENT session of the store (the token `renderApp` set, issued by the auth mock when it knows the user). */
export const currentBearer = () => `Bearer ${useAuthStore.getState().accessToken}`;

/** A SECOND session of the demo customer in the auth mock, for a test that switches to "another session": its token is one the mock issued (a made-up token would be 401 TOKEN_INVALID on the Research read of the Beranda). Tests only. */
export const issuedTokenForSwitch = () => issueAccessToken(createSession({ userId: 1, mfaVerified: true }).sessionId).token;
