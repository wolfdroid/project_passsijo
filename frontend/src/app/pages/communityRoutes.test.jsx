// @vitest-environment jsdom
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { deletePost, editPost, moderatePost, receiveUpload, resetCommunity, writePost } from '../../mocks/communityState.js';
import { apiPath, errorResponse, jsonResponse } from '../../mocks/http.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { usePreferencesStore } from '../../stores/usePreferencesStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentLocation, renderApp } from '../../test/routerHelpers.jsx';

/** The community page and the page of one post, in the real route tree with the mock API behind them. */
setupMockServer();

let writes;
const observe = async ({ request }) => {
  if (request.method === 'GET') return;
  const call = `${request.method} ${new URL(request.url).pathname.replace('/api/v1', '')}`;
  if (!(request.headers.get('Content-Type') ?? '').includes('json')) return void writes.push({ call, type: request.headers.get('Content-Type') }); // a file
  const text = await request.clone().text();
  writes.push({ call, body: text ? JSON.parse(text) : null });
};

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  resetCommunity();
  writes = [];
  server.events.on('request:start', observe);
});
afterEach(() => {
  server.events.removeListener('request:start', observe);
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  resetCommunity();
  vi.unstubAllEnvs();
});

it('a new post that was not sent is asked about before leaving, is still there on return, and not after it was sent', async () => {
  const user = userEvent.setup();
  renderApp('/app/community', { user: CUSTOMER });
  const text = () => screen.findByRole('textbox', { name: /Isi/ }, { timeout: 3000 });
  await user.type(await text(), 'Catatan yang belum selesai');
  await user.click(screen.getAllByRole('link', { name: 'Pasar' })[0]);
  await user.click(await screen.findByRole('button', { name: 'Lanjut menulis' }));
  expect(currentLocation()).toBe('/app/community');
  expect(await text()).toHaveValue('Catatan yang belum selesai');
  await user.click(screen.getAllByRole('link', { name: 'Pasar' })[0]);
  await user.click(await screen.findByRole('button', { name: 'Tinggalkan' }));
  await waitFor(() => expect(currentLocation()).toBe('/app/market'));
  await user.click(screen.getAllByRole('link', { name: 'Komunitas' })[0]);
  expect(await text()).toHaveValue('Catatan yang belum selesai');
  await user.click(screen.getByRole('button', { name: 'Posting' }));
  await waitFor(() => expect(writes).toHaveLength(1));
  await waitFor(() => expect(screen.getByRole('textbox', { name: /Isi/ })).toHaveValue(''));
  await user.click(screen.getAllByRole('link', { name: 'Pasar' })[0]);
  await user.click(screen.getAllByRole('link', { name: 'Komunitas' })[0]);
  expect(await text()).toHaveValue('');
});

const RAKA = 1;
const DIMAS = 103;
const TEXT = { body: 'Teks', conflictDisclosure: 'Tidak ada' };
const open = (path) => renderApp(path, { user: CUSTOMER });
const press = async (name, where = screen) => userEvent.click(await where.findByRole('button', { name }));
/** Edit and Laporkan stand in the "…" list of a post: open it, then choose. */
const option = async (name) => {
  await press(`Pilihan untuk ${name.replace(/^(Edit|Laporkan|Hapus) /, '')}`);
  return screen.queryByRole('link', { name }) ?? screen.getByRole('button', { name }); // Edit: a link in a list, a button on the page of the post
};
const pick = async (name) => userEvent.click(await option(name));
const field = (name) => screen.findByRole('textbox', { name });
const fill = async (name, text) => {
  const control = await field(name);
  await userEvent.clear(control);
  await userEvent.type(control, text);
};
/** The affiliation is a choice now (Ya / Tidak, features/community/affiliation.js); the tests pick it themselves, so they never wait for the portfolio. */
const choose = async (name, scope = screen) => userEvent.click(await scope.findByRole('radio', { name }));
const writeNew = async (text = 'Apa yang kalian cek sebelum membeli saham?') => {
  await fill(/Isi postingan/, text);
  await choose('Tidak');
};
const writeReply = async (text = 'Terima kasih.') => {
  await fill(/Isi balasan/, text);
  await choose('Tidak');
};
const title = (name) => screen.findByRole('heading', { level: 1, name });
const refuse = (method, path, options) => server.use(http[method](apiPath(path), () => errorResponse({ message: 'ORA-01013 secret', ...options }), { once: true }));
/** The server may have done it, and its answer got lost. */
const loseAnswer = (method, path, doIt) =>
  server.use(
    http[method](
      apiPath(path),
      async ({ request }) => {
        doIt(await request.json());
        return HttpResponse.error();
      },
      { once: true },
    ),
  );

describe('/app/community, reading', () => {
  it('shows one page of the feed, and the next one is part of the address', async () => {
    open('/app/community');
    expect(screen.getByRole('heading', { level: 1, name: 'Komunitas' })).toBeInTheDocument();
    expect(await screen.findByText('Menampilkan 1–10 dari 11 postingan, halaman 1 dari 2')).toBeInTheDocument();
    await press('Berikutnya');
    expect(currentLocation()).toBe('/app/community?page=2');
    expect(await screen.findByText(/saya baru mulai/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Postingan' })).toHaveFocus();
  });

  it('a choice goes to the address, keeps the other one, and starts at page 1', async () => {
    open('/app/community?page=2');
    await screen.findByText(/saya baru mulai/);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Topik' }), await screen.findByRole('option', { name: 'Laporan keuangan' }));
    expect(currentLocation()).toBe('/app/community?topic=laporan-keuangan');
    await press('Diikuti');
    expect(currentLocation()).toBe('/app/community?scope=following&topic=laporan-keuangan');
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(2)); // both by Dimas, the only one Raka follows
    expect(screen.getByRole('button', { name: 'Diikuti' })).toHaveAttribute('aria-pressed', 'true');
    await press('Terbaru');
    expect(currentLocation()).toBe('/app/community?topic=laporan-keuangan');
  });

  it('another choice keeps the posts on the screen, marked busy, until its own answer is there: the list does not empty and fill again (no flicker)', async () => {
    open('/app/community');
    expect(await screen.findAllByRole('article')).toHaveLength(10);
    let answer;
    const held = new Promise((resolve) => {
      answer = resolve;
    });
    server.use(http.get(apiPath('/feed'), async () => {
      await held;
      return jsonResponse({ data: [], page: 1, pageSize: 10, total: 0 });
    }));
    await press('Diikuti');
    expect(screen.getByRole('button', { name: 'Diikuti' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByRole('article')).toHaveLength(10);
    expect(screen.getAllByRole('article')[0].parentElement).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('Memuat postingan…')).toHaveAttribute('role', 'status');
    answer();
    await waitFor(() => expect(screen.queryAllByRole('article')).toHaveLength(0));
    expect(screen.queryByText('Memuat postingan…')).not.toBeInTheDocument();
  });

  it('an empty choice says so and offers the way out; a topic nobody knows stays visible in the filter', async () => {
    open('/app/community?topic=tidak-ada');
    expect(await screen.findByText('Belum ada postingan dengan pilihan ini')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Topik' })).toHaveValue('tidak-ada');
    await press('Tampilkan semua topik');
    expect(currentLocation()).toBe('/app/community');
    expect(await screen.findAllByRole('article')).toHaveLength(10);
  });

  it('a failed feed can be tried again and does not take the form away', async () => {
    refuse('get', '/feed', { status: 503, code: 'DATABASE_BUSY' });
    open('/app/community');
    expect(await screen.findByRole('heading', { name: 'Postingan tidak dapat dimuat' })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('ORA-01013');
    expect(await field(/Isi postingan/)).toBeInTheDocument();
    await press('Coba lagi');
    expect(await screen.findAllByRole('article')).toHaveLength(10);
  });

  it('without a profile the feed is there to read, and the form says what is missing', async () => {
    resetCommunity({ ownProfile: false });
    open('/app/community');
    expect(await screen.findByRole('link', { name: 'Buat profil' })).toHaveAttribute('href', '/app/profile');
    await screen.findByText(/Order beli BMDK saya kedaluwarsa/);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Suka/ })).not.toBeInTheDocument();
  });

  it('reacts and reports from the feed', async () => {
    open('/app/community');
    await press('Suka 14');
    const liked = await screen.findByRole('button', { name: 'Suka 15' });
    const card = liked.closest('article');
    expect(within(card).getByText(/^Anda dan \d+ lainnya$/)).toBeInTheDocument(); // the line of reactions says mine first
    expect(within(card).getByText(/^15 suka, \d+ berguna$/)).toHaveClass('sr-only');
    expect(liked).toHaveAttribute('aria-pressed', 'true');
    expect(liked.querySelector('[data-icon]')).toHaveAttribute('data-icon', 'thumb-up-fill'); // given: the filled icon, beside the pressed state
    expect(screen.getAllByRole('button', { name: /^Berguna/ })[0].querySelector('[data-icon]')).toHaveAttribute('data-icon', 'lightbulb');
    await pick('Laporkan postingan nomor 203');
    await userEvent.click(screen.getByRole('radio', { name: 'Spam atau promosi berulang' }));
    await press('Kirim laporan');
    expect(await screen.findByRole('dialog', { name: 'Laporan terkirim' })).toBeInTheDocument();
    expect(writes).toEqual([{ call: 'PUT /posts/201/reaction', body: { type: 'LIKE' } }, { call: 'POST /posts/203/reports', body: { revisionNo: 2, reasonCode: 'SPAM', detail: null } }]);
  });

  it('my own post is deleted only after the question; a refusal is said there, and an answer that got lost is made good by pressing again', async () => {
    open('/app/community');
    await pick('Hapus postingan nomor 204');
    await press('Batal', within(await screen.findByRole('dialog', { name: 'Hapus postingan ini?' })));
    expect(writes).toEqual([]);
    await pick('Hapus postingan nomor 204');
    const dialog = await screen.findByRole('dialog', { name: 'Hapus postingan ini?' });
    server.use(http.delete(apiPath('/posts/204'), () => { deletePost(1, 204); return HttpResponse.error(); }, { once: true })); // deleted, but the answer is lost
    await press('Hapus', within(dialog));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Belum pasti');
    await press('Hapus', within(dialog));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('article', { name: 'Postingan nomor 204' })).not.toBeInTheDocument();
    expect(writes.map(({ call }) => call)).toEqual(['DELETE /posts/204', 'DELETE /posts/204']);
  });

  it('beside the feed stands the research that posts cite most, with a link to it; without any there is no card, and a failure does not take the feed away', async () => {
    open('/app/community');
    const card = await screen.findByRole('region', { name: 'Riset yang sering dirujuk' });
    expect(await within(card).findByRole('link', { name: 'Membaca laporan keuangan dua bank: BNSA dan BMDK' })).toHaveAttribute('href', '/app/research/104');
    expect(within(card).getByText('2 postingan dalam 30 hari')).toBeInTheDocument();
    cleanup();
    refuse('get', '/research/most-cited', { status: 503, code: 'SERVICE_UNAVAILABLE' });
    open('/app/community');
    expect(await screen.findByText('Riset belum bisa dimuat')).toBeInTheDocument();
    expect(await screen.findByRole('article', { name: /nomor 201|Order/ })).toBeInTheDocument();
    cleanup();
    server.use(http.get(apiPath('/research/most-cited'), () => jsonResponse({ days: 30, since: null, asOf: null, data: [] })));
    open('/app/community');
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Riset yang sering dirujuk' })).not.toBeInTheDocument());
  });

  it('a broken answer is a failure, not half a page', async () => {
    server.use(http.get(apiPath('/feed'), () => jsonResponse({ data: [{ postId: 1 }], page: 1, pageSize: 10, total: 1 })));
    open('/app/community');
    expect(await screen.findByText('Data yang diterima tidak dapat dibaca. Coba lagi sebentar lagi.')).toBeInTheDocument();
  });
});

describe('/app/community, writing a post', () => {
  it('the post box starts as one line with the picture of the writer; using it opens the form, and Posting is there only then', async () => {
    open('/app/community');
    const box = await field(/Isi postingan/);
    expect(box).toHaveAttribute('aria-placeholder', 'Tulis postingan');
    expect(screen.queryByRole('button', { name: 'Posting' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Tidak' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Tambah gambar' }));
    expect(await screen.findByRole('radio', { name: 'Tidak' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Tambah gambar' })).toHaveFocus());
    expect(screen.getByRole('button', { name: 'Posting' })).toBeInTheDocument();
  });

  it('the affiliation follows the portfolio until the writer picks: a held stock in the text is Ya, and is sent as a sentence naming it', async () => {
    open('/app/community');
    await fill(/Isi postingan/, 'Limit order saya untuk BMDK belum terisi.');
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Ya' })).toBeChecked());
    expect(screen.getByText('Dipilih otomatis: Anda memegang BMDK di portofolio simulasi')).toBeInTheDocument();
    await press('Posting');
    expect(await screen.findByText('Postingan Anda sudah terbit')).toBeInTheDocument();
    expect(writes[0].body.conflictDisclosure).toBe('Ya, penulis memegang BMDK.');
  });

  it('without a held stock it is Tidak; once the writer picks it stays, and a held stock named later is pointed out', async () => {
    open('/app/community');
    await fill(/Isi postingan/, 'Apa yang kalian cek sebelum membeli saham?');
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Tidak' })).toBeChecked());
    expect(screen.getByText('Dipilih otomatis: tidak ada saham di portofolio simulasi Anda yang disebut')).toBeInTheDocument();
    await choose('Tidak'); // already checked: the press makes it the writer's own
    await press('Tambah judul, saham, dan rincian');
    await fill('Kode saham', 'BNSA');
    expect(screen.getByRole('radio', { name: 'Tidak' })).toBeChecked();
    expect(screen.getByText('Portofolio simulasi Anda memegang BNSA. Pastikan pilihan ini benar.')).toBeInTheDocument();
    await press('Posting');
    expect(await screen.findByText('Postingan Anda sudah terbit')).toBeInTheDocument();
    expect(writes[0].body.conflictDisclosure).toBe('Tidak ada afiliasi dengan saham yang dibahas.');
  });

  it('a portfolio that can not be read decides nothing: the writer is asked to pick', async () => {
    refuse('get', '/accounts/:accountId/positions', { status: 503, code: 'DATABASE_BUSY' });
    open('/app/community');
    await fill(/Isi postingan/, 'Limit order saya untuk BMDK belum terisi.');
    expect(await screen.findByText('Portofolio Anda tidak dapat diperiksa. Pilih sendiri.')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Ya' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Tidak' })).not.toBeChecked();
    await press('Posting');
    expect(screen.getByText('Pilih Ya atau Tidak untuk afiliasi Anda')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Ya' })).toHaveFocus());
    expect(writes).toEqual([]);
    await choose('Ya');
    await press('Posting');
    expect(await screen.findByText('Postingan Anda sudah terbit')).toBeInTheDocument();
    expect(writes[0].body.conflictDisclosure).toBe('Ya, penulis punya afiliasi dengan saham yang dibahas.'); // unknown holdings: the sentence names no stock
  });

  it('nothing is sent while something is missing: it is said at the field, and the first one has the focus', async () => {
    open('/app/community');
    await userEvent.click(await field(/Isi postingan/));
    await press('Posting');
    expect(screen.getByText('Tulis isinya dulu')).toBeInTheDocument();
    expect(screen.queryByText('Pilih Ya atau Tidak untuk afiliasi Anda')).not.toBeInTheDocument(); // the portfolio answered it
    await waitFor(() => expect(screen.getByRole('textbox', { name: /Isi postingan/ })).toHaveFocus());
    expect(writes).toEqual([]);
  });

  it('sends every part once, says it is published, closes the form, and shows it on top of the feed', async () => {
    open('/app/community');
    await writeNew();
    await press('Tambah judul, saham, dan rincian');
    await fill('Judul', 'Daftar periksa');
    await fill('Kode saham', 'bmdk, bnsa');
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Jenis order' }));
    await press('Posting');
    expect(await screen.findByText('Postingan Anda sudah terbit')).toBeInTheDocument();
    expect(writes).toEqual([
      {
        call: 'POST /posts',
        body: { title: 'Daftar periksa', body: 'Apa yang kalian cek sebelum membeli saham?', thesis: null, evidenceText: null, riskStatement: null, investmentHorizon: null, conflictDisclosure: 'Tidak ada afiliasi dengan saham yang dibahas.', sponsorName: null, topics: ['jenis-order'], symbols: ['BMDK', 'BNSA'] },
      },
    ]);
    expect(screen.getByRole('textbox', { name: /Isi postingan/ })).toHaveValue('');
    expect(screen.queryByRole('textbox', { name: 'Judul' })).not.toBeInTheDocument();
    expect(screen.getByText('Postingan Anda sudah terbit').closest('[role="status"]')).toHaveFocus(); // the form became shorter: this keeps the words on the screen
    await waitFor(() => expect(screen.getAllByRole('article')[0]).toHaveAccessibleName('Daftar periksa'));
  });

  it('a held post says who can see it and opens from the note, because no list has it', async () => {
    open('/app/community');
    await writeNew('Saham ini pasti naik.');
    await press('Posting');
    expect(await screen.findByText(/menunggu pemeriksaan moderator\. Sampai selesai, hanya Anda/)).toBeInTheDocument();
    expect(screen.queryByText('Saham ini pasti naik.')).not.toBeInTheDocument();
    await press('Lihat postingan');
    const dialog = await screen.findByRole('dialog', { name: 'Postingan Raka D.' });
    expect(await within(dialog).findByText('Menunggu pemeriksaan')).toBeInTheDocument();
    expect(within(dialog).getByText(/Hanya Anda yang bisa melihat postingan ini/)).toBeInTheDocument();
    expect(await within(dialog).findByText('Balasan bisa ditulis setelah postingan ini terbit')).toBeInTheDocument();
    expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument(); // nobody answers a post that is not published
    expect(within(dialog).queryByRole('button', { name: /^Balas sebagai/ })).not.toBeInTheDocument();
  });

  it('a stock the server does not know is said at its field, also when that part was closed', async () => {
    open('/app/community');
    await writeNew();
    await press('Tambah judul, saham, dan rincian');
    await fill('Kode saham', 'XYZ1');
    await press('Tutup judul, saham, dan rincian');
    await press('Posting');
    expect(await screen.findByText('Ada kode saham yang tidak dikenal. Periksa lagi penulisannya.')).toBeInTheDocument();
    const symbols = screen.getByRole('textbox', { name: 'Kode saham' });
    await waitFor(() => expect(symbols).toHaveFocus());
    expect(symbols).toHaveValue('XYZ1');
  });

  it('a stock code the server refuses is said at its field: the backend names it "symbols.0"', async () => {
    refuse('post', '/posts', { status: 400, code: 'VALIDATION_FAILED', details: [{ location: 'body', field: 'symbols.0', issue: 'INVALID_FORMAT', message: 'x' }] });
    open('/app/community');
    await writeNew();
    await press('Tambah judul, saham, dan rincian');
    await fill('Kode saham', 'ABCD');
    await press('Posting');
    expect(await screen.findByText('Ada kode saham yang tidak dikenal. Periksa lagi penulisannya.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Kode saham' })).toHaveFocus());
  });

  it.each([
    [{ status: 429, code: 'TOO_MANY_POSTS' }, /10 kali dalam satu jam/],
    [{ status: 403, code: 'COMMUNITY_RESTRICTED', details: { scope: 'POSTING', until: '2026-12-12T03:00:00Z' } }, /sampai 12 Des 2026, 10\.00 WIB/],
    [{ status: 403, code: 'COMMUNITY_RESTRICTED', details: { scope: 'POSTING', until: null } }, /membatasi akun Anda untuk menulis di komunitas$/],
    [{ status: 503, code: 'SERVICE_PAUSED' }, /dijeda sementara/],
    [{ status: 409, code: 'PROFILE_REQUIRED' }, /Buat profil komunitas dulu/],
    [{ status: 400, code: 'VALIDATION_FAILED', details: [{ location: 'body', field: 'body', issue: 'TOO_BIG', message: 'x' }] }, /Isi tidak dapat dikirim/],
    [{ status: 409, code: 'SOMETHING_NEW' }, /Postingan belum terkirim/],
  ])('%o is explained, nothing of the server text is shown, and every word stays', async (answer, words) => {
    refuse('post', '/posts', answer);
    open('/app/community');
    await writeNew('Tulisan saya');
    await press('Posting');
    expect(await screen.findByText(words)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('ORA-01013');
    expect(screen.getByRole('textbox', { name: /Isi postingan/ })).toHaveValue('Tulisan saya');
    expect(writes).toHaveLength(1);
  });

  it('a lost answer: a post that says the same is only a CANDIDATE (Batch 20c, COM-03): the customer is told it is uncertain, nothing is sent again, nothing is opened, and the text stays', async () => {
    loseAnswer('post', '/posts', (body) => writePost(RAKA, body));
    open('/app/community');
    await screen.findAllByRole('article');
    await writeNew();
    await press('Posting');
    expect(await screen.findByText(/Belum pasti apakah postingan Anda terkirim\. Ada postingan dengan isi yang sama di daftar, tetapi itu bisa saja bukan kiriman barusan/)).toBeInTheDocument();
    expect(screen.queryByText(/sudah terbit/)).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Isi postingan/ })).toHaveValue('Apa yang kalian cek sebelum membeli saham?');
    expect(currentLocation()).toBe('/app/community');
    expect(writes).toHaveLength(1);
  });

  it('a lost answer: when it is not there nobody knows, and the customer is told to look first', async () => {
    loseAnswer('post', '/posts', () => {});
    open('/app/community');
    await screen.findAllByRole('article');
    await writeNew();
    await press('Posting');
    expect(await screen.findByText(/Belum pasti apakah postingan Anda terkirim\. Periksa daftar postingan dulu/)).toBeInTheDocument();
    expect(screen.queryByText(/sudah terbit/)).not.toBeInTheDocument();
    expect(writes).toHaveLength(1);
  });

  it('two presses at once send one post', async () => {
    open('/app/community');
    await writeNew();
    const button = screen.getByRole('button', { name: 'Posting' });
    act(() => {
      button.click();
      button.click();
    });
    await screen.findByText('Postingan Anda sudah terbit');
    expect(writes).toHaveLength(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('"Batal" empties and closes the form; topics that fail to load can be asked for again', async () => {
    refuse('get', '/community/topics', { status: 503, code: 'DATABASE_BUSY' });
    open('/app/community');
    await writeNew();
    await press('Tambah judul, saham, dan rincian');
    await press('Muat ulang topik');
    expect(await screen.findByRole('checkbox', { name: 'Rencana latihan' })).toBeInTheDocument();
    await press('Batal');
    expect(screen.getByRole('textbox', { name: /Isi postingan/ })).toHaveValue('');
    expect(screen.queryByRole('radio', { name: 'Tidak' })).not.toBeInTheDocument();
    expect(writes).toEqual([]);
  });

  it('a draft never reaches the next person who signs in', async () => {
    open('/app/community');
    await writeNew('Rahasia saya');
    act(() => {
      useAuthStore.setState((state) => ({ generation: state.generation + 1, user: { ...state.user, userId: 2 } }));
    });
    expect(await field(/Isi postingan/)).toHaveValue('');
  });
});

describe('/app/community, a post with a picture', () => {
  /** The first bytes of a PNG: the mock, like the backend, looks at them. */
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
  const png = (name = 'grafik.png') => new File([PNG], name, { type: 'image/png' });
  const picker = () => document.querySelector('input[type="file"]');
  const choose = (file, options) => userEvent.setup(options).upload(picker(), file);

  it('shows the picture of a post in the feed, and only one', async () => {
    open('/app/community');
    const post = await screen.findByRole('article', { name: 'Tiga angka yang saya baca lebih dulu' });
    expect(await within(post).findByRole('img', { name: 'Gambar dari Dimas W.' })).toBeInTheDocument();
    expect(within(post).getAllByRole('img')).toHaveLength(1);
    expect(within(post).queryByText(/lampiran/)).not.toBeInTheDocument();
  });

  it('a chosen picture is uploaded at once, then sent with the post by its file id, and shown in it', async () => {
    open('/app/community');
    await writeNew();
    await choose(png());
    expect(await screen.findByText(/Siap dikirim/)).toBeInTheDocument();
    expect(screen.getByText('grafik.png')).toBeInTheDocument();
    await press('Posting');
    expect(await screen.findByText('Postingan Anda sudah terbit')).toBeInTheDocument();
    expect(writes.map((write) => write.call)).toEqual(['POST /uploads', 'POST /posts']);
    expect(writes[0].type).toBe('image/png');
    expect(writes[1].body.attachments).toEqual([9001]);
    const picture = await screen.findByRole('img', { name: 'Gambar dari Raka D.' });
    expect(screen.getAllByRole('article')[0]).toContainElement(picture); // read after the picture is there: the feed is read again after the send
    expect(screen.queryByText('grafik.png')).not.toBeInTheDocument(); // the form starts empty again
  });

  it('a file that is not a picture is refused before anything is sent', async () => {
    open('/app/community');
    await writeNew();
    await choose(new File(['halo'], 'catatan.txt', { type: 'text/plain' }), { applyAccept: false });
    expect(await screen.findByRole('alert')).toHaveTextContent('Pilih gambar PNG, JPG, atau WebP');
    expect(writes).toEqual([]);
  });

  it('a picture comes back with the post that was left; chosen and taken away again it is no change, so nothing is asked', async () => {
    open('/app/community');
    await field(/Isi/);
    await press('Tambah gambar');
    await choose(png());
    await screen.findByText(/Siap dikirim/);
    const leave = () => userEvent.click(screen.getAllByRole('link', { name: 'Pasar' })[0]);
    const comeBack = () => userEvent.click(screen.getAllByRole('link', { name: 'Komunitas' })[0]);
    await leave();
    await press('Tinggalkan');
    await waitFor(() => expect(currentLocation()).toBe('/app/market'));
    await comeBack();
    expect(await screen.findByText('grafik.png', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText(/Siap dikirim/)).toBeInTheDocument();
    await press('Hapus gambar');
    await leave();
    await waitFor(() => expect(currentLocation()).toBe('/app/market'));
  });

  it('a picture that was still being uploaded when the page was left can be uploaded again; words typed while the post is sent stay, without the picture that went with it', async () => {
    const gates = [];
    const hold = async () => { await new Promise((resolve) => { gates.push(resolve); }); };
    server.use(http.post(apiPath('/uploads'), hold, { once: true }));
    open('/app/community');
    await fill(/Isi/, 'Satu');
    await choose(png());
    await waitFor(() => expect(gates).toHaveLength(1));
    await userEvent.click(screen.getAllByRole('link', { name: 'Pasar' })[0]);
    await press('Tinggalkan');
    await waitFor(() => expect(currentLocation()).toBe('/app/market'));
    await act(async () => gates[0]());
    await userEvent.click(screen.getAllByRole('link', { name: 'Komunitas' })[0]);
    expect(await field(/Isi/)).toHaveValue('Satu');
    await press('Unggah lagi');
    await screen.findByText(/Siap dikirim/);

    server.use(http.post(apiPath('/posts'), hold, { once: true }));
    await press('Posting');
    await waitFor(() => expect(gates).toHaveLength(2));
    await userEvent.type(await field(/Isi/), ' dan dua');
    await act(async () => gates[1]());
    await waitFor(() => expect(screen.queryByText('grafik.png')).not.toBeInTheDocument());
    expect(await field(/Isi/)).toHaveValue('Satu dan dua');
    await userEvent.clear(await field(/Isi/));
    await userEvent.click(screen.getAllByRole('link', { name: 'Pasar' })[0]);
    await waitFor(() => expect(currentLocation()).toBe('/app/market')); // nothing is left to ask about
    const posts = writes.filter((write) => write.call === 'POST /posts');
    expect(posts).toHaveLength(1);
    expect(posts[0].body).toMatchObject({ body: 'Satu', attachments: [expect.any(Number)] });
  });

  it('a picture that could not be uploaded holds the post back until it is taken away; the post then goes without it', async () => {
    refuse('post', '/uploads', { status: 503, code: 'UPLOADS_DISABLED' });
    open('/app/community');
    await writeNew();
    await choose(png());
    expect(await screen.findByText('Unggah file belum tersedia saat ini. Anda tetap bisa mengirim tanpa file.')).toHaveAttribute('role', 'alert');
    expect(screen.queryByText(/secret/)).not.toBeInTheDocument();
    await press('Posting');
    expect(await screen.findByText('Gambar belum terunggah. Unggah lagi, atau hapus gambarnya.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ganti' })).toHaveFocus();
    expect(writes.map((write) => write.call)).toEqual(['POST /uploads']);
    await press('Hapus gambar');
    await press('Posting');
    expect(await screen.findByText('Postingan Anda sudah terbit')).toBeInTheDocument();
    expect(writes.map((write) => write.call)).toEqual(['POST /uploads', 'POST /posts']);
    expect(writes[1].body).not.toHaveProperty('attachments');
  });

  it('an edit keeps the picture unless it is changed; taking it away sends no files', async () => {
    const fileId = (await receiveUpload(RAKA, { contentType: 'image/png', bytes: PNG }).json()).fileId;
    const postId = (await writePost(RAKA, { ...TEXT, attachments: [fileId] }).json()).postId;
    open(`/app/community/posts/${postId}?edit=1`);
    expect(await screen.findByText('Gambar yang sudah ada tetap dipakai')).toBeInTheDocument();
    await fill(/Isi postingan/, 'Teks baru');
    await press('Simpan perubahan');
    expect(await screen.findByText('Perubahan tersimpan')).toBeInTheDocument();
    expect(writes[0].body).not.toHaveProperty('attachments');
    expect(await screen.findByRole('img', { name: 'Gambar dari Raka D.' })).toBeInTheDocument();

    await pick(`Edit postingan nomor ${postId}`);
    await press('Hapus gambar');
    expect(screen.getByText('Gambar postingan ini akan dihapus saat Anda menyimpan')).toBeInTheDocument();
    await press('Simpan perubahan');
    expect(await screen.findByText('Perubahan tersimpan')).toBeInTheDocument();
    expect(writes[1].body.attachments).toEqual([]);
    expect(screen.queryByRole('img', { name: 'Gambar dari Raka D.' })).not.toBeInTheDocument();
  });

  const PDF = new TextEncoder().encode('%PDF-1.4 catatan');
  const pdfPicker = () => document.querySelector('input[type="file"][accept="application/pdf"]');
  const cite = (title) => screen.findByRole('option', { name: title }).then((option) => userEvent.selectOptions(option.closest('select'), option));

  it('a PDF and the research a post cites go with it; both are then on the post, and the PDF can be saved', async () => {
    const saved = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
    open('/app/community');
    await writeNew();
    await press('Tambah judul, saham, dan rincian');
    await userEvent.upload(pdfPicker(), new File([PDF], 'catatan.pdf', { type: 'application/pdf' }));
    expect(await screen.findByText(/Siap dikirim. PDF/)).toBeInTheDocument();
    await cite('Membaca order limit: kapan order Anda terisi');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /^Sikap Anda terhadap riset Membaca order limit/ }), 'SUPPORTS');
    await press('Posting');
    expect(await screen.findByText('Postingan Anda sudah terbit')).toBeInTheDocument();
    expect(writes.map((write) => write.call)).toEqual(['POST /uploads', 'POST /posts']);
    expect(writes[1].body).toMatchObject({ attachments: [9001], researchLinks: [{ documentId: 101, versionNo: 2, relationship: 'SUPPORTS' }] });
    const mine = screen.getAllByRole('article')[0];
    expect(await within(mine).findByRole('link', { name: 'Membaca order limit: kapan order Anda terisi' })).toBeInTheDocument();
    await userEvent.click(within(mine).getByRole('button', { name: /^Unduh PDF/ }));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(saved.mock.contexts[0].download).toMatch(/^BIONS-lampiran-\d+\.pdf$/);
    saved.mockRestore();
  });

  it('research that can not be cited any more is said at its field, and nothing is lost', async () => {
    open('/app/community');
    await writeNew();
    await press('Tambah judul, saham, dan rincian');
    await cite('Membaca order limit: kapan order Anda terisi');
    refuse('post', '/posts', { status: 400, code: 'RESEARCH_NOT_CITABLE', details: [{ location: 'body', field: 'researchLinks', issue: 'NOT_CITABLE' }] });
    await press('Posting');
    expect(await screen.findByText('Riset ini tidak dapat dirujuk lagi. Hapus, lalu pilih yang lain.')).toHaveAttribute('role', 'alert');
    await press('Hapus rujukan ke Membaca order limit: kapan order Anda terisi');
    expect(screen.queryByText('Riset ini tidak dapat dirujuk lagi. Hapus, lalu pilih yang lain.')).not.toBeInTheDocument();
  });

  it('an edit that takes the PDF away keeps the picture and the research', async () => {
    const upload = async (contentType, bytes) => (await receiveUpload(RAKA, { contentType, bytes }).json()).fileId;
    const [picture, pdf] = [await upload('image/png', PNG), await upload('application/pdf', PDF)];
    const postId = (await writePost(RAKA, { ...TEXT, attachments: [picture, pdf], researchLinks: [{ documentId: 101, versionNo: 2, relationship: 'DISCUSSES' }] }).json()).postId;
    open(`/app/community/posts/${postId}?edit=1`);
    await press('Hapus PDF');
    await press('Simpan perubahan');
    expect(await screen.findByText('Perubahan tersimpan')).toBeInTheDocument();
    expect(writes[0].body.attachments).toEqual([picture]);
    expect(writes[0].body).not.toHaveProperty('researchLinks');
    expect(await screen.findByRole('link', { name: 'Membaca order limit: kapan order Anda terisi' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Unduh PDF/ })).not.toBeInTheDocument();
  });
});

describe('/app/community, a post opened over the feed', () => {
  const popup = () => screen.findByRole('dialog', { name: 'Postingan Dimas W.' });

  it('Balas opens the post with its replies over the blurred feed; closing it gives the feed back as it was', async () => {
    open('/app/community?topic=laporan-keuangan');
    const balas = await screen.findByRole('button', { name: 'Balas postingan nomor 203' });
    expect(balas).toHaveAttribute('aria-haspopup', 'dialog');
    await userEvent.click(balas);
    const dialog = await popup();
    expect(currentLocation()).toBe('/app/community?topic=laporan-keuangan&balasan=203');
    expect(within(dialog).getByRole('heading', { level: 2, name: 'Postingan Dimas W.' })).toHaveFocus();
    expect(document.querySelector('main').closest('[inert]')).not.toBeNull(); // the page behind can not be reached
    expect(await within(dialog).findByRole('heading', { name: '12 balasan' })).toBeInTheDocument();
    expect(within(dialog).getAllByRole('article', { name: /^Balasan nomor/ })).toHaveLength(10);
    expect(within(dialog).getByRole('heading', { name: 'Tiga angka yang saya baca lebih dulu' })).toBeInTheDocument();
    await press('Tutup', within(dialog));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(currentLocation()).toBe('/app/community?topic=laporan-keuangan');
    expect(screen.getByRole('button', { name: 'Balas postingan nomor 203' })).toHaveFocus();
  });

  it('the count of replies opens it too, Escape closes it, and an address with it opens it again', async () => {
    open('/app/community');
    await press('12 balasan');
    await popup();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    cleanup();
    open('/app/community?balasan=203');
    expect(await popup()).toBeInTheDocument();
  });

  it('a reply is written at its foot: it unfolds from "Balas sebagai", is sent, and shows in the popup and in the count of the feed', async () => {
    open('/app/community');
    await press('Balas postingan nomor 203');
    const dialog = await popup();
    expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
    await press('Balas sebagai Raka D.', within(dialog));
    expect(within(dialog).getByRole('textbox', { name: /Isi balasan/ })).toHaveFocus();
    await writeReply('Jelas sekali.');
    await press('Kirim balasan', within(dialog));
    expect(await within(dialog).findByText('Balasan Anda sudah terbit')).toBeInTheDocument();
    expect(writes).toEqual([{ call: 'POST /posts/203/replies', body: { body: 'Jelas sekali.', conflictDisclosure: 'Tidak ada afiliasi dengan saham yang dibahas.' } }]);
    expect(await within(dialog).findByText('Jelas sekali.')).toBeInTheDocument(); // the last page, where it stands
    expect(within(dialog).getByRole('heading', { name: '13 balasan' })).toBeInTheDocument();
    await press('Tutup', within(dialog));
    expect(await screen.findByRole('button', { name: '13 balasan' })).toBeInTheDocument(); // the feed was read again
  });

  it('a report opens above it; Escape closes the report only, then the popup', async () => {
    open('/app/community');
    await press('Balas postingan nomor 203');
    const dialog = await popup();
    const laporkan = (await within(dialog).findAllByRole('button', { name: /^Laporkan balasan nomor/ }))[0];
    await userEvent.click(laporkan);
    expect(await screen.findByRole('dialog', { name: /Laporkan/ })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: /Laporkan/ })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Postingan Dimas W.' })).toBeInTheDocument();
    expect(laporkan).toHaveFocus(); // back where the report was asked for, inside the popup
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('without a profile it is there to read, and says what replying needs', async () => {
    resetCommunity({ ownProfile: false });
    open('/app/community?balasan=203');
    const dialog = await popup();
    expect(await within(dialog).findByText(/Buat profil komunitas untuk membalas/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /^Suka/ })).not.toBeInTheDocument();
  });
});

describe('/app/community/posts/:postId, reading', () => {
  it('shows the post, who wrote it, its stocks with their page, and one page of the replies', async () => {
    open('/app/community/posts/203');
    expect(screen.getByRole('heading', { level: 1, name: 'Detail postingan' })).toBeInTheDocument();
    expect(await title('Postingan Dimas W.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Tiga angka yang saya baca lebih dulu' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Buka profil' })).toHaveAttribute('href', '/app/community/profiles/dimas_analis');
    expect(await screen.findByRole('link', { name: 'Buka halaman BNSA' })).toHaveAttribute('href', '/app/market/1');
    expect(await screen.findByText('Menampilkan 1–10 dari 12 balasan, halaman 1 dari 2')).toBeInTheDocument();
    await press('Berikutnya');
    expect(currentLocation()).toBe('/app/community/posts/203?page=2');
    expect(await screen.findByText(/sudah menulis risikonya juga/)).toBeInTheDocument();
  });

  it('a stock that can not be found keeps its code and gets no link', async () => {
    refuse('get', '/instruments', { status: 503, code: 'DATABASE_BUSY' });
    open('/app/community/posts/203');
    const card = await screen.findByRole('region', { name: 'Saham di postingan ini' });
    await screen.findByText(/Arus kas operasi dilihat/);
    expect(within(card).getByText('BNSA')).toBeInTheDocument();
    expect(within(card).queryByRole('link')).not.toBeInTheDocument();
  });

  it('a post that never was gets neutral words; an impossible id is the 404 page', async () => {
    const first = open('/app/community/posts/999');
    expect(await title('Postingan tidak tersedia')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Kembali ke Komunitas' })).toHaveAttribute('href', '/app/community');
    first.unmount();
    open('/app/community/posts/0');
    expect(screen.getByRole('heading', { level: 1, name: 'Halaman tidak ditemukan' })).toBeInTheDocument();
  });

  it('a failed read can be tried again', async () => {
    refuse('get', '/posts/:postId', { status: 500, code: 'INTERNAL_ERROR' });
    open('/app/community/posts/201');
    expect(await screen.findByRole('heading', { name: 'Postingan tidak dapat dimuat' })).toBeInTheDocument();
    await press('Coba lagi');
    expect(await title(/Postingan Nadia P\./)).toBeInTheDocument();
  });

  it('one reply on its own leads to the post it answers, and can not be answered', async () => {
    open('/app/community/posts/301');
    expect(await title('Balasan Dimas W.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Lihat postingannya' })).toHaveAttribute('href', '/app/community/posts/201');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(1);
  });

  it.each([
    ['a reaction', () => press('Suka 96')],
    ['a reply', async () => {
      await writeReply();
      await press('Kirim balasan');
    }],
    ['another page of replies', () => press('Berikutnya')],
  ])('a post that is taken away while it is open leaves the screen with the answer to %s', async (_, doSomething) => {
    open('/app/community/posts/203');
    await screen.findByText(/Arus kas operasi dilihat/);
    moderatePost(203, { status: 'REMOVED', reason: 'Alasan untuk penulis.' });
    await doSomething();
    expect(await title('Postingan tidak tersedia')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('Saya memulai dari arus kas');
    expect(document.body).not.toHaveTextContent('Alasan untuk penulis.');
  });

  it('the writer still sees a post a moderator took down, with the reason, and can not change it', async () => {
    moderatePost(204, { status: 'HIDDEN', reason: 'Menyebut nomor rekening.' });
    open('/app/community/posts/204?edit=1');
    expect(await screen.findByText(/Alasan moderator: Menyebut nomor rekening\./)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Edit postingan' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit postingan/ })).not.toBeInTheDocument();
  });

  it('text of a person is text, never markup', async () => {
    writePost(DIMAS, { ...TEXT, body: '<img src=x onerror=alert(1)><b>tebal</b>' }, 201);
    open('/app/community/posts/201');
    expect(await screen.findByText('<img src=x onerror=alert(1)><b>tebal</b>')).toBeInTheDocument();
  });
});

describe('/app/community/posts/:postId, replying', () => {
  it('a new reply stands at the end, so the last page opens', async () => {
    open('/app/community/posts/203');
    await screen.findByRole('heading', { name: '12 balasan' });
    await writeReply('Jelas sekali.');
    await press('Kirim balasan');
    expect(await screen.findByText('Balasan Anda sudah terbit')).toBeInTheDocument();
    expect(writes).toEqual([{ call: 'POST /posts/203/replies', body: { body: 'Jelas sekali.', conflictDisclosure: 'Tidak ada afiliasi dengan saham yang dibahas.' } }]);
    await waitFor(() => expect(currentLocation()).toBe('/app/community/posts/203?page=2'));
    expect(await screen.findByText('Jelas sekali.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '13 balasan' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Isi balasan/ })).toHaveValue('');
    await userEvent.click(within(screen.getByText('Jelas sekali.').closest('article')).getByRole('button', { name: /^Hapus balasan/ }));
    expect(screen.queryByText('Balasan Anda sudah terbit')).not.toBeInTheDocument(); // it would be untrue once the reply is gone
  });

  it('a draft survives another page of replies and a refused send', async () => {
    refuse('post', '/posts/:postId/replies', { status: 403, code: 'BLOCKED' });
    open('/app/community/posts/203');
    await writeReply('Draf saya');
    await press('Berikutnya');
    await screen.findByText(/sudah menulis risikonya juga/);
    await press('Kirim balasan');
    expect(await screen.findByText('Anda tidak dapat membalas postingan ini')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Isi balasan/ })).toHaveValue('Draf saya');
  });

  it('a lost answer is looked up, also for a reply that is held: a match is a candidate, no match is plain uncertainty, and neither says it was sent', async () => {
    loseAnswer('post', '/posts/:postId/replies', (body) => writePost(RAKA, body, 201));
    open('/app/community/posts/201');
    await screen.findByRole('heading', { name: '8 balasan' });
    await writeReply('Dijamin untung.');
    await press('Kirim balasan');
    expect(await screen.findByText(/Belum pasti apakah balasan Anda terkirim\. Ada balasan dengan isi yang sama di daftar/)).toBeInTheDocument(); // a candidate (COM-03), not "it was sent"
    expect(screen.queryByText(/Balasan Anda menunggu pemeriksaan moderator/)).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: '9 balasan' })).toBeInTheDocument();
    loseAnswer('post', '/posts/:postId/replies', () => {});
    await writeReply('Yang kedua.');
    await press('Kirim balasan');
    expect(await screen.findByText(/Belum pasti apakah balasan Anda terkirim/)).toBeInTheDocument();
    expect(writes).toHaveLength(2);
  });

  it('my own reply is changed in its place; the replies of others offer no change', async () => {
    open('/app/community/posts/201');
    await press('Edit balasan nomor 303');
    expect(screen.queryByRole('button', { name: 'Edit balasan nomor 301' })).not.toBeInTheDocument();
    const form = screen.getByRole('form', { name: 'Edit balasan' });
    expect(screen.getByRole('heading', { name: 'Edit balasan' })).toHaveFocus();
    const text = within(form).getByRole('textbox', { name: /Isi balasan/ });
    await userEvent.clear(text);
    await userEvent.type(text, 'Sudah saya ubah.');
    await press('Simpan perubahan');
    expect(await screen.findByText('Perubahan tersimpan')).toBeInTheDocument();
    expect(within(screen.getByRole('article', { name: 'Balasan nomor 303' })).getByText('Sudah saya ubah.')).toBeInTheDocument();
    expect(writes).toEqual([{ call: 'PUT /posts/303', body: { body: 'Sudah saya ubah.', conflictDisclosure: 'Tidak ada afiliasi dengan saham yang dibahas.', expectedRevisionNo: 1 } }]); // its "Tidak ada." is read as Tidak, and sent as the sentence of that choice
    await press('Edit balasan nomor 303');
    await press('Batal');
    expect(screen.getByRole('heading', { name: '8 balasan' })).toHaveFocus();
  });

  it('my own reply and my own post can be deleted here; the page of a deleted post says so and leads back', async () => {
    open('/app/community/posts/201');
    expect(screen.queryByRole('button', { name: 'Hapus balasan nomor 301' })).not.toBeInTheDocument();
    await press('Hapus balasan nomor 303');
    await press('Hapus', within(await screen.findByRole('dialog', { name: 'Hapus balasan ini?' })));
    await waitFor(() => expect(screen.queryByRole('article', { name: 'Balasan nomor 303' })).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { name: '7 balasan' })).toBeInTheDocument();
    cleanup();
    open('/app/community/posts/204');
    await pick('Hapus postingan nomor 204');
    await press('Hapus', within(await screen.findByRole('dialog', { name: 'Hapus postingan ini?' })));
    expect(await title('Sudah dihapus')).toBeInTheDocument();
    expect(writes.map(({ call }) => call)).toEqual(['DELETE /posts/303', 'DELETE /posts/204']);
  });

  it('without a profile there is no form, but the way to one', async () => {
    resetCommunity({ ownProfile: false });
    open('/app/community/posts/201');
    expect(await screen.findByRole('link', { name: 'Buat profil' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
});

describe('/app/community/posts/:postId?edit=1, changing my post', () => {
  const change = async (text = 'Tulisan baru saya.') => {
    await fill(/Isi postingan/, text);
    await press('Simpan perubahan');
  };
  const elsewhere = (body) => editPost(RAKA, 204, { ...TEXT, ...body, expectedRevisionNo: 1 });

  it('opens over the feed in a popup and sends the revision it started from; topics that did not change are not sent; on its own page it opens in place', async () => {
    open('/app/community?topic=rencana-latihan');
    await pick('Edit postingan nomor 204');
    const dialog = await screen.findByRole('dialog', { name: 'Edit postingan' });
    expect(currentLocation()).toBe('/app/community?topic=rencana-latihan&ubah=204');
    expect(within(dialog).getByRole('heading', { level: 2, name: 'Edit postingan' })).toHaveFocus();
    expect(await within(dialog).findByRole('checkbox', { name: 'Rencana latihan' })).toBeChecked();
    const text = within(dialog).getByRole('textbox', { name: /Isi postingan/ });
    await userEvent.clear(text);
    await userEvent.type(text, 'Tulisan baru saya.');
    await press('Simpan perubahan', within(dialog));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('Perubahan tersimpan').closest('[role=status]')).toBeInTheDocument(); // said over the feed, which stays where it was
    expect(currentLocation()).toBe('/app/community?topic=rencana-latihan');
    expect(await screen.findByText('Tulisan baru saya.')).toBeInTheDocument(); // the feed was read again
    expect(screen.getByRole('button', { name: 'Pilihan untuk postingan nomor 204' })).toHaveFocus();
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ call: 'PUT /posts/204', body: { body: 'Tulisan baru saya.', expectedRevisionNo: 1 } });
    expect(writes[0].body).not.toHaveProperty('topics');
    cleanup();
    open('/app/community/posts/204');
    await pick('Edit postingan nomor 204');
    expect(currentLocation()).toBe('/app/community/posts/204?edit=1');
  });

  it('closing the popup changes nothing; asked from the popup of the post, it opens above it and the post shows the change', async () => {
    open('/app/community');
    await pick('Edit postingan nomor 204');
    await screen.findByRole('dialog', { name: 'Edit postingan' });
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(writes).toEqual([]);

    await press('Balas postingan nomor 204');
    const post = await screen.findByRole('dialog', { name: 'Postingan Raka D.' });
    await press('Pilihan untuk postingan nomor 204', within(post));
    await press('Edit postingan nomor 204', within(post));
    const form = await screen.findByRole('dialog', { name: 'Edit postingan' });
    expect(currentLocation()).toBe('/app/community?balasan=204&ubah=204');
    const text = await within(form).findByRole('textbox', { name: /Isi postingan/ });
    await userEvent.clear(text);
    await userEvent.type(text, 'Dari popup.');
    await press('Simpan perubahan', within(form));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit postingan' })).not.toBeInTheDocument());
    expect(currentLocation()).toBe('/app/community?balasan=204');
    const again = await screen.findByRole('dialog', { name: 'Postingan Raka D.' });
    expect(await within(again).findByText('Dari popup.')).toBeInTheDocument();
  });

  it('a post of somebody else is never opened for change', async () => {
    open('/app/community/posts/201?edit=1');
    await title(/Postingan Nadia P\./);
    expect(screen.queryByRole('heading', { name: 'Edit postingan' })).not.toBeInTheDocument();
  });

  it('a change that a moderator has to look at first is said', async () => {
    open('/app/community/posts/204?edit=1');
    await change('Tanpa risiko.');
    expect(await screen.findByText('Perubahan tersimpan dan menunggu pemeriksaan moderator')).toBeInTheDocument();
    expect(screen.getByText('Menunggu pemeriksaan')).toBeInTheDocument();
  });

  it('changed somewhere else meanwhile: both texts are shown, nothing is overwritten, and the customer can take the newest', async () => {
    open('/app/community/posts/204?edit=1');
    await screen.findByRole('heading', { name: 'Edit postingan' });
    elsewhere({ body: 'Dari perangkat lain.' });
    await change();
    expect(await screen.findByText('Dari perangkat lain.')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Isi postingan/ })).toHaveValue('Tulisan baru saya.');
    expect(writes).toHaveLength(1);
    await press('Pakai isi terbaru');
    expect(screen.getByRole('textbox', { name: /Isi postingan/ })).toHaveValue('Dari perangkat lain.');
    expect(screen.queryByRole('button', { name: 'Pakai isi terbaru' })).not.toBeInTheDocument();
    await change('Yang ketiga.');
    expect(await screen.findByText('Perubahan tersimpan')).toBeInTheDocument();
    expect(writes[1].body.expectedRevisionNo).toBe(2);
  });

  it('changed somewhere else meanwhile: or the customer puts their own words on top of it', async () => {
    open('/app/community/posts/204?edit=1');
    await screen.findByRole('heading', { name: 'Edit postingan' });
    elsewhere({ body: 'Dari perangkat lain.' });
    await change();
    await press('Ganti dengan tulisan saya');
    expect(await screen.findByText('Perubahan tersimpan')).toBeInTheDocument();
    expect(writes.map((write) => write.body.expectedRevisionNo)).toEqual([1, 2]);
    expect(screen.getByText('Tulisan baru saya.')).toBeInTheDocument();
  });

  it('a conflict whose newest text can not be read tells how to keep the words', async () => {
    open('/app/community/posts/204?edit=1');
    await screen.findByRole('heading', { name: 'Edit postingan' });
    elsewhere({});
    refuse('get', '/posts/:postId', { status: 503, code: 'DATABASE_BUSY' });
    await change();
    expect(await screen.findByText(/Salin tulisan Anda, muat ulang halaman/)).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Isi postingan/ })).toHaveValue('Tulisan baru saya.');
  });

  it('an edit whose answer got lost but was saved is said to be saved; one that was not can be sent again', async () => {
    loseAnswer('put', '/posts/:postId', (body) => editPost(RAKA, 204, body));
    open('/app/community/posts/204?edit=1');
    await change();
    expect(await screen.findByText('Perubahan tersimpan')).toBeInTheDocument();
    expect(writes).toHaveLength(1);
    loseAnswer('put', '/posts/:postId', () => {});
    await pick('Edit postingan nomor 204');
    await change('Sekali lagi.');
    expect(await screen.findByText(/mengulang tidak akan menggandakannya/)).toBeInTheDocument();
    await press('Simpan perubahan');
    expect(await screen.findByText('Perubahan tersimpan')).toBeInTheDocument();
  });
});

describe('/app/community in English (ADR 0006)', () => {
  beforeEach(() => usePreferencesStore.getState().setPreferences({ language: 'en' })); // src/test/setup.js puts Indonesian back

  it('the feed, its filters, its posts and the rules are in English, dates too', async () => {
    open('/app/community');
    expect(screen.getByRole('heading', { level: 1, name: 'Community' })).toBeInTheDocument();
    expect(await screen.findByText('Showing 1–10 of 11 posts, page 1 of 2')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Whose posts' })).toHaveTextContent('LatestFollowing');
    expect(screen.getByRole('combobox', { name: 'Topic' })).toHaveDisplayValue('All topics');
    expect(screen.getByRole('heading', { name: 'Community rules' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reply post number 203' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '12 replies' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Like 14' })).toBeInTheDocument();
    const time = document.querySelector('article time').textContent;
    expect(time).toMatch(/^\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4}/);
    expect(time).not.toMatch(/\d\.\d\d WIB/); // an English clock has a colon
    expect(document.querySelector('main')).not.toHaveTextContent(/Balas|balasan|Postingan|Komunitas|Suka/);
  });

  it('writing: what is missing, and what was sent, is said in English', async () => {
    open('/app/community');
    expect(await field(/Post text/)).toHaveAttribute('aria-placeholder', 'Write a post');
    await userEvent.click(await field(/Post text/));
    await press('Post');
    expect(screen.getByText('Write the text first')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: /Affiliation with the stocks discussed/ })).toBeInTheDocument();
    await fill(/Post text/, 'What do you check before buying?');
    await choose('No');
    await press('Post');
    expect(await screen.findByText('Your post is published')).toBeInTheDocument();
    expect(writes).toEqual([{ call: 'POST /posts', body: expect.objectContaining({ body: 'What do you check before buying?', conflictDisclosure: 'No affiliation with the stocks discussed.' }) }]);
  });

  it('the popup of a post, its replies and the report dialog are in English', async () => {
    open('/app/community');
    await press('Reply post number 203');
    const dialog = await screen.findByRole('dialog', { name: 'Dimas W.’s post' });
    expect(await within(dialog).findByRole('heading', { name: '12 replies' })).toBeInTheDocument();
    expect(within(dialog).getAllByRole('article', { name: /^Reply number/ })).toHaveLength(10);
    await press('Reply as Raka D.', within(dialog));
    await fill(/Reply text/, 'Very clear.');
    await choose('No', within(dialog));
    await press('Send reply', within(dialog));
    expect(await within(dialog).findByText('Your reply is published')).toBeInTheDocument();
    await userEvent.click((await within(dialog).findAllByRole('button', { name: /^Report reply number/ }))[0]);
    const report = await screen.findByRole('dialog', { name: 'Report reply' });
    await press('Send report', within(report));
    expect(within(report).getByText('Choose one reason')).toBeInTheDocument();
    await userEvent.click(within(report).getByRole('radio', { name: 'Spam or repeated promotion' }));
    await press('Send report', within(report));
    expect(await screen.findByRole('dialog', { name: 'Report sent' })).toBeInTheDocument();
  });

  it('a server refusal is said in English, never in the words of the server', async () => {
    refuse('post', '/posts', { status: 429, code: 'TOO_MANY_POSTS' });
    open('/app/community');
    await fill(/Post text/, 'Hello');
    await choose('No');
    await press('Post');
    expect(await screen.findByRole('alert')).toHaveTextContent('You wrote 10 times in the last hour.');
    expect(document.body).not.toHaveTextContent('ORA-01013');
  });
});
