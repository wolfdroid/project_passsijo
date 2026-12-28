// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app/providers.jsx';
import { AppRoutes } from '../../app/routes.jsx';
import * as mockAuth from '../../mocks/auth/index.js';
import { MOCK_ONLY_VERIFICATION_CODE } from '../../mocks/auth/credentials.js';
import { recordConsentFor } from '../../mocks/consentState.js';
import { listAssessmentsFor, recordAssessmentFor, submitApplicationFor } from '../../mocks/onboardingState.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { sessionOf } from '../../test/authFixtures.js';
import { createFakeLockManager, installLocks } from '../../test/fakeLocks.js';
import { LocationProbe } from '../../test/LocationProbe.jsx';
import { setupMockServer } from '../../test/mockServer.js';
import { maskEmail } from '../../utils/credentialMask.js';

/**
 * Batch 18e: the whole journey of a synthetic customer through the REAL screens, routes, services, transports and the per-user mock, in two distinct journeys, and the integration cases around it (session isolation, expiry,
 * reload, back and forward). It proves behaviour against the MOCK, not the real backend.
 *
 *   Journey A, the normal customer: Registration -> Login -> Device verification -> Onboarding. In the demo it goes on to an active account, with a marked draft of the terms; with a real backend it ends at the unavailable
 *   legal-content state (D-04) and does NOT complete onboarding.
 *   Journey B, an explicit synthetic FIXTURE: the test records the terms for ONE synthetic user on the (mock) server before the page opens. It is test coverage of the later steps, not the journey of a customer:
 *   the fixture is not reachable from any control, query parameter or exposed hook of the application.
 */
setupMockServer();
const FIRST_RENDER_WAIT = { timeout: 5000 }; // F-26: one local wait on the first assertion of a test
const PASSWORD = 'Synthetic-test-password-1'; // meets the registration form's strong-password checklist
const ANSWERS = { q1: 'B', q2: 'B', q3: 'B', q4: 'B', q5: 'B' };
const risk = '*/api/v1/risk-assessments';
const applications = '*/api/v1/applications';

let restoreLocks;
let requests;
const observe = ({ request }) => {
  requests.push({ path: new URL(request.url).pathname, method: request.method, headers: Object.fromEntries(request.headers.entries()) });
};
const hits = (method, path) => requests.filter((request) => request.method === method && request.path === path);
const posts = (path) => hits('POST', `/api/v1${path}`);
const store = () => useAuthStore.getState();

beforeEach(() => {
  resetAuthStoreForTests();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  localStorage.clear();
  sessionStorage.clear();
  restoreLocks = installLocks(createFakeLockManager());
  requests = [];
  server.events.on('request:start', observe);
});
afterEach(() => {
  server.events.removeListener('request:start', observe);
  resetAuthStoreForTests();
  restoreLocks();
  vi.unstubAllEnvs();
  localStorage.clear();
  sessionStorage.clear();
});

function NavProbe() {
  const navigate = useNavigate();
  return (
    <div>
      <button type="button" onClick={() => navigate(-1)}>uji-mundur</button>
      <button type="button" onClick={() => navigate(1)}>uji-maju</button>
      <button type="button" onClick={() => navigate('/onboarding')}>uji-onboarding</button>
    </div>
  );
}
function mount(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppProviders>
        <AppRoutes />
      </AppProviders>
      <LocationProbe />
      <NavProbe />
    </MemoryRouter>,
  );
}
const location = () => screen.getByTestId('location').textContent;

/** A customer made directly in the mock, with a REAL mock session (so the mock knows who asks). Terms and assessment are FIXTURES recorded by the test. */
function customer({ username = 'budi.sim_01', terms = false, assessment = false } = {}) {
  const user = mockAuth.createRegisteredUser({ username, email: `${username}@example.test`, password: PASSWORD });
  const session = mockAuth.createSession({ userId: user.userId, mfaVerified: true });
  const { token } = mockAuth.issueAccessToken(session.sessionId);
  if (terms) recordConsentFor(user.userId, { purposeCode: 'TERMS_ACCEPTANCE', version: 1, action: 'ACCEPT' });
  if (assessment) recordAssessmentFor(user.userId, { questionnaireVersion: 'SIM-RQ-3', answers: ANSWERS });
  return { profile: { ...mockAuth.toUserResponse(user), staffRoles: [] }, token, userId: user.userId };
}
function mountSignedIn(path, { profile, token }) {
  resetAuthStoreForTests();
  store().setSession(sessionOf(profile, { accessToken: token }));
  return mount(path);
}

/** Registration through the real form: the three fields, the agreement tick, "Buat akun", then (when the account is made) "Lanjut ke halaman masuk" in the window that says so. */
async function register(user, { name = 'budi.sim_01', mail = 'budi.sim@example.test', created = true } = {}) {
  await screen.findByRole('heading', { level: 1, name: 'Buat akun' }, FIRST_RENDER_WAIT);
  await user.type(screen.getByLabelText(/^Nama pengguna/), name);
  await user.type(screen.getByLabelText(/^Email/), mail);
  await user.type(screen.getByLabelText(/^Sandi/), PASSWORD);
  await user.click(screen.getByRole('checkbox', { name: /Saya menyetujui/ }));
  await user.click(screen.getByRole('button', { name: /^(Buat akun|Coba buat akun lagi)$/ }));
  if (created) await user.click(within(await screen.findByRole('dialog', { name: 'Akun Anda sudah siap' })).getByRole('button', { name: 'Lanjut ke halaman masuk' }));
}
async function signInOnLoginPage(user) {
  await user.type(await screen.findByLabelText(/^Sandi/), PASSWORD);
  await user.click(screen.getByRole('button', { name: 'Masuk' }));
}
async function enterCode(user) {
  await screen.findByRole('heading', { level: 1, name: 'Masukkan kode dari email' });
  await user.click(screen.getAllByLabelText(/^Digit \d dari 6$/)[0]);
  await user.paste(MOCK_ONLY_VERIFICATION_CODE);
  await user.click(screen.getByRole('button', { name: 'Verifikasi' }));
}
const radios = () => within(screen.getByRole('main')).getAllByRole('radio'); // the answers only: the ID/EN switch of the public header is a radio group too
async function answerAll(user) {
  for (let step = 1; step <= 5; step += 1) {
    await screen.findByText(`Pertanyaan ${step} dari 5`);
    await user.click(radios()[1]);
    if (step < 5) await user.click(screen.getByRole('button', { name: 'Lanjut' }));
  }
  await user.click(screen.getByRole('button', { name: 'Kirim jawaban' }));
}
const applyButton = () => screen.getByRole('button', { name: 'Ajukan akun simulasi' });
const applicationHeading = (options) => screen.findByRole('heading', { name: 'Ajukan akun simulasi' }, options);
const activeHeading = () => screen.findByRole('heading', { name: 'Akun simulasi Anda aktif' });

describe('Journey A: the normal customer UI (Registration -> Login -> Device verification -> Onboarding)', () => {
  it('in the demo: registers, signs in, agrees to the draft terms, answers the questions, applies, and lands on Beranda with an account of their own', async () => {
    const user = userEvent.setup();
    resetAuthStoreForTests();
    store().markAnonymous();
    mount('/register');
    await register(user);
    await signInOnLoginPage(user);
    await enterCode(user);
    await screen.findByRole('heading', { name: 'Baca dan setujui ketentuan' }, FIRST_RENDER_WAIT);
    await user.click(screen.getByRole('checkbox', { name: /Ketentuan Layanan \(draf\)/ }));
    await user.click(screen.getByRole('button', { name: 'Setujui dan lanjutkan' }));
    await answerAll(user);
    await applicationHeading();
    await user.click(applyButton());
    await activeHeading();
    await user.click(screen.getByRole('button', { name: 'Buka Beranda' }));
    await waitFor(() => expect(location()).toBe('/app'));
    for (const path of ['/auth/register', '/me/consents', '/risk-assessments', '/applications']) expect(posts(path), path).toHaveLength(1);
  }, 15_000); // the whole journey, typed and clicked: near the 5 s limit on a busy machine

  it('while no text is approved: registers without a session, signs in through the 202 code, and reaches the UNAVAILABLE legal-content state: onboarding is NOT completed', async () => {
    server.use(http.get('*/api/v1/legal', () => HttpResponse.json({ error: { code: 'LEGAL_TEXT_NOT_PUBLISHED', message: 'x' } }, { status: 404 })));
    const user = userEvent.setup();
    resetAuthStoreForTests();
    store().markAnonymous();
    mount('/register');
    await register(user);

    // 1. Registration: one public POST, no token, no session, no password anywhere
    await waitFor(() => expect(location()).toBe('/login'));
    expect(posts('/auth/register')).toHaveLength(1);
    expect(posts('/auth/register')[0].headers.authorization).toBeUndefined();
    expect(store()).toMatchObject({ status: 'anonymous', user: null, accessToken: null });
    expect(localStorage.length + sessionStorage.length).toBe(0);

    // 2. Login: the existing 202 path, device verification is NOT skipped
    await signInOnLoginPage(user);
    await screen.findByRole('heading', { level: 1, name: 'Masukkan kode dari email' });
    expect(location()).toBe('/verify-device');
    expect(store()).toMatchObject({ status: 'verificationRequired', user: null, accessToken: null });
    expect(hits('GET', '/api/v1/me')).toHaveLength(0);

    // 3. Device verification: the right code opens the session of the NEW user
    await enterCode(user);
    await waitFor(() => expect(store().status).toBe('authenticated'));
    expect(store().user).toMatchObject({ username: 'budi.sim_01', role: 'CUSTOMER', emailVerified: true });

    // 4. /app -> /onboarding (the server confirmed there is no account), and the consent step is BLOCKED
    expect(await screen.findByRole('heading', { name: 'Baca dan setujui ketentuan' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(location()).toBe('/onboarding');
    expect(screen.getByRole('button', { name: 'Setujui dan lanjutkan' })).toBeDisabled();
    expect(screen.getByText(/Isi ketentuan belum tersedia/)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByText('Sedang diisi')).toBeInTheDocument(); // step 1 only
    expect(screen.getAllByText('Belum dimulai')).toHaveLength(3);

    // nothing past the consent was read or written, and nothing was claimed
    expect(posts('/me/consents')).toEqual([]);
    expect(hits('GET', '/api/v1/risk-questionnaire')).toEqual([]);
    expect(hits('GET', '/api/v1/risk-assessments')).toEqual([]);
    expect(posts('/risk-assessments')).toEqual([]);
    expect(posts('/applications')).toEqual([]);
    expect(screen.queryByText(/Akun simulasi Anda aktif/)).not.toBeInTheDocument();
    expect(mockAuth.listRegisteredUsers()).toHaveLength(1);
    expect(listAssessmentsFor(store().user.userId)).toEqual([]);
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });

  it('the password never appears in an address, the router state or the store along the journey', async () => {
    const user = userEvent.setup();
    resetAuthStoreForTests();
    store().markAnonymous();
    mount('/register');
    await register(user);
    await waitFor(() => expect(location()).toBe('/login'));
    expect(location()).not.toContain(PASSWORD);
    await signInOnLoginPage(user);
    await enterCode(user);
    await waitFor(() => expect(store().status).toBe('authenticated'));
    expect(location()).not.toContain(PASSWORD);
    expect(JSON.stringify(store())).not.toContain(PASSWORD);
    expect(requests.filter((request) => request.path.includes(PASSWORD))).toEqual([]);
  });

  it('a registration whose answer was lost: "Belum pasti", NO second POST, and signing in works because the account exists', async () => {
    const user = userEvent.setup();
    resetAuthStoreForTests();
    store().markAnonymous();
    mockAuth.setRegistrationResponseLost(true);
    mount('/register');
    await register(user, { created: false });
    expect(await screen.findByText(/Status pendaftaran belum dapat dipastikan/)).toBeInTheDocument();
    expect(posts('/auth/register')).toHaveLength(1);
    expect(screen.getByLabelText(/^Sandi/)).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Buka halaman masuk' }));
    await waitFor(() => expect(location()).toBe('/login'));
    expect(screen.getByLabelText(/^Nama pengguna/)).toHaveValue('budi.sim_01');
    await signInOnLoginPage(user);
    await enterCode(user);
    await waitFor(() => expect(store().status).toBe('authenticated'));
    expect(posts('/auth/register')).toHaveLength(1);
  });

  it('a registration answered with a 5xx is also "belum pasti" (not "failed"), with one POST', async () => {
    const user = userEvent.setup();
    resetAuthStoreForTests();
    store().markAnonymous();
    server.use(http.post('*/api/v1/auth/register', () => HttpResponse.json({ error: { code: 'INTERNAL_ERROR', message: 'raw', details: [], requestId: 'r' } }, { status: 500 })));
    mount('/register');
    await register(user, { created: false });
    expect(await screen.findByText(/Status pendaftaran belum dapat dipastikan/)).toBeInTheDocument();
    expect(posts('/auth/register')).toHaveLength(1);
    expect(screen.queryByText(/gagal/i)).not.toBeInTheDocument();
  });

  it('a registration answered with something that is not a user is uncertain too (malformed), and a 429 keeps its wait', async () => {
    const user = userEvent.setup();
    resetAuthStoreForTests();
    store().markAnonymous();
    server.use(http.post('*/api/v1/auth/register', () => HttpResponse.json({ ok: true }, { status: 201 }), { once: true }));
    mount('/register');
    await register(user, { created: false });
    expect(await screen.findByText(/Status pendaftaran belum dapat dipastikan/)).toBeInTheDocument();
    server.use(http.post('*/api/v1/auth/register', () => HttpResponse.json({ error: { code: 'TOO_MANY_REQUESTS', message: 'raw', details: [], requestId: 'r' } }, { status: 429, headers: { 'Retry-After': '120' } }), { once: true }));
    await user.type(screen.getByLabelText(/^Sandi/), PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Coba buat akun lagi' }));
    expect(await screen.findByText(/Terlalu banyak percobaan\. Anda bisa mencoba lagi pukul/)).toBeInTheDocument();
    expect(posts('/auth/register')).toHaveLength(2); // the second was the customer's own act
  });
});

describe('long values on the way in (Batch 18e)', () => {
  it('a long e-mail address is masked and WRAPS on the verification page (it could overflow a 320 px screen), and the header of the onboarding shortens it', async () => {
    const user = userEvent.setup();
    resetAuthStoreForTests();
    store().markAnonymous();
    mount('/register');
    const longMail = 'budi.sim.dengan.alamat.email.yang.sangat.panjang.sekali@subdomain.example.test';
    await register(user, { mail: longMail });
    await waitFor(() => expect(location()).toBe('/login'));
    await signInOnLoginPage(user);
    const sentence = await screen.findByText(/Kami mengirim kode 6 digit ke b\*{3}@s\*{3}\.example\.test/);
    expect(sentence.className).toMatch(/break-words/);
    await enterCode(user);
    await waitFor(() => expect(store().status).toBe('authenticated'));
    const who = await screen.findByText(`Masuk sebagai ${maskEmail(longMail)}`, {}, FIRST_RENDER_WAIT); // masked: b***@s***.example.test
    expect(who).toHaveAttribute('title', maskEmail(longMail)); // the tooltip is masked too
    expect(who.className).toMatch(/truncate/);
  });
});

describe('Journey B: an explicit synthetic FIXTURE (the terms are recorded by the TEST); not a journey a new customer can take', () => {
  it('registers through the UI, then Risk -> Application -> Activation -> Dashboard, with the account owned by the new user', async () => {
    const user = userEvent.setup();
    resetAuthStoreForTests();
    store().markAnonymous();
    mount('/register');
    await register(user);
    await waitFor(() => expect(location()).toBe('/login'));
    await signInOnLoginPage(user);
    await screen.findByRole('heading', { level: 1, name: 'Masukkan kode dari email' });

    // THE FIXTURE: the test records the terms for this ONE synthetic user, on the mock server, before the onboarding page reads them
    const [synthetic] = mockAuth.listRegisteredUsers();
    recordConsentFor(synthetic.userId, { purposeCode: 'TERMS_ACCEPTANCE', version: 1, action: 'ACCEPT' });

    await enterCode(user);
    await waitFor(() => expect(store().status).toBe('authenticated'));
    expect(await screen.findByText('Pertanyaan 1 dari 5', {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(posts('/me/consents')).toEqual([]); // the UI recorded nothing

    await answerAll(user);
    await applicationHeading();
    await user.click(applyButton());
    expect(await activeHeading()).toBeInTheDocument();
    expect(screen.getByText('Run ke-1')).toBeInTheDocument();
    expect(await screen.findByText('Rp100.000.000,00')).toBeInTheDocument();
    expect(posts('/risk-assessments')).toHaveLength(1);
    expect(posts('/applications')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Buka Beranda' }));
    await waitFor(() => expect(location()).toBe('/app'));
    await screen.findByRole('navigation', { name: 'Navigasi utama' });
    await waitFor(() => expect(requests.some((request) => /\/api\/v1\/accounts\/\d+\/performance$/.test(request.path))).toBe(true));
    // the Beranda reads the new user's OWN account and shows its own figures, never the demo account
    const ownId = Number(requests.find((request) => /\/api\/v1\/accounts\/\d+\/performance$/.test(request.path)).path.match(/accounts\/(\d+)/)[1]);
    expect(ownId).not.toBe(1);
    expect(requests.some((request) => /\/api\/v1\/accounts\/1(\/|$)/.test(request.path))).toBe(false);
    expect(location()).toBe('/app'); // no loop back to /onboarding
    expect(mockAuth.listRegisteredUsers()).toHaveLength(1);
  });
});

describe('the onboarding state after the account exists (server-derived, no memory)', () => {
  it('reload after a SUCCESSFUL application: the page is rebuilt from the server, so the customer goes to /app (the activation screen belongs to the session that confirmed it)', async () => {
    const user = userEvent.setup();
    const made = customer({ terms: true, assessment: true });
    mountSignedIn('/onboarding', made);
    await applicationHeading(FIRST_RENDER_WAIT);
    await user.click(applyButton());
    await activeHeading();
    document.body.innerHTML = '';
    mountSignedIn('/onboarding', made);
    await waitFor(() => expect(location()).toBe('/app'), FIRST_RENDER_WAIT);
    expect(posts('/applications')).toHaveLength(1);
  });

  it('reload after an UNCERTAIN application that the server DID create: the customer goes to /app; nothing is sent again', async () => {
    const user = userEvent.setup();
    const made = customer({ terms: true, assessment: true });
    server.use(http.post(applications, ({ request }) => { submitApplicationFor(made.userId, { key: request.headers.get('idempotency-key'), body: {} }); return HttpResponse.error(); }));
    mountSignedIn('/onboarding', made);
    await applicationHeading(FIRST_RENDER_WAIT);
    await user.click(applyButton());
    await activeHeading(); // reconciled at once
    document.body.innerHTML = '';
    mountSignedIn('/onboarding', made);
    await waitFor(() => expect(location()).toBe('/app'), FIRST_RENDER_WAIT);
    expect(posts('/applications')).toHaveLength(1);
  });

  it('reload after an UNCERTAIN application that the server did NOT create: the intent (its key) is gone, the server shows nothing, so the application step is offered again: a KNOWN LIMITATION of the in-memory intent (D-08), not hidden', async () => {
    const user = userEvent.setup();
    const made = customer({ terms: true, assessment: true });
    server.use(http.post(applications, () => HttpResponse.error(), { once: true }));
    mountSignedIn('/onboarding', made);
    await applicationHeading(FIRST_RENDER_WAIT);
    await user.click(applyButton());
    await screen.findByText(/Belum dapat dipastikan apakah pengajuan Anda diterima/);
    document.body.innerHTML = '';
    mountSignedIn('/onboarding', made);
    await applicationHeading(FIRST_RENDER_WAIT);
    expect(applyButton()).toBeEnabled(); // the server holds nothing, so a new intent is legitimate
    await user.click(applyButton());
    await activeHeading();
    expect(posts('/applications')).toHaveLength(2);
    expect(posts('/applications')[0].headers['idempotency-key']).not.toBe(posts('/applications')[1].headers['idempotency-key']);
  });

  it('reload with a PENDING application: the pending state, derived from the server', async () => {
    const user = userEvent.setup();
    const made = customer({ terms: true, assessment: true });
    const { setApplicationReview } = await import('../../mocks/onboardingState.js');
    setApplicationReview(true);
    mountSignedIn('/onboarding', made);
    await applicationHeading(FIRST_RENDER_WAIT);
    await user.click(applyButton());
    await screen.findByRole('heading', { name: 'Pengajuan Anda belum diputuskan' });
    document.body.innerHTML = '';
    mountSignedIn('/onboarding', made);
    expect(await screen.findByRole('heading', { name: 'Pengajuan Anda belum diputuskan' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(screen.queryByText('Akun aktif')).not.toBeInTheDocument();
  });

  it('reload in the middle of the questionnaire: the unsent answers are gone (they live in memory only, D-06) and the questionnaire starts again', async () => {
    const user = userEvent.setup();
    const made = customer({ terms: true });
    mountSignedIn('/onboarding', made);
    await screen.findByText('Pertanyaan 1 dari 5', {}, FIRST_RENDER_WAIT);
    await user.click(radios()[2]);
    await user.click(screen.getByRole('button', { name: 'Lanjut' }));
    document.body.innerHTML = '';
    mountSignedIn('/onboarding', made);
    await screen.findByText('Pertanyaan 1 dari 5', {}, FIRST_RENDER_WAIT);
    expect(radios().filter((radio) => radio.checked)).toHaveLength(0);
    expect(posts('/risk-assessments')).toEqual([]);
  });

  it('back and forward after the account exists never loop: /onboarding sends the customer to /app each time, with a bounded number of reads', async () => {
    const user = userEvent.setup();
    const made = customer({ terms: true, assessment: true });
    mountSignedIn('/onboarding', made);
    await applicationHeading(FIRST_RENDER_WAIT);
    await user.click(applyButton());
    await user.click(await screen.findByRole('button', { name: 'Buka Beranda' }));
    await waitFor(() => expect(location()).toBe('/app'));
    await screen.findByRole('navigation', { name: 'Navigasi utama' });
    await user.click(screen.getByRole('button', { name: 'uji-onboarding' }));
    await waitFor(() => expect(location()).toBe('/app'));
    await user.click(screen.getByRole('button', { name: 'uji-mundur' }));
    await new Promise((resolve) => { setTimeout(resolve, 200); });
    expect(['/app', '/onboarding']).toContain(location());
    await user.click(screen.getByRole('button', { name: 'uji-maju' }));
    await new Promise((resolve) => { setTimeout(resolve, 200); });
    expect(location()).toBe('/app');
    expect(hits('GET', '/api/v1/accounts').length).toBeLessThan(12);
    expect(posts('/applications')).toHaveLength(1);
  });

  it('a customer who already has an account and opens /onboarding directly goes to /app, reading no consent', async () => {
    const made = customer({ terms: true, assessment: true });
    submitApplicationFor(made.userId, { key: '5f1c2b8e-8a39-4f4e-9d52-0c8a7a3f9b11', body: {} });
    mountSignedIn('/onboarding', made);
    await waitFor(() => expect(location()).toBe('/app'), FIRST_RENDER_WAIT);
    expect(hits('GET', '/api/v1/me/consents')).toEqual([]);
  });
});

describe('the session during the onboarding writes', () => {
  it('the session ends (401 SESSION_ENDED) while the risk answers are on the wire: nothing is drawn as recorded, the customer is taken to sign in, and nothing is sent again', async () => {
    const user = userEvent.setup();
    const made = customer({ terms: true });
    server.use(http.post(risk, () => HttpResponse.json({ error: { code: 'SESSION_ENDED', message: 'raw', details: [], requestId: 'r' } }, { status: 401 })));
    mountSignedIn('/onboarding', made);
    await screen.findByText('Pertanyaan 1 dari 5', {}, FIRST_RENDER_WAIT);
    await answerAll(user);
    await waitFor(() => expect(store().status).not.toBe('authenticated'), { timeout: 5000 });
    expect(screen.queryByText(/Profil risiko Anda tercatat/)).not.toBeInTheDocument();
    expect(posts('/risk-assessments')).toHaveLength(1);
    expect(listAssessmentsFor(made.userId)).toEqual([]);
  });

  it('the session ends (401 SESSION_ENDED) while the application is on the wire: no "active account", no second POST, no key carried to the next session', async () => {
    const user = userEvent.setup();
    const made = customer({ terms: true, assessment: true });
    server.use(http.post(applications, () => HttpResponse.json({ error: { code: 'SESSION_ENDED', message: 'raw', details: [], requestId: 'r' } }, { status: 401 })));
    mountSignedIn('/onboarding', made);
    await applicationHeading(FIRST_RENDER_WAIT);
    await user.click(applyButton());
    await waitFor(() => expect(store().status).not.toBe('authenticated'), { timeout: 5000 });
    expect(screen.queryByRole('heading', { name: 'Akun simulasi Anda aktif' })).not.toBeInTheDocument();
    expect(posts('/applications')).toHaveLength(1);
  });

  it('logout while the application is on the wire, then ANOTHER customer signs in: the late answer is not applied to the new customer', async () => {
    const user = userEvent.setup();
    const first = customer({ username: 'first_one', terms: true, assessment: true });
    const started = Promise.withResolvers();
    const gate = Promise.withResolvers();
    server.use(http.post(applications, async ({ request }) => {
      started.resolve();
      await gate.promise;
      submitApplicationFor(first.userId, { key: request.headers.get('idempotency-key'), body: {} });
    }));
    mountSignedIn('/onboarding', first);
    await applicationHeading(FIRST_RENDER_WAIT);
    await user.click(applyButton());
    await started.promise;
    const second = customer({ username: 'second_one', terms: false });
    act(() => { store().setSession(sessionOf(second.profile, { accessToken: second.token })); });
    gate.resolve();
    await new Promise((resolve) => { setTimeout(resolve, 200); });
    expect(await screen.findByRole('heading', { name: 'Baca dan setujui ketentuan' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Akun simulasi Anda aktif' })).not.toBeInTheDocument();
    expect(mockAuth.getMockUser(second.userId).username).toBe('second_one');
  });

  it('signing out and in as another customer shows that customer\'s own onboarding, not the previous one\'s', async () => {
    const first = customer({ username: 'first_one', terms: true, assessment: true });
    mountSignedIn('/onboarding', first);
    await applicationHeading(FIRST_RENDER_WAIT);
    const second = customer({ username: 'second_one', terms: true });
    act(() => { store().setSession(sessionOf(second.profile, { accessToken: second.token })); });
    expect(await screen.findByText('Pertanyaan 1 dari 5')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Ajukan akun simulasi' })).not.toBeInTheDocument();
  });
});

describe('the edges of the activation', () => {
  it('the account has NO run metadata: no "Run" row, no invented run number, and the cash says it needs a run (never loads for ever)', async () => {
    const user = userEvent.setup();
    const made = customer({ terms: true, assessment: true });
    let created = false; // the server's lists show the account only after the application was made
    server.use(http.get('*/api/v1/accounts', ({ request }) => {
      if (!created || new URL(request.url).pathname !== '/api/v1/accounts') return undefined;
      return HttpResponse.json({ data: [{ accountId: 301, label: 'Akun Simulasi', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', createdAt: '2026-12-18T03:00:00Z', activeRun: null }] });
    }));
    server.use(http.post(applications, () => {
      created = true;
      return HttpResponse.json({
      applicationId: 201, applicationNumber: 'APP-1', mode: 'DEMO', status: 'APPROVED', submittedAt: '2026-12-18T03:00:00Z', decisionAt: '2026-12-18T03:00:00Z', decisionReason: null, accountId: 301, createdAt: '2026-12-18T03:00:00Z',
      riskAssessment: null, account: { accountId: 301, label: 'Akun Simulasi', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', createdAt: '2026-12-18T03:00:00Z', activeRun: null, startingCash: '100000000.00' },
    }, { status: 201 });
    }));
    server.use(http.get(applications, () => (created ? HttpResponse.json({ data: [{ applicationId: 201, applicationNumber: 'APP-1', mode: 'DEMO', status: 'APPROVED', submittedAt: '2026-12-18T03:00:00Z', decisionAt: '2026-12-18T03:00:00Z', decisionReason: null, accountId: 301, createdAt: '2026-12-18T03:00:00Z', riskAssessment: null }] }) : undefined)));
    mountSignedIn('/onboarding', made);
    await applicationHeading(FIRST_RENDER_WAIT);
    await user.click(applyButton());
    expect(await activeHeading()).toBeInTheDocument();
    expect(screen.queryByText(/^Run ke-/)).not.toBeInTheDocument();
    expect(screen.getByText(/Kas belum dapat dibaca: akun ini belum punya run aktif/)).toBeInTheDocument();
    expect(screen.getByRole('main')).not.toHaveTextContent(/Rp\s?\d/);
    expect(requests.some((request) => /accounts\/\d+\/cash$/.test(request.path))).toBe(false);
  });

  it('a long account label wraps instead of overflowing, and the label shown is the server\'s', async () => {
    const user = userEvent.setup();
    const made = customer({ terms: true, assessment: true });
    const label = 'A'.repeat(80);
    mountSignedIn('/onboarding', made);
    await applicationHeading(FIRST_RENDER_WAIT);
    await user.type(screen.getByLabelText(/Nama akun/), label);
    await user.click(applyButton());
    const shown = await screen.findByText(label);
    expect(shown.className).toMatch(/break-all|break-words/);
  });

  it('a very large amount from the server is shown as the server gave it, wrapped on small screens', async () => {
    const user = userEvent.setup();
    const made = customer({ terms: true, assessment: true });
    server.use(http.get(/\/api\/v1\/accounts\/\d+\/cash$/, () => HttpResponse.json({ accountId: 1, paperRunId: 1, runStatus: 'ACTIVE', currency: 'IDR', settledCash: '9999999999999.00', reservedForBuyOrders: '0.00', unsettledBuyPayables: '0.00', unsettledSellReceivables: '0.00', pendingWithdrawals: '0.00', buyingPower: '9999999999999.00', withdrawableCash: '9999999999999.00', asOf: '2026-12-18T03:00:00Z' })));
    mountSignedIn('/onboarding', made);
    await applicationHeading(FIRST_RENDER_WAIT);
    await user.click(applyButton());
    const money = await screen.findByText('Rp9.999.999.999.999,00');
    expect(money.parentElement.className).toMatch(/break-all/);
  });

  it('the customer navigates away during the activation and comes back: the server says the account exists, so /app', async () => {
    const user = userEvent.setup();
    const made = customer({ terms: true, assessment: true });
    mountSignedIn('/onboarding', made);
    await applicationHeading(FIRST_RENDER_WAIT);
    await user.click(applyButton());
    await activeHeading();
    await user.click(screen.getByRole('link', { name: 'BIONS, ke halaman awal' }));
    await waitFor(() => expect(location()).toBe('/'));
    await user.click(screen.getByRole('button', { name: 'uji-onboarding' }));
    await waitFor(() => expect(location()).toBe('/app'));
    expect(posts('/applications')).toHaveLength(1);
  });
});

describe('while no text is approved the acceptance cannot be switched on (D-04), whatever the address or the page', () => {
  beforeEach(() => {
    server.use(http.get('*/api/v1/legal', () => HttpResponse.json({ error: { code: 'LEGAL_TEXT_NOT_PUBLISHED', message: 'x' } }, { status: 404 })));
  });
  it.each([
    '/onboarding?konten=tersedia&terms=1&accept=1&bypass=1&fixture=1&debug=1#accept',
    '/onboarding?content=%7B%22title%22%3A%22x%22%2C%22text%22%3A%22y%22%7D',
  ])('%s: the acceptance stays disabled and nothing is recorded', async (path) => {
    const made = customer({ terms: false });
    mountSignedIn(path, made);
    await screen.findByRole('heading', { name: 'Baca dan setujui ketentuan' }, FIRST_RENDER_WAIT);
    expect(screen.getByRole('button', { name: 'Setujui dan lanjutkan' })).toBeDisabled();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(posts('/me/consents')).toEqual([]);
    expect(window.bionsMock).toBeUndefined(); // the page exposes no test hook
  });
});
