import { getResponse, http } from 'msw';
import { setupWorker } from 'msw/browser';
import { resetAuthMock } from './auth/index.js';
import { resetCommunity } from './communityState.js';
import { handlers } from './handlers/index.js';
import { resetOrderSimulation } from './orderSimulation.js';
import { resetNotificationMock } from './notificationState.js';
import { resetSettingsMock } from './settingsState.js';
import { resetWatchlistMock } from './watchlistState.js';
import { SCENARIO_NAMES, getScenario, resetScenario, setScenario } from './scenarios.js';
import { resetTradingWrites } from './tradingWrites.js';
import { onUnhandledFrame } from './unhandled.js';

/**
 * The mock worker for the browser. Loaded only through a dynamic import in src/main.jsx when the app runs
 * in mock mode, so a build in another mode contains none of this code.
 */
let worker = null;

/** Like the real backend (its errorStatusHeader.js): an error goes out as 200 with its status in a header, so the browser prints nothing in the console. */
export const errorStatusHandler = http.all('*/api/*', async ({ request }) => {
  const response = await getResponse(handlers, request);
  if (!(response?.status >= 400)) return response;
  const headers = new Headers(response.headers);
  headers.set('X-Error-Status', String(response.status));
  return new Response(response.body, { headers });
});

/** The one browser worker, created on first use (importing this file in a test must not need a browser). */
export function getWorker() {
  worker ??= setupWorker(errorStatusHandler, ...handlers);
  return worker;
}

/**
 * Developer controls on `window.bionsMock` (mock mode only), for example:
 *   bionsMock.setScenario('slow')
 *   bionsMock.setScenario({ name: 'error', status: 503, domains: ['orders'] })
 *   bionsMock.resetScenario()
 *   bionsMock.resetOrderPlacement() placed and cancelled orders and new simulation runs back to the dataset
 *   bionsMock.resetNotifications() the notifications back to the seed (reading them changes them in memory)
 *   bionsMock.resetSettings()      the devices of Settings back to the seed (removing one changes them in memory)
 *   bionsMock.resetWatchlists()    the watchlists back to the seed list (the watchlist writes change them in memory)
 *   bionsMock.resetCommunity()     profiles, follows, blocks, reactions and reports back to the dataset; resetCommunity({ ownProfile: false }) for a customer without a profile
 *   bionsMock.resetAuth()          forget all mock sessions, tokens, cookies and lock-outs
 * and the address `?mockScenario=slow|error|empty|success` for a scenario at page load.
 */
function installDeveloperControls(target, search) {
  if (!target) return;
  // resetAuth forgets every mock session, token, cookie and lock. The auth state itself (tokens, the cookie jar) is not exposed here.
  target.bionsMock = Object.freeze({ setScenario, getScenario, resetScenario, resetOrderSimulation, resetOrderPlacement: resetTradingWrites, resetCommunity, resetWatchlists: () => resetWatchlistMock(), resetNotifications: () => resetNotificationMock(), resetSettings: () => resetSettingsMock(), resetAuth: () => resetAuthMock(), scenarios: SCENARIO_NAMES });

  const requested = new URLSearchParams(search ?? '').get('mockScenario');
  if (requested === null) return;
  try {
    setScenario(requested);
  } catch (error) {
    if (import.meta.env.DEV) console.warn(`[mock] ignoring ?mockScenario=${requested}: ${error.message}`); // a developer hint, never printed by the public demo
  }
}

/**
 * Start intercepting requests. Call it before the app makes its first request.
 * @param {object} [options] injectable for tests
 */
export async function startMockWorker({
  baseUrl = import.meta.env.BASE_URL,
  search = globalThis.location?.search,
  target = globalThis.window,
  mockWorker = null,
} = {}) {
  resetOrderSimulation();
  resetAuthMock();
  installDeveloperControls(target, search);
  const activeWorker = mockWorker ?? getWorker();
  // quiet: MSW prints nothing of its own (no "Mocking enabled", no line per request) in the console of a dev server or of the public demo.
  await activeWorker.start({
    quiet: true,
    onUnhandledFrame,
    serviceWorker: { url: `${baseUrl}mockServiceWorker.js` },
  });
  return activeWorker;
}
