// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { errorResponse } from '../../mocks/http.js';
import { server } from '../../mocks/server.js';
import { resetAuthStoreForTests, useAuthStore } from '../../stores/useAuthStore.js';
import { usePreferencesStore } from '../../stores/usePreferencesStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { CUSTOMER } from '../../test/authFixtures.js';
import { setupMockServer } from '../../test/mockServer.js';
import { currentLocation, renderApp } from '../../test/routerHelpers.jsx';

/** The learning assistant (the round button of the customer layout and its chat) through the real layout, hook, service and transport, against the demo mock API. */
setupMockServer();
const PATH = '*/api/v1/ai/education/questions';
let bodies;
const observe = async ({ request }) => {
  if (request.url.endsWith('/ai/education/questions')) bodies.push(await request.clone().json());
};

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.stubEnv('VITE_API_MODE', 'mock');
  vi.stubEnv('VITE_ENABLE_AI', 'true');
  mockAuth.resetAuthMock({ now: Date.now() });
  bodies = [];
  server.events.on('request:start', observe);
});
afterEach(() => {
  server.events.removeListener('request:start', observe);
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  usePreferencesStore.getState().setPreferences({ language: 'id' });
  vi.unstubAllEnvs();
});

const PAGE = '/app/simulasi-dan-akun-asli'; // a customer page without data of its own
const bubble = () => screen.getByRole('button', { name: /^(Asisten belajar AI|AI learning assistant)$/ });
const input = () => screen.getByRole('textbox', { name: 'Pertanyaan Anda' });
const answered = async (question) => {
  const turn = await screen.findByRole('article', { name: question });
  await waitFor(() => expect(turn).not.toHaveTextContent(/Mencari jawaban|Looking for an answer/), { timeout: 5000 });
  return turn;
};
async function askFor(text) {
  const user = userEvent.setup();
  renderApp(PAGE, { user: CUSTOMER });
  await user.click(bubble());
  await user.type(input(), text);
  await user.click(screen.getByRole('button', { name: 'Tanya' }));
  return user;
}
const body = (changes = {}) => ({
  status: 'ANSWERED', answer: 'Jawaban uji.', notice: 'Bukan saran investasi.',
  citations: [{ rank: 1, sourceCode: 'X', documentTitle: 'Dokumen', sectionTitle: 'Bagian', publisher: null, versionNo: '1.0', excerpt: 'Kutipan.', truncated: false, sourceUrl: null }], ...changes,
});

describe('asking', () => {
  it('sends the trimmed question with the language, then shows the answer, its sources and the notice, and is ready for the next question', async () => {
    await askFor('  Apa itu 1 lot?  ');
    const card = await answered('Apa itu 1 lot?');
    expect(bodies).toEqual([{ question: 'Apa itu 1 lot?', language: 'id', history: [] }]);
    expect(card).toHaveTextContent('Satu lot berisi 100 lembar saham.');
    expect(within(card).getByRole('heading', { name: 'Sumber jawaban' })).toBeInTheDocument();
    expect(card).toHaveTextContent('Aturan Simulator BIONS, versi 2');
    expect(card).toHaveTextContent('Ini bukan saran investasi');
    expect(input()).toHaveValue('');
    expect(input()).toHaveFocus();
  });

  it('keeps the earlier answers, also after the chat is closed and on another page', async () => {
    const user = await askFor('Apa itu 1 lot?');
    await answered('Apa itu 1 lot?');
    await user.type(input(), 'Berapa biaya transaksinya?{Enter}');
    await answered('Berapa biaya transaksinya?');
    await user.click(bubble());
    expect(screen.queryByRole('log')).not.toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Pasar' }));
    await user.click(bubble());
    expect(screen.getAllByRole('article').map((turn) => turn.getAttribute('aria-label'))).toEqual(expect.arrayContaining(['Apa itu 1 lot?', 'Berapa biaya transaksinya?']));
  });

  it('sends the last three answers with a follow-up question, cut to what the server accepts, and leaves out questions without an answer', async () => {
    const long = 'x'.repeat(2500);
    const replies = [body({ answer: 'Pertama.' }), body({ answer: 'Kedua.' }), body({ status: 'NOT_FOUND', answer: null, citations: [] }), body({ answer: long }), body({ answer: 'Kelima.' }), body()];
    server.use(http.post(PATH, () => HttpResponse.json(replies.shift())));
    const user = await askFor('tanya 1');
    await answered('tanya 1');
    for (const question of ['tanya 2', 'tanya 3', 'tanya 4', 'tanya 5', 'tanya 6']) {
      await user.type(input(), `${question}{Enter}`);
      await answered(question);
    }
    expect(bodies[1].history).toEqual([{ question: 'tanya 1', answer: 'Pertama.' }]);
    expect(bodies[5].history).toEqual([{ question: 'tanya 2', answer: 'Kedua.' }, { question: 'tanya 4', answer: long.slice(0, 2000) }, { question: 'tanya 5', answer: 'Kelima.' }]);
  });

  it('every sample question gets an answer, in both languages', async () => {
    for (const [language, label] of [['id', 'Pertanyaan contoh'], ['en', 'Sample questions']]) {
      usePreferencesStore.getState().setPreferences({ language });
      const { unmount } = renderApp(PAGE, { user: CUSTOMER });
      await userEvent.click(bubble());
      const samples = within(screen.getByRole('list', { name: label })).getAllByRole('button');
      expect(samples).toHaveLength(4);
      for (const sample of samples) {
        await userEvent.click(sample);
        expect(await answered(sample.textContent)).toHaveTextContent(language === 'id' ? 'Sumber jawaban' : 'Sources of this answer');
      }
      unmount();
    }
    expect(bodies.map((sent) => sent.language)).toEqual(['id', 'id', 'id', 'id', 'en', 'en', 'en', 'en']);
  });

  it.each([
    ['Hai', 'Hai! Senang bisa bantu.'], ['Apa itu obligasi?', 'soal itu belum ada di materiku'], ['Rekomendasi saham dong', 'Aku tidak bisa memprediksi harga'],
  ])('"%s" gets a reply without sources', async (question, notice) => {
    await askFor(question);
    const card = await answered(question);
    expect(card).toHaveTextContent(notice);
    expect(within(card).queryByRole('heading', { name: 'Sumber jawaban' })).not.toBeInTheDocument();
  });

  it('a question that is too short is refused here, next to the field, and nothing is sent', async () => {
    await askFor('a');
    expect(screen.getByText('Tulis minimal 2 karakter.')).toBeInTheDocument();
    expect(input()).toHaveFocus();
    expect(bodies).toEqual([]);
  });

  it('while an answer is on its way another click sends nothing', async () => {
    let release;
    server.use(http.post(PATH, async () => { await new Promise((resolve) => { release = resolve; }); return HttpResponse.json(body()); }));
    const user = await askFor('Apa itu 1 lot?');
    await user.click(screen.getByRole('button', { name: 'Berapa biaya transaksinya?' }));
    await user.click(screen.getByRole('button', { name: 'Tanya' }));
    await waitFor(() => expect(release).toBeTypeOf('function'));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    release();
    await answered('Apa itu 1 lot?');
    expect(bodies).toHaveLength(1);
  });
});

describe('when there is no answer', () => {
  it.each([
    [{ status: 429, code: 'TOO_MANY_QUESTIONS', message: 'x', retryAfterSeconds: 610 }, 'Anda bisa bertanya lagi mulai pukul 00.00 WIB.'],
    [{ status: 429, code: 'TOO_MANY_REQUESTS', message: 'x', retryAfterSeconds: 5 }, 'coba lagi sebentar lagi.'],
    [{ status: 503, code: 'CAPABILITY_DISABLED', message: 'x' }, 'Asisten sedang dihentikan sementara.'],
    [{ status: 503, code: 'SERVICE_PAUSED', message: 'x' }, 'Asisten sedang dihentikan sementara.'],
    [{ status: 502, code: 'AI_PROVIDER_ERROR', message: 'raw provider text' }, 'Asisten belum dapat menjawab.'],
  ])('%o is said in our own words and the question stays in the box', async (error, text) => {
    server.use(http.post(PATH, () => errorResponse(error)));
    await askFor('Apa itu 1 lot?');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(text);
    expect(alert).not.toHaveTextContent('raw provider text');
    await waitFor(() => expect(input()).toHaveValue('Apa itu 1 lot?'));
  });

  it.each(['TOKEN_INVALID', 'SESSION_ENDED'])('401 %s ends the session: the app shows its own screen for that', async (code) => {
    server.use(http.post(PATH, () => errorResponse({ status: 401, code, message: 'x' })));
    await askFor('Apa itu 1 lot?');
    expect(await screen.findByRole('heading', { name: 'Sesi Anda berakhir' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it.each([['no sources', { citations: [] }], ['no text', { answer: null }], ['an unknown status', { status: 'MAYBE' }]])('an answer with %s is not shown as an answer', async (_name, changes) => {
    server.use(http.post(PATH, () => HttpResponse.json(body(changes))));
    await askFor('Apa itu 1 lot?');
    expect(await screen.findByRole('alert')).toHaveTextContent('Asisten belum dapat menjawab.');
  });

  it('an expired token is renewed with one read and the question is asked once more', async () => {
    let refused = 0;
    server.use(http.post(PATH, () => { refused += 1; return errorResponse({ status: 401, code: 'TOKEN_EXPIRED', message: 'x' }); }, { once: true }));
    await askFor('Apa itu 1 lot?');
    await answered('Apa itu 1 lot?');
    expect(refused).toBe(1);
    expect(bodies).toHaveLength(2);
    expect(useAuthStore.getState().status).toBe('authenticated');
  });
});

it('only an https source becomes a link, and markup in an answer stays text', async () => {
  const source = body().citations[0];
  server.use(http.post(PATH, () => HttpResponse.json(body({
    answer: '<b>tebal</b>',
    citations: [{ ...source, sourceUrl: 'https://example.com/a' }, { ...source, sourceUrl: 'javascript:alert(1)' }],
  }))));
  await askFor('Apa itu 1 lot?');
  const card = await answered('Apa itu 1 lot?');
  expect(card).toHaveTextContent('<b>tebal</b>');
  expect([...card.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual(['https://example.com/a']);
});

describe('the round button', () => {
  it('opens the chat with the cursor in the question; Escape closes it and returns to the button', async () => {
    const user = userEvent.setup();
    renderApp(PAGE, { user: CUSTOMER });
    expect(bubble()).toHaveAttribute('aria-expanded', 'false');
    await user.click(bubble());
    expect(bubble()).toHaveAttribute('aria-expanded', 'true');
    expect(input()).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(bubble()).toHaveFocus();
  });

  it.each(['/app', '/app/research'])('"Tanya asisten" on %s opens the same chat', async (path) => {
    renderApp(path, { user: CUSTOMER });
    await userEvent.click(await within(screen.getByRole('main')).findByRole('button', { name: 'Tanya asisten' }, { timeout: 5000 }));
    expect(input()).toHaveFocus();
    expect(currentLocation()).toBe(path);
  });

  it('the menu of a small screen opens the chat too and closes itself; without the round button the focus returns to "Menu"', async () => {
    const user = userEvent.setup();
    renderApp(PAGE, { user: CUSTOMER });
    const menu = screen.getByRole('button', { name: 'Menu' });
    await user.click(menu);
    await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Tanya asisten' }));
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    expect(input()).toHaveFocus();
    vi.spyOn(bubble(), 'focus').mockImplementation(() => {}); // hidden below 1280px, so it can not take the focus
    await user.keyboard('{Escape}');
    expect(menu).toHaveFocus();
  });

  it('is not drawn in a build without VITE_ENABLE_AI', () => {
    vi.stubEnv('VITE_ENABLE_AI', 'false');
    renderApp(PAGE, { user: CUSTOMER });
    expect(screen.queryByRole('button', { name: 'Tanya asisten' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Asisten belajar AI' })).not.toBeInTheDocument();
  });
});
