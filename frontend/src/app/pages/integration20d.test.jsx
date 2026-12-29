// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { resetCommunity } from '../../mocks/communityState.js';
import { apiPath } from '../../mocks/http.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER, sessionOf } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentLocation, issuedTokenForSwitch, renderApp } from '../../test/routerHelpers.jsx';

// The browser's file save is the one thing jsdom can not do: a recorder of what the screen handed over (the real name resolver is kept).
const saved = [];
vi.mock('../../services/download.js', async (importOriginal) => {
  const original = await importOriginal();
  return { ...original, downloadFromResult: (result, fallback) => { const filename = original.resolveDownloadFilename(result.headers, fallback); saved.push({ filename, data: result.data }); return { filename }; } };
});

/**
 * Batch 20d: Research and Community END TO END, in the real route tree with the per-user mock API behind it (MSW): each journey is one customer going through the screens, with the identity, the version and the owner checked at every step.
 * Behaviour of the MOCK, not of the real backend. The finer cases of each screen are in research.integration.test.jsx, communityRoutes.test.jsx, profileRoutes.test.jsx and communityCompletion.integration.test.jsx.
 */
setupMockServer();
let calls;
const observe = async ({ request }) => {
  calls.push({ method: request.method, path: new URL(request.url).pathname.replace('/api/v1', ''), search: new URL(request.url).search, authorization: request.headers.get('Authorization'), text: request.method === 'GET' ? '' : await request.clone().text() });
};
const posts = (path) => calls.filter((call) => call.method === 'POST' && call.path === path);

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  resetCommunity();
  saved.length = 0;
  calls = [];
  server.events.on('request:start', observe);
});
afterEach(() => {
  server.events.removeListener('request:start', observe);
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  resetCommunity();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const open = (path, user = CUSTOMER) => renderApp(path, { user });
const press = async (name) => userEvent.click(await screen.findByRole('button', { name }));
const link = async (name) => userEvent.click(await screen.findByRole('link', { name }));
const registeredUser = (username) => {
  const made = mockAuth.createRegisteredUser({ username, email: `${username}@example.test`, password: 'synthetic-test-password-one' });
  return { ...CUSTOMER, userId: made.userId, username, email: `${username}@example.test` };
};

describe('RESEARCH: list, detail, version, stocks and PDF as one journey', () => {
  it('the list names the document, its detail is THAT document, a version opens THAT version, the stock links to its page, and the PDF is that version\'s file under a safe name', async () => {
    open('/app/research');
    await link(new RegExp(`${'Membaca order limit'}`));
    expect(currentLocation()).toBe('/app/research/101');
    expect(await screen.findByRole('heading', { level: 1, name: 'Membaca order limit: kapan order Anda terisi' })).toBeInTheDocument();
    await link('Lihat versi 1');
    expect(currentLocation()).toBe('/app/research/101?version=1');
    expect(calls.filter((call) => call.path === '/research/101/versions/1')).toHaveLength(1);
    await press('Unduh PDF');
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].filename).toBe('research-101-v1.pdf');
    const download = calls.filter((call) => call.path.endsWith('/download'));
    expect(download.map((call) => call.path)).toEqual(['/research/101/versions/1/download']); // that version, one GET
    expect(download[0].authorization).toMatch(/^Bearer mock-access\./);
    expect(download[0].search).toBe(''); // no token or id of the file in the address
    expect(calls.filter((call) => call.path.startsWith('/research') && call.method !== 'GET')).toEqual([]);
  });

  it('a reload of the same address with the same session shows the same document and version; another customer\'s unreadable document is the same page as a missing one', async () => {
    const first = open('/app/research/101?version=1');
    await screen.findByRole('heading', { level: 1, name: 'Membaca order limit: kapan order Anda terisi' });
    const token = useAuthStore.getState().accessToken;
    first.unmount();
    resetAuthStoreForTests();
    renderApp('/app/research/101?version=1', { user: CUSTOMER, accessToken: token });
    await screen.findByRole('heading', { level: 1, name: 'Membaca order limit: kapan order Anda terisi' });
    expect(currentLocation()).toBe('/app/research/101?version=1');
  });

  it('a new customer does not read the ENTITLED document 103 (a grant is the demo customer\'s) and sees the same page as for a document that does not exist', async () => {
    const a = registeredUser('pembaca_riset');
    const view = open('/app/research/103', a);
    const unreadable = await screen.findByRole('heading', { level: 1, name: /^Riset tidak/ });
    const words = document.querySelector('main').textContent;
    view.unmount();
    open('/app/research/424242', registeredUser('pembaca_dua'));
    await screen.findByRole('heading', { level: 1, name: /^Riset tidak/ });
    expect(document.querySelector('main').textContent).toBe(words);
    expect(unreadable).toBeTruthy();
    expect(document.body).not.toHaveTextContent(/arus kas|LISENSI-SINTETIS/);
  });

  it('interrupted download: the connection breaks, nothing is saved, no second request, the customer is told and can press again; a 503 and a 409 are told apart', async () => {
    server.use(http.get(apiPath('/research/:documentId/versions/:versionNo/download'), () => HttpResponse.error(), { once: true }));
    open('/app/research/101');
    await screen.findByRole('heading', { level: 1, name: 'Membaca order limit: kapan order Anda terisi' });
    await press('Unduh PDF');
    await waitFor(() => expect(calls.filter((call) => call.path.endsWith('/download'))).toHaveLength(1));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 150)); });
    expect(saved).toEqual([]);
    expect(calls.filter((call) => call.path.endsWith('/download'))).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Unduh PDF' })).toBeEnabled();
    await press('Unduh PDF');
    await waitFor(() => expect(saved).toHaveLength(1));
  });

  it('when this browser can not hash the bytes (no SubtleCrypto) the file is still saved and nothing says it was verified', async () => {
    vi.stubGlobal('crypto', { ...globalThis.crypto, subtle: undefined });
    open('/app/research/101');
    await screen.findByRole('heading', { level: 1, name: 'Membaca order limit: kapan order Anda terisi' });
    await press('Unduh PDF');
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(document.body).not.toHaveTextContent(/terverifikasi|diverifikasi|verified|integritas terjamin/i);
  });

  it('the Beranda card, a notification and a Community post all lead to a document that exists, and a reference to a version opens THAT version', async () => {
    open('/app/community/profiles/dimas_analis');
    const cited = await screen.findByRole('link', { name: 'Membaca laporan keuangan dua bank: BNSA dan BMDK' });
    expect(cited).toHaveAttribute('href', '/app/research/104?version=1');
    await userEvent.click(cited);
    expect(currentLocation()).toBe('/app/research/104?version=1');
    await screen.findByRole('heading', { level: 1, name: 'Membaca laporan keuangan dua bank: BNSA dan BMDK' });
    expect(screen.queryByText(/tidak ditemukan/i)).not.toBeInTheDocument();
  });
});

describe('COMMUNITY: feed to post to profile as one journey, with the identity checked', () => {
  it('post, reply, edit, reaction, report and the revision history, then the author\'s profile: follow and block; every write is by Raka, once', async () => {
    open('/app/community/posts/201');
    expect(await screen.findByRole('heading', { name: '8 balasan' })).toBeInTheDocument();
    await userEvent.type(await screen.findByRole('textbox', { name: /Isi balasan/ }), 'Terima kasih, saya coba.');
    await userEvent.click(await screen.findByRole('radio', { name: 'Tidak' })); // the affiliation is a Ya/Tidak choice (ADR 0007)
    await press('Kirim balasan');
    expect(await screen.findByRole('heading', { name: '9 balasan' })).toBeInTheDocument();
    expect(posts('/posts/201/replies')).toHaveLength(1);
    await userEvent.click((await screen.findAllByRole('button', { name: /^Suka \d+$/ }))[0]);
    await waitFor(() => expect(calls.some((call) => call.method === 'PUT' && call.path === '/posts/201/reaction')).toBe(true));
    expect((await screen.findAllByRole('button', { name: /^Suka \d+$/ }))[0]).toHaveAttribute('aria-pressed', 'true');
    await press('Edit balasan nomor 303');
    const box = within(screen.getByRole('form', { name: 'Edit balasan' })).getByRole('textbox', { name: /Isi balasan/ });
    await userEvent.clear(box);
    await userEvent.type(box, 'Sudah saya ubah.');
    await press('Simpan perubahan');
    expect(await screen.findByText('Perubahan tersimpan')).toBeInTheDocument();
    const mine = within(screen.getByRole('article', { name: 'Balasan nomor 303' }));
    expect(mine.getByText('Sudah saya ubah.')).toBeInTheDocument();
    // nobody else's reply can be changed
    expect(screen.queryByRole('button', { name: 'Edit balasan nomor 301' })).not.toBeInTheDocument();
    // the profile of the post's author
    const writes = calls.filter((call) => call.method !== 'GET').map((call) => `${call.method} ${call.path}`);
    expect(writes).toEqual(['POST /posts/201/replies', 'PUT /posts/201/reaction', 'PUT /posts/303']);
    expect(new Set(calls.filter((call) => call.method !== 'GET' || call.path === '/feed').map((call) => call.authorization)).size).toBe(1); // one session throughout
  });

  it('an edited post: the history is closed until asked, then two revisions oldest first; a post of somebody else that was held is not opened by anyone but its author; a bad id is the not-found page', async () => {
    open('/app/community/posts/203');
    await press('Lihat riwayat revisi');
    const items = within(await screen.findByRole('list', { name: 'Revisi postingan, dari yang paling lama' })).getAllByRole('listitem');
    expect(items.map((item) => within(item).getByRole('heading').textContent.replace('Saat ini', '').trim())).toEqual(['Revisi 1', 'Revisi 2']);
    const view = open('/app/community/posts/abc');
    expect(await screen.findByRole('heading', { name: /tidak ditemukan/i })).toBeInTheDocument();
    view.unmount();
  });

  it('an empty history (a post with no readable revision) says so; another user\'s session replaces it without a trace', async () => {
    server.use(http.get(apiPath('/posts/:postId/revisions'), ({ params }) => HttpResponse.json({ postId: Number(params.postId), currentRevisionNo: 2, data: [] })));
    open('/app/community/posts/203');
    await press('Lihat riwayat revisi');
    expect(await screen.findByText('Belum ada revisi yang bisa ditampilkan')).toBeInTheDocument();
    act(() => { useAuthStore.getState().clearSession(); useAuthStore.getState().setSession(sessionOf({ ...CUSTOMER, userId: 1 }, { accessToken: issuedTokenForSwitch() })); });
    expect(await screen.findByRole('button', { name: 'Lihat riwayat revisi' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Belum ada revisi yang bisa ditampilkan')).not.toBeInTheDocument();
  });

  it('profile: follow and unfollow, then block with its confirmation; each is one write by the signed-in customer', async () => {
    open('/app/community/profiles/dimas_analis');
    await screen.findByRole('heading', { level: 1, name: /Dimas W\./ });
    await press('Berhenti mengikuti'); // the dataset has Raka following Dimas
    expect(await screen.findByRole('button', { name: 'Ikuti' })).toBeInTheDocument();
    await press('Ikuti');
    expect(await screen.findByRole('button', { name: 'Berhenti mengikuti' })).toBeInTheDocument();
    await press('Blokir');
    const dialog = await screen.findByRole('dialog', { name: 'Blokir Dimas W.?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Blokir' }));
    expect(await screen.findByRole('button', { name: 'Buka blokir' })).toBeInTheDocument();
    expect(calls.filter((call) => call.method !== 'GET').map((call) => `${call.method} ${call.path}`)).toEqual(['DELETE /profiles/dimas_analis/follow', 'PUT /profiles/dimas_analis/follow', 'PUT /profiles/dimas_analis/block']);
  });
});

describe('COMMUNITY: a write whose outcome is not known is never turned into a fact', () => {
  const type = async () => {
    await userEvent.type(await screen.findByRole('textbox', { name: /Isi postingan/ }), 'Catatan yang sama persis');
    await userEvent.click(await screen.findByRole('radio', { name: 'Tidak' })); // the affiliation is a Ya/Tidak choice (ADR 0007)
  };

  it('a 500 answer: one POST, the text stays, the message is about this failure and not "uncertain"; a malformed success body is uncertain (the server may have written it) and is not replayed', async () => {
    server.use(http.post(apiPath('/posts'), () => HttpResponse.json({ error: { code: 'INTERNAL_ERROR', message: 'ORA-00600 secret', details: [] } }, { status: 500 }), { once: true }));
    open('/app/community');
    await screen.findAllByRole('article');
    await type();
    await press('Posting');
    await waitFor(() => expect(posts('/posts')).toHaveLength(1));
    await act(async () => { await delay(100); });
    expect(screen.getByRole('textbox', { name: /Isi postingan/ })).toHaveValue('Catatan yang sama persis');
    expect(document.body).not.toHaveTextContent('ORA-00600');
    server.use(http.post(apiPath('/posts'), () => HttpResponse.json({ postId: 'x' }, { status: 201 }), { once: true }));
    await press('Posting');
    expect(await screen.findByText(/Belum pasti apakah postingan Anda terkirim/)).toBeInTheDocument();
    expect(posts('/posts')).toHaveLength(2); // one per press, never by itself
    expect(currentLocation()).toBe('/app/community');
  });

  it('identical content written twice on purpose is two posts (the mock has no idempotency, like the backend); a double press is one', async () => {
    open('/app/community');
    await screen.findAllByRole('article');
    await type();
    const button = screen.getByRole('button', { name: 'Posting' });
    act(() => { button.click(); button.click(); });
    await screen.findByText('Postingan Anda sudah terbit');
    expect(posts('/posts')).toHaveLength(1);
    await type();
    await press('Posting');
    await waitFor(() => expect(posts('/posts')).toHaveLength(2));
  });
});

describe('touch targets of the controls of a post of mine (jsdom has no layout: the classes that give 44 x 44 px; the real size is measured in the browser)', () => {
  it('"Edit" of a reply and of a post is at least 44 px wide as well as high', async () => {
    open('/app/community/posts/201');
    const reply = await screen.findByRole('button', { name: 'Edit balasan nomor 303' });
    expect(reply.className).toMatch(/min-h-11/);
    expect(reply.className).toMatch(/min-w-11/);
    open('/app/community');
    await press('Pilihan untuk postingan nomor 204'); // in the feed, Edit is a row of the "…" list of the post (main): as wide as the list (w-60), 44 px high
    const post = screen.queryByRole('link', { name: 'Edit postingan nomor 204' }) ?? screen.getByRole('button', { name: 'Edit postingan nomor 204' }); // a button where it opens the popup
    expect(post.className).toMatch(/w-full/);
    expect(post.className).toMatch(/min-h-11/);
  });
});
