// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { resetCommunity } from '../../mocks/communityState.js';
import { feed } from '../../mocks/data/index.js';
import { apiPath, errorResponse, jsonResponse } from '../../mocks/http.js';
import { setScenario } from '../../mocks/scenarios.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests } from '../../stores/useAuthStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentLocation, renderApp } from '../../test/routerHelpers.jsx';

/** The profile card and the profile pages, in the real route tree with the mock API behind them. */
setupMockServer();

let writes;
const observe = async ({ request }) => {
  if (request.method === 'GET') return;
  const text = await request.clone().text();
  writes.push({ call: `${request.method} ${new URL(request.url).pathname.replace('/api/v1', '')}`, body: text ? JSON.parse(text) : null });
};

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  writes = [];
  server.events.on('request:start', observe);
});
afterEach(() => {
  server.events.removeListener('request:start', observe);
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.unstubAllEnvs();
});

const open = (path) => renderApp(path, { user: CUSTOMER });
const person = (name) => screen.findByRole('heading', { level: 1, name });
const cover = (region) => region.querySelector('[data-cover]').dataset.cover;
const main = () => screen.getByRole('main');
const press = (name, where = screen) => userEvent.click(where.getByRole('button', { name }));

describe('the profile card in the account menu', () => {
  it('shows who I am with the SAME cover as my profile page and as the public page', async () => {
    open('/app/profile');
    await person('Raka D.');
    const onMyPage = cover(main());
    await press('Menu akun');
    const card = screen.getByRole('button', { name: 'Keluar' }).closest('[id]');
    expect(await within(card).findByText('Raka D.')).toBeInTheDocument();
    expect(within(card).getByText('@raka_demo')).toBeInTheDocument();
    expect(within(card).getByText('r***@e***.test')).toBeInTheDocument(); // masked until asked
    expect(within(card).queryByText('raka.demo@example.test')).toBeNull();
    await press('Tampilkan Email');
    expect(within(card).getByText('raka.demo@example.test')).toBeInTheDocument();
    expect(within(card).getByText('Terverifikasi')).toBeInTheDocument();
    expect(onMyPage).not.toBe('none');
    expect(cover(card)).toBe(onMyPage);
    expect(card.querySelector('[data-cover] img').getAttribute('src')).toBe(main().querySelector('[data-cover] img').getAttribute('src'));
  });

  it('reads nothing until it is opened, and its links close it', async () => {
    const seen = [];
    server.events.on('request:start', ({ request }) => seen.push(new URL(request.url).pathname));
    open('/app/documents');
    await waitFor(() => expect(seen).toContain('/api/v1/watchlists'));
    expect(seen).not.toContain('/api/v1/me/profile');
    await press('Menu akun');
    await userEvent.click(await screen.findByRole('link', { name: 'Edit profil' }));
    expect(currentLocation()).toBe('/app/profile?edit=1');
    expect(screen.queryByRole('button', { name: 'Keluar' })).not.toBeInTheDocument();
    const heading = await screen.findByRole('heading', { name: 'Edit profil' });
    await waitFor(() => expect(heading).toHaveFocus()); // the form takes the focus in an effect, just after it is drawn
  });

  it('opens from its button, and opened again it shows the profile at once (no placeholder that grows back) while it reads it again behind', async () => {
    const seen = [];
    server.events.on('request:start', ({ request }) => seen.push(new URL(request.url).pathname));
    open('/app/documents');
    await press('Menu akun');
    const panel = () => screen.getByRole('button', { name: 'Keluar' }).closest('[id]');
    expect(panel()).toHaveClass('mo-pop');
    expect(await within(panel()).findByText('Raka D.')).toBeInTheDocument();
    const reads = seen.filter((path) => path === '/api/v1/me/profile').length;
    await userEvent.keyboard('{Escape}');
    await press('Menu akun');
    expect(within(panel()).getByText('Raka D.')).toBeInTheDocument();
    expect(within(panel()).queryByText('Memuat profil…')).not.toBeInTheDocument();
    await waitFor(() => expect(seen.filter((path) => path === '/api/v1/me/profile').length).toBeGreaterThan(reads));
    expect(within(panel()).getByText('Raka D.')).toBeInTheDocument();
  });

  it('a customer without a profile is asked to make one; a failed read keeps the menu usable', async () => {
    resetCommunity({ ownProfile: false });
    const first = open('/app/documents');
    await press('Menu akun');
    expect(await screen.findByRole('link', { name: 'Buat profil' })).toHaveAttribute('href', '/app/profile');
    first.unmount();
    resetCommunity();
    setScenario({ name: 'error', status: 503, domains: ['community'] });
    open('/app/documents');
    await press('Menu akun');
    expect(await screen.findByText('Profil komunitas belum dapat dimuat')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pengaturan' })).toBeInTheDocument();
    setScenario('success');
    await press('Coba lagi');
    expect(await screen.findByText('Raka D.')).toBeInTheDocument();
  });
});

describe('/app/profile, my own profile', () => {
  it('my post is changed in a popup over my profile, which stays where it is', async () => {
    open('/app/profile');
    await userEvent.click(await screen.findByRole('button', { name: 'Pilihan untuk postingan nomor 204' }));
    await userEvent.click(screen.getByRole('button', { name: 'Edit postingan nomor 204' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit postingan' });
    expect(currentLocation()).toBe('/app/profile?ubah=204');
    const text = await within(dialog).findByRole('textbox', { name: /Isi postingan/ });
    await userEvent.clear(text);
    await userEvent.type(text, 'Diubah dari profil.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan perubahan' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(currentLocation()).toBe('/app/profile');
    expect(await screen.findByText('Diubah dari profil.')).toBeInTheDocument();
    expect(screen.getByText('Perubahan tersimpan')).toBeInTheDocument();
  });

  it('makes a profile: what is wrong is said at its field, then the profile and its cover are there', async () => {
    resetCommunity({ ownProfile: false });
    open('/app/profile');
    expect(await person('Buat profil komunitas')).toBeInTheDocument();
    await press('Buat profil', within(main()));
    expect(screen.getByText('Isi handle Anda')).toBeInTheDocument();
    expect(writes).toEqual([]);
    await userEvent.type(screen.getByRole('textbox', { name: /Nama yang ditampilkan/ }), 'Raka Baru');
    await userEvent.type(screen.getByRole('textbox', { name: /Handle/ }), 'Raka_Baru');
    await userEvent.click(screen.getByRole('radio', { name: 'Pasar' }));
    await press('Buat profil', within(main()));
    expect(await person('Raka Baru')).toBeInTheDocument();
    expect(writes).toEqual([{ call: 'PUT /me/profile', body: { handle: 'raka_baru', displayName: 'Raka Baru', bio: null, coverCode: 'pasar' } }]);
    expect(screen.getByText('Profil tersimpan')).toBeInTheDocument();
    expect(cover(main())).toBe('pasar');
  });

  it.each([['nadia_p', /sudah dipakai orang lain/], ['raka_resmi', /mirip akun resmi BIONS/]])('the handle %s is refused by the server at its field, and what was typed stays', async (handle, message) => {
    open('/app/profile?edit=1');
    const field = await screen.findByRole('textbox', { name: /Handle/ });
    await userEvent.clear(field);
    await userEvent.type(field, handle);
    await press('Simpan profil');
    expect(await screen.findByText(message)).toBeInTheDocument();
    await waitFor(() => expect(field).toHaveFocus());
    expect(field).toHaveValue(handle);
    expect(field).toHaveAttribute('aria-invalid', 'true');
  });

  it('cancelling closes the form and changes nothing; my posts offer no report', async () => {
    open('/app/profile');
    await person('Raka D.');
    await press('Edit profil');
    await press('Batal');
    expect(currentLocation()).toBe('/app/profile');
    expect(screen.getByRole('heading', { level: 1, name: 'Raka D.' })).toHaveFocus();
    expect(await screen.findByText(/menulis alasan sebelum mengirim order/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Laporkan/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Blokir' })).not.toBeInTheDocument();
    expect(writes).toEqual([]);
  });
});

describe('/app/community/profiles/:handle, a public profile', () => {
  it('the replies of a post open over the profile, which stays behind it', async () => {
    open('/app/community/profiles/dimas_analis?page=1');
    await userEvent.click(await screen.findByRole('button', { name: '12 balasan' }));
    const dialog = await screen.findByRole('dialog', { name: 'Postingan Dimas W.' });
    expect(currentLocation()).toBe('/app/community/profiles/dimas_analis?page=1&balasan=203');
    expect(await within(dialog).findByRole('heading', { name: '12 balasan' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Dimas W.', hidden: true })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Tutup' }));
    expect(currentLocation()).toBe('/app/community/profiles/dimas_analis?page=1');
  });

  it('shows the badge in words, the parts of a post apart from its text, the sponsor, and a research link that is gone', async () => {
    open('/app/community/profiles/dimas_analis');
    const name = await person('Dimas W.');
    expect(within(name.parentElement).getByText('Analis disetujui')).toBeInTheDocument(); // his posts show the same badge
    const post = await screen.findByRole('article', { name: 'Tiga angka yang saya baca lebih dulu' });
    expect(within(post).getAllByRole('term').map((term) => term.textContent)).toEqual(['Tesis', 'Bukti', 'Risiko', 'Jangka waktu', 'Kepentingan penulis']);
    expect(within(post).getByText('Diedit')).toBeInTheDocument();
    expect(await within(post).findByRole('img', { name: 'Gambar dari Dimas W.' })).toBeInTheDocument(); // its one picture is shown, not counted
    expect(within(post).queryByText(/lampiran/)).not.toBeInTheDocument();
    expect(within(post).getByRole('link', { name: 'Membaca laporan keuangan dua bank: BNSA dan BMDK' })).toHaveAttribute('href', '/app/research/104?version=1');
    expect(within(post).getByText('tidak lagi tersedia')).toBeInTheDocument();
    expect(screen.getByText('Disponsori oleh Sekolah Pasar Demo')).toBeInTheDocument();
  });

  it('text of a person is text, never markup', async () => {
    const evil = { ...structuredClone(feed[1]), content: { ...feed[1].content, body: '<img src=x onerror=alert(1)><b>tebal</b>' } };
    server.use(http.get(apiPath('/profiles/:handle/posts'), () => jsonResponse({ data: [evil], page: 1, pageSize: 5, total: 1 })));
    open('/app/community/profiles/arif_s');
    expect(await screen.findByText('<img src=x onerror=alert(1)><b>tebal</b>')).toBeInTheDocument();
  });

  it('follows and stops following; the number comes from the server', async () => {
    open('/app/community/profiles/nadia_p');
    await person('Nadia P.');
    expect(screen.getByText('Mengikuti Anda')).toBeInTheDocument();
    const followers = () => screen.getByText('Pengikut').nextSibling.textContent;
    expect(followers()).toBe('48');
    await press('Ikuti');
    expect(await screen.findByRole('button', { name: 'Berhenti mengikuti' })).toBeInTheDocument();
    await waitFor(() => expect(followers()).toBe('49'));
    await press('Berhenti mengikuti');
    expect(await screen.findByRole('button', { name: 'Ikuti' })).toBeInTheDocument();
    expect(writes.map((write) => write.call)).toEqual(['PUT /profiles/nadia_p/follow', 'DELETE /profiles/nadia_p/follow']);
  });

  it('the number of followers opens the people behind it: a link to each, a button to follow or stop, page by page', async () => {
    open('/app/community/profiles/nadia_p');
    await person('Nadia P.');
    await press('48 Pengikut');
    const dialog = screen.getByRole('dialog', { name: 'Pengikut' });
    await waitFor(() => expect(within(dialog).getAllByRole('listitem')).toHaveLength(20));
    expect(within(dialog).getByText('Halaman 1 dari 3')).toBeInTheDocument();
    await press('Berikutnya', within(dialog));
    expect(await within(dialog).findByText('Halaman 2 dari 3')).toBeInTheDocument();
    await press('Berikutnya', within(dialog)); // the oldest follower is on the last page
    expect(await within(dialog).findByRole('link', { name: /Ayu A\./ })).toHaveAttribute('href', '/app/community/profiles/ayu_a');
    await press('Ikuti Ayu A.', within(dialog));
    await press('Mengikuti Ayu A.', within(dialog)); // still in the list, now with the other button
    expect(await within(dialog).findByRole('button', { name: 'Ikuti Ayu A.' })).toBeInTheDocument();
    expect(writes.map((write) => write.call)).toEqual(['PUT /profiles/ayu_a/follow', 'DELETE /profiles/ayu_a/follow']);
    await press('Tutup', within(dialog));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '48 Pengikut' })).toHaveFocus();
  });

  it('on my own page, somebody I stop following stays in the list until it closes, and my number goes down; a name opens that profile', async () => {
    open('/app/profile');
    await person('Raka D.');
    await press('8 Mengikuti');
    const dialog = screen.getByRole('dialog', { name: 'Mengikuti' });
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Mengikuti Dimas W.', description: 'Berhenti mengikuti' }));
    expect(await within(dialog).findByRole('button', { name: 'Ikuti Dimas W.' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: '7 Mengikuti', hidden: true })).toBeInTheDocument()); // on the page behind
    await userEvent.click(within(dialog).getByRole('link', { name: /Dimas W\./ }));
    await person('Dimas W.');
    expect(currentLocation()).toBe('/app/community/profiles/dimas_analis');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('in a list: a change that failed is said at that person, I have no button, and a blocked profile opens no list', async () => {
    server.use(http.delete(apiPath('/profiles/:handle/follow'), () => errorResponse({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'x' }), { once: true }));
    open('/app/community/profiles/dimas_analis');
    await person('Dimas W.');
    await press('1.285 Pengikut');
    const dialog = screen.getByRole('dialog', { name: 'Pengikut' });
    const me = (await within(dialog).findByText('@raka_demo')).closest('li');
    expect(within(me).queryByRole('button')).not.toBeInTheDocument();
    const other = within(dialog).getAllByRole('listitem')[1]; // somebody I follow already
    await userEvent.click(within(other).getByRole('button', { name: /^Mengikuti/ }));
    expect(await within(other).findByRole('alert')).toHaveTextContent(/Coba lagi/);
    expect(within(other).getByRole('button', { name: /^Mengikuti/ })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await press('Blokir');
    await press('Blokir', within(screen.getByRole('dialog')));
    await screen.findByText('Postingan disembunyikan');
    expect(screen.queryByRole('button', { name: /Pengikut/ })).not.toBeInTheDocument();
  });

  it('a list that can not be read can be asked for again', async () => {
    server.use(http.get(apiPath('/profiles/:handle/following'), () => errorResponse({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'x' }), { once: true }));
    open('/app/community/profiles/nadia_p');
    await person('Nadia P.');
    await press('32 Mengikuti');
    const dialog = screen.getByRole('dialog', { name: 'Mengikuti' });
    expect(await within(dialog).findByText('Daftar orang tidak dapat dimuat')).toBeInTheDocument();
    await press('Coba lagi', within(dialog));
    expect(await within(dialog).findByText('@raka_demo')).toBeInTheDocument();
  });

  it('a block is asked first, ends the follow and hides the posts; opening it brings the posts back, not the follow', async () => {
    open('/app/community/profiles/dimas_analis');
    await screen.findByRole('article', { name: /Tiga angka/ });
    await press('Blokir');
    const dialog = screen.getByRole('dialog', { name: 'Blokir Dimas W.?' });
    await press('Batal', within(dialog));
    expect(writes).toEqual([]);
    await press('Blokir');
    await press('Blokir', within(screen.getByRole('dialog')));
    expect(await screen.findByText('Postingan disembunyikan')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /ikuti/i })).not.toBeInTheDocument();
    await press('Buka blokir');
    expect(await screen.findByRole('article', { name: /Tiga angka/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ikuti' })).toBeInTheDocument();
  });

  it('one reaction per post: choosing the other replaces it, choosing it again takes it away', async () => {
    open('/app/community/profiles/arif_s');
    const useful = await screen.findByRole('button', { name: 'Berguna 12' }); // Raka's own reaction of the dataset
    expect(useful).toHaveAttribute('aria-pressed', 'true');
    await press('Suka 6');
    expect(await screen.findByRole('button', { name: 'Suka 7' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Berguna 11' })).toHaveAttribute('aria-pressed', 'false');
    await press('Suka 7');
    expect(await screen.findByRole('button', { name: 'Suka 6' })).toHaveAttribute('aria-pressed', 'false');
    expect(writes).toEqual([{ call: 'PUT /posts/202/reaction', body: { type: 'LIKE' } }, { call: 'DELETE /posts/202/reaction', body: null }]);
  });

  it('a report needs a reason and names the revision that was on the screen; a second one is said to be known', async () => {
    open('/app/community/profiles/dimas_analis');
    await userEvent.click(await screen.findByRole('button', { name: 'Pilihan untuk postingan nomor 203' }));
    await userEvent.click(screen.getByRole('button', { name: 'Laporkan postingan nomor 203' }));
    await press('Kirim laporan');
    expect(screen.getByText('Pilih satu alasan')).toBeInTheDocument();
    expect(writes).toEqual([]);
    await userEvent.click(screen.getByRole('radio', { name: 'Menjanjikan keuntungan pasti' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Penjelasan' }), ' Janji untung. ');
    await press('Kirim laporan');
    expect(await screen.findByRole('dialog', { name: 'Laporan terkirim' })).toBeInTheDocument();
    expect(writes).toEqual([{ call: 'POST /posts/203/reports', body: { revisionNo: 2, reasonCode: 'GUARANTEED_PROFIT', detail: 'Janji untung.' } }]);
    await press('Tutup');
    await press('Pilihan untuk postingan nomor 203');
    await press('Laporkan postingan nomor 203');
    await userEvent.click(screen.getByRole('radio', { name: 'Alasan lain' }));
    await press('Kirim laporan');
    expect(await screen.findByText('Anda sudah melaporkan versi postingan ini')).toBeInTheDocument();
  });

  it('a viewer without a profile sees the numbers, can report, and is told what following needs', async () => {
    resetCommunity({ ownProfile: false });
    open('/app/community/profiles/nadia_p');
    await person('Nadia P.');
    expect(screen.getByRole('link', { name: 'Buat profil' })).toHaveAttribute('href', '/app/profile');
    expect(screen.queryByRole('button', { name: 'Ikuti' })).not.toBeInTheDocument();
    await press('48 Pengikut');
    expect((await screen.findAllByRole('listitem')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Ikuti/ })).not.toBeInTheDocument();
    await press('Tutup');
    await screen.findByText(/Order beli BMDK saya kedaluwarsa/);
    expect(screen.queryByRole('button', { name: /Suka/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Pilihan untuk postingan nomor 201' }));
    expect(screen.getByRole('button', { name: 'Laporkan postingan nomor 201' })).toBeInTheDocument();
  });

  it('a change that failed is said, nothing is shown as done, and the customer can try again', async () => {
    server.use(http.put(apiPath('/profiles/:handle/follow'), () => errorResponse({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'ORA-01013 secret' }), { once: true }));
    open('/app/community/profiles/nadia_p');
    await person('Nadia P.');
    await press('Ikuti');
    expect(await screen.findByText(/Coba lagi/)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('ORA-01013');
    await press('Ikuti');
    expect(await screen.findByRole('button', { name: 'Berhenti mengikuti' })).toBeInTheDocument();
    expect(screen.queryByText(/Coba lagi/)).not.toBeInTheDocument();
  });

  it('a second press while one is on its way sends nothing more', async () => {
    open('/app/community/profiles/nadia_p');
    await person('Nadia P.');
    const button = screen.getByRole('button', { name: 'Ikuti' });
    act(() => { button.click(); button.click(); });
    await screen.findByRole('button', { name: 'Berhenti mengikuti' });
    expect(writes).toHaveLength(1);
  });

  it('pages of the server are part of the address', async () => {
    open('/app/community/profiles/nadia_p');
    expect(await screen.findByText('Menampilkan 1–5 dari 6 postingan, halaman 1 dari 2')).toBeInTheDocument();
    await press('Berikutnya');
    expect(currentLocation()).toBe('/app/community/profiles/nadia_p?page=2');
    expect(screen.getByRole('heading', { name: 'Postingan' })).toHaveFocus();
    expect(await screen.findByText(/saya baru mulai/)).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(1);
  });

  it('nobody with this handle is said; an impossible handle is the 404 page and asks nothing; my own handle offers the edit page', async () => {
    const first = open('/app/community/profiles/tidak_ada');
    expect(await screen.findByText('Profil tidak ditemukan')).toBeInTheDocument();
    first.unmount();
    const second = open('/app/community/profiles/Bukan-Handle');
    expect(screen.getByRole('heading', { level: 1, name: 'Halaman tidak ditemukan' })).toBeInTheDocument();
    second.unmount();
    open('/app/community/profiles/raka_demo');
    await person('Raka D.');
    expect(within(main()).getByRole('link', { name: 'Edit profil' })).toHaveAttribute('href', '/app/profile?edit=1');
  });

  it('a failed read of the profile can be tried again; failed posts leave the profile on the screen', async () => {
    server.use(http.get(apiPath('/profiles/:handle/posts'), () => errorResponse({ status: 500, code: 'INTERNAL', message: 'x' }), { once: true }));
    open('/app/community/profiles/nadia_p');
    await person('Nadia P.');
    expect(await screen.findByRole('heading', { name: 'Postingan tidak dapat dimuat' })).toBeInTheDocument();
    await press('Coba lagi');
    expect(await screen.findByText(/Order beli BMDK saya kedaluwarsa/)).toBeInTheDocument();
  });

  it('the name on the Beranda opens the profile of the writer', async () => {
    open('/app');
    await userEvent.click(await screen.findByRole('link', { name: 'Nadia P.' }));
    expect(currentLocation()).toBe('/app/community/profiles/nadia_p');
    expect(await person('Nadia P.')).toBeInTheDocument();
  });
});
