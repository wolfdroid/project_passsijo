// @vitest-environment jsdom
import { useEffect } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { MemoryRouter, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app/providers.jsx';
import { AppRoutes } from '../../app/routes.jsx';
import * as mockAuth from '../../mocks/auth/index.js';
import { server } from '../../mocks/server.js';
import { seedSupportCasesFor } from '../../mocks/supportState.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER, STAFF, sessionOf } from '../../test/authFixtures.js';
import { LocationProbe } from '../../test/LocationProbe.jsx';
import { setupMockServer } from '../../test/mockServer.js';

/**
 * Batch 19b: the customer Support (list, case page, derived states) through the REAL route tree, guard, layout, read hooks, the authenticated read transport and the PER-USER MOCK API (MSW, src/mocks/supportState.js).
 * jsdom evidence, not a browser, and NOT the real backend: the slow, lost and failing answers are made with server.use() overrides (TEST MECHANISMS). Nothing here sends a Support write: there is none in this batch.
 */
setupMockServer();
const FIRST_RENDER_WAIT = { timeout: 5000 }; // F-26: one local wait on the first assertion of a test
const PASSWORD = 'synthetic-test-password-one';
const BIDI = String.fromCharCode(0x202e);
const ZERO_WIDTH = String.fromCharCode(0x200b);

let requests;
const nav = { go: null };
const observe = ({ request }) => {
  const url = new URL(request.url);
  requests.push({ method: request.method, path: url.pathname.replace('/api/v1', ''), search: url.search, authorization: request.headers.get('Authorization') });
};
const supportRequests = () => requests.filter((request) => request.path.startsWith('/support'));
const supportWrites = () => supportRequests().filter((request) => request.method !== 'GET');
const location = () => screen.getByTestId('location').textContent;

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
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.unstubAllEnvs();
});

/** A caller with a REAL token of a mock session (a test mechanism: the application itself signs in through its own screens). */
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
const main = () => screen.getByRole('main');
const aCase = (caseId, extra = {}) => ({
  caseId,
  caseNumber: `SUP-20261201-TEST${String(caseId).padStart(2, '0')}`,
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
  messages: [{ messageId: caseId, authorType: 'CUSTOMER', body: `Isi pesan ${caseId}`, createdAt: '2026-12-01T00:00:00Z' }],
  ...extra,
});

describe('/app/support: the page (FigCraft s45) and the list', () => {
  it('the demo customer: title, "Pertanyaan saya" with the two demo cases (newest first), statuses in WORDS, the form as a disabled shell, and no request but reads', async () => {
    open('/app/support', demo());
    expect(await screen.findByRole('heading', { level: 1, name: 'Bantuan' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    const list = await screen.findByRole('list', { name: 'Pertanyaan saya, halaman 1 dari 1' });
    const rows = within(list).getAllByRole('article');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('SUP-20261209-7HZ9RT');
    expect(rows[0]).toHaveTextContent('Sedang ditangani');
    expect(rows[0]).toHaveTextContent('Order dan perdagangan');
    expect(rows[1]).toHaveTextContent('Selesai');
    expect(within(rows[0]).getByRole('link', { name: /Buka pertanyaan SUP-20261209-7HZ9RT/ })).toHaveAttribute('href', '/app/support/2');
    expect(main()).toHaveTextContent('Menampilkan 1–2 dari 2 pertanyaan, halaman 1 dari 1');
    expect(supportRequests().map((request) => `${request.method} ${request.path}${request.search}`)).toEqual(['GET /support/cases?page=1&pageSize=10']);
    expect(supportWrites()).toEqual([]);
  });

  it('the form "Kirim pertanyaan" (Batch 19c) is ENABLED and empty, with the seven topics (not APPEAL), the warning of the design, and a refused check sends NOTHING', async () => {
    const user = userEvent.setup();
    open('/app/support', demo());
    await screen.findByRole('list', { name: /Pertanyaan saya/ }, FIRST_RENDER_WAIT);
    const form = screen.getByRole('form', { name: 'Kirim pertanyaan' });
    const topic = within(form).getByRole('combobox', { name: /Topik/ });
    expect(topic).toBeEnabled();
    expect([...topic.options].map((option) => option.textContent)).toEqual(['Pilih topik', 'Akun', 'Order dan perdagangan', 'Dana virtual', 'Masalah teknis', 'Asisten AI', 'Komunitas', 'Lainnya']);
    expect(within(form).getByRole('textbox', { name: /Pesan/ })).toHaveValue('');
    expect(screen.getByText('Jangan tulis sandi, kode verifikasi, atau nomor rekening bank di pesan.')).toBeInTheDocument();
    expect(form).not.toHaveAttribute('action');
    await user.click(within(form).getByRole('button', { name: 'Kirim pertanyaan' }));
    expect(await within(form).findByText('Pilih topik pertanyaan.')).toBeInTheDocument();
    expect(within(form).getByText('Judul minimal 5 karakter.')).toBeInTheDocument();
    expect(within(form).getByText('Tulis pesan Anda.')).toBeInTheDocument();
    expect(topic).toHaveFocus();
    expect(supportWrites()).toEqual([]);
  });

  it('the account picker of the design is NOT drawn (the contract has no account on a case)', async () => {
    open('/app/support', demo());
    await screen.findByRole('list', { name: /Pertanyaan saya/ }, FIRST_RENDER_WAIT);
    expect(main()).not.toHaveTextContent(/Akun simulasi utama/);
  });

  it('a newly registered customer: an EMPTY list ("Belum ada pertanyaan") and nothing of the demo customer; the reads carry that customer\'s own token', async () => {
    const made = registered();
    open('/app/support', made);
    expect(await screen.findByText('Belum ada pertanyaan', {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(main()).not.toHaveTextContent(/SUP-2026|Order BNSA|Saldo simulasi/);
    expect(supportRequests().every((request) => request.authorization === `Bearer ${made.token}`)).toBe(true);
    expect(screen.getByRole('button', { name: 'Sebelumnya' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Berikutnya' })).toBeDisabled();
  });

  it('LOADING is announced, then the content; a failing read shows an error with a way to retry, in words that never repeat the server\'s text, and the retry recovers', async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(http.get('*/api/v1/support/cases', async () => {
      calls += 1;
      if (calls === 1) return HttpResponse.json({ error: { code: 'INTERNAL_ERROR', message: 'ORA-00942 raw server text', details: [], requestId: 'req-7' } }, { status: 500 });
      return undefined;
    }));
    open('/app/support', demo());
    expect(await screen.findByText('Memuat pertanyaan…', {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Pertanyaan tidak dapat dimuat');
    expect(alert).toHaveTextContent('Data Bantuan belum dapat dimuat');
    expect(alert).not.toHaveTextContent(/ORA-00942/);
    await user.click(within(alert).getByRole('button', { name: 'Coba lagi' }));
    expect(await screen.findByRole('list', { name: /Pertanyaan saya/ })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('an unreadable answer (a case with a status the contract does not have) is an error state, never a half-drawn list', async () => {
    server.use(http.get('*/api/v1/support/cases', () => HttpResponse.json({ data: [{ ...aCase(1), status: 'PENDING' }], page: 1, pageSize: 10, total: 1 })));
    open('/app/support', demo());
    expect(await screen.findByRole('alert', {}, FIRST_RENDER_WAIT)).toHaveTextContent('Data yang diterima tidak dapat dibaca');
    expect(screen.queryByRole('list', { name: /Pertanyaan saya/ })).not.toBeInTheDocument();
  });

  it('PAGINATION is the server\'s: 25 cases are 3 pages of 10, the total is the server\'s, the address holds the page, and focus returns to the list title', async () => {
    const user = userEvent.setup();
    const made = registered('many_cases');
    seedSupportCasesFor(made.userId, Array.from({ length: 25 }, (_, index) => aCase(index + 1)));
    open('/app/support', made);
    expect(await screen.findByText('Menampilkan 1–10 dari 25 pertanyaan, halaman 1 dari 3', {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: /Pertanyaan saya/ })).getAllByRole('article')[0]).toHaveTextContent('Pertanyaan sintetis 25');
    await user.click(screen.getByRole('button', { name: 'Berikutnya' }));
    expect(await screen.findByText('Menampilkan 11–20 dari 25 pertanyaan, halaman 2 dari 3')).toBeInTheDocument();
    expect(location()).toBe('/app/support?page=2');
    expect(screen.getByRole('heading', { name: 'Pertanyaan saya' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Berikutnya' }));
    expect(await screen.findByText('Menampilkan 21–25 dari 25 pertanyaan, halaman 3 dari 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Berikutnya' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Sebelumnya' }));
    await user.click(screen.getByRole('button', { name: 'Sebelumnya' }));
    expect(await screen.findByText('Menampilkan 1–10 dari 25 pertanyaan, halaman 1 dari 3')).toBeInTheDocument();
    expect(location()).toBe('/app/support');
    // the reads asked for exactly page and pageSize: no search, sort or filter was ever sent
    expect(supportRequests().every((request) => /^\?page=\d&pageSize=10$/.test(request.search))).toBe(true);
  });

  it('a page past the end says so and offers the first page; a hand-edited page ("abc", "0", "1e3") is page 1 and is never sent as written', async () => {
    const user = userEvent.setup();
    const made = registered('few_cases');
    seedSupportCasesFor(made.userId, [aCase(1)]);
    const view = open('/app/support?page=9', made);
    expect(await screen.findByText('Halaman ini tidak berisi pertanyaan.', {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(screen.getByText('Daftar hanya sampai halaman 1.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ke halaman pertama' }));
    expect(await screen.findByText('Pertanyaan sintetis 1')).toBeInTheDocument();
    view.unmount();
    for (const bad of ['abc', '0', '1e3', '-2']) {
      requests = [];
      resetAuthStoreForTests();
      const again = open(`/app/support?page=${bad}`, made);
      expect(await screen.findByText('Pertanyaan sintetis 1', {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
      expect(supportRequests().map((request) => request.search)).toEqual(['?page=1&pageSize=10']);
      again.unmount();
    }
  });

  it('a STALE answer never replaces a newer page: page 2 is slow, the customer goes back to page 1, and page 2 arriving late changes nothing', async () => {
    const user = userEvent.setup();
    const made = registered('stale_pages');
    seedSupportCasesFor(made.userId, Array.from({ length: 15 }, (_, index) => aCase(index + 1)));
    let releaseSecond;
    const second = new Promise((resolve) => { releaseSecond = resolve; });
    server.use(http.get('*/api/v1/support/cases', async ({ request }) => {
      if (new URL(request.url).searchParams.get('page') === '2') await second;
      return undefined;
    }));
    open('/app/support', made);
    await screen.findByText('Menampilkan 1–10 dari 15 pertanyaan, halaman 1 dari 2', {}, FIRST_RENDER_WAIT);
    await user.click(screen.getByRole('button', { name: 'Berikutnya' }));
    expect(await screen.findByText('Memuat pertanyaan…')).toBeInTheDocument();
    act(() => { nav.go('/app/support'); });
    expect(await screen.findByText('Menampilkan 1–10 dari 15 pertanyaan, halaman 1 dari 2')).toBeInTheDocument();
    releaseSecond();
    await act(async () => { await delay(50); });
    expect(screen.getByText('Menampilkan 1–10 dari 15 pertanyaan, halaman 1 dari 2')).toBeInTheDocument();
    expect(main()).not.toHaveTextContent('Pertanyaan sintetis 5');
  });
});

describe('/app/support/:caseId: the case page (DERIVED, no FigCraft screen)', () => {
  it('a RESOLVED case: number, status in words, subject, the facts of the contract, the history with who wrote each message in WORDS, and NOTHING that is not read-only', async () => {
    open('/app/support/1', demo());
    const heading = await screen.findByRole('heading', { level: 1, name: 'Saldo simulasi tidak berubah setelah ganti run' }, FIRST_RENDER_WAIT);
    expect(heading).toHaveFocus();
    expect(main()).toHaveTextContent('SUP-20261203-4KQ2MX');
    expect(main()).toHaveTextContent('Selesai');
    expect(main()).toHaveTextContent('Dana virtual'); // the topic, FUNDING
    const dl = main().querySelector('dl');
    expect(dl).toHaveTextContent('Topik');
    expect(dl).toHaveTextContent('Dibuka');
    expect(dl).toHaveTextContent('Balasan pertama dari tim');
    expect(dl).toHaveTextContent('Selesai');
    const messages = within(screen.getByRole('list', { name: 'Riwayat pesan, yang terlama lebih dulu' })).getAllByRole('article');
    expect(messages.map((item) => item.getAttribute('aria-label'))).toEqual(['Pesan dari Anda', 'Pesan dari Tim BIONS', 'Pesan dari Tim BIONS']);
    expect(messages[0]).toHaveTextContent('Setelah saya memulai run baru');
    expect(main()).toHaveTextContent('Pertanyaan yang sudah selesai tidak menerima balasan baru.');
    // a FINISHED case: no field, no reply form, no close or reopen, no attachment, no staff name, no internal note, no status history
    expect(within(main()).queryAllByRole('textbox')).toEqual([]);
    expect(within(main()).queryByRole('button', { name: /balas|kirim|tutup|buka kembali|lampir|unggah/i })).not.toBeInTheDocument();
    expect(main()).not.toHaveTextContent(/sinta|catatan internal|riwayat status|lampiran/i);
    expect(within(main()).getByRole('link', { name: '← Kembali ke Bantuan' })).toHaveAttribute('href', '/app/support');
    expect(supportRequests().map((request) => `${request.method} ${request.path}`)).toEqual(['GET /support/cases/1']);
  });

  it('an ASSIGNED case says it is ongoing, shows the related order as text, and offers the reply form', async () => {
    open('/app/support/2', demo());
    await screen.findByRole('heading', { level: 1, name: 'Order BNSA belum terisi semua' }, FIRST_RENDER_WAIT);
    expect(main()).toHaveTextContent('Sedang ditangani');
    expect(main()).toHaveTextContent('Order nomor 3');
    expect(main()).not.toHaveTextContent('Selesai'); // an ongoing case has no "finished" fact
    expect(screen.getByRole('form', { name: 'Balas' })).toBeInTheDocument();
    const messages = within(screen.getByRole('list', { name: /Riwayat pesan/ })).getAllByRole('article');
    expect(messages).toHaveLength(4);
    expect(messages[0]).toHaveTextContent('Order saya untuk BNSA baru terisi sebagian.');
    expect(messages[0].querySelector('p')).toHaveClass('whitespace-pre-wrap');
  });

  it('a case that does not exist, and the case of ANOTHER customer, are the SAME page in the same words (nothing says that it exists)', async () => {
    const a = registered('owner_a');
    seedSupportCasesFor(a.userId, [aCase(7, { subject: 'Rahasia milik A' })]);
    const b = registered('other_b');

    const first = open('/app/support/7', b);
    await screen.findByRole('heading', { name: 'Pertanyaan tidak ditemukan' }, FIRST_RENDER_WAIT);
    const crossUserText = main().textContent;
    expect(main()).not.toHaveTextContent('Rahasia milik A');
    first.unmount();

    resetAuthStoreForTests();
    open('/app/support/9999', b);
    await screen.findByRole('heading', { name: 'Pertanyaan tidak ditemukan' }, FIRST_RENDER_WAIT);
    expect(main().textContent).toBe(crossUserText);
    expect(screen.getByRole('heading', { name: 'Pertanyaan tidak ditemukan' })).toHaveFocus();
    expect(within(main()).getByRole('link', { name: '← Kembali ke Bantuan' })).toHaveAttribute('href', '/app/support');
  });

  it('the demo customer\'s case ids are not another customer\'s: a newly registered customer opening /app/support/1 or /2 gets "not found"', async () => {
    for (const id of [1, 2]) {
      resetAuthStoreForTests();
      const view = open(`/app/support/${id}`, registered(`fresh_${id}`));
      await screen.findByRole('heading', { name: 'Pertanyaan tidak ditemukan' }, FIRST_RENDER_WAIT);
      expect(main()).not.toHaveTextContent(/SUP-2026|BNSA|Saldo simulasi/);
      view.unmount();
    }
  });

  it.each(['abc', '0', '-1', '1.5', '007', '1e3', '9007199254740993', '%20', '1%2F2'])('/app/support/%s is the 404 page and NO request is sent (the id is checked before anything is read)', async (id) => {
    open(`/app/support/${id}`, demo());
    expect(await screen.findByRole('heading', { name: 'Halaman tidak ditemukan' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(supportRequests()).toEqual([]);
  });

  it('a failing read of a case is an error with a retry (not the "not found" page); a 403 says the account can not open the page', async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(http.get('*/api/v1/support/cases/:caseId', () => {
      calls += 1;
      return calls === 1 ? HttpResponse.json({ error: { code: 'DATABASE_BUSY', message: 'raw', details: [], requestId: 'r-2' } }, { status: 503 }) : undefined;
    }));
    open('/app/support/2', demo());
    const alert = await screen.findByRole('alert', {}, FIRST_RENDER_WAIT);
    expect(alert).toHaveTextContent('Pertanyaan tidak dapat dimuat');
    expect(screen.queryByRole('heading', { name: 'Pertanyaan tidak ditemukan' })).not.toBeInTheDocument();
    await user.click(within(alert).getByRole('button', { name: 'Coba lagi' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Order BNSA belum terisi semua' })).toBeInTheDocument();
  });

  it('"Muat ulang percakapan" reads the case again (the only way to ask again: no polling, no timer); a failed reload keeps what is shown and says it may be out of date', async () => {
    const user = userEvent.setup();
    open('/app/support/2', demo());
    await screen.findByRole('heading', { level: 1, name: 'Order BNSA belum terisi semua' }, FIRST_RENDER_WAIT);
    server.use(http.get('*/api/v1/support/cases/:caseId', () => HttpResponse.json({ error: { code: 'INTERNAL_ERROR', message: 'x', details: [], requestId: 'r-3' } }, { status: 500 })));
    await user.click(screen.getByRole('button', { name: 'Muat ulang percakapan' }));
    expect(await screen.findByText('Pembaruan terakhir gagal. Isi di bawah mungkin sudah tidak terbaru.')).toBeInTheDocument();
    expect(main()).toHaveTextContent('Order saya untuk BNSA baru terisi sebagian.');
    expect(supportRequests().filter((request) => request.path === '/support/cases/2')).toHaveLength(2);
  });
});

describe('message text is drawn as PLAIN TEXT (D: no interpretation, no links, no overflow)', () => {
  const HOSTILE = [
    '<script>window.__pwned = true</script>',
    '<img src=x onerror="window.__pwned = true"><b>tebal?</b>',
    '**tebal** [klik](javascript:window.__pwned=1) <a href="https://jahat.example">tautan</a>',
    'Baris satu\nBaris dua\n\nBaris empat',
    'https://contoh.example/' + 'a'.repeat(400),
    'Ünïcödé 日本語 😀 مرحبا',
    `evil${BIDI}gpj.exe${ZERO_WIDTH}tersembunyi`,
  ];

  it('script, HTML, Markdown, links, long URLs, Unicode and bidirectional controls: shown as text, never run, never a link, the invisible characters removed, line breaks kept', async () => {
    const made = registered('hostile_text');
    seedSupportCasesFor(made.userId, [aCase(3, {
      subject: '<b>judul</b> <script>window.__pwned = true</script>',
      messages: HOSTILE.map((body, index) => ({ messageId: index + 1, authorType: index % 2 === 0 ? 'CUSTOMER' : 'STAFF', body, createdAt: '2026-12-01T00:00:00Z' })),
    })]);
    open('/app/support/3', made);
    const title = await screen.findByRole('heading', { level: 1, name: /judul/ }, FIRST_RENDER_WAIT);
    expect(title).toHaveTextContent('<b>judul</b> <script>window.__pwned = true</script>');
    const articles = within(screen.getByRole('list', { name: /Riwayat pesan/ })).getAllByRole('article');
    expect(articles).toHaveLength(HOSTILE.length);
    expect(articles[0]).toHaveTextContent('<script>window.__pwned = true</script>');
    expect(articles[1]).toHaveTextContent('<img src=x onerror="window.__pwned = true"><b>tebal?</b>');
    expect(articles[2]).toHaveTextContent('[klik](javascript:window.__pwned=1) <a href="https://jahat.example">tautan</a>');
    expect(articles[3].querySelector('p').textContent).toBe('Baris satu\nBaris dua\n\nBaris empat');
    expect(articles[3].querySelector('p')).toHaveClass('whitespace-pre-wrap');
    expect(articles[4].querySelector('p').textContent).toBe('https://contoh.example/' + 'a'.repeat(400)); // the URL is text
    expect(articles[5]).toHaveTextContent('Ünïcödé 日本語 😀 مرحبا');
    expect(articles[6].querySelector('p').textContent).toBe('evilgpj.exetersembunyi');
    for (const article of articles) expect(article.querySelector('p')).toHaveAttribute('dir', 'auto');
    // nothing was turned into markup
    expect(window.__pwned).toBeUndefined();
    expect(main().querySelector('script, img, b, iframe, style')).toBeNull();
    expect(within(main()).queryAllByRole('link').map((link) => link.textContent)).toEqual(['← Kembali ke Bantuan']);
    expect(main().querySelectorAll('a[href^="http"], a[href^="javascript"]')).toHaveLength(0);
    // long unbroken text wraps instead of widening the page
    expect(articles[4].querySelector('p').className).toMatch(/overflow-wrap:anywhere/);
    expect(title.className).toMatch(/overflow-wrap:anywhere/);
  });

  it('the list draws a hostile subject as text too (one link, to the case page, built from the id only)', async () => {
    const made = registered('hostile_list');
    seedSupportCasesFor(made.userId, [aCase(4, { subject: '<img src=x onerror=alert(1)> ' + 'x'.repeat(300) })]);
    open('/app/support', made);
    const row = await screen.findByRole('article', {}, FIRST_RENDER_WAIT);
    expect(row).toHaveTextContent('<img src=x onerror=alert(1)>');
    expect(main().querySelector('img')).toBeNull();
    expect(within(row).getByRole('link')).toHaveAttribute('href', '/app/support/4');
    expect(row.querySelector('h3').className).toMatch(/overflow-wrap:anywhere/);
  });
});

describe('a notification leads to the case (deep link) and the server decides who may read it', () => {
  it('the demo notification "Tim bantuan membalas kasus Anda" links to /app/support/2, which opens that case', async () => {
    const user = userEvent.setup();
    open('/app/notifications', demo());
    const link = await screen.findByRole('link', { name: 'Buka kasus bantuan: Tim bantuan membalas kasus Anda' }, FIRST_RENDER_WAIT);
    expect(link).toHaveAttribute('href', '/app/support/2');
    await user.click(link);
    expect(await screen.findByRole('heading', { level: 1, name: 'Order BNSA belum terisi semua' })).toBeInTheDocument();
    expect(location()).toBe('/app/support/2');
  });

  it('the other demo notification links to case 1 (it is on page 2 of the notifications)', async () => {
    open('/app/notifications?page=2', demo());
    expect(await screen.findByRole('link', { name: 'Buka kasus bantuan: Kasus bantuan ditutup' }, FIRST_RENDER_WAIT)).toHaveAttribute('href', '/app/support/1');
  });

  it('the same address with NO session goes to login (the route is protected) and no case is read', async () => {
    useAuthStore.getState().markAnonymous();
    render(<MemoryRouter initialEntries={['/app/support/1']}><AppProviders><AppRoutes /></AppProviders><LocationProbe /></MemoryRouter>);
    await waitFor(() => expect(location()).toMatch(/^\/login/));
    expect(supportRequests()).toEqual([]);
  });
});

describe('SESSION isolation: the old session\'s cases are never shown in a new one', () => {
  it('logout while the list is loading: no case ever appears, and the read ends without a late answer being drawn', async () => {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    server.use(http.get('*/api/v1/support/cases', async () => { await gate; return undefined; }));
    open('/app/support', demo());
    expect(await screen.findByText('Memuat pertanyaan…', {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
    act(() => { useAuthStore.getState().clearSession(); });
    release();
    await act(async () => { await delay(50); });
    expect(document.body).not.toHaveTextContent(/SUP-2026|Saldo simulasi|Order BNSA/);
    expect(screen.queryByRole('list', { name: /Pertanyaan saya/ })).not.toBeInTheDocument();
  });

  it('user A\'s case is slow, the session changes to user B: A\'s answer arrives late and is NEVER drawn for B (the authentication generation is part of the read)', async () => {
    const a = registered('session_a');
    seedSupportCasesFor(a.userId, [aCase(7, { subject: 'Rahasia milik A' })]);
    const b = registered('session_b');
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    server.use(http.get('*/api/v1/support/cases/7', async () => { await gate; return undefined; }));
    open('/app/support/7', a);
    expect(await screen.findByText('Memuat pertanyaan…', {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
    act(() => {
      useAuthStore.getState().clearSession();
      useAuthStore.getState().setSession(sessionOf(b.profile, { accessToken: b.token }));
    });
    release();
    await act(async () => { await delay(50); });
    expect(document.body).not.toHaveTextContent('Rahasia milik A');
    // B asked for case 7 with B's token and the server answered "not found"
    expect(await screen.findByRole('heading', { name: 'Pertanyaan tidak ditemukan' })).toBeInTheDocument();
    expect(supportRequests().at(-1).authorization).toBe(`Bearer ${b.token}`);
  });

  it('user switching on the list: A\'s list is replaced by B\'s EMPTY list, with nothing of A for a moment', async () => {
    const a = registered('list_a');
    seedSupportCasesFor(a.userId, [aCase(1, { subject: 'Rahasia milik A' })]);
    const b = registered('list_b');
    open('/app/support', a);
    expect(await screen.findByText('Rahasia milik A', {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
    act(() => {
      useAuthStore.getState().clearSession();
      useAuthStore.getState().setSession(sessionOf(b.profile, { accessToken: b.token }));
    });
    expect(screen.queryByText('Rahasia milik A')).not.toBeInTheDocument();
    expect(await screen.findByText('Belum ada pertanyaan')).toBeInTheDocument();
  });

  it('going from case 1 to case 2 starts clean: the first case is not shown while the second loads', async () => {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    server.use(http.get('*/api/v1/support/cases/2', async () => { await gate; return undefined; }));
    open('/app/support/1', demo());
    await screen.findByRole('heading', { level: 1, name: 'Saldo simulasi tidak berubah setelah ganti run' }, FIRST_RENDER_WAIT);
    act(() => { nav.go('/app/support/2'); });
    expect(await screen.findByText('Memuat pertanyaan…')).toBeInTheDocument();
    expect(screen.queryByText('Saldo simulasi tidak berubah setelah ganti run')).not.toBeInTheDocument();
    release();
    expect(await screen.findByRole('heading', { level: 1, name: 'Order BNSA belum terisi semua' })).toBeInTheDocument();
  });

  it('a token the mock never issued (an UNKNOWN token) never reaches a case: nothing of the demo cases is drawn', async () => {
    open('/app/support', { profile: CUSTOMER, token: 'test-only-token' });
    await act(async () => { await delay(300); });
    expect(document.body).not.toHaveTextContent(/SUP-2026|Saldo simulasi|Order BNSA/);
    expect(supportRequests().every((request) => request.method === 'GET')).toBe(true);
  });

  it('an EXPIRED session never reaches a case either: not even the demo customer\'s own', async () => {
    const made = demo();
    mockAuth.authClock.advance(2 * 60 * 60 * 1000);
    open('/app/support/1', made);
    await act(async () => { await delay(300); });
    expect(document.body).not.toHaveTextContent(/Saldo simulasi tidak berubah|SUP-2026/);
  });

  it('a STAFF session does not get this page (the guard says "Anda tidak memiliki akses") and no Support read is made', async () => {
    open('/app/support', { profile: STAFF, token: callerOf(3, STAFF).token });
    expect(await screen.findByRole('heading', { name: 'Anda tidak memiliki akses' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/Pertanyaan saya/);
    expect(supportRequests()).toEqual([]);
  });
});

describe('nothing is kept, nothing is written, nothing is polled', () => {
  it('no case text reaches browser storage; the list and a case are each read ONCE (no timer, no polling) and nothing but GET is sent', async () => {
    const user = userEvent.setup();
    open('/app/support', demo());
    await screen.findByRole('list', { name: /Pertanyaan saya/ }, FIRST_RENDER_WAIT);
    await user.click(screen.getByRole('link', { name: /Buka pertanyaan SUP-20261209-7HZ9RT/ }));
    await screen.findByRole('heading', { level: 1, name: 'Order BNSA belum terisi semua' });
    await act(async () => { await delay(150); });
    expect(supportRequests().map((request) => `${request.method} ${request.path}`)).toEqual(['GET /support/cases', 'GET /support/cases/2']);
    expect(localStorage.length + sessionStorage.length).toBe(0);
    expect(requests.filter((request) => request.method !== 'GET' && !request.path.startsWith('/auth/'))).toEqual([]);
  });

  it('keyboard only: Tab reaches the link of a case, Enter opens it, and the case heading takes focus', async () => {
    const user = userEvent.setup();
    open('/app/support', demo());
    const link = await screen.findByRole('link', { name: /Buka pertanyaan SUP-20261209-7HZ9RT/ }, FIRST_RENDER_WAIT);
    act(() => link.focus());
    expect(link).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { level: 1, name: 'Order BNSA belum terisi semua' })).toHaveFocus();
  });
});
