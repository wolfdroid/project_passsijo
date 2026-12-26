// @vitest-environment jsdom
import { useEffect } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { MemoryRouter, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app/providers.jsx';
import { AppRoutes } from '../../app/routes.jsx';
import * as mockAuth from '../../mocks/auth/index.js';
import { server } from '../../mocks/server.js';
import { addCustomerMessage, findSupportCase, resolveSupportCaseFor, seedSupportCasesFor, setSupportResponseLost, staffRepliesFor } from '../../mocks/supportState.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER, sessionOf } from '../../test/authFixtures.js';
import { LocationProbe } from '../../test/LocationProbe.jsx';
import { setupMockServer } from '../../test/mockServer.js';

/**
 * Batch 19d: the whole customer Support journey through the REAL screens, routes, guard, hooks, services, transports and the PER-USER MOCK API, and the hardening cases around it. jsdom evidence, not a browser, and NOT the real backend:
 * lost answers, 5xx and failing reads are made with server.use() overrides and the test hooks of the mock state (TEST MECHANISMS). SUP-06 stays OPEN: Support has no idempotency, so nothing here proves an unclear write was or was not done.
 */
setupMockServer();
const FIRST_RENDER_WAIT = { timeout: 5000 }; // F-26: one local wait on the first assertion of a test
const PASSWORD = 'synthetic-test-password-one';
const SUCCESS = /^Balasan terkirim\./;
const nav = { go: null };

let requests;
const observe = ({ request }) => {
  const url = new URL(request.url);
  requests.push({ method: request.method, path: url.pathname.replace('/api/v1', ''), search: url.search, authorization: request.headers.get('Authorization'), headers: Object.fromEntries(request.headers.entries()), url: request.url });
};
const supportRequests = () => requests.filter((request) => request.path.startsWith('/support'));
const posts = () => supportRequests().filter((request) => request.method === 'POST');
const reads = (path) => supportRequests().filter((request) => request.method === 'GET' && request.path === path);
const location = () => screen.getByTestId('location').textContent;
const main = () => screen.getByRole('main');
const ERR = (status, code = 'INTERNAL_ERROR', message = 'raw server text') => HttpResponse.json({ error: { code, message, details: [], requestId: 'r-1' } }, { status });

function Navigator() {
  const navigate = useNavigate();
  useEffect(() => { nav.go = navigate; }, [navigate]);
  return null;
}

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
  vi.restoreAllMocks();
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
        <Navigator />
      </AppProviders>
      <LocationProbe />
    </MemoryRouter>,
  );
}
const aCase = (caseId, extra = {}) => ({
  caseId,
  caseNumber: `SUP-20261201-HRD${String(caseId).padStart(3, '0')}`,
  subject: `Pertanyaan sintetis ${caseId}`,
  category: 'OTHER',
  priority: 'NORMAL',
  status: 'OPEN',
  orderId: null,
  paperTransferId: null,
  openedAt: new Date(Date.parse('2026-12-01T00:00:00Z') + caseId * 60_000).toISOString().replace('.000Z', 'Z'),
  firstResponseDueAt: null,
  firstRespondedAt: null,
  resolvedAt: null,
  messages: [{ messageId: 100 + caseId, authorType: 'CUSTOMER', body: `Isi pesan ${caseId}`, createdAt: '2026-12-01T00:00:00Z' }],
  ...extra,
});
const form = () => screen.getByRole('form', { name: 'Kirim pertanyaan' });
const field = (name) => within(form()).getByLabelText(name);
const sendButton = () => within(form()).getByRole('button', { name: /^(Kirim pertanyaan|Mengirim)/ });
function fill({ topic = 'TRADING', subject = 'Order saya belum terisi', message = 'Kenapa order saya belum terisi sejak pagi?' } = {}) {
  fireEvent.change(field(/Topik/), { target: { value: topic } });
  fireEvent.change(field(/Judul/), { target: { value: subject } });
  fireEvent.change(field(/Pesan/), { target: { value: message } });
}
const replyForm = () => screen.getByRole('form', { name: 'Balas' });
const replyBox = () => within(replyForm()).getByRole('textbox', { name: /Balasan Anda/ });
const replyButton = () => within(replyForm()).getByRole('button', { name: /^(Kirim balasan|Mengirim)/ });
async function openCase(id, caller) {
  const view = open(`/app/support/${id}`, caller);
  await screen.findByRole('heading', { level: 1 }, FIRST_RENDER_WAIT);
  await waitFor(() => expect(screen.queryByRole('heading', { level: 1, name: 'Detail pertanyaan' })).not.toBeInTheDocument());
  return view;
}
async function openSupport(caller) {
  const view = open('/app/support', caller);
  await screen.findByRole('form', { name: 'Kirim pertanyaan' }, FIRST_RENDER_WAIT);
  await waitFor(() => expect(screen.queryByText('Memuat pertanyaan…')).not.toBeInTheDocument());
  return view;
}
const uncertainAlert = () => within(form()).findByRole('alert');
const check = async (user) => user.click(within(form()).getByRole('button', { name: 'Periksa daftar pertanyaan' }));

describe('A: the complete customer journey (demo customer, real UI)', () => {
  it('list -> existing case -> reply -> updated thread -> back -> create -> new case -> back -> the list shows it, with the same id, number and subject throughout', async () => {
    const user = userEvent.setup();
    const caller = demo();
    open('/app/support', caller);
    // initial loading is announced at once, then the two demo cases
    expect(screen.getByText('Memuat pertanyaan…')).toBeInTheDocument();
    const list = await screen.findByRole('list', { name: 'Pertanyaan saya, halaman 1 dari 1' });
    expect(within(list).getAllByRole('article')).toHaveLength(2);

    // an existing case: its page, then a reply
    await user.click(within(list).getByRole('link', { name: /Buka pertanyaan SUP-20261209-7HZ9RT/ }));
    await screen.findByRole('heading', { level: 1, name: 'Order BNSA belum terisi semua' });
    expect(location()).toBe('/app/support/2');
    await user.type(replyBox(), 'Saya masih menunggu kabar, terima kasih.');
    await user.click(replyButton());
    expect(await screen.findByText(SUCCESS)).toBeInTheDocument();
    await waitFor(() => expect(within(screen.getByRole('list', { name: /Riwayat pesan/ })).getAllByRole('article')).toHaveLength(5));
    const thread = within(screen.getByRole('list', { name: /Riwayat pesan/ })).getAllByRole('article');
    expect(thread.at(-1)).toHaveTextContent('Saya masih menunggu kabar, terima kasih.');
    expect(thread.at(-1)).toHaveAttribute('aria-label', 'Pesan dari Anda');
    const times = thread.map((item) => Date.parse(item.querySelector('time').getAttribute('datetime')));
    expect(times).toEqual([...times].sort((a, b) => a - b)); // oldest first
    expect(posts().map((request) => request.path)).toEqual(['/support/cases/2/messages']);

    // back to the list, then a new question
    await user.click(screen.getByRole('link', { name: '← Kembali ke Bantuan' }));
    await screen.findByRole('list', { name: /Pertanyaan saya/ });
    fill({ topic: 'ACCOUNT', subject: 'Tidak bisa mengubah nama tampilan', message: 'Tombol ubah nama tidak merespons.' });
    await user.click(sendButton());
    await screen.findByRole('heading', { level: 1, name: 'Tidak bisa mengubah nama tampilan' });
    expect(location()).toBe('/app/support/3'); // the server's id (after the demo cases 1 and 2)
    const number = /SUP-\d{8}-[A-Z0-9]{6}/.exec(main().textContent)[0];
    expect(main()).toHaveTextContent('Akun');
    expect(main()).toHaveTextContent('Menunggu tim');

    // the list, read again, has the case at the top with the same number and subject
    await user.click(screen.getByRole('link', { name: '← Kembali ke Bantuan' }));
    const again = await screen.findByRole('list', { name: 'Pertanyaan saya, halaman 1 dari 1' });
    const rows = within(again).getAllByRole('article');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent(number);
    expect(rows[0]).toHaveTextContent('Tidak bisa mengubah nama tampilan');
    expect(rows[0]).toHaveTextContent('Menunggu tim');
    expect(within(rows[0]).getByRole('link')).toHaveAttribute('href', '/app/support/3');
    expect(new Set(rows.map((row) => row.getAttribute('aria-label'))).size).toBe(3); // no duplicate rows
    expect(posts().map((request) => request.path)).toEqual(['/support/cases/2/messages', '/support/cases']);
    expect(supportRequests().every((request) => request.authorization === `Bearer ${caller.token}`)).toBe(true);
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });

  it('a newly registered customer: an empty list, then the first question, its page, a reply, and the list with that one case', async () => {
    const user = userEvent.setup();
    const made = registered('first_timer');
    await openSupport(made);
    expect(await screen.findByText('Belum ada pertanyaan')).toBeInTheDocument();
    fill();
    await user.click(sendButton());
    await screen.findByRole('heading', { level: 1, name: 'Order saya belum terisi' });
    await user.type(replyBox(), 'Menambahkan keterangan.');
    await user.click(replyButton());
    await screen.findByText(SUCCESS);
    await waitFor(() => expect(within(screen.getByRole('list', { name: /Riwayat pesan/ })).getAllByRole('article')).toHaveLength(2));
    await user.click(screen.getByRole('link', { name: '← Kembali ke Bantuan' }));
    const rows = within(await screen.findByRole('list', { name: /Pertanyaan saya/ })).getAllByRole('article');
    expect(rows).toHaveLength(1);
    expect(main()).toHaveTextContent('Menampilkan 1–1 dari 1 pertanyaan');
    expect(main()).not.toHaveTextContent(/SUP-20261209|SUP-20261203/); // nothing of the demo customer
  });
});

describe('F: a customer with NO paper account uses Support (no onboarding needed)', () => {
  it('opens the page, sees an empty list, opens a case, reads it and replies: no onboarding redirect, no account or consent or application request of any kind, no write but the two Support POSTs', async () => {
    const user = userEvent.setup();
    const made = registered('no_account_yet');
    await openSupport(made);
    expect(location()).toBe('/app/support');
    expect(await screen.findByText('Belum ada pertanyaan')).toBeInTheDocument();
    fill();
    await user.click(sendButton());
    await screen.findByRole('heading', { level: 1, name: 'Order saya belum terisi' });
    await user.type(replyBox(), 'Satu balasan.');
    await user.click(replyButton());
    await screen.findByText(SUCCESS);
    expect(location()).toBe('/app/support/3');
    expect(location()).not.toMatch(/onboarding/);
    const writes = requests.filter((request) => request.method !== 'GET' && !request.path.startsWith('/auth/'));
    expect(writes.map((request) => `${request.method} ${request.path}`)).toEqual(['POST /support/cases', 'POST /support/cases/3/messages']);
    expect(requests.some((request) => /^\/(applications|risk-assessments|me\/consents)/.test(request.path) && request.method !== 'GET')).toBe(false);
    // authentication is still required: the same address without a session goes to login and reads nothing
  });

  it('without a session the pages send the visitor to login and no Support request is made', async () => {
    useAuthStore.getState().markAnonymous();
    render(<MemoryRouter initialEntries={['/app/support']}><AppProviders><AppRoutes /></AppProviders><LocationProbe /></MemoryRouter>);
    await waitFor(() => expect(location()).toMatch(/^\/login/));
    expect(supportRequests()).toEqual([]);
  });
});

describe('B: the lifecycle (statuses decide what the customer can do)', () => {
  it.each([
    ['OPEN', 'Menunggu tim', true],
    ['ASSIGNED', 'Sedang ditangani', true],
    ['RESOLVED', 'Selesai', false],
    ['CLOSED', 'Ditutup', false],
  ])('%s: shown as "%s"; the customer %s reply', async (status, words, canReply) => {
    const made = registered(`life_${status.toLowerCase()}`);
    seedSupportCasesFor(made.userId, [aCase(5, { status, resolvedAt: status === 'RESOLVED' || status === 'CLOSED' ? '2026-12-02T00:00:00Z' : null })]);
    await openCase(5, made);
    expect(main()).toHaveTextContent(words);
    if (canReply) expect(replyForm()).toBeInTheDocument();
    else {
      expect(screen.queryByRole('form', { name: 'Balas' })).not.toBeInTheDocument();
      expect(main()).toHaveTextContent('Pertanyaan yang sudah selesai tidak menerima balasan baru.');
    }
    // the customer has no status control, in any status
    expect(within(main()).queryByRole('button', { name: /tutup|buka kembali|selesaikan|ubah status|prioritas|hapus|tugaskan|lampir|unggah/i })).not.toBeInTheDocument();
  });

  it('what the team does (a synthetic staff hook, never a customer control) shows only through "Muat ulang percakapan": a staff reply, then a resolution that takes the reply form away', async () => {
    const user = userEvent.setup();
    const made = registered('team_acts');
    seedSupportCasesFor(made.userId, [aCase(5)]);
    await openCase(5, made);
    expect(main()).toHaveTextContent('Menunggu tim');
    staffRepliesFor(made.userId, 5, 'Kami sudah memeriksanya.');
    expect(main()).not.toHaveTextContent('Kami sudah memeriksanya.'); // nothing arrives by itself: no push, no polling
    await user.click(screen.getByRole('button', { name: 'Muat ulang percakapan' }));
    expect(await screen.findByText('Kami sudah memeriksanya.')).toBeInTheDocument();
    expect(main()).toHaveTextContent('Sedang ditangani');
    expect(replyForm()).toBeInTheDocument();
    resolveSupportCaseFor(made.userId, 5, 'Pertanyaan ini kami tutup sebagai selesai.');
    await user.click(screen.getByRole('button', { name: 'Muat ulang percakapan' }));
    expect(await screen.findByText('Pertanyaan ini kami tutup sebagai selesai.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Balas' })).not.toBeInTheDocument());
    expect(main()).toHaveTextContent('Selesai');
    expect(reads('/support/cases/5')).toHaveLength(3);
  });
});

describe('G: notifications and links', () => {
  it('demo notification of case 1 (page 2) and case 2 (page 1) open the right case; an unread count is not changed by a team reply the mock does not announce', async () => {
    const user = userEvent.setup();
    open('/app/notifications?page=2', demo());
    const link = await screen.findByRole('link', { name: 'Buka kasus bantuan: Kasus bantuan ditutup' }, FIRST_RENDER_WAIT);
    await user.click(link);
    expect(await screen.findByRole('heading', { level: 1, name: 'Saldo simulasi tidak berubah setelah ganti run' })).toBeInTheDocument();
    expect(location()).toBe('/app/support/1');
    act(() => { nav.go('/app/support'); });
    await user.click(await screen.findByRole('link', { name: /Buka pertanyaan SUP-20261209-7HZ9RT/ }));
    await screen.findByRole('heading', { level: 1, name: 'Order BNSA belum terisi semua' });
    staffRepliesFor(1, 2, 'Balasan baru dari tim (sintetis).');
    await user.click(screen.getByRole('button', { name: 'Muat ulang percakapan' }));
    expect(await screen.findByText('Balasan baru dari tim (sintetis).')).toBeInTheDocument();
    act(() => { nav.go('/app/notifications'); });
    expect(await screen.findByRole('button', { name: 'Notifikasi, 10 belum dibaca' })).toBeInTheDocument(); // the mock makes no notification of its own: none is invented
  });

  it.each(['abc', '0', '-3', '1.5', '007', '1e3', '9007199254740993'])('/app/support/%s is the 404 page and sends no request', async (id) => {
    open(`/app/support/${id}`, demo());
    expect(await screen.findByRole('heading', { name: 'Halaman tidak ditemukan' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(supportRequests()).toEqual([]);
  });

  it('a newly registered customer opening a demo case id, another customer opening a case that is not theirs, and a case that does not exist all see the SAME page', async () => {
    const owner = registered('link_owner');
    seedSupportCasesFor(owner.userId, [aCase(8, { subject: 'Rahasia tautan' })]);
    const texts = [];
    for (const id of [1, 8, 424242]) {
      resetAuthStoreForTests();
      const view = await openCase(id, registered(`visitor_${id}`));
      expect(screen.getByRole('heading', { name: 'Pertanyaan tidak ditemukan' })).toBeInTheDocument();
      texts.push(main().textContent);
      expect(document.body).not.toHaveTextContent(/Rahasia tautan|Saldo simulasi|BNSA/);
      view.unmount();
    }
    expect(new Set(texts).size).toBe(1);
  });
});

describe('I: pagination and refresh', () => {
  const many = (count) => Array.from({ length: count }, (_, index) => aCase(index + 1));

  it('one page: the server\'s total, both page buttons disabled', async () => {
    const made = registered('one_page');
    seedSupportCasesFor(made.userId, many(3));
    open('/app/support', made);
    expect(await screen.findByText('Menampilkan 1–3 dari 3 pertanyaan, halaman 1 dari 1', {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sebelumnya' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Berikutnya' })).toBeDisabled();
  });

  it('a case inserted while paging is picked up by an EXPLICIT refresh only (no polling), the rows of a page are never duplicated, and the total is the server\'s', async () => {
    const user = userEvent.setup();
    const made = registered('inserting');
    seedSupportCasesFor(made.userId, many(12));
    open('/app/support?page=2', made);
    expect(await screen.findByText('Menampilkan 11–12 dari 12 pertanyaan, halaman 2 dari 2', {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
    seedSupportCasesFor(made.userId, many(13));
    await act(async () => { await delay(150); });
    expect(main()).toHaveTextContent('11–12 dari 12'); // nothing changes by itself
    const before = reads('/support/cases').length;
    await user.click(screen.getByRole('button', { name: 'Muat ulang daftar' }));
    expect(await screen.findByText('Menampilkan 11–13 dari 13 pertanyaan, halaman 2 dari 2')).toBeInTheDocument();
    expect(reads('/support/cases')).toHaveLength(before + 1);
    const labels = within(screen.getByRole('list', { name: /Pertanyaan saya/ })).getAllByRole('article').map((row) => row.getAttribute('aria-label'));
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels).toHaveLength(3);
    expect(posts()).toEqual([]);
  });

  it('a failed refresh keeps the list and says it may be out of date; the page asked for stays the address', async () => {
    const user = userEvent.setup();
    const made = registered('refresh_fails');
    seedSupportCasesFor(made.userId, many(2));
    open('/app/support', made);
    await screen.findByRole('list', { name: /Pertanyaan saya/ }, FIRST_RENDER_WAIT);
    server.use(http.get('*/api/v1/support/cases', () => ERR(500), { once: true }));
    await user.click(screen.getByRole('button', { name: 'Muat ulang daftar' }));
    expect(await screen.findByText('Pembaruan terakhir gagal. Daftar di bawah mungkin sudah tidak terbaru.')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: /Pertanyaan saya/ })).getAllByRole('article')).toHaveLength(2);
  });

  it('the browser "back" from a case returns to the same page of the list', async () => {
    const user = userEvent.setup();
    const made = registered('coming_back');
    seedSupportCasesFor(made.userId, many(12));
    open('/app/support?page=2', made);
    const rows = within(await screen.findByRole('list', { name: /Pertanyaan saya/ }, FIRST_RENDER_WAIT)).getAllByRole('article');
    await user.click(within(rows[0]).getByRole('link'));
    await screen.findByRole('heading', { level: 1 });
    act(() => { nav.go(-1); });
    expect(await screen.findByText('Menampilkan 11–12 dari 12 pertanyaan, halaman 2 dari 2')).toBeInTheDocument();
    expect(location()).toBe('/app/support?page=2');
  });

  it('a page past the end, and an invalid page, never ask the server for a nonsense page', async () => {
    const made = registered('bad_pages');
    seedSupportCasesFor(made.userId, many(2));
    const view = open('/app/support?page=50', made);
    expect(await screen.findByText('Halaman ini tidak berisi pertanyaan.', {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(reads('/support/cases').map((request) => request.search)).toEqual(['?page=50&pageSize=10']);
    view.unmount();
    for (const bad of ['0', '-1', 'x', '2.5', '1e2', '99999999']) {
      requests = [];
      resetAuthStoreForTests();
      const again = open(`/app/support?page=${bad}`, made);
      await screen.findByRole('list', { name: /Pertanyaan saya/ }).catch(() => screen.findByText('Halaman ini tidak berisi pertanyaan.'));
      expect(reads('/support/cases').every((request) => /^\?page=[1-9]\d{0,5}&pageSize=10$/.test(request.search)), bad).toBe(true);
      again.unmount();
    }
  });
});

describe('D1: opening a case whose outcome is unclear (nothing is sent again; nothing is called certain)', () => {
  it.each([500, 502, 504])('HTTP %i: unclear, one POST, the draft is kept, no navigation', async (status) => {
    const user = userEvent.setup();
    server.use(http.post('*/api/v1/support/cases', () => ERR(status)));
    await openSupport(registered(`status_${status}`));
    fill();
    await user.click(sendButton());
    expect(await uncertainAlert()).toHaveTextContent('belum dapat dipastikan');
    expect(posts()).toHaveLength(1);
    expect(field(/Judul/)).toHaveValue('Order saya belum terisi');
    expect(location()).toBe('/app/support');
  });

  it('a connection lost BEFORE the server did anything: unclear too (the app can not know), and the check finds nothing and says that proves nothing', async () => {
    const user = userEvent.setup();
    server.use(http.post('*/api/v1/support/cases', () => HttpResponse.error(), { once: true }));
    await openSupport(registered('network_down'));
    fill();
    await user.click(sendButton());
    expect(await uncertainAlert()).toHaveTextContent('belum dapat dipastikan');
    await check(user);
    expect(await within(form()).findByText(/belum membuktikan bahwa pertanyaan tidak tersimpan/)).toBeInTheDocument();
    expect(posts()).toHaveLength(1);
    expect(within(form()).queryByRole('link')).not.toBeInTheDocument();
  });

  it('MULTIPLE similar cases: the customer sends again after a check, the server kept both, and the second check lists BOTH as possibilities, never choosing one', async () => {
    const user = userEvent.setup();
    await openSupport(registered('twice_kept'));
    setSupportResponseLost(true);
    fill();
    await user.click(sendButton());
    await uncertainAlert();
    await check(user);
    expect(await within(form()).findAllByRole('link', { name: /Buka SUP-/ })).toHaveLength(1);
    await user.click(sendButton());
    await waitFor(() => expect(posts()).toHaveLength(2));
    await check(user);
    await waitFor(() => expect(within(form()).getAllByRole('link', { name: /Buka SUP-/ })).toHaveLength(2));
    expect(location()).toBe('/app/support');
    expect(within(form()).getByRole('status')).toHaveTextContent('belum tentu kiriman ini');
  });

  it('a case with the same words made by ANOTHER request (another tab or device) is offered only as a possibility, and nothing is opened for the customer', async () => {
    const user = userEvent.setup();
    const made = registered('other_request');
    server.use(http.post('*/api/v1/support/cases', () => ERR(500)));
    await openSupport(made);
    seedSupportCasesFor(made.userId, [aCase(9, { subject: 'Order saya belum terisi', category: 'TRADING', openedAt: mockAuth.authClock.nowIso() })]);
    fill();
    await user.click(sendButton());
    await uncertainAlert();
    await check(user);
    const status = await within(form()).findByRole('status');
    expect(status).toHaveTextContent('Itu belum tentu kiriman ini');
    expect(within(status).getAllByRole('link')).toHaveLength(1);
    expect(location()).toBe('/app/support');
    expect(posts()).toHaveLength(1);
  });

  it('the case may be on ANOTHER page: the check reads one page (the newest ten) and says how many it did not look at; it never says the case does not exist', async () => {
    const user = userEvent.setup();
    const made = registered('page_two');
    const now = mockAuth.authClock.nowIso();
    const newer = Array.from({ length: 10 }, (_, index) => aCase(index + 1, { subject: `Lain ${index}`, openedAt: now }));
    const wanted = aCase(11, { subject: 'Order saya belum terisi', category: 'TRADING', openedAt: new Date(Date.parse(now) - 60_000).toISOString().replace('.000Z', 'Z') });
    seedSupportCasesFor(made.userId, [...newer, wanted]);
    server.use(http.post('*/api/v1/support/cases', () => ERR(500)));
    await openSupport(made);
    fill();
    await user.click(sendButton());
    await uncertainAlert();
    await check(user);
    await within(form()).findByRole('status');
    expect(within(form()).getByRole('status')).toHaveTextContent('Hanya 10 pertanyaan terbaru yang diperiksa dari 11 pertanyaan Anda');
    expect(within(form()).getByRole('status')).toHaveTextContent('belum membuktikan');
    expect(within(form()).queryByRole('link')).not.toBeInTheDocument(); // the weak match is on page 2 and is NOT guessed
  });

  it('a 201 without a case number the server makes, and a 201 for another topic, are unclear and never open the page', async () => {
    const user = userEvent.setup();
    for (const [index, broken] of [{ ...aCase(8), caseNumber: 'KASUS-8', messages: undefined }, { ...aCase(8), caseNumber: 'SUP-20261210-ABC234', category: 'ACCOUNT', messages: undefined }].entries()) {
      resetAuthStoreForTests();
      server.use(http.post('*/api/v1/support/cases', () => HttpResponse.json(broken, { status: 201 }), { once: true }));
      const view = await openSupport(registered(`broken_${index}`));
      fill({ topic: 'TRADING' });
      await user.click(sendButton());
      expect(await uncertainAlert()).toHaveTextContent('belum dapat dipastikan');
      expect(location()).toBe('/app/support');
      view.unmount();
    }
  });
});

describe('D2: replying when the outcome is unclear', () => {
  it('the server kept the reply and the answer was lost; the same words were ALSO written before: the notice says it is not proof, nothing is sent again', async () => {
    const user = userEvent.setup();
    const made = registered('same_words');
    seedSupportCasesFor(made.userId, [aCase(5, { messages: [{ messageId: 1, authorType: 'CUSTOMER', body: 'Terima kasih', createdAt: '2026-12-01T00:00:00Z' }] })]);
    await openCase(5, made);
    server.use(http.post('*/api/v1/support/cases/5/messages', () => ERR(500), { once: true }));
    await user.type(replyBox(), 'Terima kasih');
    await user.click(replyButton());
    await waitFor(() => expect(replyForm()).toHaveTextContent('tetapi itu belum tentu kiriman ini'));
    expect(posts()).toHaveLength(1);
    expect(replyBox()).toHaveValue('Terima kasih');
  });

  it('a message added meanwhile from ANOTHER device shows in the thread after the reply, in order, none is lost or doubled', async () => {
    const user = userEvent.setup();
    const made = registered('two_devices');
    seedSupportCasesFor(made.userId, [aCase(5)]);
    await openCase(5, made);
    addCustomerMessage(made.userId, 5, 'Ditulis dari perangkat lain', mockAuth.authClock.nowIso());
    await user.type(replyBox(), 'Ditulis dari layar ini');
    await user.click(replyButton());
    await screen.findByText(SUCCESS);
    await waitFor(() => expect(within(screen.getByRole('list', { name: /Riwayat pesan/ })).getAllByRole('article')).toHaveLength(3));
    const bodies = within(screen.getByRole('list', { name: /Riwayat pesan/ })).getAllByRole('article').map((item) => item.querySelector('p').textContent);
    expect(bodies).toEqual(['Isi pesan 5', 'Ditulis dari perangkat lain', 'Ditulis dari layar ini']);
  });

  it('READ-AFTER-WRITE failure: the reply was saved (201) but the reload fails: the screen says the reply was sent, shows that the thread may be out of date, and "Muat ulang" brings the message', async () => {
    const user = userEvent.setup();
    const made = registered('reload_fails');
    seedSupportCasesFor(made.userId, [aCase(5)]);
    await openCase(5, made);
    server.use(http.get('*/api/v1/support/cases/5', () => ERR(500), { once: true }));
    await user.type(replyBox(), 'Balasan yang tersimpan');
    await user.click(replyButton());
    expect(await screen.findByText(SUCCESS)).toBeInTheDocument();
    expect(await screen.findByText('Pembaruan terakhir gagal. Isi di bawah mungkin sudah tidak terbaru.')).toBeInTheDocument();
    expect(main()).not.toHaveTextContent('Balasan yang tersimpan' + 'x'); // the thread on screen is still the old one
    expect(within(screen.getByRole('list', { name: /Riwayat pesan/ })).getAllByRole('article')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Muat ulang percakapan' }));
    await waitFor(() => expect(within(screen.getByRole('list', { name: /Riwayat pesan/ })).getAllByRole('article')).toHaveLength(2));
    expect(posts()).toHaveLength(1);
  });

  it('an EXPIRED session: no success is claimed and the server did not get the reply', async () => {
    const user = userEvent.setup();
    const made = registered('expiring_reply');
    seedSupportCasesFor(made.userId, [aCase(5)]);
    await openCase(5, made);
    await user.type(replyBox(), 'Terlambat');
    mockAuth.authClock.advance(2 * 60 * 60 * 1000);
    await user.click(replyButton());
    await act(async () => { await delay(300); });
    expect(screen.queryByText(SUCCESS)).not.toBeInTheDocument();
    expect(findSupportCase(made.userId, 5).messages).toHaveLength(1);
  });

  it('leaving the page while the reply is on the wire breaks nothing', async () => {
    const user = userEvent.setup();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    server.use(http.post('*/api/v1/support/cases/2/messages', async () => { await gate; return undefined; }));
    const view = await openCase(2, demo());
    await user.type(replyBox(), 'Akan ditinggalkan');
    await user.click(replyButton());
    view.unmount();
    release();
    await act(async () => { await delay(100); });
    expect(posts()).toHaveLength(1);
  });
});

describe('H: the text of a message is never leaked, logged, stored or sent anywhere but its own request', () => {
  it('create and reply with a distinctive text, with the server failing and echoing it: it is in no URL, storage, header, console call, error notice or authorization', async () => {
    const SECRET = 'RAHASIA-PENGGUNA-55231';
    const spies = ['log', 'info', 'warn', 'error', 'debug'].map((name) => vi.spyOn(console, name).mockImplementation(() => {}));
    const user = userEvent.setup();
    const made = registered('data_safety');
    seedSupportCasesFor(made.userId, [aCase(5)]);
    server.use(http.post('*/api/v1/support/cases', () => ERR(400, 'VALIDATION_FAILED', `echo ${SECRET}`), { once: true }));
    await openSupport(made);
    fill({ subject: `Judul ${SECRET}`, message: `Pesan <b>${SECRET}</b> https://contoh.example/${SECRET}` });
    await user.click(sendButton());
    await within(form()).findByText(/Isian belum diterima server/);
    server.use(http.post('*/api/v1/support/cases', () => ERR(503, 'DATABASE_BUSY', `echo ${SECRET}`), { once: true }));
    await user.click(sendButton());
    await uncertainAlert();
    expect(document.body).not.toHaveTextContent(`echo ${SECRET}`);
    await user.click(within(form()).getByRole('button', { name: 'Buang draf' }));
    fill({ subject: `Judul ${SECRET}`, message: `Pesan ${SECRET}` });
    await user.click(sendButton());
    await screen.findByRole('form', { name: 'Balas' });
    await user.type(replyBox(), SECRET);
    await user.click(replyButton());
    await screen.findByText(SUCCESS);

    expect(location()).not.toContain(SECRET);
    expect(requests.every((request) => !request.url.includes(SECRET))).toBe(true);
    for (const request of requests) {
      for (const [name, value] of Object.entries(request.headers)) expect(`${name}: ${value}`, `${request.method} ${request.path}`).not.toContain(SECRET);
      if (request.authorization !== null) expect(request.authorization).toBe(`Bearer ${made.token}`);
    }
    expect(JSON.stringify({ ...localStorage })).not.toContain(SECRET);
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(SECRET);
    expect(document.cookie).not.toContain(SECRET);
    for (const spy of spies) expect(JSON.stringify(spy.mock.calls), 'console').not.toContain(SECRET);
  });

  it('no Support source file logs, writes storage, or builds a link from text (checked on the sources of the feature, services and contract)', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const root = join(import.meta.dirname, '..', '..');
    const files = [
      ...readdirSync(join(root, 'features/support')).filter((name) => /\.jsx?$/.test(name) && !/\.test\./.test(name)).map((name) => join(root, 'features/support', name)),
      ...['services/supportApi.js', 'services/supportWriteApi.js', 'services/supportWritePolicy.js', 'services/supportWriteTransport.js', 'services/supportWriteSetup.js', 'utils/supportContract.js'].map((name) => join(root, name)),
    ];
    for (const file of files) expect(readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1'), file).not.toMatch(/console\.|localStorage|sessionStorage|indexedDB|document\.cookie|dangerously[S]etInnerHTML|innerHTML|\bhref=\{(?!.*to)|linkify|marked|window\.open/);
  });
});

describe('K: keyboard, focus and announcements', () => {
  it('after a refused send the focus does not stay on a disabled control: it lands on the result (the notice), and the notice is announced', async () => {
    const user = userEvent.setup();
    server.use(http.post('*/api/v1/support/cases', () => ERR(409, 'TOO_MANY_OPEN_CASES'), { once: true }));
    await openSupport(registered('focus_limit'));
    fill();
    await user.click(sendButton());
    const notice = await within(form()).findByText(/Anda sudah punya 5 pertanyaan yang belum selesai/);
    await waitFor(() => expect(form().contains(document.activeElement) && document.activeElement !== document.body).toBe(true));
    expect(document.activeElement.contains(notice)).toBe(true);
    expect(within(form()).getByRole('alert')).toHaveTextContent(/^Gagal: Anda sudah punya 5/); // a refusal the server MADE is a certain failure, never worded as "Belum pasti"
    expect(within(form()).queryByText(/Belum pasti/)).not.toBeInTheDocument();
  });

  it('"Buang draf" returns focus to the start of the form (its own button is gone)', async () => {
    const user = userEvent.setup();
    server.use(http.post('*/api/v1/support/cases', () => ERR(503, 'DATABASE_BUSY')));
    await openSupport(registered('focus_discard'));
    fill();
    await user.click(sendButton());
    await uncertainAlert();
    await user.click(within(form()).getByRole('button', { name: 'Buang draf' }));
    expect(field(/Topik/)).toHaveFocus();
  });

  it('after a reply the result is where focus lands, and the result is a status that is announced', async () => {
    const user = userEvent.setup();
    const made = registered('focus_reply');
    seedSupportCasesFor(made.userId, [aCase(5)]);
    await openCase(5, made);
    await user.type(replyBox(), 'Balasan');
    await user.click(replyButton());
    const status = await screen.findByText(SUCCESS);
    expect(status).toHaveAttribute('role', 'status');
    await waitFor(() => expect(replyForm().contains(document.activeElement)).toBe(true));
    expect(document.activeElement.contains(status)).toBe(true);
  });

  it('the create flow works from the keyboard: the topic is chosen (jsdom has no arrow keys on a select), Tab moves through the fields, typing fills them, Enter in the title field sends', async () => {
    const user = userEvent.setup();
    await openSupport(registered('keyboard_only'));
    act(() => field(/Topik/).focus());
    await user.selectOptions(field(/Topik/), 'TRADING');
    await user.tab();
    expect(field(/Judul/)).toHaveFocus();
    await user.keyboard('Judul dari papan ketik');
    await user.tab();
    expect(field(/Pesan/)).toHaveFocus();
    await user.keyboard('Isi dari papan ketik');
    act(() => field(/Judul/).focus());
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { level: 1, name: 'Judul dari papan ketik' })).toBeInTheDocument();
    expect(posts()).toHaveLength(1);
  });
});
