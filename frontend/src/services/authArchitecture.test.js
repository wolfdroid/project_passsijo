// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/** A word list (src/i18n) is pure data: importing one keeps a module pure. */
const withoutWords = (list) => list.filter((reference) => !/(^|\/)i18n\/translate\.js$|(^|\/)\w*[Mm]essages\.js$/.test(reference));


const root = join(import.meta.dirname, '..', '..');
const src = join(root, 'src');
const walk = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));
const rel = (p) => relative(root, p).split(sep).join('/');
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const read = (file) => strip(readFileSync(join(root, file), 'utf8'));
const importsOf = (file) => [...read(file).matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);

describe('Batch 8a boundaries', () => {
  it('the HTTP client and the store do not know each other, and the auth service does not touch the store', () => {
    expect(importsOf('src/services/httpClient.js').filter((i) => /stores|hooks|auth/.test(i))).toEqual([]);
    expect(importsOf('src/stores/useAuthStore.js').filter((i) => /services|httpClient|hooks|components/.test(i))).toEqual([]);
    expect(importsOf('src/services/authApi.js').filter((i) => /stores|hooks|components|app\//.test(i))).toEqual([]);
    expect(importsOf('src/services/authErrors.js').filter((i) => /stores|hooks|components|app\//.test(i))).toEqual([]);
  });

  it('the contract helpers are pure: only utilities and nothing else', () => {
    const imports = importsOf('src/utils/authContract.js');
    expect(imports.sort()).toEqual(['./dates.js', './identifiers.js']);
  });

  it('auth store, API, errors and contracts keep browser storage out (the store: sessionStorage only, through persist)', () => {
    for (const file of ['src/services/authApi.js', 'src/services/authErrors.js', 'src/utils/authContract.js']) {
      expect(read(file), file).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie/);
    }
    const store = read('src/stores/useAuthStore.js');
    expect(store).not.toMatch(/localStorage|indexedDB|document\.cookie/);
    expect(store).toMatch(/partialize: partializeAuth/); // what reaches sessionStorage is the allowlist of useAuthStore.test.js
  });

  it('the service never builds a Bearer header, retries, refreshes by itself or logs (those are later batches)', () => {
    const text = read('src/services/authApi.js');
    expect(text).not.toMatch(/Bearer\s|Authorization\s*[:=]|setTimeout|setInterval|console\./);
    expect(text).not.toMatch(/useAuthStore|getState\(/);
  });

  it('only the Batch 8e-1 login screen and the Batch 8e-2 verification screen exist', () => {
    const files = walk(src).map(rel).map((p) => p.toLowerCase());
    expect(files.filter((p) => /loginpage|verifydevicepage/.test(p)).sort()).toEqual([
      'src/features/auth/loginpage.architecture.test.js',
      'src/features/auth/loginpage.jsx',
      'src/features/auth/loginpage.test.jsx',
      'src/features/auth/verifydevicepage.architecture.test.js',
      'src/features/auth/verifydevicepage.jsx',
      'src/features/auth/verifydevicepage.test.jsx',
    ]);
  });

  it('only the contract is sent: login sends clientType WEB and never a device key', () => {
    const text = read('src/services/authApi.js');
    expect(text).toMatch(/clientType: 'WEB'/);
    expect(text).not.toMatch(/deviceKey|deviceLabel|clientType: 'MOBILE'/);
  });

  it('no new dependency was added for authentication', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    expect(Object.keys(pkg.dependencies).sort()).toEqual(['immer', 'react', 'react-dom', 'react-router', 'zustand']); // immer: the auth store's zustand middleware
  });
});

describe('Batch 8c-1 boundaries (authTransport)', () => {
  it('the transport imports only the error helpers: no store, no HTTP client module, no hook, no component', () => {
    expect(importsOf('src/services/authTransport.js').sort()).toEqual(['./appError.js', './errorNormalizer.js']);
  });

  it('the transport and the store meet in one place only: authTransportSetup.js (the base transport; authServices.js builds the app transport)', () => {
    const importers = walk(src)
      .map(rel)
      .filter((file) => /\.jsx?$/.test(file) && !/\.test\./.test(file) && !file.startsWith('src/mocks/'))
      .filter((file) => importsOf(file).some((i) => /stores\/useAuthStore/.test(i)) && importsOf(file).some((i) => /authTransport\.js$/.test(i)));
    expect(importers).toEqual(['src/services/authTransportSetup.js']);
  });

  it('the transport keeps no token: no storage, no window, no console, no timer, no store (Batch 8c-4 allows refresh and replay, injected)', () => {
    const text = read('src/services/authTransport.js');
    expect(text).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|window|globalThis|console\.|setTimeout|setInterval|navigator\.locks|BroadcastChannel/);
    expect(text).not.toMatch(/useAuthStore|getState\(|refreshCoordinator|refreshLock|import\s*\(/);
  });

  it('the transport only reads the authentication state: the setup file calls no action of the store', () => {
    const text = read('src/services/authTransportSetup.js');
    expect(text).toMatch(/useAuthStore\.getState\(\)/);
    expect(text).not.toMatch(/\.(setSession|clearSession|markAnonymous|markUnavailable|acceptRefreshedToken|updateUser|startChecking|requireVerification)\b|setState/);
  });
});

describe('Batch 8c-2 boundaries (single-flight refresh)', () => {
  it('the coordinator imports only the error helpers: no store, no HTTP client, no authApi, no transport', () => {
    expect(importsOf('src/services/refreshCoordinator.js').sort()).toEqual(['./errorNormalizer.js']);
  });

  it('the coordinator, the store and authApi meet in one place only: authRefreshSetup.js', () => {
    const importers = walk(src)
      .map(rel)
      .filter((file) => /\.jsx?$/.test(file) && !/\.test\./.test(file) && !file.startsWith('src/mocks/'))
      .filter((file) => importsOf(file).some((i) => /refreshCoordinator/.test(i)));
    expect(importers).toEqual(['src/services/authRefreshSetup.js']);
  });

  it('refresh setup uses only guarded acceptance and session termination actions', () => {
    const text = read('src/services/authRefreshSetup.js');
    expect(text).toMatch(/acceptRefreshedToken\(/);
    expect(text).toMatch(/endSession\(reason, context\.generation\)/);
    expect(text).not.toMatch(/\.(setSession|clearSession|markAnonymous|markUnavailable|updateUser|startChecking|requireVerification|updateAttemptsLeft)\b|setState/);
  });

  it('nothing here uses a timer, Web Locks, storage, window, a cookie or the console, and nothing retries or replays', () => {
    for (const file of ['src/services/refreshCoordinator.js', 'src/services/authRefreshSetup.js']) {
      expect(read(file), file).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|window|globalThis|console\.|setTimeout|setInterval|navigator\.locks|BroadcastChannel|storage/);
      expect(read(file).replace(/\bretryBootstrapVerification\b/g, ''), file).not.toMatch(/retry|replay|\.request\(|client\.|fetch\(/i);
    }
  });

  it('the transport does not know the coordinator (no refresh, no retry there)', () => {
    expect(importsOf('src/services/authTransport.js')).not.toContain('./refreshCoordinator.js');
  });
});

describe('Batch 8c-3 boundaries (cross-tab lock)', () => {
  it('the lock imports only the error helpers: no store, no HTTP client, no authApi', () => {
    expect(importsOf('src/services/refreshLock.js').sort()).toEqual(['./appError.js', './errorNormalizer.js']);
  });

  it('only authRefreshSetup.js uses the lock, and the coordinator never touches navigator itself', () => {
    const importers = walk(src)
      .map(rel)
      .filter((file) => /\.jsx?$/.test(file) && !/\.test\./.test(file) && !file.startsWith('src/mocks/'))
      .filter((file) => importsOf(file).some((i) => /refreshLock/.test(i)));
    expect(importers).toEqual(['src/services/authRefreshSetup.js']);
    expect(read('src/services/refreshCoordinator.js')).not.toMatch(/navigator/);
  });

  it('the lock carries nothing between tabs: no channel, no storage, no cookie, no message, no window', () => {
    const text = read('src/services/refreshLock.js');
    expect(text).not.toMatch(/BroadcastChannel|postMessage|MessageChannel|SharedWorker|localStorage|sessionStorage|indexedDB|document\.cookie|window|console\.|useAuthStore/);
    expect(text.match(/navigator\.locks/g)?.length).toBe(1); // the one place that looks the browser's lock manager up
  });

  it('the lock name is one constant text with no user, session or token part', () => {
    const text = read('src/services/refreshLock.js');
    expect(text).toMatch(/REFRESH_LOCK_NAME = 'bions:auth:refresh';/);
    expect(text).not.toMatch(/REFRESH_LOCK_NAME\s*\+|\$\{\s*REFRESH_LOCK_NAME|`[^`]*lock[^`]*\$\{/i);
  });

  it('there is no hand-made fallback lock: no storage-based or timer-based locking in the refresh code', () => {
    for (const file of ['src/services/refreshLock.js', 'src/services/refreshCoordinator.js', 'src/services/authRefreshSetup.js']) {
      expect(read(file), file).not.toMatch(/setInterval|storage|Atomics|SharedArrayBuffer/);
    }
  });
});

describe('Batch 8c-4 boundaries (automatic refresh and safe replay)', () => {
  it('the composition root is the one place that joins the transport, the coordinator and authApi, and nothing imports it back', () => {
    const files = walk(src).map(rel).filter((file) => /\.jsx?$/.test(file) && !/\.test\./.test(file) && !file.startsWith('src/mocks/'));
    // Batch 8e-3: the sign-in screens reach the services through ONE file; no service imports the root.
    // Batch 9b: the screens READ business data through one more file, services/readTransport.js (GET only; see Batch 9b below).
    // Batch 14e: an order is SENT through a third one, services/orderTransport.js (see features/ticket/submission.architecture.test.js).
    // The profile screens CHANGE community data through a fourth one, services/communityTransport.js (see features/profile/profile.architecture.test.js).
    // Batch 17a (K2): the non-trading writes (watchlist, notifications, devices) are composed in a fifth one, services/accountWriteSetup.js (allowlisted, replay never; see accountWrite.architecture.test.js). Batch 18c: the onboarding writes are composed in a sixth one, services/onboardingWriteSetup.js (its own closed allowlist; see onboarding.architecture.test.js).
    expect(files.filter((file) => importsOf(file).some((i) => /authServices/.test(i))).sort()).toEqual(['src/features/auth/authActions.js', 'src/services/accountWriteSetup.js', 'src/services/communityTransport.js', 'src/services/educationApi.js', 'src/services/onboardingWriteSetup.js', 'src/services/orderTransport.js', 'src/services/readTransport.js', 'src/services/staffServices.js', 'src/services/supportWriteSetup.js']);
    expect(importsOf('src/services/authServices.js').sort()).toEqual([
      '../utils/authContract.js', './appError.js', './authApi.js', './authRefreshSetup.js', './authTransport.js', './authTransportSetup.js',
      './signInFlow.js', './signInSetup.js', './signOutMarker.js', './signOutService.js',
    ]);
  });

  it('authApi.js and authTransport.js import no wiring file (that is what removes the cycle)', () => {
    expect(importsOf('src/services/authApi.js').filter((i) => /Setup|authServices|stores|config/.test(i))).toEqual([]);
    expect(importsOf('src/services/authTransport.js').filter((i) => /Setup|authServices|refresh|stores|config|httpClient/.test(i))).toEqual([]);
  });

  it('the refresh call travels on the BASE transport (no replay), never on the app transport', () => {
    const text = read('src/services/authRefreshSetup.js');
    expect(text).toMatch(/getBaseTransport\(\)/);
    expect(text).not.toMatch(/getAuthTransport|authServices/);
  });

  it('the transport never makes, changes or removes an Idempotency-Key, and replays no write', () => {
    const text = read('src/services/authTransport.js');
    expect(text).not.toMatch(/Idempotency|randomUUID|crypto/i);
    expect(text).toMatch(/REFRESHABLE_METHODS = new Set\(\['GET'\]\)/); // GET only: a HEAD answer has no body to read the code from
  });

  it('the token of an attempt lives in the call: no module-level variable holds it', () => {
    const text = read('src/services/authTransport.js');
    const topLevelLet = [...text.matchAll(/^(?:let|var)\s+\w+/gm)];
    expect(topLevelLet).toEqual([]);
  });
});


describe('Batch 8c-5b (refresh identity verification)', () => {
  it('the verification slot holds no persistent state and has no transport or store imports', () => {
    const file = 'src/services/verifiedRefresh.js';
    expect(importsOf(file).sort()).toEqual(['./appError.js', './sessionPolicy.js']);
    expect(read(file)).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|BroadcastChannel|console\.|setTimeout|setInterval|window|globalThis/);
  });
});


describe('Batch 8c-5c (session failure policy)', () => {
  it('keeps the policy independent of the store, transport, coordinator and API', () => {
    expect(importsOf('src/services/sessionPolicy.js')).toEqual(['./appError.js']);
    expect(withoutWords(importsOf('src/utils/sessionNotice.js'))).toEqual([]);
  });
});


describe('Batch 8c-5d (coordinated WEB operations)', () => {
  it('reserves the raw auth API and transport setup for composition', () => {
    const sources = walk(src).map(rel).filter((file) => /\.jsx?$/.test(file) && !/\.test\./.test(file) && !file.startsWith('src/mocks/'));
    for (const dependency of ['./authApi.js', './authTransportSetup.js']) {
      expect(sources.filter((file) => importsOf(file).some((reference) => reference.endsWith(dependency.slice(1)))).sort()).toEqual([
        'src/services/authRefreshSetup.js', 'src/services/authServices.js',
      ]);
    }
  });

  it('uses the same lock for the coordinator and entry points while reserving cookie operations from generic transport', () => {
    expect(read('src/services/authRefreshSetup.js')).toMatch(/runExclusive: appLock\.runExclusive/);
    const appServices = read('src/services/authServices.js');
    expect(appServices).toMatch(/appLock\.runExclusive\(/);
    expect(appServices).toMatch(/blockCookieOperations: true/);
    expect(appServices).not.toMatch(/core\.(?:refresh|logout)/);
    expect(read('src/services/authApi.js')).not.toMatch(/runExclusive|navigator/);
  });
});


describe('Batch 8c-5e (sign-out marker storage)', () => {
  const marker = 'src/services/signOutMarker.js';
  const sources = walk(src).map(rel).filter((file) => /\.jsx?$/.test(file) && !/\.test\./.test(file));

  it('does not allow alternate persistence or JavaScript cookie access', () => {
    // The exceptions: the note of orders without an answer (Batch 14e; no token, see unresolvedOrderStore.test.js), and the auth store's persist
    // middleware, which keeps only the last user name and an unacknowledged session-ended notice (no token, see useAuthStore.test.js).
    const allowed = ['src/services/unresolvedOrderStore.js', 'src/stores/useAuthStore.js'];
    for (const file of sources.filter((name) => !allowed.includes(name))) {
      expect(read(file), file).not.toMatch(/\b(?:sessionStorage|indexedDB)\b|document\s*(?:\.\s*cookie\b|\[\s*['"]cookie['"]\s*\])/);
    }
  });

  it('keeps the wrapper independent of HTTP, store and locks, with access through composition', () => {
    expect(importsOf(marker)).toEqual(['../utils/dates.js']);
    expect(read(marker)).not.toMatch(/\bnavigator\b|BroadcastChannel|fetch\(|console\.|setTimeout|setInterval/);
    expect(sources.filter((file) => importsOf(file).some((reference) => /\/signOutMarker\.js$/.test(reference))).sort()).toEqual(['src/services/authRefreshSetup.js', 'src/services/authServices.js']);
  });
});


describe('Batch 8c-5f (atomic sign-out)', () => {
  it('composes sign-out without dependencies on the coordinator or app transport inside its critical section', () => {
    expect(importsOf('src/services/signOutService.js')).toEqual(['./appError.js']);
    const composition = read('src/services/authServices.js');
    expect(composition).toMatch(/signOut: createSignOutService\(\{\s*runExclusive: appLock\.runExclusive,/);
    expect(read('src/services/signOutService.js')).not.toMatch(/refreshSession|localStorage|document\.cookie|BroadcastChannel/);
  });
});


describe('Batch 8d (atomic bootstrap)', () => {
  it('keeps bootstrap independent of auth APIs, transport, marker mutations and refresh termination', () => {
    const entry = 'src/services/sessionBootstrap.js';
    expect(importsOf(entry)).toEqual(['./appError.js']);
    expect(read(entry)).not.toMatch(/\.refresh\(|\.logout\(|fetch\(|removeSignOutMarker|writeSignOutMarker|sessionEndReason|setTimeout|setInterval|localStorage/);
    expect(read('src/services/authRefreshSetup.js')).toMatch(/createSessionBootstrap\(\{[\s\S]+?runExclusive: appLock\.runExclusive,[\s\S]+?readMarker: readSignOutMarker/);
  });

  it('routes restoration through a separate verifier and exposes no automatic verification retry', () => {
    const setup = read('src/services/authRefreshSetup.js');
    expect(setup).toMatch(/verifier: createAppVerification\(\{ bootstrap: true \}\)/);
    expect(setup).toMatch(/createAuthApi\(getBaseTransport\(\)\)/);
    const files = walk(src).map(rel).filter((file) => /\.jsx?$/.test(file) && !/\.test\./.test(file));
    expect(files.filter((file) => /\bretryBootstrapVerification\(\)/.test(read(file)))).toEqual([]);
  });

  it('starts the gate only at the application entry point', () => {
    const callers = walk(src).map(rel).filter((file) => /\.jsx?$/.test(file) && !/\.test\./.test(file))
      .filter((file) => /\bbootstrapSession\(\)/.test(read(file)) && file !== 'src/services/sessionBootstrap.js');
    expect(callers).toEqual(['src/main.jsx']);
  });
});


describe('Batch 8e-3 (sign-in flow and store bridge)', () => {
  const sources = walk(src).map(rel).filter((file) => /\.jsx?$/.test(file) && !/\.test\./.test(file) && !file.startsWith('src/mocks/'));

  it('the flow imports only the error helpers: no store, transport, lock, storage, timer, console or navigator', () => {
    expect(importsOf('src/services/signInFlow.js').sort()).toEqual(['./appError.js', './authErrors.js']);
    expect(read('src/services/signInFlow.js')).not.toMatch(/localStorage|sessionStorage|document\.cookie|setTimeout|setInterval|console\.|navigator|fetch\(|\bgetState\b/);
  });

  it('the store bridge imports only the store and the error helpers and uses only guarded actions', () => {
    expect(importsOf('src/services/signInSetup.js').sort()).toEqual(['../stores/useAuthStore.js', './appError.js']);
    const text = read('src/services/signInSetup.js');
    expect(text).toMatch(/acceptSignedInSession\(session, generation\)/);
    expect(text).toMatch(/acceptChallenge\(challenge, generation\)/);
    expect(text).not.toMatch(/\.(setSession|requireVerification|clearSession|markAnonymous|markUnavailable|updateUser|startChecking|endSession|acceptBootstrappedSession|acceptRefreshedToken)\b|setState|setTimeout|setInterval|localStorage|sessionStorage/);
  });

  it('only the flow files and the composition root know the sign-in flow; the sign-in screens know no service', () => {
    expect(sources.filter((file) => importsOf(file).some((i) => /signInFlow|signInSetup/.test(i))).sort()).toEqual(['src/services/authServices.js']);
    for (const file of ['src/features/auth/LoginPage.jsx', 'src/features/auth/VerifyDevicePage.jsx']) {
      expect(importsOf(file).filter((i) => /services\/(?!authErrors)|authServices|authActions|mocks/.test(i)), file).toEqual([]);
    }
    expect(importsOf('src/features/auth/authActions.js')).toEqual(['../../services/authServices.js']);
  });

  it('the raw login and verification calls of getAuthApi() stay as they were (no identity check, no store)', () => {
    const text = read('src/services/authServices.js');
    expect(text).toMatch(/login: \(input\) => runSignInOperation\('login', core\.login, input\)/);
    expect(text).toMatch(/verifyCode: \(input\) => runSignInOperation\('verify', core\.verifyCode, input\)/);
  });
});


describe('Batch 8f-1 (the exit button)', () => {
  const sources = walk(src).map(rel).filter((file) => /\.jsx?$/.test(file) && !/\.test\./.test(file) && !file.startsWith('src/mocks/'));

  it('the only caller of the service sign-out outside the services is authActions.js, and nothing calls the raw logout', () => {
    expect(sources.filter((file) => !file.startsWith('src/services/') && /\.signOut\(/.test(read(file)))).toEqual(['src/features/auth/authActions.js']);
    expect(read('src/features/auth/authActions.js')).toMatch(/performExit = \(options\) => getAuthApi\(\)\.signOut\(options\)/);
    expect(sources.filter((file) => file !== 'src/services/authServices.js' && /\.logout\(|['"]\/auth\/logout['"]/.test(read(file)))).toEqual(['src/services/authApi.js', 'src/services/signOutService.js']);
  });

  it('the exit hook and the result reader know only the sign-in door and each other: no store, transport, lock, marker, storage or timer', () => {
    expect(importsOf('src/app/layouts/useExit.js').sort()).toEqual(['../../features/auth/authActions.js', '../../features/auth/exitFeedback.js', '../../i18n/index.js', 'react']);
    expect(withoutWords(importsOf('src/features/auth/exitFeedback.js'))).toEqual(['../../utils/sessionNotice.js']); // its words, and the notice words
    for (const file of ['src/app/layouts/useExit.js', 'src/features/auth/exitFeedback.js', 'src/app/layouts/AccountMenu.jsx', 'src/app/layouts/StaffLayout.jsx']) {
      expect(read(file), file).not.toMatch(/localStorage|sessionStorage|document\.cookie|setTimeout|setInterval|navigator\.locks|signOutMarker|getState\(|\bnavigate\(|<Navigate/);
    }
  });

  it('the screens never clear a session by hand: no store action of the session lifecycle in the layouts or the hook', () => {
    for (const file of ['src/app/layouts/useExit.js', 'src/app/layouts/AccountMenu.jsx', 'src/app/layouts/StaffLayout.jsx']) {
      expect(read(file), file).not.toMatch(/clearSession|endSession|markAnonymous|setSession|consumeSessionNotice|updateUser/);
    }
  });
});



describe('Batch 8f-2 (the notice on /login is shown once per event)', () => {
  const sources = walk(src).map(rel).filter((file) => /\.jsx?$/.test(file) && !/\.test\./.test(file) && !file.startsWith('src/mocks/'));

  it('the screen only READS the store notice and remembers in memory that it was shown: no write, no consumption, no storage, no timer', () => {
    const file = 'src/app/pages/useExitNotice.js';
    expect(importsOf(file).sort()).toEqual(['../../features/auth/exitFeedback.js', '../../stores/useAuthStore.js', 'react']);
    expect(read(file)).not.toMatch(/localStorage|sessionStorage|document\.cookie|setTimeout|setInterval|navigator\.locks|\bnavigate\(|getState\(|setState\(|clearSession|endSession|markAnonymous|setSession|consumeSessionNotice|updateUser/);
    expect(read('src/app/pages/LoginRoute.jsx')).not.toMatch(/consumeSessionNotice|sessionNotice/);
  });

  it('only the route guard consumes a notice (the single-consumption of the session-ended dialog is unchanged)', () => {
    expect(sources.filter((file) => /consumeSessionNotice\(/.test(read(file)) && file !== 'src/stores/useAuthStore.js')).toEqual(['src/app/guards.jsx']);
  });

  it('the notice text of the sign-out kinds is read by kind in one pure place', () => {
    expect(read('src/features/auth/exitFeedback.js')).toMatch(/notice\.kind === 'signOutUnconfirmed'/);
    expect(withoutWords(importsOf('src/features/auth/exitFeedback.js'))).toEqual(['../../utils/sessionNotice.js']);
  });
});


describe('Batch 8g-3b (marker gate of an active refresh)', () => {
  const sources = walk(src).map(rel).filter((file) => /\.jsx?$/.test(file) && !/\.test\./.test(file) && !file.startsWith('src/mocks/'));

  it('the gate is pure policy over an injected reader: no storage, lock, timer, store or transport', () => {
    const file = 'src/services/refreshMarkerGate.js';
    expect(importsOf(file)).toEqual(['./appError.js']);
    expect(read(file)).not.toMatch(/localStorage|sessionStorage|document\.cookie|navigator\.locks|setTimeout|setInterval|useAuthStore|getState\(|fetch\(|BroadcastChannel|addEventListener/);
  });

  it('it is wired once, in the refresh function the coordinator calls inside its critical section; the coordinator and the lock know nothing of the marker', () => {
    const setup = read('src/services/authRefreshSetup.js');
    expect(setup.match(/createRefreshMarkerGate\(readSignOutMarker\)/g)).toHaveLength(1);
    expect(setup).toMatch(/refresh: \(context\) => \{\s*(?:\/\/[^\n]*\n\s*)?assertNoPendingSignOut\(\);[^\n]*\n\s*return getVerification\(\)\.run\(context\);/);
    for (const file of ['src/services/refreshCoordinator.js', 'src/services/refreshLock.js', 'src/services/verifiedRefresh.js']) {
      expect(read(file), file).not.toMatch(/signOutMarker|readSignOutMarker|refreshMarkerGate/);
    }
  });

  it('only the gate, the policy, the notice allowlist and the existing dialog (which shows the specific text) know its codes; the store and guards do not', () => {
    const owners = sources.filter((file) => /REFRESH_SIGN_OUT_PENDING|REFRESH_MARKER_UNAVAILABLE/.test(read(file))).sort();
    expect(owners).toEqual(['src/app/SessionEndedScreen.jsx', 'src/services/refreshMarkerGate.js', 'src/services/sessionPolicy.js', 'src/utils/sessionNoticeMessages.js']); // the notice allowlist is its word list
  });
});
