// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app/providers.jsx';
import { AppRoutes } from '../../app/routes.jsx';
import * as mockAuth from '../../mocks/auth/index.js';
import { server } from '../../mocks/server.js';
import { resolveSupportCaseFor, seedSupportCasesFor, setSupportResponseLost } from '../../mocks/supportState.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER, sessionOf } from '../../test/authFixtures.js';
import { LocationProbe } from '../../test/LocationProbe.jsx';
import { setupMockServer } from '../../test/mockServer.js';

/**
 * Batch 19c: opening a case and replying, through the REAL screens, route tree, guard, hooks, the Support write transport (allowlist, generation, replay never) and the PER-USER MOCK API. jsdom evidence, not a browser, and NOT the real
 * backend: the lost answers, the 5xx and the malformed answers are made with server.use() overrides and the test hook of the mock state (TEST MECHANISMS), not something the real server is known to do.
 */
setupMockServer();
const FIRST_RENDER_WAIT = { timeout: 5000 }; // F-26: one local wait on the first assertion of a test
const PASSWORD = 'synthetic-test-password-one';
const SUBJECT = 'Order saya belum terisi';
const MESSAGE = 'Kenapa order saya belum terisi sejak pagi?';

let requests;
const observe = ({ request }) => {
  const url = new URL(request.url);
  requests.push({ method: request.method, path: url.pathname.replace('/api/v1', ''), search: url.search, authorization: request.headers.get('Authorization'), headers: Object.fromEntries(request.headers.entries()) });
};
const supportRequests = () => requests.filter((request) => request.path.startsWith('/support'));
const posts = () => supportRequests().filter((request) => request.method === 'POST');
const reads = (path) => supportRequests().filter((request) => request.method === 'GET' && request.path === path);
const location = () => screen.getByTestId('location').textContent;
const main = () => screen.getByRole('main');

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  localStorage.clear();
  sessionStorage.clear();
  requests = [];
  server.events.on('request:start', observe);
});
afterEach(() => {
  server.events.removeListener('request:start', observe);
  setSupportResponseLost(false);
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.unstubAllEnvs();
});

function callerOf(userId, profile) {
  const session = mockAuth.createSession({ userId, mfaVerified: true });
  const { token } = mockAuth.issueAccessToken(session.sessionId);
  return { profile, token, userId };
}
const demo = () => callerOf(1, CUSTOMER);
function registered(username = 'budi.sim_01') {
  const user = mockAuth.createRegisteredUser({ username, email: `${username}@example.test`, password: PASSWORD });
  return callerOf(user.userId, { ...mockAuth.toUserResponse(user), staffRoles: [] });
}
function open(path, { profile, token }) {
  useAuthStore.getState().setSession(sessionOf(profile, { accessToken: token }));
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppProviders>
        <AppRoutes />
      </AppProviders>
      <LocationProbe />
    </MemoryRouter>,
  );
}
const aCase = (caseId, extra = {}) => ({
  caseId,
  caseNumber: `SUP-20261201-TEST${String(caseId).padStart(2, '0')}`,
  subject: `Pertanyaan sintetis ${caseId}`,
  category: 'OTHER',
  priority: 'NORMAL',
  status: 'OPEN',
  orderId: null,
  paperTransferId: null,
  openedAt: '2026-12-01T00:00:00Z',
  firstResponseDueAt: null,
  firstRespondedAt: null,
  resolvedAt: null,
  messages: [{ messageId: caseId, authorType: 'CUSTOMER', body: `Isi pesan ${caseId}`, createdAt: '2026-12-01T00:00:00Z' }],
  ...extra,
});
const ERR = (status, code) => HttpResponse.json({ error: { code, message: 'raw server text', details: [], requestId: 'r-1' } }, { status });

const form = () => screen.getByRole('form', { name: 'Kirim pertanyaan' });
const field = (name) => within(form()).getByLabelText(name);
const sendButton = () => within(form()).getByRole('button', { name: /^(Kirim pertanyaan|Mengirim)/ });
/** Fills the form (the long text with fireEvent: typing 4,000 characters one by one is not what is tested). */
function fill({ topic = 'TRADING', subject = SUBJECT, message = MESSAGE } = {}) {
  fireEvent.change(field(/Topik/), { target: { value: topic } });
  fireEvent.change(field(/Judul/), { target: { value: subject } });
  fireEvent.change(field(/Pesan/), { target: { value: message } });
}
async function openSupport(caller = registered()) {
  const view = open('/app/support', caller);
  await screen.findByRole('form', { name: 'Kirim pertanyaan' }, FIRST_RENDER_WAIT);
  await screen.findByText('Belum ada pertanyaan').catch(() => undefined);
  return { ...view, caller };
}

describe('opening a case: the happy path', () => {
  it('ONE POST with exactly subject, category and message (as typed, not changed), no header of its own, then the verified case page', async () => {
    const user = userEvent.setup();
    const { caller } = await openSupport();
    fill({ subject: '  Order saya   belum terisi  ', message: '  Baris satu\n\nBaris dua  ' });
    await user.click(sendButton());
    expect(await screen.findByRole('heading', { level: 1, name: /Order saya/ })).toBeInTheDocument();
    expect(location()).toBe('/app/support/3');
    expect(posts()).toHaveLength(1);
    expect(posts()[0]).toMatchObject({ path: '/support/cases', authorization: `Bearer ${caller.token}` });
    expect(posts()[0].headers['idempotency-key']).toBeUndefined();
    expect(main()).toHaveTextContent('Menunggu tim'); // OPEN
    expect(main()).toHaveTextContent('Order dan perdagangan');
    expect(screen.getByRole('form', { name: 'Balas' })).toBeInTheDocument();
  });

  it('the request body is the typed text, byte for byte (checked on the wire)', async () => {
    const user = userEvent.setup();
    let body;
    server.use(http.post('*/api/v1/support/cases', async ({ request }) => { body = await request.clone().json(); return undefined; }));
    await openSupport();
    fill({ topic: 'OTHER', subject: '  Judul   dengan spasi  ', message: '  isi\r\n\r\n\r\n\r\npesan  ' });
    await user.click(sendButton());
    await screen.findByRole('heading', { level: 1 });
    expect(body.message).toBe('  isi\n\n\n\npesan  '); // a textarea hands over \n; the app changes nothing else (no trim, no collapse)
    expect(Object.keys(body).sort()).toEqual(['category', 'message', 'subject']);
    expect(body.subject).toBe('  Judul   dengan spasi  ');
  });

  it('a case made for the customer shows in the list when they come back, and the new case is the newest', async () => {
    const user = userEvent.setup();
    await openSupport(demo());
    fill();
    await user.click(sendButton());
    await screen.findByRole('heading', { level: 1, name: SUBJECT });
    await user.click(screen.getByRole('link', { name: '← Kembali ke Bantuan' }));
    const list = await screen.findByRole('list', { name: /Pertanyaan saya/ });
    expect(within(list).getAllByRole('article')[0]).toHaveTextContent(SUBJECT);
    expect(within(list).getAllByRole('article')).toHaveLength(3);
  });

  it('no draft reaches the address or browser storage while it is typed or sent', async () => {
    const user = userEvent.setup();
    await openSupport();
    fill();
    expect(location()).toBe('/app/support');
    expect(localStorage.length + sessionStorage.length).toBe(0);
    await user.click(sendButton());
    await screen.findByRole('heading', { level: 1, name: SUBJECT });
    expect(location()).not.toContain('Order');
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });
});

describe('opening a case: the check, the fields, duplicate sends', () => {
  it('a refused check names every field, sends NOTHING, keeps what was typed and moves focus to the first problem; typing clears that field\'s message', async () => {
    const user = userEvent.setup();
    await openSupport();
    fireEvent.change(field(/Judul/), { target: { value: 'abc' } });
    await user.click(sendButton());
    expect(await within(form()).findByText('Pilih topik pertanyaan.')).toBeInTheDocument();
    expect(within(form()).getByText('Judul minimal 5 karakter.')).toBeInTheDocument();
    expect(within(form()).getByText('Tulis pesan Anda.')).toBeInTheDocument();
    expect(field(/Topik/)).toHaveFocus();
    expect(field(/Judul/)).toHaveValue('abc');
    expect(field(/Judul/)).toHaveAttribute('aria-invalid', 'true');
    expect(posts()).toEqual([]);
    await user.type(field(/Judul/), 'de');
    expect(within(form()).queryByText('Judul minimal 5 karakter.')).not.toBeInTheDocument();
  });

  it('too long: a subject of 401 characters, a message of 4,001, and a message that is short in characters but over 4,000 BYTES (emoji) are refused with their own words', async () => {
    const user = userEvent.setup();
    await openSupport();
    fill({ subject: 'x'.repeat(401), message: 'y'.repeat(4001) });
    await user.click(sendButton());
    expect(await within(form()).findByText(/Judul terlalu panjang/)).toBeInTheDocument();
    expect(within(form()).getByText(/Pesan terlalu panjang/)).toBeInTheDocument();
    fill({ subject: 'x'.repeat(400), message: '😀'.repeat(1001) });
    await user.click(sendButton());
    expect(await within(form()).findByText(/Pesan terlalu panjang/)).toBeInTheDocument();
    expect(within(form()).queryByText(/Judul terlalu panjang/)).not.toBeInTheDocument();
    expect(posts()).toEqual([]);
  });

  it('DOUBLE submit: two clicks and an Enter while one is on the wire send ONE POST and make ONE case; the fields and the button wait (aria-busy)', async () => {
    const user = userEvent.setup();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    server.use(http.post('*/api/v1/support/cases', async () => { await gate; return undefined; }));
    await openSupport();
    fill();
    const button = sendButton();
    await user.click(button);
    await user.click(button);
    fireEvent.submit(form());
    await user.type(field(/Judul/), '!').catch(() => undefined);
    expect(form()).toHaveAttribute('aria-busy', 'true');
    expect(field(/Judul/)).toBeDisabled();
    expect(screen.getByRole('button', { name: /Mengirim/ })).toHaveAttribute('aria-busy', 'true');
    release();
    await screen.findByRole('heading', { level: 1, name: SUBJECT });
    expect(posts()).toHaveLength(1);
    const user2 = userEvent.setup();
    await user2.click(screen.getByRole('link', { name: '← Kembali ke Bantuan' }));
    expect(await screen.findAllByRole('article')).toHaveLength(1);
  });

  it('the ordinary failures are CERTAIN and keep the draft: 409 limit (understandable words, nothing closed for the customer), 400, 403, 404, 429', async () => {
    const user = userEvent.setup();
    await openSupport();
    fill();
    const cases = [
      [() => ERR(409, 'TOO_MANY_OPEN_CASES'), /Anda sudah punya 5 pertanyaan yang belum selesai/],
      [() => ERR(400, 'VALIDATION_FAILED'), /Isian belum diterima server/],
      [() => ERR(403, 'CUSTOMERS_ONLY'), /tidak dapat mengirim pertanyaan/],
      [() => ERR(404, 'ORDER_NOT_FOUND'), /data terkait tidak ditemukan/],
      [() => ERR(429, 'TOO_MANY_REQUESTS'), /Terlalu banyak permintaan/],
    ];
    for (const [answer, words] of cases) {
      server.use(http.post('*/api/v1/support/cases', () => answer(), { once: true }));
      await user.click(sendButton());
      expect(await within(form()).findByText(words)).toBeInTheDocument();
      expect(field(/Judul/)).toHaveValue(SUBJECT);
      expect(field(/Pesan/)).toHaveValue(MESSAGE);
      expect(within(form()).queryByRole('button', { name: 'Periksa daftar pertanyaan' })).not.toBeInTheDocument();
      expect(location()).toBe('/app/support');
    }
    expect(document.body).not.toHaveTextContent('raw server text');
  });

  it('the real limit of the mock: after five open cases the sixth is refused in words, and a case of the list is not closed by it', async () => {
    const user = userEvent.setup();
    const made = registered('five_cases');
    seedSupportCasesFor(made.userId, Array.from({ length: 5 }, (_, index) => aCase(index + 1)));
    await openSupport(made);
    fill();
    await user.click(sendButton());
    expect(await within(form()).findByText(/Anda sudah punya 5 pertanyaan yang belum selesai/)).toBeInTheDocument();
    expect(await screen.findAllByRole('article')).toHaveLength(5);
    expect(main()).not.toHaveTextContent('Selesai');
  });
});

describe('opening a case: a write that was not answered (D-S3: no replay, honest uncertainty)', () => {
  it('a 503: "belum dapat dipastikan", the draft stays, NOTHING is sent again, no navigation, and "Kirim" waits for a check', async () => {
    const user = userEvent.setup();
    server.use(http.post('*/api/v1/support/cases', () => ERR(503, 'DATABASE_BUSY')));
    await openSupport();
    fill();
    await user.click(sendButton());
    const alert = await within(form()).findByRole('alert');
    expect(alert).toHaveTextContent('Status pengiriman pertanyaan belum dapat dipastikan. Periksa daftar pertanyaan sebelum mencoba mengirim kembali.');
    expect(alert).toHaveTextContent('pertanyaan ganda');
    expect(field(/Judul/)).toHaveValue(SUBJECT);
    expect(field(/Pesan/)).toHaveValue(MESSAGE);
    expect(posts()).toHaveLength(1);
    expect(location()).toBe('/app/support');
    expect(sendButton()).toBeDisabled();
    expect(sendButton()).toHaveAccessibleDescription('Periksa daftar pertanyaan dulu sebelum mengirim lagi.');
    fireEvent.submit(form());
    await act(async () => { await delay(100); });
    expect(posts()).toHaveLength(1);
    expect(document.body).not.toHaveTextContent('raw server text');
  });

  it('a LOST answer after the server kept the case: the check finds a case that MAY be it, says that it is not proof, and does NOT open it; the customer chooses to open it', async () => {
    const user = userEvent.setup();
    const { caller } = await openSupport();
    setSupportResponseLost(true);
    fill();
    await user.click(sendButton());
    expect(await within(form()).findByRole('alert')).toHaveTextContent('belum dapat dipastikan');
    setSupportResponseLost(false);
    await user.click(within(form()).getByRole('button', { name: 'Periksa daftar pertanyaan' }));
    const status = await within(form()).findByRole('status');
    expect(status).toHaveTextContent('mirip dengan yang Anda kirim');
    expect(status).toHaveTextContent('belum tentu kiriman ini');
    expect(location()).toBe('/app/support'); // nothing was opened for the customer
    expect(posts()).toHaveLength(1);
    expect(reads('/support/cases').length).toBeGreaterThanOrEqual(2);
    expect(reads('/support/cases').every((request) => request.authorization === `Bearer ${caller.token}`)).toBe(true);
    expect(field(/Judul/)).toHaveValue(SUBJECT); // the draft is still there
    const link = within(status).getByRole('link', { name: /Buka SUP-/ });
    await user.click(link);
    expect(await screen.findByRole('heading', { level: 1, name: SUBJECT })).toBeInTheDocument();
    expect(location()).toBe('/app/support/3');
  });

  it('the check finds NOTHING that matches (the server did not keep it): it says that this proves nothing, and then sending again is the customer\'s decision (a second POST)', async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(http.post('*/api/v1/support/cases', () => { calls += 1; return calls === 1 ? ERR(500, 'INTERNAL_ERROR') : undefined; }));
    await openSupport();
    fill();
    await user.click(sendButton());
    await within(form()).findByRole('alert');
    await user.click(within(form()).getByRole('button', { name: 'Periksa daftar pertanyaan' }));
    expect(await within(form()).findByText(/belum membuktikan bahwa pertanyaan tidak tersimpan/)).toBeInTheDocument();
    expect(sendButton()).toBeEnabled();
    await user.click(sendButton());
    expect(await screen.findByRole('heading', { level: 1, name: SUBJECT })).toBeInTheDocument();
    expect(posts()).toHaveLength(2); // by the customer's own act, never by the app
  });

  it('a case with the same words that is NOT recent, another topic or already finished is NOT offered as a candidate', async () => {
    const user = userEvent.setup();
    const made = registered('not_candidates');
    seedSupportCasesFor(made.userId, [
      aCase(1, { subject: SUBJECT, category: 'TRADING', status: 'RESOLVED', openedAt: '2026-12-10T07:06:00Z' }),
      aCase(2, { subject: SUBJECT, category: 'ACCOUNT', openedAt: '2026-12-10T07:06:00Z' }),
      aCase(3, { subject: SUBJECT, category: 'TRADING', openedAt: '2025-01-01T00:00:00Z' }),
    ]);
    server.use(http.post('*/api/v1/support/cases', () => ERR(502, 'BAD_GATEWAY')));
    await openSupport(made);
    fill();
    await user.click(sendButton());
    await within(form()).findByRole('alert');
    await user.click(within(form()).getByRole('button', { name: 'Periksa daftar pertanyaan' }));
    expect(await within(form()).findByText(/Tidak ada pertanyaan yang cocok/)).toBeInTheDocument();
    expect(within(form()).queryByRole('link')).not.toBeInTheDocument();
  });

  it('a MALFORMED 201 (a case with the wrong topic, or no body) is treated as unclear, not as success: no navigation', async () => {
    const user = userEvent.setup();
    server.use(http.post('*/api/v1/support/cases', () => HttpResponse.json({ ...aCase(8), caseNumber: 'SUP-20261210-ABC234', category: 'ACCOUNT', messages: undefined }, { status: 201 })));
    await openSupport();
    fill({ topic: 'TRADING' });
    await user.click(sendButton());
    expect(await within(form()).findByRole('alert')).toHaveTextContent('belum dapat dipastikan');
    expect(location()).toBe('/app/support');
    expect(posts()).toHaveLength(1);
  });

  it('"Buang draf" is the explicit way to drop it: the form is empty again, and nothing was sent', async () => {
    const user = userEvent.setup();
    server.use(http.post('*/api/v1/support/cases', () => ERR(504, 'GATEWAY_TIMEOUT')));
    await openSupport();
    fill();
    await user.click(sendButton());
    await within(form()).findByRole('alert');
    await user.click(within(form()).getByRole('button', { name: 'Buang draf' }));
    expect(field(/Judul/)).toHaveValue('');
    expect(field(/Pesan/)).toHaveValue('');
    expect(within(form()).queryByRole('alert')).not.toBeInTheDocument();
    expect(posts()).toHaveLength(1);
  });

  it('a check that itself fails keeps the status unclear and still lets the customer decide', async () => {
    const user = userEvent.setup();
    server.use(http.post('*/api/v1/support/cases', () => ERR(503, 'DATABASE_BUSY')));
    await openSupport();
    fill();
    await user.click(sendButton());
    await within(form()).findByRole('alert');
    server.use(http.get('*/api/v1/support/cases', () => ERR(500, 'INTERNAL_ERROR')));
    await user.click(within(form()).getByRole('button', { name: 'Periksa daftar pertanyaan' }));
    expect(await within(form()).findByText(/Daftar belum dapat dimuat/)).toBeInTheDocument();
    expect(sendButton()).toBeEnabled();
  });
});

describe('opening a case: session isolation', () => {
  it('logout while the POST is on the wire: the answer is NOT applied (no navigation, no case page), and the next user sees an EMPTY form', async () => {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    server.use(http.post('*/api/v1/support/cases', async () => { await gate; return undefined; }));
    const user = userEvent.setup();
    await openSupport(registered('first_user'));
    fill();
    await user.click(sendButton());
    expect(form()).toHaveAttribute('aria-busy', 'true');
    const next = registered('second_user');
    act(() => {
      useAuthStore.getState().clearSession();
      useAuthStore.getState().setSession(sessionOf(next.profile, { accessToken: next.token }));
    });
    release();
    await act(async () => { await delay(100); });
    expect(location()).toBe('/app/support');
    expect(document.body).not.toHaveTextContent(SUBJECT);
    expect(field(/Judul/)).toHaveValue('');
    expect(field(/Pesan/)).toHaveValue('');
    expect(form()).not.toHaveAttribute('aria-busy');
    expect(await screen.findByText('Belum ada pertanyaan')).toBeInTheDocument();
  });

  it('a draft typed by user A is not carried to user B', async () => {
    await openSupport(registered('draft_a'));
    fill();
    const b = registered('draft_b');
    act(() => {
      useAuthStore.getState().clearSession();
      useAuthStore.getState().setSession(sessionOf(b.profile, { accessToken: b.token }));
    });
    expect(field(/Judul/)).toHaveValue('');
    expect(field(/Pesan/)).toHaveValue('');
    expect(field(/Topik/)).toHaveValue('');
  });

  it('an unclear outcome of user A is not shown to user B (neither the alert nor the check)', async () => {
    const user = userEvent.setup();
    server.use(http.post('*/api/v1/support/cases', () => ERR(503, 'DATABASE_BUSY')));
    await openSupport(registered('unclear_a'));
    fill();
    await user.click(sendButton());
    await within(form()).findByRole('alert');
    const b = registered('unclear_b');
    act(() => {
      useAuthStore.getState().clearSession();
      useAuthStore.getState().setSession(sessionOf(b.profile, { accessToken: b.token }));
    });
    expect(within(form()).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(form()).queryByRole('button', { name: 'Periksa daftar pertanyaan' })).not.toBeInTheDocument();
  });

  it('leaving the page while the POST is on the wire does not break anything when the answer arrives', async () => {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    server.use(http.post('*/api/v1/support/cases', async () => { await gate; return undefined; }));
    const user = userEvent.setup();
    const view = await openSupport();
    fill();
    await user.click(sendButton());
    view.unmount();
    release();
    await act(async () => { await delay(100); });
    expect(posts()).toHaveLength(1);
  });

  it('an EXPIRED token: nothing is created, no case page opens', async () => {
    const user = userEvent.setup();
    const made = registered('expiring');
    await openSupport(made);
    fill();
    mockAuth.authClock.advance(2 * 60 * 60 * 1000);
    await user.click(sendButton());
    await act(async () => { await delay(300); });
    expect(location()).not.toMatch(/^\/app\/support\/\d/);
    expect(document.body).not.toHaveTextContent('raw server text');
  });
});

describe('replying', () => {
  const textbox = () => within(screen.getByRole('form', { name: 'Balas' })).getByRole('textbox', { name: /Balasan Anda/ });
  const replyButton = () => within(screen.getByRole('form', { name: 'Balas' })).getByRole('button', { name: /^(Kirim balasan|Mengirim)/ });
  async function openCase(id = 2, caller = demo()) {
    const view = open(`/app/support/${id}`, caller);
    await screen.findByRole('heading', { level: 1 }, FIRST_RENDER_WAIT);
    await waitFor(() => expect(screen.queryByRole('heading', { level: 1, name: 'Detail pertanyaan' })).not.toBeInTheDocument());
    return view;
  }

  it('an ASSIGNED case takes a reply: ONE POST with exactly { body }, the thread is READ again (server data, not a made-up message), the box is cleared and the result is said in words', async () => {
    const user = userEvent.setup();
    let sent;
    server.use(http.post('*/api/v1/support/cases/2/messages', async ({ request }) => { sent = await request.clone().json(); return undefined; }));
    await openCase();
    expect(reads('/support/cases/2')).toHaveLength(1);
    await user.type(textbox(), 'Saya sudah mencoba lagi, masalahnya masih ada.');
    await user.click(replyButton());
    expect(await screen.findByText('Balasan terkirim. Bila belum tampil di percakapan, pakai "Muat ulang percakapan".')).toBeInTheDocument();
    expect(sent).toEqual({ body: 'Saya sudah mencoba lagi, masalahnya masih ada.' });
    expect(posts()).toHaveLength(1);
    expect(posts()[0].path).toBe('/support/cases/2/messages');
    expect(posts()[0].headers['idempotency-key']).toBeUndefined();
    await waitFor(() => expect(reads('/support/cases/2').length).toBeGreaterThanOrEqual(2));
    const articles = await within(screen.getByRole('list', { name: /Riwayat pesan/ })).findAllByRole('article');
    expect(articles).toHaveLength(5);
    expect(articles.at(-1)).toHaveTextContent('Saya sudah mencoba lagi, masalahnya masih ada.');
    expect(articles.at(-1)).toHaveAttribute('aria-label', 'Pesan dari Anda');
    expect(textbox()).toHaveValue('');
  });

  it('a RESOLVED case shows NO reply form and no way to reply, close or reopen; a notice says why; and nothing can be sent', async () => {
    await openCase(1);
    expect(screen.queryByRole('form', { name: 'Balas' })).not.toBeInTheDocument();
    expect(main()).toHaveTextContent('Pertanyaan yang sudah selesai tidak menerima balasan baru.');
    expect(within(main()).queryAllByRole('textbox')).toEqual([]);
    expect(within(main()).queryByRole('button', { name: /tutup|buka kembali|prioritas|hapus|lampir|unggah|kirim balasan/i })).not.toBeInTheDocument();
    expect(posts()).toEqual([]);
  });

  it('DOUBLE submit: two clicks and an Enter send ONE POST; one message is added', async () => {
    const user = userEvent.setup();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    server.use(http.post('*/api/v1/support/cases/2/messages', async () => { await gate; return undefined; }));
    await openCase();
    await user.type(textbox(), 'Satu balasan saja');
    const button = replyButton();
    await user.click(button);
    await user.click(button);
    fireEvent.submit(screen.getByRole('form', { name: 'Balas' }));
    expect(textbox()).toBeDisabled();
    release();
    await screen.findByText('Balasan terkirim. Bila belum tampil di percakapan, pakai "Muat ulang percakapan".');
    expect(posts()).toHaveLength(1);
    const articles = await within(screen.getByRole('list', { name: /Riwayat pesan/ })).findAllByRole('article');
    expect(articles.filter((item) => item.textContent.includes('Satu balasan saja'))).toHaveLength(1);
  });

  it('an empty or blank or too long reply is refused with words, sends nothing, and focuses the box', async () => {
    const user = userEvent.setup();
    await openCase();
    await user.click(replyButton());
    expect(await screen.findByText('Tulis balasan Anda.')).toBeInTheDocument();
    expect(textbox()).toHaveFocus();
    fireEvent.change(textbox(), { target: { value: '   \n  ' } });
    await user.click(replyButton());
    expect(screen.getByText('Tulis balasan Anda.')).toBeInTheDocument();
    fireEvent.change(textbox(), { target: { value: 'x'.repeat(4001) } });
    await user.click(replyButton());
    expect(await screen.findByText(/Balasan terlalu panjang/)).toBeInTheDocument();
    expect(textbox()).toHaveValue('x'.repeat(4001));
    expect(posts()).toEqual([]);
  });

  it('409 CASE_CLOSED (the team finished it meanwhile): the case is READ again and shows as finished with no form; the customer is told; NO new case is opened', async () => {
    const user = userEvent.setup();
    await openCase();
    resolveSupportCaseFor(1, 2, 'Sudah kami selesaikan.');
    await user.type(textbox(), 'Balasan yang terlambat');
    await user.click(replyButton());
    expect(await screen.findByText('Pertanyaan yang sudah selesai tidak menerima balasan baru.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Balas' })).not.toBeInTheDocument());
    expect(main()).toHaveTextContent('Selesai');
    expect(posts().map((request) => request.path)).toEqual(['/support/cases/2/messages']); // no POST /support/cases
    expect(reads('/support/cases/2').length).toBeGreaterThanOrEqual(2);
  });

  it('a LOST answer after the server kept the reply: not retried, the thread is read again, and the notice says a message with the same words is there BUT that this is not proof', async () => {
    const user = userEvent.setup();
    await openCase();
    setSupportResponseLost(true);
    await user.type(textbox(), 'Balasan yang jawabannya hilang');
    await user.click(replyButton());
    const notice = await screen.findByText(/Status pengiriman balasan belum dapat dipastikan/);
    setSupportResponseLost(false);
    await waitFor(() => expect(screen.getByRole('form', { name: 'Balas' })).toHaveTextContent('ada pesan Anda dengan isi yang sama, tetapi itu belum tentu kiriman ini'));
    expect(notice).toBeInTheDocument();
    expect(posts()).toHaveLength(1);
    expect(reads('/support/cases/2').length).toBeGreaterThanOrEqual(2);
    expect(within(screen.getByRole('list', { name: /Riwayat pesan/ })).getAllByRole('article').at(-1)).toHaveTextContent('Balasan yang jawabannya hilang');
  });

  it('a 5xx where the server kept NOTHING: the notice says no message with the same words was found, still says it is unclear, and the text stays for the customer to send again themselves', async () => {
    const user = userEvent.setup();
    server.use(http.post('*/api/v1/support/cases/2/messages', () => ERR(500, 'INTERNAL_ERROR'), { once: true }));
    await openCase();
    await user.type(textbox(), 'Balasan yang gagal');
    await user.click(replyButton());
    await waitFor(() => expect(screen.getByRole('form', { name: 'Balas' })).toHaveTextContent('belum ada pesan Anda dengan isi yang sama'));
    expect(posts()).toHaveLength(1);
    expect(textbox()).toHaveValue('Balasan yang gagal'); // the text stays
    await user.click(replyButton());
    await screen.findByText('Balasan terkirim. Bila belum tampil di percakapan, pakai "Muat ulang percakapan".');
    expect(posts()).toHaveLength(2);
  });

  it('the draft is not carried from one case to another or to another user', async () => {
    const user = userEvent.setup();
    const made = registered('reply_draft');
    seedSupportCasesFor(made.userId, [aCase(5), aCase(6)]);
    await openCase(5, made);
    await user.type(textbox(), 'Draf untuk kasus lima');
    const b = registered('reply_draft_b');
    act(() => {
      useAuthStore.getState().clearSession();
      useAuthStore.getState().setSession(sessionOf(b.profile, { accessToken: b.token }));
    });
    expect(document.body).not.toHaveTextContent('Draf untuk kasus lima');
    expect(await screen.findByRole('heading', { name: 'Pertanyaan tidak ditemukan' })).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Balas' })).not.toBeInTheDocument();
  });

  it('logout while the reply is on the wire: its answer is not applied to the next user and nothing of the old thread is shown', async () => {
    const user = userEvent.setup();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    server.use(http.post('*/api/v1/support/cases/2/messages', async () => { await gate; return undefined; }));
    await openCase();
    await user.type(textbox(), 'Balasan lama');
    await user.click(replyButton());
    const b = registered('after_logout');
    act(() => {
      useAuthStore.getState().clearSession();
      useAuthStore.getState().setSession(sessionOf(b.profile, { accessToken: b.token }));
    });
    release();
    await act(async () => { await delay(150); });
    expect(document.body).not.toHaveTextContent('Balasan lama');
    expect(document.body).not.toHaveTextContent('Order BNSA belum terisi semua');
    expect(screen.queryByText('Balasan terkirim. Bila belum tampil di percakapan, pakai "Muat ulang percakapan".')).not.toBeInTheDocument();
  });

  it('a reply to another customer\'s case is "not found": the page is the same as for a missing case, and nothing of the case is shown', async () => {
    const owner = registered('case_owner');
    seedSupportCasesFor(owner.userId, [aCase(7, { subject: 'Rahasia pemilik' })]);
    await openCase(7, registered('intruder'));
    expect(screen.getByRole('heading', { name: 'Pertanyaan tidak ditemukan' })).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Balas' })).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('Rahasia pemilik');
  });
});

describe('the text of a reply or a question is plain text everywhere', () => {
  it('HTML-looking, script, URL and bidi text in a reply is sent as typed and shown as text; no link, no markup, no script run', async () => {
    const user = userEvent.setup();
    const hostile = '<script>window.__pwned = true</script> <b>x</b> https://jahat.example/' + 'a'.repeat(200);
    const made = registered('hostile_writer');
    seedSupportCasesFor(made.userId, [aCase(3)]);
    open('/app/support/3', made);
    await screen.findByRole('heading', { level: 1 }, FIRST_RENDER_WAIT);
    await waitFor(() => expect(screen.queryByRole('heading', { level: 1, name: 'Detail pertanyaan' })).not.toBeInTheDocument());
    const box = within(screen.getByRole('form', { name: 'Balas' })).getByRole('textbox', { name: /Balasan Anda/ });
    fireEvent.change(box, { target: { value: hostile } });
    await user.click(within(screen.getByRole('form', { name: 'Balas' })).getByRole('button', { name: 'Kirim balasan' }));
    await screen.findByText('Balasan terkirim. Bila belum tampil di percakapan, pakai "Muat ulang percakapan".');
    const last = (await within(screen.getByRole('list', { name: /Riwayat pesan/ })).findAllByRole('article')).at(-1);
    expect(last.querySelector('p').textContent).toBe(hostile);
    expect(window.__pwned).toBeUndefined();
    expect(main().querySelector('script, b, a[href^="http"]')).toBeNull();
  });
});
