// @vitest-environment jsdom
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { apiPath } from '../../mocks/http.js';
import { SCAN_DELAY_MS, setStaffResearchFaultForTests, staffResearchWritesForTests } from '../../mocks/researchStaffState.js';
import { server } from '../../mocks/server.js';
import { createHttpClient } from '../../services/httpClient.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { sessionOf } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { renderApp } from '../../test/routerHelpers.jsx';
import { STAFF_USERS } from '../../test/staffFixtures.js';

/**
 * Batch 21f: Staff Research through the real route tree, the guards, the layout and the staff mock behind them, on the SAME documents as the customer's Research. The behaviour of the MOCK (not of the real backend). The customer acts through the
 * customer's real API payloads, so what a customer can read is checked on the payload, not on a screen. Document ids of the fixtures: 101 to 105 are the customer's; 106 no version, 107 DRAFT (CLEAN file), 108 IN_REVIEW (submitted by penerbit_hadi),
 * 109 CHANGES_REQUESTED, 110 APPROVED, 111 WITHDRAWN, 112 DRAFT with a BLOCKED file, 113 DRAFT with a PENDING file.
 */
setupMockServer();
const api = createHttpClient({ baseUrl: 'http://localhost/api/v1' });
let calls;
const observe = ({ request }) => calls.push({ method: request.method, path: new URL(request.url).pathname.replace('/api/v1', ''), search: new URL(request.url).search });
const writes = () => calls.filter((call) => ['POST', 'PATCH', 'PUT', 'DELETE'].includes(call.method) && (call.path.startsWith('/staff/research') || call.path.startsWith('/staff/moderation')));
const gets = (path) => calls.filter((call) => call.method === 'GET' && call.path === path);
const FIRST = { timeout: 4000 };
const REASON = 'Alasan yang cukup panjang.';
const PDF = '%PDF-1.4\n% integration fixture\n%%EOF\n';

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

const open = (path, username = 'penerbit_hadi') => renderApp(path, { user: STAFF_USERS[username] });
const heading = (name) => screen.findByRole('heading', { level: 1, name }, FIRST);
const tokenFor = (username) => ({ headers: { Authorization: `Bearer ${mockAuth.issueAccessToken(mockAuth.createSession({ userId: mockAuth.findMockUserByUsername(username).userId, mfaVerified: true }).sessionId).token}` } });
const staffHeaders = (username) => ({ headers: { Authorization: `Bearer ${mockAuth.issueAccessToken(mockAuth.createSession({ userId: STAFF_USERS[username].userId, mfaVerified: true }).sessionId).token}` } });
const setGrants = (codes) => act(() => { useAuthStore.setState((state) => ({ user: { ...state.user, staffRoles: codes.map((code) => ({ code, expiresAt: null })) } })); });
const switchTo = (username) => {
  const user = STAFF_USERS[username];
  const token = mockAuth.issueAccessToken(mockAuth.createSession({ userId: user.userId, mfaVerified: true }).sessionId).token;
  act(() => { useAuthStore.getState().clearSession(); useAuthStore.getState().setSession(sessionOf(user, { accessToken: token })); });
};
const customerCan = async (documentId, username = 'raka_demo') => (await api.get(`/research/${documentId}`, tokenFor(username)).then(() => true, () => false));
const dialog = () => screen.findByRole('dialog', {}, FIRST);
const confirm = (name) => userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
const press = (name) => userEvent.click(screen.getByRole('button', { name }));
const asPdf = (text = PDF, name = 'laporan.pdf') => new NodeFile([text], name, { type: 'application/pdf' });
const useNodeFiles = () => { vi.stubGlobal('Blob', NodeBlob); vi.stubGlobal('File', NodeFile); };

describe('who reaches research: only an ACTIVE RESEARCH_PUBLISHER grant', () => {
  it('a publisher opens the list and it asks the server once', async () => {
    open('/staff/riset');
    await heading('Penerbitan Riset');
    expect(await screen.findAllByRole('link', { name: /Draf|Dokumen|Terbitan|Menunggu|Disetujui|Perubahan|Sektor|Catatan|DEMO|Membaca|Cara/ }, FIRST)).not.toHaveLength(0);
    expect(gets('/staff/research/documents')).toHaveLength(1);
  });

  it('an ADMIN without RESEARCH_PUBLISHER, SUPPORT and MODERATOR do not get the pages and nothing is requested', async () => {
    for (const username of ['admin_bayu', 'sinta_ops', 'moderator_dina']) {
      calls = [];
      const view = open('/staff/riset', username);
      await screen.findByRole('heading', { level: 1 }, FIRST);
      expect(screen.queryByRole('heading', { level: 1, name: 'Penerbitan Riset' }), username).not.toBeInTheDocument();
      expect(calls.filter((call) => call.path.startsWith('/staff/research')), username).toEqual([]);
      view.unmount();
    }
  });

  it('a member with several grants may use it when RESEARCH_PUBLISHER is one of them', async () => {
    open('/staff/riset', 'staf_semua_peran');
    await heading('Penerbitan Riset');
    await screen.findAllByRole('listitem', {}, FIRST);
    expect(gets('/staff/research/documents')).toHaveLength(1);
  });

  it('a grant taken away while the page is open: the area is refused and no research request leaves', async () => {
    open('/staff/riset');
    await heading('Penerbitan Riset');
    await screen.findAllByRole('listitem', {}, FIRST);
    calls = [];
    setGrants(['ADMIN']);
    await waitFor(() => expect(screen.queryByRole('heading', { level: 1, name: 'Penerbitan Riset' })).not.toBeInTheDocument(), FIRST);
    expect(calls.filter((call) => call.path.startsWith('/staff/research'))).toEqual([]);
  });

  it('a document address that is not a positive whole number is the page of an address that does not exist', async () => {
    for (const path of ['/staff/riset/abc', '/staff/riset/0']) {
      calls = [];
      const view = open(path);
      expect(await screen.findByRole('heading', { level: 1 }, FIRST)).not.toHaveTextContent(/Dokumen riset|Penerbitan/);
      expect(calls.filter((call) => call.path.startsWith('/staff/research')), path).toEqual([]);
      view.unmount();
    }
  });
});

describe('the list (FigCraft s72): only the filters the contract has', () => {
  it('shows the newest document first with the status of the DOCUMENT and the state of its newest version', async () => {
    open('/staff/riset');
    await heading('Penerbitan Riset');
    const links = await screen.findAllByRole('link', { name: /Draf dengan file menunggu pemindaian|Draf dengan file diblokir|Terbitan yang sudah ditarik/ }, FIRST);
    expect(links[0]).toHaveTextContent('Draf dengan file menunggu pemindaian');
    expect(document.body).toHaveTextContent('Versi 1 · Menunggu tinjauan');
    expect(document.body).toHaveTextContent('Halaman 1 dari 3, 16 dokumen');
    await userEvent.click(screen.getByRole('button', { name: 'Berikutnya' }));
    expect(await screen.findByText('Belum ada versi', {}, FIRST)).toBeInTheDocument();
    expect(calls.some((call) => call.path === '/research')).toBe(false); // the CUSTOMER research is not used
  });

  it('the filter asks the server for a DOCUMENT status only (Draf, Tayang, Ditarik) and never for a version status', async () => {
    open('/staff/riset');
    await screen.findAllByRole('listitem', {}, FIRST);
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Semua', 'Draf', 'Tayang', 'Ditarik']);
    await userEvent.click(screen.getByRole('tab', { name: 'Ditarik' }));
    await waitFor(() => expect(gets('/staff/research/documents')).toHaveLength(2), FIRST);
    expect(gets('/staff/research/documents')[1].search).toContain('status=WITHDRAWN');
    expect(screen.getByRole('tab', { name: 'Ditarik' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('link', { name: 'Terbitan yang sudah ditarik' }, FIRST)).toBeInTheDocument();
    expect(calls.filter((call) => call.path === '/staff/research/documents').every((call) => !/status=(IN_REVIEW|PUBLISHED|CHANGES_REQUESTED)/.test(call.search))).toBe(true);
  });

  it('says so when empty, and in its own words when the server fails, refuses or answers nonsense (never the server\'s text)', async () => {
    server.use(http.get(apiPath('/staff/research/documents'), () => HttpResponse.json({ data: [], page: 1, pageSize: 6, total: 0 })));
    const first = open('/staff/riset');
    expect(await screen.findByText('Tidak ada dokumen', {}, FIRST)).toBeInTheDocument();
    first.unmount();
    for (const [response, words] of [
      [HttpResponse.json({ error: { code: 'INTERNAL_ERROR', message: 'ORA-00942 rahasia', details: [], requestId: 'r' } }, { status: 500 }), /Data tidak dapat dimuat/],
      [HttpResponse.json({ error: { code: 'ROLE_REQUIRED', message: 'ORA-rahasia', details: [], requestId: 'r' } }, { status: 403 }), /Peran Anda tidak lagi mengizinkan/],
      [HttpResponse.json({ nonsense: true }), /Data tidak dapat dimuat/],
    ]) {
      server.use(http.get(apiPath('/staff/research/documents'), () => response.clone()));
      const view = open('/staff/riset');
      expect(await screen.findByText(words, {}, FIRST)).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent(/ORA-/);
      view.unmount();
    }
  });
});

describe('a new document and its details', () => {
  const fill = async () => {
    await userEvent.type(screen.getByLabelText(/^Judul/), 'Prospek BNSA 2027');
    await userEvent.type(screen.getByLabelText(/^Nama penerbit/), 'BIONS Riset');
    await userEvent.selectOptions(screen.getByLabelText(/^Jenis dokumen/), 'COMPANY');
    await userEvent.click(screen.getByRole('radio', { name: /Hanya yang diberi izin baca/ }));
    await userEvent.type(screen.getByLabelText(/^Referensi lisensi/), 'SIM-LIC-01');
  };

  it('nothing is chosen at first; a form with gaps sends nothing and says what is missing', async () => {
    open('/staff/riset/baru');
    await heading('Dokumen riset baru');
    for (const item of within(screen.getByRole('main')).getAllByRole('radio')) expect(item).not.toBeChecked();
    await press('Buat dokumen');
    expect(screen.getByText('Judul wajib diisi')).toBeInTheDocument();
    expect(screen.getByText('Pilih kelas akses')).toBeInTheDocument();
    expect(screen.getByText('Pilih jenis dokumen', { selector: ':not(option)' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/^Alamat sumber/), 'http://tidak-aman.test');
    await userEvent.type(screen.getByLabelText(/^Kode saham/), 'demo-a');
    await press('Buat dokumen');
    expect(screen.getByText(/diawali https/)).toBeInTheDocument();
    expect(screen.getByText(/huruf besar dan angka/)).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });

  it('creates it with ONE POST that holds exactly the contract fields, then goes to the page of the new document', async () => {
    open('/staff/riset/baru');
    await heading('Dokumen riset baru');
    await fill();
    await userEvent.type(screen.getByLabelText(/^Kode saham/), 'BNSA, BMDK');
    await press('Buat dokumen');
    await heading('Prospek BNSA 2027');
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toMatchObject({ method: 'POST', path: '/staff/research/documents' });
    expect(await screen.findByText('Dokumen ini belum punya versi. Buat versi pertama dari PDF yang Anda unggah, di tab Versi.', {}, FIRST)).toBeInTheDocument();
    expect(document.body).toHaveTextContent('BNSA, BMDK');
    expect(staffResearchWritesForTests()).toBe(1);
  });

  it('a refusal of the server is worded (an unknown stock), nothing is created, and the draft stays', async () => {
    open('/staff/riset/baru');
    await heading('Dokumen riset baru');
    await fill();
    await userEvent.type(screen.getByLabelText(/^Kode saham/), 'ZZZ');
    await press('Buat dokumen');
    expect(await screen.findByText(/kode saham yang tidak dikenal server/, {}, FIRST)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Judul/)).toHaveValue('Prospek BNSA 2027');
    expect(staffResearchWritesForTests()).toBe(0);
  });

  it('an outcome that can not be established is never worded as done: no second POST, the draft stays, a document of the same title is a hint not a proof', async () => {
    open('/staff/riset/baru');
    await heading('Dokumen riset baru');
    await fill();
    setStaffResearchFaultForTests('lost');
    await press('Buat dokumen');
    expect(await screen.findByText(/Hasil pembuatan atau perubahan dokumen belum pasti/, {}, FIRST)).toBeInTheDocument();
    expect(writes()).toHaveLength(1);
    expect(staffResearchWritesForTests()).toBe(1);
    expect(screen.getByLabelText(/^Judul/)).toHaveValue('Prospek BNSA 2027');
    expect(screen.getByRole('link', { name: 'Buka daftar dokumen' })).toHaveAttribute('href', '/staff/riset');
    await new Promise((resolve) => { setTimeout(resolve, 150); });
    expect(writes()).toHaveLength(1);
  });

  it('changes details with ONE PATCH of only the fields that changed; saying nothing changed sends nothing', async () => {
    open('/staff/riset/107');
    await heading('Draf siap diajukan (file CLEAN)');
    await press('Ubah detail dokumen');
    await press('Simpan perubahan');
    expect(screen.getByText('Tidak ada yang diubah')).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
    const title = screen.getByLabelText(/^Judul/);
    await userEvent.clear(title);
    await userEvent.type(title, 'Judul diperbarui');
    await press('Simpan perubahan');
    await screen.findByText(/Dokumen tersimpan \(dikonfirmasi server\)/, {}, FIRST);
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toMatchObject({ method: 'PATCH', path: '/staff/research/documents/107' });
    expect(await heading('Judul diperbarui')).toBeInTheDocument();
  });

  it('changing the ACCESS CLASS is named before it is sent: it applies to every version at once; the customer sees the change at once after the confirmation', async () => {
    open('/staff/riset/101');
    await userEvent.click(await screen.findByRole('button', { name: 'Ubah detail dokumen' }, FIRST));
    await userEvent.click(screen.getByRole('radio', { name: /Internal/ }));
    expect(screen.getAllByRole('status').some((item) => /SEMUA versi dokumen sekaligus/.test(item.textContent))).toBe(true);
    expect(await customerCan(101)).toBe(true);
    await press('Simpan perubahan');
    const box = await dialog();
    expect(box).toHaveTextContent('Pengaturan ini berlaku untuk SEMUA versi dokumen sekaligus');
    expect(box).toHaveTextContent('Tindakan merusak');
    expect(writes()).toHaveLength(0);
    await confirm('Ya, ubah siapa yang boleh membaca');
    await screen.findByText(/Dokumen tersimpan/, {}, FIRST);
    expect(writes()).toHaveLength(1);
    expect(await customerCan(101)).toBe(false);
  });
});

describe('the document page: versions, files and history', () => {
  it('shows every version with its state, the file and its scan state in WORDS (a PENDING file is not safe), the authors and who did each step', async () => {
    open('/staff/riset/108?tab=versi');
    await heading('Menunggu tinjauan orang kedua');
    const card = await screen.findByRole('listitem', { name: 'Versi 1' }, FIRST);
    expect(card).toHaveTextContent('Menunggu tinjauan');
    expect(card).toHaveTextContent('Lolos pemindaian');
    expect(card).toHaveTextContent('Rina Pratama · Penulis utama');
    expect(card).toHaveTextContent('Diajukan untuk ditinjauoleh penerbit_hadi (ID 902)');
    expect(card).toHaveTextContent('Draf dibuatoleh penerbit_hadi (ID 902)');
    expect(gets('/staff/research/documents/108')).toHaveLength(1);
  });

  it('a file that is PENDING, BLOCKED is told as not usable, in words', async () => {
    open('/staff/riset/113?tab=versi');
    expect(await screen.findByText('Menunggu pemindaian', {}, FIRST)).toBeInTheDocument();
    expect(document.body).toHaveTextContent('Berkas belum dinyatakan aman, jadi belum dapat diajukan, disetujui, atau diterbitkan');
    expect(screen.queryByRole('button', { name: /^Unduh PDF/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Ajukan untuk ditinjau/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Ajukan untuk ditinjau tidak tersedia: PDF versi ini belum lolos pemindaian/)).toBeInTheDocument();
  });

  it('a 404 on a later read hides everything of the older answer', async () => {
    open('/staff/riset/108?tab=versi');
    await heading('Menunggu tinjauan orang kedua');
    server.use(http.get(apiPath('/staff/research/documents/:documentId'), () => HttpResponse.json({ error: { code: 'RESEARCH_NOT_FOUND', message: 'x', details: [], requestId: 'r' } }, { status: 404 })));
    await press('Muat ulang');
    expect(await screen.findByText('Dokumen tidak ditemukan', {}, FIRST)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/penerbit_hadi|Rina Pratama|Lolos pemindaian/);
  });

  it('reads the scan state of a file only when asked (never on a timer), and says PENDING until it is CLEAN', async () => {
    open('/staff/riset/113?tab=versi');
    await screen.findByText(/Menunggu pemindaian/, {}, FIRST);
    await press(/Periksa status berkas #/);
    await waitFor(() => expect(calls.filter((call) => call.path.startsWith('/uploads/'))).toHaveLength(1), FIRST);
    await new Promise((resolve) => { setTimeout(resolve, 200); });
    expect(calls.filter((call) => call.path.startsWith('/uploads/'))).toHaveLength(1); // no polling
  });
});

describe('a new version from an uploaded PDF (raw bytes)', () => {
  const chooseAuthor = async () => {
    await userEvent.selectOptions(screen.getByLabelText(/^Penulis 1$/), '2');
    await userEvent.type(screen.getByLabelText(/Pengungkapan benturan kepentingan penulis 1/), 'Tidak ada.');
  };

  it('upload, then read the scan state by hand, then a version: ONE upload, ONE version POST with the contract body; the PDF is never shown or kept', async () => {
    useNodeFiles();
    open('/staff/riset/106?tab=versi');
    await heading('Dokumen tanpa versi');
    await press('Buat versi baru…');
    await screen.findByRole('form', { name: 'Versi baru' }, FIRST);
    expect(screen.getByRole('button', { name: 'Unggah PDF' })).toBeDisabled(); // nothing chosen, nothing to upload
    await userEvent.upload(screen.getByLabelText('Pilih berkas PDF'), asPdf());
    expect(screen.getByText(/Dipilih: laporan\.pdf/)).toBeInTheDocument();
    await press('Unggah PDF');
    await screen.findByText(/Berkas #8001/, {}, FIRST);
    expect(writes().map((call) => call.path)).toEqual(['/staff/research/uploads']);
    expect(screen.getByLabelText(/^ID berkas yang dipakai/)).toHaveValue('8001');
    expect(document.body).toHaveTextContent('Berkas belum dinyatakan aman');
    expect(screen.getByRole('main').querySelector('iframe, embed, object, img[src^="blob"]')).toBeNull();
    // a version needs authors; the server has not scanned the file yet, which a draft allows
    await chooseAuthor();
    await userEvent.type(screen.getByLabelText(/^Periode laporan/), 'Kuartal IV 2026');
    await press('Buat versi');
    await screen.findByText(/Versi tersimpan \(dikonfirmasi server\)/, {}, FIRST);
    expect(writes().map((call) => `${call.method} ${call.path}`)).toEqual(['POST /staff/research/uploads', 'POST /staff/research/documents/106/versions']);
    const card = await screen.findByRole('listitem', { name: 'Versi 1' }, FIRST);
    expect(card).toHaveTextContent('Draf');
    expect(card).toHaveTextContent('Menunggu pemindaian');
    expect(card).toHaveTextContent('periode Kuartal IV 2026');
    for (const storage of [localStorage, sessionStorage]) expect(JSON.stringify(Object.fromEntries(Object.keys(storage).map((key) => [key, storage.getItem(key)])))).not.toMatch(/PDF-1\.4|laporan\.pdf|integration fixture/);
  });

  it('refuses a file that is not a PDF (name, type, empty, signature) before anything leaves', async () => {
    useNodeFiles();
    open('/staff/riset/106?tab=versi');
    await heading('Dokumen tanpa versi');
    await press('Buat versi baru…');
    await screen.findByRole('form', { name: 'Versi baru' }, FIRST);
    const input = screen.getByLabelText('Pilih berkas PDF');
    for (const [file, words] of [[new NodeFile(['halo'], 'catatan.txt', { type: 'text/plain' }), /Hanya berkas PDF/], [asPdf('', 'kosong.pdf'), /Berkas kosong/], [asPdf('bukan pdf', 'palsu.pdf'), /bukan PDF/]]) {
      await userEvent.upload(input, file, { applyAccept: false });
      await press('Unggah PDF');
      expect(await screen.findByText(words, {}, FIRST)).toBeInTheDocument();
    }
    expect(writes()).toHaveLength(0);
  });

  it('the server\'s refusals of an upload are worded: too large, uploads switched off; nothing is kept', async () => {
    useNodeFiles();
    open('/staff/riset/106?tab=versi');
    await heading('Dokumen tanpa versi');
    await press('Buat versi baru…');
    await screen.findByRole('form', { name: 'Versi baru' }, FIRST);
    server.use(http.post(apiPath('/staff/research/uploads'), () => HttpResponse.json({ error: { code: 'FILE_TOO_LARGE', message: 'ORA-x', details: { maxBytes: 5 }, requestId: 'r' } }, { status: 413 })));
    await userEvent.upload(screen.getByLabelText('Pilih berkas PDF'), asPdf());
    await press('Unggah PDF');
    expect(await screen.findByText(/Berkas terlalu besar menurut server/, {}, FIRST)).toBeInTheDocument();
    server.use(http.post(apiPath('/staff/research/uploads'), () => HttpResponse.json({ error: { code: 'UPLOADS_DISABLED', message: 'ORA-x', details: [], requestId: 'r' } }, { status: 503 })));
    await press('Unggah PDF');
    expect(await screen.findByText(/Unggahan dimatikan di server ini/, {}, FIRST)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/ORA-/);
  });

  it('a LOST upload answer is not uploaded again: the chosen file stays, the screen says the id is unknown, and a second upload is a new decision', async () => {
    useNodeFiles();
    open('/staff/riset/106?tab=versi');
    await heading('Dokumen tanpa versi');
    await press('Buat versi baru…');
    await screen.findByRole('form', { name: 'Versi baru' }, FIRST);
    await userEvent.upload(screen.getByLabelText('Pilih berkas PDF'), asPdf());
    setStaffResearchFaultForTests('lost');
    await press('Unggah PDF');
    expect(await screen.findByText(/Hasil unggahan belum pasti/, {}, FIRST)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/Berkas diterima server/);
    expect(writes()).toHaveLength(1);
    expect(screen.getByText(/Dipilih: laporan\.pdf/)).toBeInTheDocument();
    await new Promise((resolve) => { setTimeout(resolve, 150); });
    expect(writes()).toHaveLength(1);
  });

  it('the authors are checked before anything is sent: exactly one LEAD, each once; no free-text name exists', async () => {
    open('/staff/riset/106?tab=versi');
    await heading('Dokumen tanpa versi');
    await press('Buat versi baru…');
    await screen.findByRole('form', { name: 'Versi baru' }, FIRST);
    await userEvent.type(screen.getByLabelText(/^ID berkas yang dipakai/), '8001');
    await press('Buat versi');
    expect(screen.getByText(/Penulis null tidak dikenal atau nonaktif|Penulis .* tidak dikenal/)).toBeInTheDocument();
    await press('Tambah penulis ke versi');
    await userEvent.selectOptions(screen.getByLabelText(/^Penulis 1$/), '2');
    await userEvent.selectOptions(screen.getByLabelText(/^Penulis 2$/), '2');
    await userEvent.selectOptions(screen.getByLabelText('Peran penulis 2'), 'LEAD');
    await userEvent.type(screen.getByLabelText(/Pengungkapan benturan kepentingan penulis 1/), 'Tidak ada.');
    await userEvent.type(screen.getByLabelText(/Pengungkapan benturan kepentingan penulis 2/), 'Tidak ada.');
    await press('Buat versi');
    expect(screen.getByText('Setiap penulis hanya sekali')).toBeInTheDocument();
    expect(screen.getByText('Harus tepat satu penulis utama (LEAD)')).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
    expect(within(screen.getByLabelText(/^Penulis 1$/)).queryByText('Penulis nonaktif', { exact: false })).not.toBeInTheDocument(); // an INACTIVE author can not be picked
  });

  it('a document has ONE version in preparation: the button is not offered, and when the server says VERSION_IN_PROGRESS no draft is made', async () => {
    useNodeFiles();
    open('/staff/riset/107?tab=versi');
    await heading('Draf siap diajukan (file CLEAN)');
    expect(screen.queryByRole('button', { name: 'Buat versi baru…' })).not.toBeInTheDocument();
    expect(screen.getByText(/Versi 1 masih disiapkan \(Draf\)/)).toBeInTheDocument();
    // a stale page: the server is asked anyway and refuses
    const fileOk = await api.post('/staff/research/uploads', new NodeBlob([PDF], { type: 'application/pdf' }), staffHeaders('penerbit_hadi'));
    expect(fileOk.status).toBe(202);
    const refused = await api.post('/staff/research/documents/107/versions', { fileId: fileOk.data.fileId, authors: [{ authorId: 2, role: 'LEAD', conflictDisclosure: 'x' }] }, staffHeaders('penerbit_hadi')).catch((error) => error);
    expect(refused).toMatchObject({ status: 409, code: 'VERSION_IN_PROGRESS' });
    await press('Muat ulang');
    expect((await screen.findAllByRole('listitem', { name: /^Versi/ }, FIRST))).toHaveLength(1);
  });

  it('changes a DRAFT version with ONE PATCH of only what differs; "nothing changed" sends nothing; a version in review has no change button', async () => {
    const view = open('/staff/riset/107?tab=versi');
    await heading('Draf siap diajukan (file CLEAN)');
    await press('Ubah versi 1');
    await screen.findByRole('form', { name: 'Ubah versi' }, FIRST);
    await press('Simpan perubahan versi');
    expect(screen.getByText('Tidak ada yang diubah')).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
    await userEvent.type(screen.getByLabelText(/^Periode laporan/), 'Kuartal I 2027');
    await press('Simpan perubahan versi');
    await screen.findByText(/Versi tersimpan/, {}, FIRST);
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toMatchObject({ method: 'PATCH', path: '/staff/research/documents/107/versions/1' });
    view.unmount();
    open('/staff/riset/108?tab=versi');
    await screen.findAllByRole('listitem', { name: 'Versi 1' }, FIRST);
    expect(screen.queryByRole('button', { name: 'Ubah versi 1' })).not.toBeInTheDocument();
  });
});

describe('the workflow and FOUR EYES', () => {
  it('submit: the dialog names the document, version and file, the consequences; ONE POST with only the action; the version is then IN_REVIEW', async () => {
    open('/staff/riset/107?tab=versi');
    await heading('Draf siap diajukan (file CLEAN)');
    await press('Ajukan untuk ditinjau…');
    const box = await dialog();
    expect(box).toHaveTextContent('#107');
    expect(box).toHaveTextContent('Versi');
    expect(box).toHaveTextContent('aturan empat mata');
    expect(writes()).toHaveLength(0);
    await confirm('Ya, ajukan');
    await screen.findByText(/Langkah alur kerja tercatat \(dikonfirmasi server\)/, {}, FIRST);
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toMatchObject({ method: 'POST', path: '/staff/research/documents/107/versions/1/workflow' });
    expect(await screen.findByText('Menunggu tinjauan', {}, FIRST)).toBeInTheDocument();
  });

  it('a double click on the confirmation sends ONE POST', async () => {
    open('/staff/riset/107?tab=versi');
    await heading('Draf siap diajukan (file CLEAN)');
    await press('Ajukan untuk ditinjau…');
    await dialog();
    await userEvent.dblClick(within(screen.getByRole('dialog')).getByRole('button', { name: 'Ya, ajukan' }));
    await screen.findByText(/tercatat/, {}, FIRST);
    expect(writes()).toHaveLength(1);
  });

  it('the publisher who submitted is not offered approve or request-changes and is told why; the OTHER publisher is offered both', async () => {
    const hadi = open('/staff/riset/108?tab=versi', 'penerbit_hadi');
    await heading('Menunggu tinjauan orang kedua');
    await screen.findByRole('listitem', { name: 'Versi 1' }, FIRST);
    expect(screen.queryByRole('button', { name: /^Setujui/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Minta perubahan/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Setujui tidak tersedia: Anda yang mengajukan versi ini/)).toBeInTheDocument();
    expect(screen.getByText(/Minta perubahan tidak tersedia/)).toBeInTheDocument();
    hadi.unmount();
    open('/staff/riset/108?tab=versi', 'penerbit_rina');
    await heading('Menunggu tinjauan orang kedua');
    expect(await screen.findByRole('button', { name: 'Setujui…' }, FIRST)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Minta perubahan…' })).toBeInTheDocument();
  });

  it('the server refuses the same person even when the page is stale: SECOND_PERSON_REQUIRED is worded and nothing changes', async () => {
    open('/staff/riset/108?tab=versi', 'penerbit_rina');
    await heading('Menunggu tinjauan orang kedua');
    await press('Setujui…');
    await dialog();
    server.use(http.post(apiPath('/staff/research/documents/:id/versions/:no/workflow'), () => HttpResponse.json({ error: { code: 'SECOND_PERSON_REQUIRED', message: 'ORA-x', details: [], requestId: 'r' } }, { status: 403 })));
    await confirm('Ya, setujui');
    expect(await screen.findByText(/publisher lain harus meninjau versi yang Anda ajukan \(aturan empat mata\)/, {}, FIRST)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/ORA-/);
    expect(staffResearchWritesForTests()).toBe(0);
  });

  it('the whole journey with TWO publishers: Hadi submits, Rina approves, Hadi publishes; the customer reads it only after it is published, and not after it is withdrawn', async () => {
    const hadi = open('/staff/riset/107?tab=versi', 'penerbit_hadi');
    await heading('Draf siap diajukan (file CLEAN)');
    await api.patch('/staff/research/documents/107', { accessClass: 'PUBLIC' }, staffHeaders('penerbit_hadi'));
    await press('Muat ulang');
    await press('Ajukan untuk ditinjau…');
    await dialog();
    await confirm('Ya, ajukan');
    await screen.findByText(/tercatat/, {}, FIRST);
    expect(await customerCan(107)).toBe(false);
    hadi.unmount();
    const rina = open('/staff/riset/107?tab=versi', 'penerbit_rina');
    await userEvent.click(await screen.findByRole('button', { name: 'Setujui…' }, FIRST));
    await dialog();
    await confirm('Ya, setujui');
    await screen.findByText(/tercatat/, {}, FIRST);
    expect(await screen.findByText('Disetujui, belum terbit', {}, FIRST)).toBeInTheDocument();
    expect(await customerCan(107)).toBe(false); // approved is not published
    rina.unmount();
    open('/staff/riset/107?tab=versi', 'penerbit_hadi');
    await userEvent.click(await screen.findByRole('button', { name: 'Terbitkan…' }, FIRST));
    const box = await dialog();
    expect(box).toHaveTextContent('Nasabah yang berhak langsung dapat membaca');
    await confirm('Ya, terbitkan');
    await screen.findByText(/tercatat/, {}, FIRST);
    expect(await screen.findByText('Terbit', {}, FIRST)).toBeInTheDocument();
    expect(await customerCan(107)).toBe(true);
    await press('Tarik dari terbitan…');
    await dialog();
    await confirm('Ya, tarik');
    expect(await screen.findByText('Alasan wajib diisi', {}, FIRST)).toBeInTheDocument();
    await userEvent.type(within(screen.getByRole('dialog')).getByLabelText(/^Alasan/), REASON);
    await confirm('Ya, tarik');
    await screen.findByText(/tercatat/, {}, FIRST);
    expect(await customerCan(107)).toBe(false);
    expect(writes().map((call) => call.path.split('/').slice(-1)[0])).toEqual(['107', 'workflow', 'workflow', 'workflow', 'workflow']);
  });

  it('a reason is needed to request changes and to withdraw (10 characters), and a schedule must be in the future; nothing is sent until they are right', async () => {
    open('/staff/riset/108?tab=versi', 'penerbit_rina');
    await heading('Menunggu tinjauan orang kedua');
    await press('Minta perubahan…');
    await dialog();
    await confirm('Ya, minta perubahan');
    expect(screen.getByText('Alasan wajib diisi')).toBeInTheDocument();
    await userEvent.type(within(screen.getByRole('dialog')).getByLabelText(/^Alasan/), 'pendek');
    await confirm('Ya, minta perubahan');
    expect(screen.getByText('Alasan minimal 10 karakter')).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Batal' }));
    await press('Setujui…');
    await dialog();
    await userEvent.type(within(screen.getByRole('dialog')).getByLabelText(/^Jadwalkan terbit/), '2020-01-01T10:00');
    await confirm('Ya, setujui');
    expect(screen.getByText('Waktu terbit harus di masa depan')).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });

  it('a step of a stale confirmation: the state changed under the dialog (another publisher acted), the server refuses with INVALID_WORKFLOW_STATE and the screen says nothing was changed', async () => {
    open('/staff/riset/108?tab=versi', 'penerbit_rina');
    await heading('Menunggu tinjauan orang kedua');
    await press('Setujui…');
    await dialog();
    await api.post('/staff/research/documents/108/versions/1/workflow', { action: 'requestChanges', reason: REASON }, staffHeaders('staf_semua_peran')); // a third person acts first
    await confirm('Ya, setujui');
    expect(await screen.findByText(/tidak cocok dengan keadaan versi sekarang/, {}, FIRST)).toBeInTheDocument();
    expect(staffResearchWritesForTests()).toBe(1); // only the other person's
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Muat ulang dan tinjau lagi' }));
    expect(await screen.findByText('Perlu perubahan', {}, FIRST)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Setujui…' })).not.toBeInTheDocument();
  });

  it('a grant taken away while the dialog is open switches the confirmation off and nothing is sent', async () => {
    open('/staff/riset/107?tab=versi');
    await heading('Draf siap diajukan (file CLEAN)');
    await press('Ajukan untuk ditinjau…');
    await dialog();
    setGrants(['ADMIN']);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), FIRST);
    expect(writes()).toHaveLength(0);
  });

  it.each([['lost'], ['error500'], ['garbage']])('%s: the step is committed on the server, the screen says it can not be sure, sends nothing more and offers a read; the status that appears is a hint, not proof', async (fault) => {
    open('/staff/riset/107?tab=versi');
    await heading('Draf siap diajukan (file CLEAN)');
    await press('Ajukan untuk ditinjau…');
    await dialog();
    setStaffResearchFaultForTests(fault);
    await confirm('Ya, ajukan');
    expect(await screen.findByText(/Hasil langkah alur kerja belum pasti/, {}, FIRST)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/tercatat \(dikonfirmasi server\)|Ditolak:|ORA-/);
    expect(writes()).toHaveLength(1);
    expect(staffResearchWritesForTests()).toBe(1);
    await new Promise((resolve) => { setTimeout(resolve, 150); });
    expect(writes()).toHaveLength(1);
    await press('Muat ulang (hanya baca)');
    expect(await screen.findByText('Menunggu tinjauan', {}, FIRST)).toBeInTheDocument();
    expect(writes()).toHaveLength(1);
  });
});

describe('the review PDF', () => {
  it('only a CLEAN file has a download; it is one GET, saved as a file under the app\'s own name, never shown inside the page', async () => {
    const created = vi.fn(() => 'blob:fake');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() }));
    open('/staff/riset/108?tab=versi');
    await userEvent.click(await screen.findByRole('button', { name: 'Unduh PDF versi 1' }, FIRST));
    expect(await screen.findByText(/PDF versi 1 disimpan sebagai BIONS-riset-tinjau-108-v1\.pdf/, {}, FIRST)).toBeInTheDocument();
    expect(created).toHaveBeenCalledTimes(1);
    expect(gets('/staff/research/documents/108/versions/1/download')).toHaveLength(1);
    expect(screen.getByRole('main').querySelector('iframe, embed, object, img[src^="blob"]')).toBeNull();
  });

  it('a file the server refuses says so in words and is not tried again', async () => {
    open('/staff/riset/108?tab=versi');
    await screen.findByRole('button', { name: 'Unduh PDF versi 1' }, FIRST);
    server.use(http.get(apiPath('/staff/research/documents/:id/versions/:no/download'), () => HttpResponse.json({ error: { code: 'FILE_NOT_AVAILABLE', message: 'ORA-x', details: [], requestId: 'r' } }, { status: 409 })));
    await press('Unduh PDF versi 1');
    expect(await screen.findByText(/Berkas belum dapat diunduh/, {}, FIRST)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/ORA-/);
    expect(gets('/staff/research/documents/108/versions/1/download')).toHaveLength(1);
  });

  it('a file that is not the PDF it claims to be is not saved', async () => {
    const created = vi.fn(() => 'blob:fake');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() }));
    open('/staff/riset/108?tab=versi');
    await screen.findByRole('button', { name: 'Unduh PDF versi 1' }, FIRST);
    server.use(http.get(apiPath('/staff/research/documents/:id/versions/:no/download'), () => new HttpResponse('<html>bukan pdf</html>', { status: 200, headers: { 'Content-Type': 'application/pdf' } })));
    await press('Unduh PDF versi 1');
    expect(await screen.findByText(/bukan PDF, atau sidik jarinya tidak cocok/, {}, FIRST)).toBeInTheDocument();
    expect(created).not.toHaveBeenCalled();
  });
});

describe('access grants (FigCraft s74)', () => {
  it('lists the grants of an ENTITLED document; a document of another class has none to make and says so', async () => {
    open('/staff/riset/103?tab=akses');
    await screen.findByText('Izin baca (1)', {}, FIRST);
    expect(screen.getByText('Aktif').closest('li')).toHaveTextContent('(ID 1)');
    expect(document.body).not.toHaveTextContent('raka_demo'); // another person's name is masked until it is asked for
    await userEvent.click(screen.getByRole('button', { name: 'Tampilkan nama pembaca ID 1' }));
    expect(await screen.findByText('raka_demo')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Cabut izin #/ })).toBeInTheDocument();
    expect(gets('/staff/research/documents/103/grants')).toHaveLength(1);
    open('/staff/riset/101?tab=akses');
    expect(await screen.findByText(/Izin baca hanya untuk dokumen yang diatur "Hanya yang diberi izin baca"/, {}, FIRST)).toBeInTheDocument();
    expect(gets('/staff/research/documents/101/grants')).toHaveLength(0);
  });

  it('gives a grant: an EXACT id (not a search), the dialog names the document and the id, ONE POST; the customer can read it; and it is not a second grant for the same user', async () => {
    const friend = mockAuth.createRegisteredUser({ username: 'pelanggan_a', email: 'pelanggan_a@example.test', password: 'synthetic-test-password-one' });
    open('/staff/riset/103?tab=akses');
    await screen.findByText('Izin baca (1)', {}, FIRST);
    expect(screen.getByText(/bukan pencarian/)).toBeInTheDocument();
    await press('Tinjau izin baca…');
    expect(screen.getByText('Isi ID pengguna yang persis (bilangan bulat positif)')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/^ID pengguna/), 'pelanggan_a');
    await press('Tinjau izin baca…');
    expect(screen.getByText('Isi ID pengguna yang persis (bilangan bulat positif)')).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
    await userEvent.clear(screen.getByLabelText(/^ID pengguna/));
    await userEvent.type(screen.getByLabelText(/^ID pengguna/), String(friend.userId));
    await press('Tinjau izin baca…');
    const box = await dialog();
    expect(box).toHaveTextContent(`ID pengguna (persis)${friend.userId}`.replace('ID pengguna (persis)', 'ID pengguna (persis)'));
    expect(box).toHaveTextContent('aplikasi tidak menampilkan profilnya');
    expect(writes()).toHaveLength(0);
    expect(await customerCan(103, 'pelanggan_a')).toBe(false);
    await confirm('Ya, beri izin baca');
    await screen.findByText(/Izin baca tercatat \(dikonfirmasi server\)/, {}, FIRST);
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toMatchObject({ method: 'POST', path: '/staff/research/documents/103/grants' });
    expect(await screen.findByText('Izin baca (2)', {}, FIRST)).toBeInTheDocument();
    expect(await customerCan(103, 'pelanggan_a')).toBe(true);
    await userEvent.type(screen.getByLabelText(/^ID pengguna/), String(friend.userId));
    await press('Tinjau izin baca…');
    await dialog();
    await confirm('Ya, beri izin baca');
    expect(await screen.findByText(/sudah punya izin baca yang berlaku atau akan berlaku/, {}, FIRST)).toBeInTheDocument();
    expect(staffResearchWritesForTests()).toBe(1);
  });

  it('an id that no user has is the server\'s answer, worded without a profile; nothing is created', async () => {
    open('/staff/riset/103?tab=akses');
    await screen.findByText('Izin baca (1)', {}, FIRST);
    await userEvent.type(screen.getByLabelText(/^ID pengguna/), '424242');
    await press('Tinjau izin baca…');
    await dialog();
    await confirm('Ya, beri izin baca');
    expect(await screen.findByText(/Tidak ada pengguna aktif dengan ID itu/, {}, FIRST)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/424242 adalah/);
    expect(staffResearchWritesForTests()).toBe(0);
  });

  it('revokes exactly the grant that is named, with a reason: the dialog names it, ONE POST, and the customer loses access at once', async () => {
    expect(await customerCan(103)).toBe(true);
    open('/staff/riset/103?tab=akses');
    await userEvent.click(await screen.findByRole('button', { name: /^Cabut izin #/ }, FIRST));
    const box = await dialog();
    expect(box).toHaveTextContent('ra***o (ID 1)');
    await confirm(/^Ya, cabut izin #/);
    expect(await screen.findByText('Alasan wajib diisi', {}, FIRST)).toBeInTheDocument();
    await userEvent.type(within(screen.getByRole('dialog')).getByLabelText(/^Alasan pencabutan/), REASON);
    await confirm(/^Ya, cabut izin #/);
    await screen.findByText(/Izin baca dicabut \(dikonfirmasi server\)/, {}, FIRST);
    expect(writes()).toHaveLength(1);
    expect((await screen.findByText('Dicabut', {}, FIRST)).closest('li')).toHaveTextContent('(ID 1)');
    expect(screen.queryByRole('button', { name: /^Cabut izin #/ })).not.toBeInTheDocument();
    expect(await customerCan(103)).toBe(false);
  });

  it('GRANT_ALREADY_REVOKED: another publisher revoked it while the dialog was open; the screen says so and nothing changes again', async () => {
    open('/staff/riset/103?tab=akses');
    await userEvent.click(await screen.findByRole('button', { name: /^Cabut izin #/ }, FIRST));
    await dialog();
    const grantId = (await api.get('/staff/research/documents/103/grants', staffHeaders('penerbit_rina'))).data.data[0].grantId;
    await api.post(`/staff/research/documents/103/grants/${grantId}/revoke`, { reason: REASON }, staffHeaders('penerbit_rina'));
    await userEvent.type(within(screen.getByRole('dialog')).getByLabelText(/^Alasan pencabutan/), REASON);
    await confirm(/^Ya, cabut izin #/);
    expect(await screen.findByText(/sudah dicabut \(mungkin oleh publisher lain\)/, {}, FIRST)).toBeInTheDocument();
    expect(staffResearchWritesForTests()).toBe(1);
  });

  it('an uncertain revoke is never worded as done: no second POST, the reason stays, a read is offered', async () => {
    open('/staff/riset/103?tab=akses');
    await userEvent.click(await screen.findByRole('button', { name: /^Cabut izin #/ }, FIRST));
    await dialog();
    await userEvent.type(within(screen.getByRole('dialog')).getByLabelText(/^Alasan pencabutan/), REASON);
    setStaffResearchFaultForTests('lost');
    await confirm(/^Ya, cabut izin #/);
    expect(await screen.findByText(/Hasil pencabutan izin baca belum pasti/, {}, FIRST)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/dicabut \(dikonfirmasi server\)/);
    expect(writes()).toHaveLength(1);
    await press('Muat ulang (hanya baca)');
    expect((await screen.findByText('Dicabut', {}, FIRST)).closest('li')).toHaveTextContent('(ID 1)');
    expect(writes()).toHaveLength(1);
  });
});

describe('the authors', () => {
  it('lists the authors with their state and adds one: the form is checked first; ONE POST; a new author can be picked for a version', async () => {
    open('/staff/riset/penulis');
    await heading('Penulis riset');
    expect(await screen.findByText('Daftar penulis (4)', {}, FIRST)).toBeInTheDocument();
    expect(document.body).toHaveTextContent('Nonaktif');
    await press('Tambah penulis');
    expect(screen.getByText('Nama wajib diisi')).toBeInTheDocument();
    expect(screen.getByText('Pilih jenis penulis', { selector: ':not(option)' })).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
    await userEvent.type(screen.getByLabelText(/^Nama tampilan/), 'Dewi Lestari');
    await userEvent.selectOptions(screen.getByLabelText(/^Jenis penulis/), 'INTERNAL_ANALYST');
    await press('Tambah penulis');
    await screen.findByText(/Penulis ditambahkan \(dikonfirmasi server\)/, {}, FIRST);
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toMatchObject({ method: 'POST', path: '/staff/research/authors' });
    expect(await screen.findByText('Daftar penulis (5)', {}, FIRST)).toBeInTheDocument();
  });

  it('an outcome that can not be established: no second POST and the draft stays', async () => {
    open('/staff/riset/penulis');
    await screen.findByText('Daftar penulis (4)', {}, FIRST);
    await userEvent.type(screen.getByLabelText(/^Nama tampilan/), 'Dewi Lestari');
    await userEvent.selectOptions(screen.getByLabelText(/^Jenis penulis/), 'EDITORIAL');
    setStaffResearchFaultForTests('lost');
    await press('Tambah penulis');
    expect(await screen.findByText(/Hasil penambahan penulis belum pasti/, {}, FIRST)).toBeInTheDocument();
    expect(writes()).toHaveLength(1);
    expect(screen.getByLabelText(/^Nama tampilan/)).toHaveValue('Dewi Lestari');
  });
});

describe('what the AI assistant knows', () => {
  it('the page shows the limits, what is held back and why; it is one read', async () => {
    open('/staff/riset/pengetahuan');
    await heading('Pengetahuan asisten');
    const held = await screen.findByRole('region', { name: 'Ditahan' }, FIRST);
    expect(held).toHaveTextContent('Cara membaca grafik harga');
    expect(held).toHaveTextContent('Tidak ada alamat sumber resmi, jadi asisten tidak memakainya');
    expect(screen.getByRole('region', { name: 'Dipakai asisten' })).toHaveTextContent('Biaya transaksi');
    expect(screen.getByRole('region', { name: 'Batas pengetahuan' })).toHaveTextContent(/120\.000.*tidak memberi prediksi harga.*ojk\.go\.id/);
    expect(gets('/staff/ai/knowledge')).toHaveLength(1);
  });

  it('a draft of an EDUCATION document takes lessons, checked before they are sent; another type has no such field; the version shows them to the second person', async () => {
    useNodeFiles();
    const { documentId } = (await api.post('/staff/research/documents', { title: 'Mengenal obligasi', publisher: 'BIONS Riset', accessClass: 'PUBLIC', licenseReference: 'SIM', documentType: 'EDUCATION', canonicalUrl: 'https://www.ojk.go.id/obligasi' }, tokenFor('penerbit_hadi'))).data;
    const { fileId } = (await api.post('/staff/research/uploads', new Blob([PDF], { type: 'application/pdf' }), tokenFor('penerbit_hadi'))).data;
    await api.post(`/staff/research/documents/${documentId}/versions`, { fileId, authors: [{ authorId: 2, role: 'LEAD', conflictDisclosure: 'Tidak ada.' }] }, tokenFor('penerbit_hadi'));
    calls = [];
    const view = open(`/staff/riset/${documentId}?tab=versi`);
    await userEvent.click(await screen.findByRole('button', { name: 'Ubah versi 1' }, FIRST));
    await press('Tambah pelajaran');
    await userEvent.type(screen.getByLabelText('Judul pelajaran 1'), 'Apa itu obligasi');
    await screen.findByLabelText('Penulis 1', {}, FIRST);
    await press('Simpan perubahan versi');
    expect(await screen.findByText('Isi pelajaran wajib diisi')).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
    await userEvent.type(screen.getByLabelText('Isi pelajaran 1'), 'Obligasi adalah surat utang.');
    await press('Simpan perubahan versi');
    await screen.findByText(/Versi tersimpan/, {}, FIRST);
    expect(writes()).toHaveLength(1);
    expect(screen.getByText('Pelajaran asisten AI (1)').closest('details')).toHaveTextContent('Apa itu obligasiObligasi adalah surat utang.');
    view.unmount();

    open('/staff/riset/107?tab=versi');
    await userEvent.click(await screen.findByRole('button', { name: 'Ubah versi 1' }, FIRST));
    expect(screen.queryByRole('button', { name: 'Tambah pelajaran' })).not.toBeInTheDocument();
  });
});

describe('session isolation', () => {
  it('another publisher: nothing of the first one is on the screen, the drafts included', async () => {
    open('/staff/riset/107');
    await heading('Draf siap diajukan (file CLEAN)');
    await press('Ubah detail dokumen');
    await userEvent.type(screen.getByLabelText(/^Judul/), ' RAHASIA-DRAF-77');
    switchTo('penerbit_rina');
    await heading('Draf siap diajukan (file CLEAN)');
    await screen.findByRole('button', { name: 'Ubah detail dokumen' }, FIRST);
    expect(document.body).not.toHaveTextContent('RAHASIA-DRAF-77');
    expect(screen.queryByLabelText(/^Judul/)).not.toBeInTheDocument();
  });

  it('logout while a step is on the wire: the late answer is dropped, nothing is drawn for the next session, nothing is sent again', async () => {
    open('/staff/riset/107?tab=versi');
    await heading('Draf siap diajukan (file CLEAN)');
    await press('Ajukan untuk ditinjau…');
    await dialog();
    setStaffResearchFaultForTests('slow');
    await confirm('Ya, ajukan');
    act(() => { useAuthStore.getState().clearSession(); });
    await new Promise((resolve) => { setTimeout(resolve, 400); });
    expect(document.body).not.toHaveTextContent(/tercatat|belum pasti|Ditolak:/);
    expect(writes()).toHaveLength(1);
  });

  it('keeps no draft, no reason and no file in the browser storage', async () => {
    open('/staff/riset/103?tab=akses');
    await userEvent.click(await screen.findByRole('button', { name: /^Cabut izin #/ }, FIRST));
    await dialog();
    await userEvent.type(within(screen.getByRole('dialog')).getByLabelText(/^Alasan pencabutan/), 'Teks alasan yang tidak boleh disimpan.');
    for (const storage of [localStorage, sessionStorage]) {
      const text = JSON.stringify(Object.fromEntries(Object.keys(storage).map((key) => [key, storage.getItem(key)])));
      expect(text).not.toMatch(/alasan yang tidak|raka_demo|riset/i);
    }
  });
});

describe('what the customer reads while a publisher works', () => {
  it('a document in every state before publication is invisible to a customer, and the dataset\'s own documents are unchanged', async () => {
    for (const id of [106, 107, 108, 109, 110, 111, 112, 113]) expect(await customerCan(id), String(id)).toBe(false);
    const list = (await api.get('/research', { ...tokenFor('raka_demo'), query: { pageSize: 100 } })).data.data.map((item) => item.documentId);
    expect(list.sort((a, b) => a - b)).toEqual([96, 97, 98, 101, 102, 103, 104]); // 105 is INTERNAL: staff only
  });
});

describe('UX-1B.7: one title, the tabs of a document, the guide of a version, and the layout', () => {
  const tabs = () => screen.findByRole('tablist', { name: 'Bagian dokumen' }, FIRST);
  const tab = (name) => screen.getByRole('tab', { name });

  it('the list has ONE h1 ("Penerbitan Riset", the words of the Staff header), says who may open it, and each card carries the number, the access and the state of the document and of its newest version', async () => {
    open('/staff/riset');
    await heading('Penerbitan Riset');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(document.body).toHaveTextContent('Peran Anda: Penerbit riset. Hanya peran ini yang membuka Penerbitan Riset');
    const card = (await screen.findByRole('link', { name: 'Draf dengan file menunggu pemindaian' }, FIRST)).closest('li');
    expect(card).toHaveTextContent('Nomor dokumen#113');
    expect(card).toHaveTextContent('Draf');
    expect(card).toHaveTextContent('Siapa yang boleh membacaHanya yang diberi izin baca');
    expect(within(screen.getByRole('list', { name: 'Dokumen riset' })).getAllByRole('link').length).toBeGreaterThan(0);
  });

  it('one column until 1280 px: the cards of the list, the summary of a document and the authors open two columns only from xl', async () => {
    const view = open('/staff/riset');
    await heading('Penerbitan Riset');
    const list = await screen.findByRole('list', { name: 'Dokumen riset' }, FIRST);
    expect(list.className).toMatch(/\bxl:grid-cols-2\b/);
    expect(list.className).not.toMatch(/\blg:grid-cols-2\b/);
    view.unmount();
    open('/staff/riset/108');
    const panel = await screen.findByRole('tabpanel', {}, FIRST);
    const grid = within(panel).getByRole('region', { name: 'Tahap versi ini' }).parentElement;
    expect(grid.className).toMatch(/\bxl:grid-cols-golden\b/);
    expect(grid.className).not.toMatch(/\blg:grid-cols-/);
  });

  it('a document has four tabs (Ringkasan, Versi, Akses baca, Riwayat): the first is open, the arrow keys move between them, and the address carries the tab', async () => {
    open('/staff/riset/108');
    await tabs();
    expect(screen.getAllByRole('tab').map((item) => item.textContent)).toEqual(['Ringkasan', 'Versi', 'Akses baca', 'Riwayat']);
    expect(tab('Ringkasan')).toHaveAttribute('aria-selected', 'true');
    expect(tab('Versi')).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('Ringkasan');
    tab('Ringkasan').focus();
    await userEvent.keyboard('{ArrowRight}');
    await waitFor(() => expect(tab('Versi')).toHaveAttribute('aria-selected', 'true'));
    expect(tab('Versi')).toHaveFocus();
    expect(await screen.findByRole('listitem', { name: 'Versi 1' }, FIRST)).toBeInTheDocument();
    await userEvent.keyboard('{End}');
    await waitFor(() => expect(tab('Riwayat')).toHaveAttribute('aria-selected', 'true'));
    await userEvent.keyboard('{Home}');
    await waitFor(() => expect(tab('Ringkasan')).toHaveAttribute('aria-selected', 'true'));
    expect(writes()).toEqual([]);
  });

  it('?tab= opens that tab; anything else opens the first; nothing new is requested by a tab change', async () => {
    open('/staff/riset/108?tab=riwayat');
    await tabs();
    expect(tab('Riwayat')).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('heading', { level: 2, name: 'Riwayat dokumen' }, FIRST)).toBeInTheDocument();
    const reads = gets('/staff/research/documents/108').length;
    await userEvent.click(tab('Versi'));
    await userEvent.click(tab('Akses baca'));
    expect(gets('/staff/research/documents/108')).toHaveLength(reads);
  });

  it('an unknown ?tab= is the first tab', async () => {
    open('/staff/riset/108?tab=rahasia');
    await tabs();
    expect(tab('Ringkasan')).toHaveAttribute('aria-selected', 'true');
  });

  it('a draft of the details survives a change of tab, and a change of tab sends nothing', async () => {
    open('/staff/riset/107');
    await tabs();
    await press('Ubah detail dokumen');
    await userEvent.type(screen.getByLabelText(/^Judul/), ' DRAF-TAB-55');
    await userEvent.click(tab('Versi'));
    await userEvent.click(tab('Ringkasan'));
    expect(screen.getByLabelText(/^Judul/)).toHaveValue('Draf siap diajukan (file CLEAN) DRAF-TAB-55');
    expect(writes()).toEqual([]);
  });

  it('the guide of a version in review: the publisher who submitted is told another one must answer; the other one is told they may; approving is never publishing', async () => {
    const hadi = open('/staff/riset/108', 'penerbit_hadi');
    await tabs();
    const guide = await screen.findByRole('heading', { level: 2, name: 'Tahap versi ini' }, FIRST);
    const section = guide.closest('section');
    expect(section).toHaveTextContent('Anda yang mengajukan versi ini, jadi publisher lain yang harus menanggapinya (aturan empat mata)');
    expect(section).toHaveTextContent('Disetujui berarti siap terbit; belum terlihat nasabah. Menerbitkan adalah langkah terpisah.');
    expect(section).toHaveTextContent('Peninjauan' + 'Sekarang');
    expect(section).toHaveTextContent('Terbit' + 'Belum');
    hadi.unmount();
    open('/staff/riset/108', 'penerbit_rina');
    const other = (await screen.findByRole('heading', { level: 2, name: 'Tahap versi ini' }, FIRST)).closest('section');
    expect(other).toHaveTextContent('Anda dapat menanggapi karena bukan yang mengajukan');
    expect(writes()).toEqual([]);
  });

  it('the guide of an approved version says it is not published and that the app does not publish by itself; a draft whose file is not scanned says what it waits for', async () => {
    const view = open('/staff/riset/110');
    const approved = (await screen.findByRole('heading', { level: 2, name: 'Tahap versi ini' }, FIRST)).closest('section');
    expect(approved).toHaveTextContent('disetujui, belum terbit');
    expect(approved).toHaveTextContent('Aplikasi tidak menerbitkan sendiri.');
    view.unmount();
    open('/staff/riset/113');
    const draft = (await screen.findByRole('heading', { level: 2, name: 'Tahap versi ini' }, FIRST)).closest('section');
    expect(draft).toHaveTextContent('Pemeriksaan berkas' + 'Menunggu');
    expect(draft).toHaveTextContent('Berkas harus lolos pemindaian.');
    expect(writes()).toEqual([]);
  });

  it('the history tab lists the events of every version, newest first, and says the full audit log is not there', async () => {
    open('/staff/riset/108?tab=riwayat');
    const history = (await screen.findByRole('heading', { level: 2, name: 'Riwayat dokumen' }, FIRST)).closest('section');
    expect(history).toHaveTextContent('Log Audit lengkap belum tersedia.');
    const entries = within(history).getAllByRole('listitem');
    expect(entries.length).toBeGreaterThan(0);
    expect(entries[0]).toHaveTextContent(/Versi 1 · /);
    expect(history).toHaveTextContent('Diajukan untuk ditinjau');
  });

  it('the access tab says who may read the document and keeps the grants', async () => {
    open('/staff/riset/103?tab=akses');
    expect(await screen.findByRole('button', { name: /^Cabut izin #/ }, FIRST)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Siapa yang boleh membaca' })).toBeInTheDocument();
  });

  it('an ADMIN without RESEARCH_PUBLISHER reaches no tab of a document and nothing is requested', async () => {
    open('/staff/riset/108?tab=versi', 'admin_bayu');
    await screen.findByRole('heading', { level: 1 }, FIRST);
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(calls.filter((call) => call.path.startsWith('/staff/research'))).toEqual([]);
  });

  it('the authors page opens its list and its form side by side only from xl', async () => {
    open('/staff/riset/penulis');
    const list = await screen.findByRole('heading', { level: 2, name: /Daftar penulis/ }, FIRST);
    expect(list.closest('div.grid').className).toMatch(/\bxl:grid-cols-golden\b/);
  });
});

describe('UX-1B.7F: the creation page, the version cards, the words "izin baca", the stages', () => {
  const filePanel = async (documentId, username) => {
    const view = open(`/staff/riset/${documentId}?tab=versi`, username);
    const panel = await screen.findByRole('region', { name: 'Berkas PDF versi 1' }, FIRST);
    return { panel, view };
  };

  it('the creation page is a card of details beside "Setelah disimpan", with a Batal link; only from xl are they side by side; rendering and Batal send nothing', async () => {
    open('/staff/riset/baru');
    await heading('Dokumen riset baru');
    expect(document.body).toHaveTextContent('Isi keterangan dokumen. PDF dan penulis ditambahkan nanti pada versi.');
    const details = screen.getByRole('heading', { level: 2, name: 'Detail dokumen' });
    expect(details.closest('div.grid').className).toMatch(/\bxl:grid-cols-golden\b/);
    const after = screen.getByRole('region', { name: 'Setelah disimpan' });
    expect(after).toHaveTextContent('Dokumen berstatus Draf dan belum punya versi. Nasabah belum melihat apa pun.');
    expect(after).toHaveTextContent('Siapa yang boleh membaca dapat diubah lagi, tetapi berlaku untuk semua versi sekaligus.');
    expect(screen.getByLabelText(/^Nama penerbit/)).toBeRequired();
    expect(screen.getByRole('radio', { name: /Hanya yang diberi izin baca/ })).not.toBeChecked(); // nothing is chosen for the person
    expect(screen.getByRole('link', { name: 'Batal' })).toHaveAttribute('href', '/staff/riset');
    await userEvent.click(screen.getByRole('link', { name: 'Batal' }));
    await heading('Penerbitan Riset');
    expect(writes()).toEqual([]);
  });

  it('a version card names what the scan state means and whether the file can be used: only CLEAN is "Ya", and only CLEAN has a download', async () => {
    const clean = await filePanel(107);
    expect(clean.panel).toHaveTextContent('Berkas lolos pemindaian virus');
    expect(within(clean.panel).getByText('Dapat dipakai').nextElementSibling).toHaveTextContent('Ya');
    expect(within(clean.panel).getByRole('button', { name: 'Unduh PDF versi 1' })).toBeInTheDocument();
    clean.view.unmount();
    const pending = await filePanel(113);
    expect(within(pending.panel).getByText('Dapat dipakai').nextElementSibling).toHaveTextContent('Belum');
    expect(pending.panel).toHaveTextContent('Berkas belum dinyatakan aman');
    expect(within(pending.panel).queryByRole('button', { name: /^Unduh PDF/ })).not.toBeInTheDocument();
    pending.view.unmount();
    const blocked = await filePanel(112);
    expect(within(blocked.panel).getByText('Dapat dipakai').nextElementSibling).toHaveTextContent('Tidak');
    expect(within(blocked.panel).queryByRole('button', { name: /^Unduh PDF/ })).not.toBeInTheDocument();
    expect(calls.filter((call) => call.path.includes('/file') && call.method === 'GET')).toEqual([]);
    expect(writes()).toEqual([]);
  });

  it('an approved version says it is approved and NOT published; its next step is a separate one', async () => {
    open('/staff/riset/110?tab=versi', 'penerbit_rina');
    const card = await screen.findByRole('listitem', { name: 'Versi 1' }, FIRST);
    expect(card).toHaveTextContent('Disetujui, belum terbit');
    expect(card).toHaveTextContent('Berikutnya: Terbitkan versi ini');
    expect(card).not.toHaveTextContent(/Terbit\s*·|nasabah.*langsung dapat membaca/);
  });

  it('the version form sits beside "Yang perlu diketahui" and keeps every field; opening it sends nothing', async () => {
    open('/staff/riset/107?tab=versi');
    await userEvent.click(await screen.findByRole('button', { name: 'Ubah versi 1' }, FIRST));
    const note = await screen.findByRole('region', { name: 'Yang perlu diketahui' }, FIRST);
    expect(note).toHaveTextContent('hanya dapat diajukan setelah berkas lolos pemindaian');
    expect(note.parentElement.className).toMatch(/\bxl:grid-cols-golden\b/);
    expect(screen.getByRole('form', { name: 'Ubah versi' })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Periode laporan/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^ID berkas yang dipakai/)).toBeInTheDocument();
    expect(document.body).toHaveTextContent('Tidak ada bilah kemajuan.');
    expect(writes()).toEqual([]);
  });

  it('read permission is called "izin baca" everywhere a person reads it, never "hibah", and is never described as a staff role', async () => {
    open('/staff/riset/103?tab=akses');
    expect(await screen.findByRole('heading', { level: 2, name: /^Izin baca \(\d+\)/ }, FIRST)).toBeInTheDocument();
    expect(screen.getByRole('form', { name: 'Beri izin baca' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Cabut izin #/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tinjau izin baca…' })).toBeInTheDocument();
    expect(document.body).toHaveTextContent('Memberi izin baca tidak memberi peran staf apa pun.');
    expect(document.body).not.toHaveTextContent(/hibah/i);
    await userEvent.click(screen.getByRole('button', { name: /^Cabut izin #/ }));
    expect(within(await dialog()).getByText(/^Konfirmasi: cabut izin #/)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/hibah/i);
    expect(writes()).toEqual([]);
  });

  it('the five stages are an ordered list, one under the other on a phone and in one row from sm, the current one is marked in words and as a step, and no stage is told only by colour', async () => {
    open('/staff/riset/108');
    const list = await screen.findByRole('list', { name: 'Lima tahap versi' }, FIRST);
    const items = within(list).getAllByRole('listitem');
    expect(items.map((item) => item.textContent.replace(/^\d/, ''))).toEqual(['DrafSelesai', 'Pemeriksaan berkasSelesai', 'PeninjauanSekarang', 'PersetujuanBelum', 'TerbitBelum']);
    expect(items[2]).toHaveAttribute('aria-current', 'step');
    expect(list.className.match(/\S*grid-cols-\S*/g)).toEqual(['sm:grid-cols-5']);
  });
});
