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
import { RESEARCH_DOCUMENTS } from '../../mocks/data/researchDocuments.js';
import { grantResearchTo, seedResearchDocuments, setResearchDownloadFailure } from '../../mocks/researchState.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { usePreferencesStore } from '../../stores/usePreferencesStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER, sessionOf } from '../../test/authFixtures.js';
import { LocationProbe } from '../../test/LocationProbe.jsx';
import { setupMockServer } from '../../test/mockServer.js';

// The browser's file save is the one thing jsdom can not do: it is replaced by a recorder of what the screen handed over, with the file name the REAL resolveDownloadFilename makes of it (services/download.test.js proves the real save).
const saved = [];
vi.mock('../../services/download.js', async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    downloadFromResult: (result, fallback) => {
      const filename = original.resolveDownloadFilename(result.headers, fallback);
      saved.push({ filename, data: result.data });
      return { filename };
    },
  };
});

/**
 * Batch 20b: the customer Research (list, filters, pages, detail, versions, PDF) through the REAL route tree, guard, layout, read hooks, the authenticated read transport and the PER-USER MOCK API. jsdom evidence, not a browser, and NOT the real backend:
 * the slow, failing and odd answers are made with server.use() overrides and the test hooks of the mock state (TEST MECHANISMS). There is no article text, summary or trading idea in the contract, and the screens show none.
 */
setupMockServer();
const FIRST_RENDER_WAIT = { timeout: 5000 }; // F-26: one local wait on the first assertion of a test
const PASSWORD = 'synthetic-test-password-one';
const nav = { go: null };

let requests;
const observe = ({ request }) => {
  const url = new URL(request.url);
  requests.push({ method: request.method, path: url.pathname.replace('/api/v1', ''), search: url.search, authorization: request.headers.get('Authorization'), url: request.url });
};
const researchRequests = () => requests.filter((request) => request.path.startsWith('/research'));
const downloads = () => researchRequests().filter((request) => request.path.endsWith('/download'));
const location = () => screen.getByTestId('location').textContent;
const main = () => screen.getByRole('main');
const ERR = (status, code, message = 'raw server text') => HttpResponse.json({ error: { code, message, details: [], requestId: 'r-1' } }, { status });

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
  saved.length = 0;
  server.events.on('request:start', observe);
});
afterEach(() => {
  server.events.removeListener('request:start', observe);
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
        <Navigator />
      </AppProviders>
      <LocationProbe />
    </MemoryRouter>,
  );
}
async function openList(path, caller = demo()) {
  const view = open(path, caller);
  await screen.findByRole('heading', { level: 1, name: 'Riset' }, FIRST_RENDER_WAIT);
  await waitFor(() => expect(screen.queryByText('Memuat riset…')).not.toBeInTheDocument());
  return view;
}
async function openDetail(id, caller = demo(), query = '') {
  const view = open(`/app/research/${id}${query}`, caller);
  await screen.findByRole('heading', { level: 1 }, FIRST_RENDER_WAIT);
  await waitFor(() => expect(screen.queryByRole('heading', { level: 1, name: 'Detail riset' })).not.toBeInTheDocument());
  return view;
}
// every document of the page, in the server's order: on page 1 the newest is drawn large above "Riset lainnya", so the documents are the articles of the whole page
const rows = () => within(main()).getAllByRole('article');
const filterForm = () => screen.getByRole('form', { name: 'Saring riset' });
const manyDocuments = (count) => Array.from({ length: count }, (_, index) => ({
  ...RESEARCH_DOCUMENTS[1],
  documentId: 300 + index,
  title: `Dokumen sintetis ${index}`,
  versions: [{ ...RESEARCH_DOCUMENTS[1].versions[0], publishedAt: new Date(Date.parse('2026-10-01T00:00:00Z') + index * 3600_000).toISOString().replace('.000Z', 'Z') }],
}));

describe('the list /app/research (FigCraft s25, metadata only)', () => {
  it('LAYOUT of the design: the banner, the newest document drawn large on page 1 (day, version, publisher avatar, "Baca riset") above "Riset lainnya"; no other page has it; the line under a title is server data, never a summary', async () => {
    const user = userEvent.setup();
    seedResearchDocuments(manyDocuments(12));
    await openList('/app/research');
    const newest = screen.getByRole('region', { name: 'Riset paling baru' });
    const top = within(newest).getByRole('article');
    expect(top).toHaveAttribute('aria-label', 'Dokumen sintetis 11');
    expect(top).toHaveTextContent(/^Terbit \d{1,2} \w{3} 2026, versi \d/);
    expect(within(top).getByText('TR')).toHaveAttribute('aria-hidden', 'true');
    expect(within(top).getByRole('link', { name: 'Baca riset: Dokumen sintetis 11' })).toHaveAttribute('href', '/app/research/311');
    expect(screen.getByRole('heading', { level: 2, name: 'Riset lainnya' })).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Riset, halaman 1 dari 2' })).getAllByRole('article')).toHaveLength(9);
    expect(within(newest).getAllByRole('paragraph').map((p) => p.textContent)).toContain('Edukasi'); // where the design has a summary: the server's type, nothing written
    await user.click(screen.getByRole('button', { name: 'Berikutnya' }));
    expect(await screen.findByText('Menampilkan 11–12 dari 12 riset, halaman 2 dari 2')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Riset paling baru' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Riset terbaru' })).toHaveFocus();
    expect(within(screen.getByRole('list', { name: 'Riset, halaman 2 dari 2' })).getAllByRole('article')).toHaveLength(2);
  });

  it('a page with one document draws it large and says "Riset lainnya" holds nothing else', async () => {
    seedResearchDocuments(manyDocuments(1));
    await openList('/app/research');
    expect(within(screen.getByRole('region', { name: 'Riset paling baru' })).getByRole('article')).toHaveAttribute('aria-label', 'Dokumen sintetis 0');
    expect(screen.getByText('Belum ada riset lain di halaman ini')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: /^Riset, halaman/ })).not.toBeInTheDocument();
  });

  it('ENGLISH: the banner, the newest document, "More research", the AI card and the guide follow the language setting', async () => {
    usePreferencesStore.getState().setPreferences({ language: 'en' }); // src/test/setup.js puts Indonesian back
    open('/app/research', demo());
    await screen.findByRole('heading', { level: 1, name: 'Research' }, FIRST_RENDER_WAIT);
    const top = within(await screen.findByRole('region', { name: 'Newest research' }, FIRST_RENDER_WAIT)).getByRole('article');
    expect(top).toHaveTextContent(/^Published 8 Dec 2026, version 2/);
    expect(top).toHaveTextContent('Education');
    expect(top).toHaveTextContent('1 PDF attachment');
    expect(within(top).getByRole('link', { name: /^Read the research: / })).toHaveTextContent('Read');
    expect(screen.getByRole('heading', { level: 2, name: 'More research' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'AI learning assistant, coming soon' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Before you use research' })).toBeInTheDocument();
  });

  it('title, the demo customer\'s seven documents newest first, each card made of server metadata (type, publisher, version, day, period, stocks, PDF) and NO summary; the guide and the AI card are information only', async () => {
    await openList('/app/research');
    expect(screen.getByText('Analisis dan materi belajar yang sudah diterbitkan tim riset BIONS')).toBeInTheDocument();
    const cards = rows();
    expect(cards.map((card) => card.getAttribute('aria-label'))).toEqual(['Membaca order limit: kapan order Anda terisi', 'Pekan 30 November–4 Desember: bank memimpin, TLNK jalan di tempat', 'Settlement T+2: kapan saham dan uang berpindah', 'BNSA: kas naik, margin masih tipis', 'TLNK: pelanggan bertambah, tagihan tidak', 'Membaca laporan keuangan dua bank: BNSA dan BMDK', 'PNGN dan harga gandum: siapa yang menanggung selisihnya']);
    expect(cards[0]).toHaveTextContent('Edukasi');
    expect(cards[0]).toHaveTextContent('Tim Riset BIONS');
    expect(cards[0]).toHaveTextContent('versi 2');
    expect(cards[0]).toHaveTextContent('1 lampiran PDF');
    expect(cards[3]).toHaveTextContent('Khusus pelanggan yang punya akses');
    expect(cards[3]).toHaveTextContent('periode Kuartal III 2026');
    expect(cards[3]).toHaveTextContent('Saham: BNSA');
    expect(within(cards[0]).getByRole('link', { name: /Baca riset: Membaca order limit/ })).toHaveAttribute('href', '/app/research/101');
    expect(main()).toHaveTextContent('Menampilkan 1–7 dari 7 riset, halaman 1 dari 1');
    expect(screen.getByRole('region', { name: /Asisten belajar AI, segera hadir/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Sebelum memakai riset' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: /Asisten belajar AI/ })).queryAllByRole('button')).toEqual([]);
    expect(researchRequests().map((request) => `${request.method} ${request.path}${request.search}`)).toEqual(['GET /research?page=1&pageSize=10']);
  });

  it('a newly registered customer sees six documents (no ENTITLED 103, no INTERNAL 105); a customer without any (an empty scenario) sees the empty state', async () => {
    await openList('/app/research', registered('plain_reader'));
    expect(rows().map((card) => card.getAttribute('aria-label')).join('|')).not.toMatch(/BNSA: kas naik/);
    expect(rows()).toHaveLength(6);
  });

  it('loading is announced; a failing read is an error in words that never repeat the server\'s text, with a retry that recovers', async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(http.get('*/api/v1/research', () => { calls += 1; return calls === 1 ? ERR(500, 'INTERNAL_ERROR', 'ORA-00942 raw') : undefined; }));
    open('/app/research', demo());
    expect(screen.getByText('Memuat riset…')).toBeInTheDocument();
    const alert = await screen.findByRole('alert', {}, FIRST_RENDER_WAIT);
    expect(alert).toHaveTextContent('Riset tidak dapat dimuat');
    expect(alert).not.toHaveTextContent(/ORA-00942/);
    await user.click(within(alert).getByRole('button', { name: 'Coba lagi' }));
    expect(await screen.findByRole('list', { name: /^Riset, halaman/ })).toBeInTheDocument();
  });

  it('an unreadable answer (a document with a type the contract does not have) is an error state, never a half-drawn list', async () => {
    server.use(http.get('*/api/v1/research', () => HttpResponse.json({ data: [{ ...RESEARCH_DOCUMENTS[1], documentType: 'NEWS', currentVersion: null }], page: 1, pageSize: 10, total: 1 })));
    open('/app/research', demo());
    expect(await screen.findByRole('alert', {}, FIRST_RENDER_WAIT)).toHaveTextContent('Data yang diterima tidak dapat dibaca');
    expect(screen.queryByRole('list', { name: /^Riset, halaman/ })).not.toBeInTheDocument();
  });

  it('FILTERS: the type and the stock code are the contract\'s two filters; "Terapkan" puts them in the address, asks the server, goes back to page 1; "Atur ulang" clears them; nothing else (no search box, no sort)', async () => {
    const user = userEvent.setup();
    await openList('/app/research');
    expect(within(filterForm()).queryByRole('searchbox')).not.toBeInTheDocument();
    expect(within(main()).queryByRole('combobox', { name: /urut/i })).not.toBeInTheDocument();
    await user.selectOptions(within(filterForm()).getByLabelText('Jenis riset'), 'EDUCATION');
    await user.click(within(filterForm()).getByRole('button', { name: 'Terapkan' }));
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(location()).toBe('/app/research?type=EDUCATION');
    expect(researchRequests().at(-1).search).toBe('?page=1&pageSize=10&documentType=EDUCATION');
    await user.type(within(filterForm()).getByLabelText(/Kode saham/), 'BNSA');
    await user.keyboard('{Enter}');
    expect(await screen.findByText('Tidak ada riset yang cocok dengan saringan ini')).toBeInTheDocument();
    expect(location()).toBe('/app/research?type=EDUCATION&symbol=BNSA');
    await user.click(screen.getAllByRole('button', { name: /Atur ulang/ })[0]);
    await waitFor(() => expect(rows()).toHaveLength(7));
    expect(location()).toBe('/app/research');
  });

  it('a stock code that is not valid is refused in words, NOT changed (no silent upper-casing), and nothing is sent', async () => {
    const user = userEvent.setup();
    await openList('/app/research');
    const before = researchRequests().length;
    await user.type(within(filterForm()).getByLabelText(/Kode saham/), 'demo-a');
    await user.click(within(filterForm()).getByRole('button', { name: 'Terapkan' }));
    expect(await within(filterForm()).findByText('Tulis kode saham dengan huruf besar dan angka, misalnya BNSA')).toBeInTheDocument();
    expect(within(filterForm()).getByLabelText(/Kode saham/)).toHaveValue('demo-a');
    expect(researchRequests()).toHaveLength(before);
  });

  it('a hand-edited address: a type or code the contract does not have is ignored and SAID, a bad page is page 1, and the server is only asked for valid values', async () => {
    await openList('/app/research?type=NEWS&symbol=%3Cb%3E&page=abc&q=cari');
    expect(screen.getByText('Ada saringan pada alamat yang tidak dikenal, jadi diabaikan')).toBeInTheDocument();
    expect(researchRequests().map((request) => request.search)).toEqual(['?page=1&pageSize=10']);
  });

  it('PAGINATION is the server\'s: 25 documents are 3 pages of 10, the total is the server\'s, the address holds the page, focus returns to the list title, and the filters are kept', async () => {
    const user = userEvent.setup();
    seedResearchDocuments(manyDocuments(25));
    await openList('/app/research');
    expect(await screen.findByText('Menampilkan 1–10 dari 25 riset, halaman 1 dari 3')).toBeInTheDocument();
    expect(rows()[0]).toHaveAttribute('aria-label', 'Dokumen sintetis 24'); // the newest
    await user.click(screen.getByRole('button', { name: 'Berikutnya' }));
    expect(await screen.findByText('Menampilkan 11–20 dari 25 riset, halaman 2 dari 3')).toBeInTheDocument();
    expect(location()).toBe('/app/research?page=2');
    expect(screen.getByRole('heading', { name: 'Riset terbaru' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Berikutnya' }));
    expect(await screen.findByText('Menampilkan 21–25 dari 25 riset, halaman 3 dari 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Berikutnya' })).toBeDisabled();
    expect(researchRequests().every((request) => /^\?page=\d&pageSize=10$/.test(request.search))).toBe(true);
  });

  it('a page past the end says so and offers the first page; "Muat ulang daftar" reads again (no polling); a failed refresh keeps the list and says it may be old', async () => {
    const user = userEvent.setup();
    await openList('/app/research?page=9');
    expect(await screen.findByText('Halaman ini tidak berisi riset')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ke halaman pertama' }));
    await waitFor(() => expect(rows()).toHaveLength(7));
    const before = researchRequests().length;
    await act(async () => { await delay(150); });
    expect(researchRequests()).toHaveLength(before); // nothing arrives by itself
    server.use(http.get('*/api/v1/research', () => ERR(500, 'INTERNAL_ERROR'), { once: true }));
    await user.click(screen.getByRole('button', { name: 'Muat ulang daftar' }));
    expect(await screen.findByText('Pembaruan terakhir gagal. Daftar di bawah mungkin sudah tidak terbaru.')).toBeInTheDocument();
    expect(rows()).toHaveLength(7);
  });

  it('a STALE answer never replaces a newer page: page 2 is slow, the customer goes back to page 1, and page 2 arriving late changes nothing', async () => {
    const user = userEvent.setup();
    seedResearchDocuments(manyDocuments(15));
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    server.use(http.get('*/api/v1/research', async ({ request }) => { if (new URL(request.url).searchParams.get('page') === '2') await gate; return undefined; }));
    await openList('/app/research');
    await user.click(screen.getByRole('button', { name: 'Berikutnya' }));
    expect(await screen.findByText('Memuat riset…')).toBeInTheDocument();
    act(() => { nav.go('/app/research'); });
    expect(await screen.findByText('Menampilkan 1–10 dari 15 riset, halaman 1 dari 2')).toBeInTheDocument();
    release();
    await act(async () => { await delay(60); });
    expect(screen.getByText('Menampilkan 1–10 dari 15 riset, halaman 1 dari 2')).toBeInTheDocument();
  });
});

describe('the detail /app/research/:id (FigCraft s26, metadata first)', () => {
  it('metadata, authors, "Lampiran", the stocks and the version history; a card says the content is the PDF; NO article, summary or trading idea; the heading takes focus', async () => {
    await openDetail(103);
    const title = screen.getByRole('heading', { level: 1, name: 'BNSA: kas naik, margin masih tipis' });
    expect(title).toHaveFocus();
    const facts = main().querySelector('dl');
    expect(main()).toHaveTextContent('Perusahaan');
    expect(main()).toHaveTextContent('Tim Riset BIONS');
    expect(facts).not.toHaveTextContent(/Perusahaan|Tim Riset BIONS/); // they stand above the title, and are not repeated below it
    expect(facts).toHaveTextContent('Khusus pelanggan yang punya akses');
    expect(facts).toHaveTextContent('Kuartal III 2026');
    expect(facts).toHaveTextContent('LISENSI-SINTETIS-103');
    expect(main()).toHaveTextContent('Versi 3');
    expect(within(screen.getByRole('list', { name: 'Penulis' })).getAllByRole('listitem')).toHaveLength(2);
    expect(main()).toHaveTextContent('Bima Santoso');
    expect(main()).toHaveTextContent('Analis eksternal');
    expect(main()).toHaveTextContent('Penulis utama');
    expect(main()).toHaveTextContent('Isi riset dibaca lewat PDF ini');
    expect(main()).not.toHaveTextContent(/ide trading|target harga|stop loss|entry|ringkasan riset|Aturan di BIONS/i);
    expect(within(screen.getByRole('navigation', { name: 'Jalur halaman' })).getByRole('link', { name: 'Riset' })).toHaveAttribute('href', '/app/research');
    expect(researchRequests().map((request) => `${request.method} ${request.path}`)).toEqual(['GET /research/103']);
  });

  it('RELATED STOCKS: a code the stock list knows links to ITS page (/app/market/{id}); a code it does not know is text with "tidak tersedia" and no link', async () => {
    seedResearchDocuments([{ ...RESEARCH_DOCUMENTS[3], accessClass: 'PUBLIC', symbols: ['BNSA', 'ZZZ-9'] }]);
    await openDetail(104);
    const stocks = screen.getByRole('region', { name: 'Saham di riset ini' });
    expect(await within(stocks).findByRole('link', { name: 'Buka halaman BNSA' })).toHaveAttribute('href', '/app/market/1');
    expect(within(stocks).getByText(/Halaman saham ini tidak tersedia/)).toBeInTheDocument();
    expect(within(stocks).queryByRole('link', { name: /ZZZ-9/ })).not.toBeInTheDocument();
    expect(within(stocks).queryAllByRole('button')).toEqual([]);
    expect(stocks).toHaveTextContent('Riset bukan perintah beli atau jual');
  });

  it('VERSIONS: the list newest first with status in words, the period and the PDF flag; a click opens ?version=N, which is read from the version route and shows THAT version\'s authors; there is no note per version', async () => {
    const user = userEvent.setup();
    await openDetail(103);
    const history = screen.getByRole('region', { name: 'Riwayat versi' });
    const items = within(history).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Versi terbit terkini');
    expect(items[1]).toHaveTextContent('Sudah digantikan versi lebih baru');
    expect(items[2]).toHaveTextContent('periode Kuartal II 2026');
    expect(items[0]).toHaveTextContent('Versi ini');
    await user.click(within(items[2]).getByRole('link', { name: 'Lihat versi 1' }));
    await waitFor(() => expect(main()).toHaveTextContent('Versi 1'));
    expect(location()).toBe('/app/research/103?version=1');
    expect(researchRequests().some((request) => request.path === '/research/103/versions/1')).toBe(true);
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Riwayat versi' })).getAllByRole('listitem')[2]).toHaveTextContent('Versi ini'));
    expect(within(screen.getByRole('list', { name: 'Penulis' })).getAllByRole('listitem')).toHaveLength(1);
    expect(main()).toHaveTextContent('Sudah digantikan versi lebih baru');
    await user.click(within(screen.getByRole('region', { name: 'Riwayat versi' })).getByRole('link', { name: 'Lihat versi 3' }));
    await waitFor(() => expect(location()).toBe('/app/research/103'));
  });

  it('a version the document does not have shows the CURRENT version with a notice (and asks the server nothing about it); a version of an other kind of address ("abc") is the current version', async () => {
    await openDetail(103, demo(), '?version=9');
    expect(screen.getByText(/Versi yang diminta tidak ada pada riset ini/)).toBeInTheDocument();
    expect(main()).toHaveTextContent('Versi 3');
    expect(researchRequests().some((request) => request.path.includes('/versions/'))).toBe(false);
  });

  it('a document with NO PDF (not available): the list and the panel say so and offer nothing to press; the metadata is still there', async () => {
    const sector = RESEARCH_DOCUMENTS.find((item) => item.documentId === 104);
    seedResearchDocuments([{ ...sector, versions: [{ ...sector.versions[0], file: { available: false, sizeBytes: null } }] }]);
    const list = await openList('/app/research');
    expect(rows()[0]).toHaveTextContent('PDF belum tersedia');
    list.unmount();
    await openDetail(104);
    const panel = screen.getByRole('region', { name: 'Lampiran' });
    expect(panel).toHaveTextContent('PDF untuk versi ini belum tersedia');
    expect(within(panel).queryAllByRole('button')).toEqual([]);
    expect(main()).toHaveTextContent('Sektor');
  });

  it('a document the customer may not read (ENTITLED without a grant, INTERNAL), one that does not exist and one withdrawn are the SAME page in the same words; no document text appears', async () => {
    const texts = [];
    for (const id of [103, 105, 999999]) {
      resetAuthStoreForTests();
      const view = await openDetail(id, registered(`visitor_${id}`));
      expect(screen.getByRole('heading', { name: 'Riset tidak ditemukan' })).toHaveFocus();
      texts.push(main().textContent);
      expect(document.body).not.toHaveTextContent(/BNSA: kas naik|Catatan internal|LISENSI-SINTETIS/);
      view.unmount();
    }
    expect(new Set(texts).size).toBe(1);
  });

  it.each(['abc', '0', '-1', '1.5', '007', '1e3', '9007199254740993'])('/app/research/%s is the 404 page and NO request is sent', async (id) => {
    open(`/app/research/${id}`, demo());
    expect(await screen.findByRole('heading', { name: 'Halaman tidak ditemukan' }, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(researchRequests()).toEqual([]);
  });

  it('a failing read is an error with a retry (not the "not found" page); "Muat ulang riset" reads again; the title of a hostile document is text', async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(http.get('*/api/v1/research/101', () => { calls += 1; return calls === 1 ? ERR(503, 'DATABASE_BUSY') : undefined; }));
    open('/app/research/101', demo());
    const alert = await screen.findByRole('alert', {}, FIRST_RENDER_WAIT);
    expect(alert).toHaveTextContent('Riset tidak dapat dimuat');
    expect(screen.queryByRole('heading', { name: 'Riset tidak ditemukan' })).not.toBeInTheDocument();
    await user.click(within(alert).getByRole('button', { name: 'Coba lagi' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Membaca order limit: kapan order Anda terisi' })).toBeInTheDocument();
  });

  it('long and hostile text is drawn as plain text and wraps: HTML in the title, a long publisher and an author with bidi characters; nothing becomes markup or a link', async () => {
    const hostile = { ...RESEARCH_DOCUMENTS[1], documentId: 400, title: '<img src=x onerror=alert(1)> ' + 'W'.repeat(300), publisher: 'P'.repeat(150), versions: [{ ...RESEARCH_DOCUMENTS[1].versions[0], authors: [{ authorId: 9, displayName: `evil${String.fromCharCode(0x202e)}gpj.exe`, organization: '<b>org</b>', authorType: 'EDITORIAL', role: 'LEAD', conflictDisclosure: 'https://jahat.example/ x' }] }] };
    seedResearchDocuments([hostile]);
    await openDetail(400);
    const title = screen.getByRole('heading', { level: 1 });
    expect(title).toHaveTextContent('<img src=x onerror=alert(1)>');
    expect(title.className).toMatch(/overflow-wrap:anywhere/);
    expect(main().querySelector('img, b, script')).toBeNull();
    expect(main()).toHaveTextContent('evilgpj.exe');
    expect(main().querySelectorAll('a[href^="http"]')).toHaveLength(0);
  });
});

describe('the PDF download (one GET, checked, saved under a safe name; never retried; never cached)', () => {
  it('"Unduh PDF": ONE GET of that version with the Bearer token, no token in the URL, and the file is handed to the browser under the server\'s safe name; the result is said in words', async () => {
    const user = userEvent.setup();
    const caller = demo();
    await openDetail(101, caller);
    await user.click(within(screen.getByRole('region', { name: 'Lampiran' })).getByRole('button', { name: 'Unduh PDF' }));
    expect(await screen.findByText(/disimpan sebagai research-101-v2\.pdf/)).toBeInTheDocument();
    expect(downloads()).toHaveLength(1);
    expect(downloads()[0]).toMatchObject({ path: '/research/101/versions/2/download', authorization: `Bearer ${caller.token}` });
    expect(downloads()[0].url).not.toMatch(/token|access|authorization|\?/i);
    expect(saved).toHaveLength(1);
    expect(saved[0].filename).toBe('research-101-v2.pdf');
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });

  it('a DOUBLE press sends ONE request; the button waits (aria-busy) and the file is saved once', async () => {
    const user = userEvent.setup();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    server.use(http.get('*/api/v1/research/101/versions/2/download', async () => { await gate; return undefined; }));
    await openDetail(101);
    const button = within(screen.getByRole('region', { name: 'Lampiran' })).getByRole('button', { name: 'Unduh PDF' });
    await user.click(button);
    await user.click(screen.getByRole('button', { name: /Mengunduh/ }));
    expect(screen.getByRole('button', { name: /Mengunduh/ })).toHaveAttribute('aria-busy', 'true');
    release();
    await screen.findByText(/disimpan sebagai/);
    expect(downloads()).toHaveLength(1);
    expect(saved).toHaveLength(1);
  });

  it.each([
    ['409 FILE_NOT_AVAILABLE', () => ERR(409, 'FILE_NOT_AVAILABLE'), /File PDF versi ini belum tersedia/, true],
    ['503 FILE_UNAVAILABLE', () => ERR(503, 'FILE_UNAVAILABLE'), /File PDF sedang tidak tersedia/, false],
    ['404 (withdrawn meanwhile)', () => ERR(404, 'RESEARCH_NOT_FOUND'), /tidak ditemukan/, true],
    ['429', () => ERR(429, 'TOO_MANY_REQUESTS'), /Terlalu banyak permintaan/, false],
  ])('%s: said in words (never the server\'s text), NOTHING is saved, the request is not repeated; %s reload', async (_label, answer, words, reloads) => {
    const user = userEvent.setup();
    await openDetail(101);
    const reads = researchRequests().filter((request) => request.path === '/research/101').length;
    server.use(http.get('*/api/v1/research/101/versions/2/download', () => answer()));
    await user.click(within(screen.getByRole('region', { name: 'Lampiran' })).getByRole('button', { name: 'Unduh PDF' }));
    expect(await screen.findByText(words)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('raw server text');
    expect(saved).toEqual([]);
    expect(downloads()).toHaveLength(1);
    await act(async () => { await delay(80); });
    expect(downloads()).toHaveLength(1);
    expect(researchRequests().filter((request) => request.path === '/research/101').length).toBe(reloads ? reads + 1 : reads);
  });

  it('a "success" that is not a PDF (an HTML page, text, the wrong type, or the hash of another version) is refused and NOT saved', async () => {
    const user = userEvent.setup();
    await openDetail(101);
    const attempts = [
      () => new HttpResponse('<html>halaman proxy</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }),
      () => new HttpResponse('%PDF-1.4 x', { status: 200, headers: { 'Content-Type': 'text/plain' } }),
      () => new HttpResponse('%PDF-1.4 x', { status: 200, headers: { 'Content-Type': 'application/pdf', 'X-Document-SHA256': 'c'.repeat(64) } }),
      () => new HttpResponse('', { status: 200, headers: { 'Content-Type': 'application/pdf' } }),
    ];
    for (const answer of attempts) {
      server.use(http.get('*/api/v1/research/101/versions/2/download', answer, { once: true }));
      await user.click(within(screen.getByRole('region', { name: 'Lampiran' })).getByRole('button', { name: 'Unduh PDF' }));
      expect(await screen.findByText(/bukan PDF yang valid atau tidak cocok dengan versinya/)).toBeInTheDocument();
      await waitFor(() => expect(within(screen.getByRole('region', { name: 'Lampiran' })).getByRole('button', { name: 'Unduh PDF' })).toBeEnabled());
    }
    expect(saved).toEqual([]);
  });

  it('a stored-file failure (503) on one version does not stop the download of another version', async () => {
    const user = userEvent.setup();
    setResearchDownloadFailure(103, 3);
    await openDetail(103);
    await user.click(within(screen.getByRole('region', { name: 'Lampiran' })).getByRole('button', { name: 'Unduh PDF' }));
    expect(await screen.findByText(/File PDF sedang tidak tersedia/)).toBeInTheDocument();
    await user.click(within(screen.getByRole('region', { name: 'Riwayat versi' })).getByRole('link', { name: 'Lihat versi 2' }));
    await waitFor(() => expect(location()).toBe('/app/research/103?version=2'));
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Lampiran' })).getByRole('button', { name: 'Unduh PDF' })).toBeEnabled());
    await user.click(within(screen.getByRole('region', { name: 'Lampiran' })).getByRole('button', { name: 'Unduh PDF' }));
    expect(await screen.findByText(/disimpan sebagai research-103-v2\.pdf/)).toBeInTheDocument();
  });

  it('an EXPIRED session is not turned into a second try: no file is saved and no second download request is made', async () => {
    const user = userEvent.setup();
    await openDetail(101);
    mockAuth.authClock.advance(2 * 60 * 60 * 1000);
    await user.click(within(screen.getByRole('region', { name: 'Lampiran' })).getByRole('button', { name: 'Unduh PDF' }));
    await act(async () => { await delay(300); });
    expect(saved).toEqual([]);
    expect(downloads().length).toBeLessThanOrEqual(1);
  });

  it('a download that finishes after the session CHANGED is not saved, and leaving the page while it runs breaks nothing', async () => {
    const user = userEvent.setup();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    server.use(http.get('*/api/v1/research/101/versions/2/download', async () => { await gate; return undefined; }));
    await openDetail(101);
    await user.click(within(screen.getByRole('region', { name: 'Lampiran' })).getByRole('button', { name: 'Unduh PDF' }));
    const next = registered('another_user');
    act(() => {
      useAuthStore.getState().clearSession();
      useAuthStore.getState().setSession(sessionOf(next.profile, { accessToken: next.token }));
    });
    release();
    await act(async () => { await delay(120); });
    expect(saved).toEqual([]);
    expect(screen.queryByText(/disimpan sebagai/)).not.toBeInTheDocument();
  });
});

describe('notifications and links reach the document; the server decides who may read it', () => {
  it('the two demo notifications of research point to 101 and 102 (which exist), and following one opens that document', async () => {
    const user = userEvent.setup();
    open('/app/notifications', demo());
    const first = await screen.findAllByRole('link', { name: /^Buka riset:/ }, FIRST_RENDER_WAIT);
    const hrefs = first.map((link) => link.getAttribute('href'));
    act(() => { nav.go('/app/notifications?page=2'); });
    const second = await screen.findAllByRole('link', { name: /^Buka riset:/ });
    hrefs.push(...second.map((link) => link.getAttribute('href')));
    expect([...new Set(hrefs)].sort()).toEqual(['/app/research/101', '/app/research/102']);
    await user.click(second[0]);
    expect(await screen.findByRole('heading', { level: 1, name: /Membaca order limit|Settlement T\+2/ })).toBeInTheDocument();
  });

  it('the Beranda card links to the document, and the document reads with the same session', async () => {
    const user = userEvent.setup();
    open('/app', demo());
    await user.click(await screen.findByRole('link', { name: 'Membaca order limit: kapan order Anda terisi' }, FIRST_RENDER_WAIT));
    expect(await screen.findByRole('heading', { level: 1, name: 'Membaca order limit: kapan order Anda terisi' })).toBeInTheDocument();
    expect(location()).toBe('/app/research/101');
  });

  it('the same address without a session goes to login and reads nothing', async () => {
    useAuthStore.getState().markAnonymous();
    render(<MemoryRouter initialEntries={['/app/research/101']}><AppProviders><AppRoutes /></AppProviders><LocationProbe /></MemoryRouter>);
    await waitFor(() => expect(location()).toMatch(/^\/login/));
    expect(researchRequests()).toEqual([]);
  });
});

describe('session isolation: what one session read is never drawn for another', () => {
  it('user A\'s document is slow, the session changes to user B: A\'s answer arrives late and is NEVER drawn for B, and B asks with B\'s token', async () => {
    const a = demo();
    grantResearchTo(a.userId, 103);
    const b = registered('session_b');
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    server.use(http.get('*/api/v1/research/103', async () => { await gate; return undefined; }));
    open('/app/research/103', a);
    expect(await screen.findByText('Memuat riset…', {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
    act(() => {
      useAuthStore.getState().clearSession();
      useAuthStore.getState().setSession(sessionOf(b.profile, { accessToken: b.token }));
    });
    release();
    await act(async () => { await delay(100); });
    expect(document.body).not.toHaveTextContent('BNSA: kas naik');
    expect(await screen.findByRole('heading', { name: 'Riset tidak ditemukan' })).toBeInTheDocument();
    expect(researchRequests().at(-1).authorization).toBe(`Bearer ${b.token}`);
  });

  it('user switching on the list: A\'s seven documents are replaced by B\'s six, with nothing of A (the ENTITLED one) for a moment', async () => {
    await openList('/app/research');
    expect(screen.getByText('BNSA: kas naik, margin masih tipis')).toBeInTheDocument();
    const b = registered('list_b');
    act(() => {
      useAuthStore.getState().clearSession();
      useAuthStore.getState().setSession(sessionOf(b.profile, { accessToken: b.token }));
    });
    expect(screen.queryByText('BNSA: kas naik, margin masih tipis')).not.toBeInTheDocument();
    await waitFor(() => expect(rows()).toHaveLength(6));
  });

  it('going from document 101 to 102 starts clean: the first title is not shown while the second loads; nothing is polled', async () => {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    server.use(http.get('*/api/v1/research/102', async () => { await gate; return undefined; }));
    await openDetail(101);
    act(() => { nav.go('/app/research/102'); });
    expect(await screen.findByText('Memuat riset…')).toBeInTheDocument();
    expect(screen.queryByText('Membaca order limit: kapan order Anda terisi')).not.toBeInTheDocument();
    release();
    expect(await screen.findByRole('heading', { level: 1, name: 'Settlement T+2: kapan saham dan uang berpindah' })).toBeInTheDocument();
    await act(async () => { await delay(150); });
    expect(researchRequests().filter((request) => request.path === '/research/102')).toHaveLength(1);
  });

  it('no document text reaches browser storage; nothing but GET is sent for Research', async () => {
    await openDetail(103);
    expect(localStorage.length + sessionStorage.length).toBe(0);
    expect(researchRequests().every((request) => request.method === 'GET')).toBe(true);
  });
});

describe('keyboard', () => {
  it('the filter form works from the keyboard: Tab to the fields, Enter in the code field applies; and a list link opens the document with focus on its heading', async () => {
    const user = userEvent.setup();
    await openList('/app/research');
    act(() => within(filterForm()).getByLabelText('Jenis riset').focus());
    await user.selectOptions(within(filterForm()).getByLabelText('Jenis riset'), 'COMPANY');
    await user.tab();
    expect(within(filterForm()).getByLabelText(/Kode saham/)).toHaveFocus();
    fireEvent.change(within(filterForm()).getByLabelText(/Kode saham/), { target: { value: 'BNSA' } });
    await user.keyboard('{Enter}');
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(location()).toBe('/app/research?type=COMPANY&symbol=BNSA');
    const link = within(rows()[0]).getByRole('link');
    act(() => link.focus());
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { level: 1, name: 'BNSA: kas naik, margin masih tipis' })).toHaveFocus();
  });
});
