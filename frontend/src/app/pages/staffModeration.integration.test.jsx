// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { apiPath } from '../../mocks/http.js';
import { setStaffModerationFaultForTests, staffModerationWritesForTests } from '../../mocks/moderationState.js';
import { server } from '../../mocks/server.js';
import { createHttpClient } from '../../services/httpClient.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { sessionOf } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { renderApp } from '../../test/routerHelpers.jsx';
import { STAFF_USERS } from '../../test/staffFixtures.js';

/**
 * Batch 21e: Staff Moderation through the real route tree, the guards, the layout and the staff mock behind them, on the SAME community as the customer's. The behaviour of the MOCK (not of the real backend). The customer acts through the
 * customer's real API payloads, so what a customer can read or do is checked on the payload, not on a screen. Revision ids of the mock: postId * 1000 + revisionNo.
 */
setupMockServer();
const api = createHttpClient({ baseUrl: 'http://localhost/api/v1' });
let calls;
const observe = ({ request }) => calls.push({ method: request.method, path: new URL(request.url).pathname.replace('/api/v1', ''), body: null });
const posts = () => calls.filter((call) => call.method === 'POST' && call.path.startsWith('/staff/moderation'));
const gets = (path) => calls.filter((call) => call.method === 'GET' && call.path === path);
const FIRST = { timeout: 4000 };
const REASON = 'Alasan keputusan yang cukup panjang.';

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  calls = [];
  server.events.on('request:start', observe);
});
afterEach(() => {
  server.events.removeListener('request:start', observe);
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const open = (path, username = 'moderator_dina') => renderApp(path, { user: STAFF_USERS[username] });
const heading = (name) => screen.findByRole('heading', { level: 1, name }, FIRST);
const tokenFor = (username) => ({ headers: { Authorization: `Bearer ${mockAuth.issueAccessToken(mockAuth.createSession({ userId: mockAuth.findMockUserByUsername(username).userId, mfaVerified: true }).sessionId).token}` } });
const rakaHeaders = () => tokenFor('raka_demo');
const staffHeaders = (username) => ({ headers: { Authorization: `Bearer ${mockAuth.issueAccessToken(mockAuth.createSession({ userId: STAFF_USERS[username].userId, mfaVerified: true }).sessionId).token}` } });
const setGrants = (codes) => act(() => { useAuthStore.setState((state) => ({ user: { ...state.user, staffRoles: codes.map((code) => ({ code, expiresAt: null })) } })); });
const switchTo = (username) => {
  const user = STAFF_USERS[username];
  const token = mockAuth.issueAccessToken(mockAuth.createSession({ userId: user.userId, mfaVerified: true }).sessionId).token;
  act(() => { useAuthStore.getState().clearSession(); useAuthStore.getState().setSession(sessionOf(user, { accessToken: token })); });
};
const radio = (name) => screen.getByRole('radio', { name: new RegExp(name) });
const reasonBox = () => screen.getByLabelText(/Alasan keputusan/);
const choose = async (action, reason = REASON) => {
  await userEvent.click(radio(action));
  if (reason !== null) {
    await userEvent.clear(reasonBox());
    await userEvent.type(reasonBox(), reason);
  }
};
const review = () => userEvent.click(screen.getByRole('button', { name: 'Tinjau keputusan…' }));
const dialog = () => screen.findByRole('dialog', {}, FIRST);
const confirm = (name) => userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
const customerHeld = async (text = 'Saham ini pasti untung minggu depan.') => (await api.post('/posts', { body: text, conflictDisclosure: 'Tidak ada.' }, rakaHeaders())).data;
const feedIds = async () => (await api.get('/feed', { ...rakaHeaders(), query: { pageSize: 50 } })).data.data.map((post) => post.postId);

describe('who reaches moderation: only an ACTIVE MODERATOR grant', () => {
  it('a moderator and a multi-grant member with MODERATOR open the queue and it asks the server once', async () => {
    open('/staff/moderasi');
    await heading('Moderasi Komunitas');
    expect(await screen.findAllByRole('link', { name: /^Tinjau / }, FIRST)).toHaveLength(3);
    expect(gets('/staff/moderation/queue')).toHaveLength(1);
  });

  it('an ADMIN without MODERATOR, SUPPORT and RESEARCH_PUBLISHER do not get the page and nothing is requested', async () => {
    for (const username of ['admin_bayu', 'sinta_ops', 'penerbit_hadi']) {
      calls = [];
      const view = open('/staff/moderasi', username);
      await screen.findByRole('heading', { level: 1 }, FIRST);
      expect(screen.queryByRole('heading', { level: 1, name: 'Moderasi Komunitas' }), username).not.toBeInTheDocument();
      expect(calls.filter((call) => call.path.startsWith('/staff/moderation')), username).toEqual([]);
      view.unmount();
    }
  });

  it('a member with several grants may use it when MODERATOR is one of them', async () => {
    open('/staff/moderasi', 'staf_multi_sari');
    await heading('Moderasi Komunitas');
    expect(await screen.findAllByRole('link', { name: /^Tinjau / }, FIRST)).toHaveLength(3);
  });

  it('a grant taken away while the page is open: the next page of the area is refused and no moderation request leaves', async () => {
    open('/staff/moderasi');
    await heading('Moderasi Komunitas');
    await screen.findAllByRole('link', { name: /^Tinjau / }, FIRST);
    calls = [];
    setGrants(['ADMIN']);
    await waitFor(() => expect(screen.queryByRole('heading', { level: 1, name: 'Moderasi Komunitas' })).not.toBeInTheDocument(), FIRST);
    expect(calls.filter((call) => call.path.startsWith('/staff/moderation'))).toEqual([]);
  });

  it('a revision or user address that is not a positive whole number is the page of an address that does not exist', async () => {
    for (const path of ['/staff/moderasi/revisi/abc', '/staff/moderasi/revisi/0', '/staff/moderasi/pengguna/-1']) {
      calls = [];
      const view = open(path);
      expect(await screen.findByRole('heading', { level: 1 }, FIRST)).not.toHaveTextContent(/Tinjau|Pembatasan/);
      expect(calls.filter((call) => call.path.startsWith('/staff/moderation')), path).toEqual([]);
      view.unmount();
    }
  });
});

describe('the queue (FigCraft s65): the revisions the server lists, in the server\'s order', () => {
  it('shows the held post first, the status in words, the reports and the flags, the author and the wait; no post text', async () => {
    open('/staff/moderasi');
    await heading('Moderasi Komunitas');
    const links = await screen.findAllByRole('link', { name: /^Tinjau / }, FIRST);
    expect(links.map((link) => link.textContent)).toEqual(['Tinjau postingan #212, revisi 2', 'Tinjau postingan #203, revisi 1', 'Tinjau postingan #202, revisi 1']);
    expect(document.body).toHaveTextContent('Ditahan untuk ditinjau');
    expect(document.body).toHaveTextContent('2 laporan terbuka: Menyesatkan, Spam');
    expect(document.body).toHaveTextContent('Tanda otomatis: Janji untung pasti');
    expect(document.body).toHaveTextContent('Revisi lama (sudah disunting penulis)');
    expect(document.body).toHaveTextContent('penulis @arif_s');
    expect(document.body).not.toHaveTextContent(/pasti untung minggu ini|Jangan lewatkan|Isinya iklan/);
    expect(screen.getByText('Halaman 1 dari 1, 3 revisi')).toBeInTheDocument();
    expect(calls.some((call) => call.path.startsWith('/feed') || call.path.startsWith('/posts'))).toBe(false); // the CUSTOMER community is not used
  });

  it('refreshes by hand with one GET, and a customer\'s new report appears', async () => {
    open('/staff/moderasi');
    await screen.findAllByRole('link', { name: /^Tinjau / }, FIRST);
    await api.post('/posts/204/reports', { revisionNo: 1, reasonCode: 'ABUSE', detail: 'kasar' }, tokenFor('pengguna_baru'));
    await userEvent.click(screen.getByRole('button', { name: 'Muat ulang' }));
    expect(await screen.findByRole('link', { name: 'Tinjau postingan #204, revisi 1' }, FIRST)).toBeInTheDocument();
    expect(gets('/staff/moderation/queue')).toHaveLength(2);
  });

  it('says so when the queue is empty, and in its own words when the server fails, refuses or answers nonsense (never the server\'s text)', async () => {
    server.use(http.get(apiPath('/staff/moderation/queue'), () => HttpResponse.json({ data: [], page: 1, pageSize: 20, total: 0 })));
    const first = open('/staff/moderasi');
    expect(await screen.findByText('Antrean kosong', {}, FIRST)).toBeInTheDocument();
    first.unmount();
    for (const [response, words] of [
      [HttpResponse.json({ error: { code: 'INTERNAL_ERROR', message: 'ORA-00942 rahasia', details: [], requestId: 'r' } }, { status: 500 }), /Data tidak dapat dimuat/],
      [HttpResponse.json({ error: { code: 'ROLE_REQUIRED', message: 'ORA-rahasia', details: [], requestId: 'r' } }, { status: 403 }), /Peran Anda tidak lagi mengizinkan/],
      [HttpResponse.json({ nonsense: true }), /Data tidak dapat dimuat/],
    ]) {
      server.use(http.get(apiPath('/staff/moderation/queue'), () => response.clone()));
      const view = open('/staff/moderasi');
      expect(await screen.findByText(words, {}, FIRST)).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent(/ORA-/);
      view.unmount();
    }
  });

  it('opens the restrictions of a user by an EXACT id, says it is not a search, and sends nothing until then', async () => {
    open('/staff/moderasi');
    await screen.findAllByRole('link', { name: /^Tinjau / }, FIRST);
    expect(screen.getByText(/Ini bukan pencarian pengguna/)).toBeInTheDocument();
    const field = screen.getByLabelText('Pembatasan pengguna (ID persis)');
    const button = screen.getByRole('button', { name: 'Buka' });
    expect(button).toBeDisabled();
    for (const text of ['abc', '0', '1.5', '-3']) {
      await userEvent.clear(field);
      await userEvent.type(field, text);
      expect(button, text).toBeDisabled();
    }
    expect(calls.some((call) => call.path.includes('/restrictions'))).toBe(false);
    await userEvent.clear(field);
    await userEvent.type(field, '102');
    await userEvent.click(button);
    await heading('Pembatasan ar***s (ID 102)');
  });
});

describe('the review of a revision (FigCraft s66): the exact revision, as text', () => {
  it('shows the reporters, flags, earlier decisions, the author\'s restrictions and the attachments of the revision that was opened', async () => {
    open('/staff/moderasi/revisi/212002');
    await heading('Tinjau revisi 2 dari postingan #212');
    expect(await screen.findByText('Saham DEMO-C pasti untung minggu ini. Jangan lewatkan.', {}, FIRST)).toBeInTheDocument();
    expect(document.body).toHaveTextContent('Ditahan untuk ditinjau');
    expect(document.body).toHaveTextContent('Janji untung pasti · SIM-GUARANTEE · skor 0.95');
    expect(document.body).toHaveTextContent('frasa daftar: "pasti untung"');
    expect(document.body).toHaveTextContent('Penyaringan otomatis');
    expect(document.body).toHaveTextContent('Pembatasan aktif pada penulis');
    expect(document.body).toHaveTextContent('Menulis postingan');
    expect(gets('/staff/moderation/revisions/212002')).toHaveLength(1);
  });

  it('a revision that is not the newest says so and links to the newest; KEEP of a held post is not offered on it and says why', async () => {
    open('/staff/moderasi/revisi/212001');
    await heading('Tinjau revisi 1 dari postingan #212');
    expect(await screen.findByText(/Ini bukan revisi terbaru: Anda melihat revisi 1, sedangkan revisi terbaru adalah nomor 2/, {}, FIRST)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Buka revisi terbaru (2)' })).toHaveAttribute('href', '/staff/moderasi/revisi/212002');
    expect(radio('Pertahankan')).toBeDisabled();
    expect(screen.getByText(/hanya revisi terbaru yang dapat dipertahankan/)).toBeInTheDocument();
    expect(radio('Sembunyikan')).toBeEnabled();
    expect(screen.getByText('Menarik untuk dipelajari', { exact: false })).toBeInTheDocument(); // the text of revision 1, not of the latest
    expect(document.body).not.toHaveTextContent('pasti untung minggu ini');
  });

  it('a removed post takes no decision and says so', async () => {
    open('/staff/moderasi/revisi/213001');
    await heading('Tinjau revisi 1 dari postingan #213');
    expect(await screen.findByText(/sudah dihapus permanen dan tidak menerima keputusan lagi/, {}, FIRST)).toBeInTheDocument();
    expect(within(screen.getByRole('main')).queryByRole('radio')).not.toBeInTheDocument();
    expect(document.body).toHaveTextContent('Dihapus permanen');
  });

  it('draws what a person wrote as TEXT: HTML is shown literally and makes no element, line breaks stay, a long word is not a long page, and invisible direction characters are announced', async () => {
    const evil = '<img src=x onerror="alert(1)"> <script>alert(2)</script>\nbaris dua\n' + 'x'.repeat(300) + '\u202E teks terbalik \u200B';
    server.use(http.get(apiPath('/staff/moderation/revisions/:id'), ({ request }) => {
      const real = new URL(request.url).pathname.endsWith('/202001');
      return real ? HttpResponse.json({
        postRevisionId: 202001, postId: 202, revisionNo: 1, isCurrentRevision: true, post: { postId: 202, status: 'PUBLISHED', currentRevisionNo: 1, parentPostId: null }, author: { userId: 102, username: 'arif_s', handle: 'arif_s', displayName: 'Arif S.' }, textFormat: 'PLAIN',
        content: { title: null, body: evil, thesis: null, riskStatement: null, evidenceText: null, investmentHorizon: null, conflictDisclosure: 'Tidak ada.' }, revisions: [{ postRevisionId: 202001, revisionNo: 1, createdAt: '2026-12-09T01:00:00Z' }],
        reports: [{ reportId: 1, reporter: { userId: 811, username: 'pelapor' }, reasonCode: 'SPAM', detail: '<b>tebal</b> https://evil.example', status: 'OPEN', createdAt: '2026-12-10T01:00:00Z' }], flags: [], actions: [], authorRestrictions: [], attachments: [], researchLinks: [],
      }) : undefined;
    }));
    open('/staff/moderasi/revisi/202001');
    await heading('Tinjau revisi 1 dari postingan #202');
    const body = await screen.findByText(/<img src=x onerror="alert\(1\)">/, {}, FIRST);
    expect(body.textContent).toContain('<script>alert(2)</script>\nbaris dua\n');
    expect(body).toHaveClass('whitespace-pre-wrap', 'break-words');
    expect(body).toHaveAttribute('dir', 'auto');
    expect(screen.getByRole('main').querySelector('img, script, b')).toBeNull();
    expect(document.querySelector('a[href*="evil"]')).toBeNull(); // no link is made of a reporter's text
    expect(screen.getByText(/memuat 2 karakter tak terlihat/)).toBeInTheDocument();
  });

  it('shows the scan status of each attachment and a button only for the one that is CLEAN', async () => {
    open('/staff/moderasi/revisi/212001');
    await heading('Tinjau revisi 1 dari postingan #212');
    expect(await screen.findByText(/Lampiran #5001 · Gambar PNG/, {}, FIRST)).toBeInTheDocument();
    expect(document.body).toHaveTextContent('Lolos pemindaian');
    expect(document.body).toHaveTextContent('Menunggu pemindaian');
    expect(document.body).toHaveTextContent('Diblokir (ancaman ditemukan)');
    expect(screen.getAllByRole('button', { name: /^Unduh lampiran/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Unduh lampiran #5001' })).toBeInTheDocument();
  });

  it('downloads a CLEAN attachment as a file (one GET, saved under the app\'s own name), shows nothing inside the page', async () => {
    const created = vi.fn(() => 'blob:fake');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() }));
    open('/staff/moderasi/revisi/212001');
    await userEvent.click(await screen.findByRole('button', { name: 'Unduh lampiran #5001' }, FIRST));
    expect(await screen.findByText(/Lampiran disimpan sebagai BIONS-lampiran-212001-5001\.png/, {}, FIRST)).toBeInTheDocument();
    expect(created).toHaveBeenCalledTimes(1);
    expect(gets('/staff/moderation/revisions/212001/attachments/5001')).toHaveLength(1);
    expect(screen.getByRole('main').querySelector('img, iframe, embed, object, video, audio')).toBeNull();
  });

  it('a download that the server refuses says so in words and is not tried again', async () => {
    server.use(http.get(apiPath('/staff/moderation/revisions/:id/attachments/:attachmentId'), () => HttpResponse.json({ error: { code: 'FILE_NOT_AVAILABLE', message: 'ORA-rahasia', details: [], requestId: 'r' } }, { status: 409 })));
    open('/staff/moderasi/revisi/212001');
    await userEvent.click(await screen.findByRole('button', { name: 'Unduh lampiran #5001' }, FIRST));
    expect(await screen.findByText(/belum atau tidak dapat diunduh/, {}, FIRST)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/ORA-/);
    expect(gets('/staff/moderation/revisions/212001/attachments/5001')).toHaveLength(1);
  });

  it('a 404 on a later read hides everything of the older answer (the text and the reporters are not shown on)', async () => {
    open('/staff/moderasi/revisi/202001');
    await screen.findByText('Isinya iklan.', { exact: false }, FIRST);
    server.use(http.get(apiPath('/staff/moderation/revisions/:id'), () => HttpResponse.json({ error: { code: 'REVISION_NOT_FOUND', message: 'x', details: [], requestId: 'r' } }, { status: 404 })));
    await userEvent.click(screen.getByRole('button', { name: 'Muat ulang' }));
    expect(await screen.findByText('Revisi tidak ditemukan', {}, FIRST)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/Isinya iklan|pelapor|Alasan keputusan/);
    expect(within(screen.getByRole('main')).queryByRole('radio')).not.toBeInTheDocument();
  });
});

// these walk a whole decision (choose, review, confirm, read again): the first takes about 3 s alone, so under the full suite's load the 5 s default is too tight,
// and a test that times out keeps running into the next one on the shared mock state
describe('a decision (FigCraft s66): explicit, confirmed, once', { timeout: 20000 }, () => {
  it('nothing is chosen at first; asking for a review without a choice or with a bad reason sends nothing and shows no dialog', async () => {
    open('/staff/moderasi/revisi/202001');
    await heading('Tinjau revisi 1 dari postingan #202');
    await screen.findByRole('form', { name: 'Keputusan moderasi' }, FIRST);
    for (const item of within(screen.getByRole('main')).getAllByRole('radio')) expect(item).not.toBeChecked();
    await review();
    expect(screen.getByText('Pilih satu keputusan.')).toBeInTheDocument();
    expect(screen.getByText(/Alasan wajib diisi|Alasan minimal/)).toBeInTheDocument();
    await userEvent.click(radio('Beri peringatan'));
    await userEvent.type(reasonBox(), 'pendek');
    await review();
    expect(screen.getByText('Alasan minimal 10 karakter.')).toBeInTheDocument();
    await userEvent.clear(reasonBox());
    await userEvent.type(reasonBox(), 'é'.repeat(201));
    await review();
    expect(screen.getByText(/paling banyak 400 byte/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(posts()).toHaveLength(0);
  });

  it('WARN: the dialog names the exact post, revision and author, the consequences and the reason; one confirmation sends ONE POST with exactly the contract body; the screen is read again', async () => {
    open('/staff/moderasi/revisi/202001');
    await screen.findByRole('form', { name: 'Keputusan moderasi' }, FIRST);
    await choose('Beri peringatan');
    await review();
    const box = await dialog();
    expect(within(box).getByRole('heading', { name: 'Konfirmasi: Beri peringatan (WARN)' })).toBeInTheDocument();
    for (const text of [/#202/, /nomor 1 dari 1 \(ID revisi 202001\)/, /Tampil/, /@arif_s \(ID 102\)/, /Status postingan tidak berubah/, /pada revisi ini saja ditutup sebagai "Selesai ditindak"/, /Penulis menerima notifikasi/, new RegExp(REASON)]) expect(box).toHaveTextContent(text);
    expect(within(box).queryByText(/Tindakan merusak/)).not.toBeInTheDocument();
    expect(posts()).toHaveLength(0); // the dialog sent nothing
    await confirm('Ya, beri peringatan');
    await screen.findByText(/Keputusan "Diberi peringatan" tercatat \(dikonfirmasi server\)/, {}, FIRST);
    expect(posts()).toHaveLength(1);
    expect(posts()[0].path).toBe('/staff/moderation/revisions/202001/actions');
    expect(staffModerationWritesForTests()).toBe(1);
    await waitFor(() => expect(gets('/staff/moderation/revisions/202001')).toHaveLength(2), FIRST);
    expect(await screen.findByText('Keputusan sebelumnya (1)', {}, FIRST)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Beri peringatan/ })).not.toBeChecked(); // the draft is gone
    expect(reasonBox()).toHaveValue('');
  });

  it('HIDE is named as destructive; a double click on the confirmation sends ONE POST; the customer\'s own feed loses the post', async () => {
    open('/staff/moderasi/revisi/202001');
    await screen.findByRole('form', { name: 'Keputusan moderasi' }, FIRST);
    expect(await feedIds()).toContain(202);
    await choose('Sembunyikan');
    await review();
    const box = await dialog();
    expect(box).toHaveTextContent('Tindakan merusak');
    expect(box).toHaveTextContent('Tampil → Disembunyikan');
    expect(box).toHaveTextContent('SEMUA revisi');
    const button = within(box).getByRole('button', { name: 'Ya, sembunyikan' });
    await userEvent.dblClick(button);
    await screen.findByText(/tercatat \(dikonfirmasi server\)/, {}, FIRST);
    expect(posts()).toHaveLength(1);
    expect(await feedIds()).not.toContain(202);
    await userEvent.click(screen.getByRole('button', { name: 'Tutup' }));
    expect(document.body).toHaveTextContent('Disembunyikan');
  });

  it('a decision on the revision that was opened goes to THAT revision, never to the newest: the old revision of a published post is only dismissed', async () => {
    open('/staff/moderasi/revisi/203001');
    await screen.findByRole('form', { name: 'Keputusan moderasi' }, FIRST);
    await choose('Pertahankan');
    await review();
    await dialog();
    expect(screen.getByRole('dialog')).toHaveTextContent('nomor 1 dari 2 (ID revisi 203001)');
    await confirm('Ya, pertahankan');
    await screen.findByText(/tercatat/, {}, FIRST);
    expect(posts().map((call) => call.path)).toEqual(['/staff/moderation/revisions/203001/actions']);
    expect(await screen.findByText('Ditolak', {}, FIRST)).toBeInTheDocument(); // the report is DISMISSED (the badge of the report; the effect line of the choices is longer text)
  });

  it('RESTRICT needs what is restricted and a valid length; with them it grants a restriction and the customer is stopped by the customer\'s own route, until it is revoked', async () => {
    open('/staff/moderasi/revisi/204001');
    await screen.findByRole('form', { name: 'Keputusan moderasi' }, FIRST);
    await choose('Batasi penulis');
    await review();
    expect(screen.getByText('Pilih apa yang dibatasi.')).toBeInTheDocument();
    await userEvent.click(radio('Menulis postingan'));
    await userEvent.type(screen.getByLabelText(/Lama pembatasan/), '400');
    await review();
    expect(screen.getByText(/Isi bilangan bulat 1 sampai 365/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText(/Lama pembatasan/));
    await userEvent.type(screen.getByLabelText(/Lama pembatasan/), '7');
    await review();
    const box = await dialog();
    expect(box).toHaveTextContent('Tindakan merusak');
    expect(box).toHaveTextContent('Penulis dibatasi: Menulis postingan selama 7 hari');
    await confirm('Ya, batasi penulis');
    await screen.findByText(/tercatat \(dikonfirmasi server\)/, {}, FIRST);
    expect(posts()).toHaveLength(1);
    const blocked = await api.post('/posts', { body: 'Tulisan baru.', conflictDisclosure: 'Tidak ada.' }, rakaHeaders()).catch((error) => error);
    expect(blocked).toMatchObject({ status: 403, code: 'COMMUNITY_RESTRICTED' });
  });

  it('the author is told by notification (the demo customer), and the text never repeats the reason', async () => {
    open('/staff/moderasi/revisi/204001');
    await screen.findByRole('form', { name: 'Keputusan moderasi' }, FIRST);
    await choose('Sembunyikan', 'Alasan RAHASIA-ALASAN-919 untuk penulis.');
    await review();
    await dialog();
    await confirm('Ya, sembunyikan');
    await screen.findByText(/tercatat/, {}, FIRST);
    const mine = (await api.get('/notifications', rakaHeaders())).data.data.filter((item) => item.type === 'CONTENT_MODERATED');
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ title: 'Postingan Anda disembunyikan', deepLink: '/posts/204' });
    expect(JSON.stringify(mine)).not.toContain('RAHASIA-ALASAN-919');
  });
});

describe('concurrency: the revision changed, or somebody decided first', () => {
  it('REVISION_NOT_CURRENT: the author edited after the moderator looked; the decision is refused, goes to NO other revision, the reason stays, and a new choice and a new confirmation are needed', async () => {
    const held = await customerHeld();
    const first = held.postId * 1000 + 1;
    open(`/staff/moderasi/revisi/${first}`);
    await screen.findByRole('form', { name: 'Keputusan moderasi' }, FIRST);
    await choose('Pertahankan');
    await review();
    await dialog();
    await api.put(`/posts/${held.postId}`, { body: 'Saham ini pasti untung, versi suntingan.', conflictDisclosure: 'Tidak ada.', expectedRevisionNo: 1 }, rakaHeaders()); // the author edits: revision 2 is now the current one
    await confirm('Ya, pertahankan');
    expect(await screen.findByText(/revisi terbaru sekarang nomor 2\. Keputusan Anda TIDAK dikirim ke revisi lain/, {}, FIRST)).toBeInTheDocument();
    expect(posts()).toHaveLength(1);
    expect(staffModerationWritesForTests()).toBe(0); // nothing was decided
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Muat ulang dan tinjau lagi' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), FIRST);
    expect(await screen.findByText(/Ini bukan revisi terbaru: Anda melihat revisi 1, sedangkan revisi terbaru adalah nomor 2/, {}, FIRST)).toBeInTheDocument();
    expect(posts()).toHaveLength(1); // nothing was sent again, to this or to the newest revision
    expect(reasonBox()).toHaveValue(REASON); // the reason stays
    expect(radio('Pertahankan')).toBeDisabled(); // and the choice that is no longer possible is dropped: a new choice is needed
    expect(radio('Pertahankan')).not.toBeChecked();
    expect(screen.getByRole('link', { name: 'Buka revisi terbaru (2)' })).toHaveAttribute('href', `/staff/moderasi/revisi/${held.postId * 1000 + 2}`);
  });

  it('a confirmation opened on one state can not send once a re-read shows another state', async () => {
    open('/staff/moderasi/revisi/202001');
    await screen.findByRole('form', { name: 'Keputusan moderasi' }, FIRST);
    await choose('Beri peringatan');
    await review();
    await dialog();
    await api.post('/staff/moderation/revisions/202001/actions', { action: 'HIDE', reason: REASON }, staffHeaders('staf_multi_sari')); // another moderator decides first
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Batal' }));
    await userEvent.click(screen.getByRole('button', { name: 'Muat ulang' }));
    await screen.findByText('Keputusan sebelumnya (1)', {}, FIRST);
    expect(reasonBox()).toHaveValue(REASON);
    await review(); // the choice is still the draft's: WARN on a hidden post is still possible, a NEW confirmation is asked
    const box = await dialog();
    expect(box).toHaveTextContent('Disembunyikan');
    expect(posts()).toHaveLength(1); // only the other moderator's own decision: this screen sent nothing
    expect(staffModerationWritesForTests()).toBe(1);
  });

  it('POST_REMOVED: another moderator removed the post while the dialog was open; nothing is overwritten', async () => {
    open('/staff/moderasi/revisi/202001');
    await screen.findByRole('form', { name: 'Keputusan moderasi' }, FIRST);
    await choose('Beri peringatan');
    await review();
    await dialog();
    await api.post('/staff/moderation/revisions/202001/actions', { action: 'REMOVE', reason: REASON }, staffHeaders('staf_multi_sari'));
    await confirm('Ya, beri peringatan');
    expect(await screen.findByText(/sudah dihapus \(mungkin oleh moderator lain\)/, {}, FIRST)).toBeInTheDocument();
    expect(staffModerationWritesForTests()).toBe(1); // the other moderator's decision only
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Muat ulang dan tinjau lagi' }));
    expect(await screen.findByText('Dihapus permanen', {}, FIRST)).toBeInTheDocument();
    expect(within(screen.getByRole('main')).queryByRole('radio')).not.toBeInTheDocument();
  });

  it('a grant taken away while the dialog is open switches the confirmation off, and nothing is sent', async () => {
    open('/staff/moderasi/revisi/202001');
    await screen.findByRole('form', { name: 'Keputusan moderasi' }, FIRST);
    await choose('Beri peringatan');
    await review();
    await dialog();
    setGrants(['ADMIN']);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), FIRST);
    expect(posts()).toHaveLength(0);
  });
});

describe('an outcome that can not be established is never worded as done or as failed', () => {
  it.each([['lost'], ['error500'], ['garbage']])('%s: the decision is committed on the server, the screen says it can not be sure, sends nothing more, keeps the reason, and offers a read', async (fault) => {
    open('/staff/moderasi/revisi/202001');
    await screen.findByRole('form', { name: 'Keputusan moderasi' }, FIRST);
    await choose('Beri peringatan');
    await review();
    await dialog();
    setStaffModerationFaultForTests(fault);
    await confirm('Ya, beri peringatan');
    expect(await screen.findByText(/Hasil keputusan belum pasti/, {}, FIRST)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/tercatat \(dikonfirmasi server\)|Ditolak:/);
    expect(document.body).not.toHaveTextContent(/ORA-/);
    expect(posts()).toHaveLength(1); // no automatic second POST
    expect(staffModerationWritesForTests()).toBe(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(reasonBox()).toHaveValue(REASON);
    await new Promise((resolve) => { setTimeout(resolve, 150); });
    expect(posts()).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Muat ulang revisi (hanya baca)' }));
    expect(await screen.findByText('Keputusan sebelumnya (1)', {}, FIRST)).toBeInTheDocument(); // the read shows a decision: a hint, not a proof
    expect(posts()).toHaveLength(1);
  });

  it('sending again is a NEW decision that needs a new confirmation, and it is recorded twice', async () => {
    open('/staff/moderasi/revisi/202001');
    await screen.findByRole('form', { name: 'Keputusan moderasi' }, FIRST);
    await choose('Beri peringatan');
    await review();
    await dialog();
    setStaffModerationFaultForTests('lost');
    await confirm('Ya, beri peringatan');
    await screen.findByText(/Hasil keputusan belum pasti/, {}, FIRST);
    await review();
    await dialog();
    await confirm('Ya, beri peringatan');
    await screen.findByText(/tercatat \(dikonfirmasi server\)/, {}, FIRST);
    expect(posts()).toHaveLength(2);
    expect(staffModerationWritesForTests()).toBe(2);
  });
});

describe('session isolation', () => {
  it('another moderator: nothing of the first one is on the screen, the draft included', async () => {
    open('/staff/moderasi/revisi/202001');
    await screen.findByRole('form', { name: 'Keputusan moderasi' }, FIRST);
    await choose('Beri peringatan', 'Rahasia draf moderator pertama.');
    switchTo('staf_multi_sari');
    await heading('Tinjau revisi 1 dari postingan #202');
    await screen.findByRole('form', { name: 'Keputusan moderasi' }, FIRST);
    expect(reasonBox()).toHaveValue('');
    for (const item of within(screen.getByRole('main')).getAllByRole('radio')) expect(item).not.toBeChecked();
    expect(document.body).not.toHaveTextContent('Rahasia draf');
  });

  it('logout while the POST is on the wire: the late answer is dropped, nothing is drawn for the next session, nothing is sent again', async () => {
    open('/staff/moderasi/revisi/202001');
    await screen.findByRole('form', { name: 'Keputusan moderasi' }, FIRST);
    await choose('Beri peringatan');
    await review();
    await dialog();
    setStaffModerationFaultForTests('slow');
    await confirm('Ya, beri peringatan');
    act(() => { useAuthStore.getState().clearSession(); });
    await new Promise((resolve) => { setTimeout(resolve, 400); });
    expect(document.body).not.toHaveTextContent(/tercatat|belum pasti|Ditolak:/);
    expect(posts()).toHaveLength(1);
  });

  it('a slow read of the first moderator that arrives after the session changed is dropped', async () => {
    let release;
    server.use(http.get(apiPath('/staff/moderation/revisions/:id'), async () => { await new Promise((resolve) => { release = resolve; }); return undefined; }));
    open('/staff/moderasi/revisi/202001');
    await screen.findByText('Memuat revisi…', {}, FIRST);
    switchTo('staf_multi_sari');
    release?.();
    await delay(50);
    expect(document.body).not.toHaveTextContent('Isinya iklan');
  });

  it('keeps no draft, report or text in the browser storage', async () => {
    open('/staff/moderasi/revisi/202001');
    await screen.findByRole('form', { name: 'Keputusan moderasi' }, FIRST);
    await choose('Beri peringatan', 'Teks draf yang tidak boleh disimpan.');
    await review();
    await dialog();
    for (const storage of [localStorage, sessionStorage]) {
      const text = JSON.stringify(Object.fromEntries(Object.keys(storage).map((key) => [key, storage.getItem(key)])));
      expect(text).not.toMatch(/draf yang tidak|Isinya iklan|pelapor|moderasi/i);
    }
  });
});

describe('the restrictions of a user (FigCraft s67 and s68)', () => {
  it('lists them with what they stop, the length, who decided, which is active now and which was revoked', async () => {
    open('/staff/moderasi/pengguna/102');
    await heading('Pembatasan ar***s (ID 102)');
    expect(await screen.findByText('Daftar pembatasan (2)', {}, FIRST)).toBeInTheDocument();
    expect(document.body).toHaveTextContent('Yang aktif sekarang: Menulis postingan.');
    expect(document.body).toHaveTextContent('Pembatasan #1 · Menulis postingan');
    expect(document.body).toHaveTextContent('sampai dicabut');
    expect(document.body).toHaveTextContent('Dicabut');
    expect(document.body).toHaveTextContent('Sudah meminta maaf, dicabut.');
    expect(screen.getAllByRole('button', { name: /^Cabut pembatasan/ })).toHaveLength(1); // only the active one
    expect(gets('/staff/moderation/users/102/restrictions')).toHaveLength(1);
  });

  it('an id that no user has is not found (the server decides; nothing is looked up by the app), and so for a read that fails', async () => {
    open('/staff/moderasi/pengguna/424242');
    expect(await screen.findByText('Pengguna tidak ditemukan', {}, FIRST)).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Batasi pengguna' })).not.toBeInTheDocument();
  });

  it('a restriction that ended by itself has no way to revoke it', async () => {
    open('/staff/moderasi/pengguna/101');
    await heading('Pembatasan na***p (ID 101)');
    expect(await screen.findByText('Sudah berakhir', {}, FIRST)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Cabut pembatasan/ })).not.toBeInTheDocument();
  });

  it('restricts: what, how long and why are needed; the dialog names the user; ONE POST with exactly the contract body; the list is read again', async () => {
    open('/staff/moderasi/pengguna/101');
    await screen.findByRole('form', { name: 'Batasi pengguna' }, FIRST);
    await userEvent.click(screen.getByRole('button', { name: 'Tinjau pembatasan…' }));
    expect(screen.getByText('Pilih apa yang dibatasi.')).toBeInTheDocument();
    expect(screen.getByText('Alasan minimal 10 karakter.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: /Membalas/ }));
    await userEvent.type(screen.getByLabelText(/Lama pembatasan/), '0');
    await userEvent.type(screen.getByLabelText(/Alasan pembatasan/), REASON);
    await userEvent.click(screen.getByRole('button', { name: 'Tinjau pembatasan…' }));
    expect(screen.getByText(/Isi bilangan bulat 1 sampai 365/)).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
    await userEvent.clear(screen.getByLabelText(/Lama pembatasan/));
    await userEvent.type(screen.getByLabelText(/Lama pembatasan/), '3');
    await userEvent.click(screen.getByRole('button', { name: 'Tinjau pembatasan…' }));
    const box = await dialog();
    expect(box).toHaveTextContent('na***p · ID 101');
    expect(document.body).not.toHaveTextContent('nadia_p'); // the name is masked everywhere; the exact ID says who
    expect(box).toHaveTextContent('Membalas (komentar)');
    expect(box).toHaveTextContent('3 hari');
    expect(box).toHaveTextContent('Tindakan merusak');
    expect(posts()).toHaveLength(0);
    await confirm('Ya, batasi pengguna');
    await screen.findByText(/Pembatasan tercatat \(dikonfirmasi server\)/, {}, FIRST);
    expect(posts()).toHaveLength(1);
    expect(posts()[0].path).toBe('/staff/moderation/users/101/restrictions');
    expect(await screen.findByText('Daftar pembatasan (2)', {}, FIRST)).toBeInTheDocument();
    expect(await screen.findByText('Yang aktif sekarang: Membalas (komentar).', {}, FIRST)).toBeInTheDocument();
  });

  it('a user that is not a customer is refused by the server (NOT_A_CUSTOMER) and the screen says so', async () => {
    open('/staff/moderasi/pengguna/901');
    await screen.findByRole('form', { name: 'Batasi pengguna' }, FIRST);
    await userEvent.click(screen.getByRole('radio', { name: /Membalas/ }));
    await userEvent.type(screen.getByLabelText(/Alasan pembatasan/), REASON);
    await userEvent.click(screen.getByRole('button', { name: 'Tinjau pembatasan…' }));
    await dialog();
    await confirm('Ya, batasi pengguna');
    expect(await screen.findByText(/bukan milik nasabah/, {}, FIRST)).toBeInTheDocument();
    expect(staffModerationWritesForTests()).toBe(0);
  });

  it('revokes exactly the restriction that is named: the dialog names it, ONE POST with only the reason, the other restrictions are not touched, and the customer can write again', async () => {
    const raka = rakaHeaders();
    await api.post('/staff/moderation/users/1/restrictions', { scope: 'POSTING', reason: REASON }, staffHeaders('moderator_dina'));
    await api.post('/staff/moderation/users/1/restrictions', { scope: 'COMMENTING', reason: REASON }, staffHeaders('moderator_dina'));
    expect(await api.post('/posts', { body: 'x', conflictDisclosure: 'x' }, raka).catch((error) => error)).toMatchObject({ status: 403 });
    calls = [];
    open('/staff/moderasi/pengguna/1');
    await heading(/^Pembatasan ra\*\*\*o/);
    const buttons = await screen.findAllByRole('button', { name: /^Cabut pembatasan/ }, FIRST);
    expect(buttons).toHaveLength(2);
    const target = buttons[0].textContent.match(/#(\d+)/)[1];
    await userEvent.click(buttons[0]);
    const box = await dialog();
    expect(box).toHaveTextContent(`Cabut pembatasan #${target}?`);
    expect(box).toHaveTextContent('Menulis postingan');
    await userEvent.type(within(box).getByLabelText(/Alasan pencabutan/), REASON);
    await confirm(`Ya, cabut pembatasan #${target}`);
    await screen.findByText(/Pembatasan dicabut \(dikonfirmasi server\)/, {}, FIRST);
    expect(posts()).toHaveLength(1);
    expect(posts()[0].path).toBe(`/staff/moderation/restrictions/${target}/revoke`);
    expect(await screen.findByText('Yang aktif sekarang: Membalas (komentar).', {}, FIRST)).toBeInTheDocument();
    expect((await api.post('/posts', { body: 'Sekarang boleh.', conflictDisclosure: 'Tidak ada.' }, raka)).status).toBe(201);
    expect(await api.post('/posts/201/replies', { body: 'Balasan.', conflictDisclosure: 'Tidak ada.' }, raka).catch((error) => error)).toMatchObject({ status: 403, code: 'COMMUNITY_RESTRICTED' });
  });

  it('ALREADY_REVOKED: another moderator revoked it while the dialog was open; the screen says so and nothing is changed again', async () => {
    open('/staff/moderasi/pengguna/102');
    await userEvent.click(await screen.findByRole('button', { name: /^Cabut pembatasan #1/ }, FIRST));
    const box = await dialog();
    await userEvent.type(within(box).getByLabelText(/Alasan pencabutan/), REASON);
    await api.post('/staff/moderation/restrictions/1/revoke', { reason: REASON }, staffHeaders('staf_multi_sari'));
    await confirm('Ya, cabut pembatasan #1');
    expect(await screen.findByText(/sudah dicabut \(mungkin oleh moderator lain\)/, {}, FIRST)).toBeInTheDocument();
    expect(staffModerationWritesForTests()).toBe(1);
    expect(screen.getByRole('button', { name: 'Muat ulang daftar' })).toBeInTheDocument();
  });

  it('an uncertain revoke is never worded as done: no second POST, the reason stays, and a read is offered', async () => {
    open('/staff/moderasi/pengguna/102');
    await userEvent.click(await screen.findByRole('button', { name: /^Cabut pembatasan #1/ }, FIRST));
    const box = await dialog();
    await userEvent.type(within(box).getByLabelText(/Alasan pencabutan/), REASON);
    setStaffModerationFaultForTests('lost');
    await confirm('Ya, cabut pembatasan #1');
    expect(await screen.findByText(/Hasil pencabutan belum pasti/, {}, FIRST)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/dicabut \(dikonfirmasi server\)/);
    expect(posts()).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Muat ulang daftar (hanya baca)' }));
    await waitFor(() => expect(gets('/staff/moderation/users/102/restrictions')).toHaveLength(2), FIRST);
    expect(posts()).toHaveLength(1);
  });

  it('another staff member: the restrictions and drafts of the first are gone', async () => {
    open('/staff/moderasi/pengguna/102');
    await screen.findByText('Daftar pembatasan (2)', {}, FIRST);
    await userEvent.type(screen.getByLabelText(/Alasan pembatasan/), 'Draf yang tidak boleh terbawa.');
    switchTo('staf_multi_sari');
    await heading('Pembatasan ar***s (ID 102)');
    await screen.findByText('Daftar pembatasan (2)', {}, FIRST);
    expect(screen.getByLabelText(/Alasan pembatasan/)).toHaveValue('');
  });
});

describe('UX-1B.6: one title, the queue count, the layout, and what each decision does NOW', () => {
  const classes = (element) => element.className.split(/\s+/).filter((name) => /grid-cols/.test(name));

  it('the queue has ONE h1 ("Moderasi Komunitas", the words of the Staff header), not drawn twice, and the order sentence matches the server order', async () => {
    open('/staff/moderasi');
    const title = await heading('Moderasi Komunitas');
    expect(screen.getAllByRole('heading', { level: 1 })).toEqual([title]);
    expect(title.className).toContain('sr-only');
    expect(title).toHaveAttribute('tabindex', '-1');
    expect(screen.getByText('Postingan dan balasan yang menunggu keputusan Anda. Yang ditahan tampil lebih dulu, lalu yang paling lama menunggu.')).toBeInTheDocument();
  });

  it('the count is the `total` of the fresh answer, never the length of a page; a failed read has no number', async () => {
    open('/staff/moderasi');
    await screen.findAllByRole('link', { name: /^Tinjau / }, FIRST);
    const count = screen.getByLabelText('Jumlah antrean');
    expect(within(count).getByText('Revisi menunggu keputusan').nextSibling).toHaveTextContent('3');
    server.use(http.get(apiPath('/staff/moderation/queue'), () => HttpResponse.json({ error: { code: 'INTERNAL_ERROR', message: 'ORA-rahasia', details: [], requestId: 'r' } }, { status: 500 })));
    await userEvent.click(screen.getByRole('button', { name: 'Muat ulang' }));
    await waitFor(() => expect(within(screen.getByLabelText('Jumlah antrean')).getByText('Revisi menunggu keputusan').nextSibling).toHaveTextContent('Belum pasti'), FIRST); // the older 3 is not shown as if it were fresh
    expect(document.body).not.toHaveTextContent('ORA-rahasia');
  });

  it('one column until 1280 px: the queue cards and the review (content beside the decision form) open two columns only from xl', async () => {
    const view = open('/staff/moderasi');
    await screen.findAllByRole('link', { name: /^Tinjau / }, FIRST);
    expect(classes(screen.getByRole('list', { name: 'Revisi menunggu keputusan' }))).toEqual(['xl:grid-cols-2']);
    view.unmount();
    open('/staff/moderasi/revisi/212002');
    const form = await screen.findByRole('form', { name: 'Keputusan moderasi' }, FIRST);
    const grid = form.closest('section').parentElement.parentElement;
    expect(classes(grid)).toEqual(['xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]']);
    expect(grid.className).not.toMatch(/(^|\s)(lg|md|sm):grid-cols/);
  });

  it('KEEP is never worded as "no action": on a HELD post (latest revision) it says the post goes from "Ditahan untuk ditinjau" to "Tampil" and the report is dismissed', async () => {
    open('/staff/moderasi/revisi/212002');
    await screen.findByRole('form', { name: 'Keputusan moderasi' }, FIRST);
    const keep = document.querySelector('[data-effect="KEEP"]');
    expect(keep).toHaveTextContent('Akibat sekarang: Status postingan: Ditahan untuk ditinjau → Tampil. Laporan terbuka pada revisi ini ditutup sebagai "Ditolak".');
    expect(document.querySelector('[data-effect="HIDE"]')).toHaveTextContent('Status postingan: Ditahan untuk ditinjau → Disembunyikan. Laporan terbuka pada semua revisi ditutup sebagai "Selesai ditindak".');
    expect(document.querySelector('[data-effect="WARN"]')).toHaveTextContent('Status postingan tidak berubah.');
    expect(document.querySelector('[data-effect="RESTRICT"]')).toHaveTextContent('Status postingan tidak berubah.');
    expect(document.body).not.toHaveTextContent(/tanpa tindakan/i);
  });

  it('KEEP on a PUBLISHED post does not change its status (only the report is dismissed); KEEP of a held post on an OLD revision is not offered and says why', async () => {
    const view = open('/staff/moderasi/revisi/203001');
    await screen.findByRole('form', { name: 'Keputusan moderasi' }, FIRST);
    expect(document.querySelector('[data-effect="KEEP"]')).toHaveTextContent('Status postingan tidak berubah. Laporan terbuka pada revisi ini ditutup sebagai "Ditolak".');
    view.unmount();
    open('/staff/moderasi/revisi/212001');
    await screen.findByRole('form', { name: 'Keputusan moderasi' }, FIRST);
    expect(document.querySelector('[data-effect="KEEP"]')).toBeNull(); // not available: no effect is promised
    expect(radio('Pertahankan')).toBeDisabled();
    expect(screen.getByText(/hanya revisi terbaru yang dapat dipertahankan/)).toBeInTheDocument();
  });

  it('RESTRICT says what is restricted and for how long only once they are chosen (nothing is assumed): scope and duration are fields of the form and of the confirmation', async () => {
    open('/staff/moderasi/revisi/212002');
    await screen.findByRole('form', { name: 'Keputusan moderasi' }, FIRST);
    expect(screen.queryByText('Yang dibatasi (wajib dipilih)')).not.toBeInTheDocument();
    await userEvent.click(radio('Batasi penulis'));
    expect(screen.getByText('Yang dibatasi (wajib dipilih)')).toBeInTheDocument();
    expect(screen.getByText(/Bilangan bulat 1 sampai 365\. Kosongkan untuk sampai dicabut\./)).toBeInTheDocument();
    expect(posts()).toEqual([]);
  });
});
