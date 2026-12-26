/** POST /api/v1/ai/education/questions, with a fake Gemini: no test calls the real service. */
import request from 'supertest';
import { createLogger } from '../../src/shared/logger.js';
import { buildTestApp, DEMO_PASSWORD } from '../helpers/buildTestApp.js';
import { signIn } from '../helpers/signIn.js';

const URL_PATH = '/api/v1/ai/education/questions';
const KEY = 'test-key-not-real';
const geminiReply = (text) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }));

async function setup({ reply = () => geminiReply('Jawaban.'), env = { GEMINI_API_KEY: KEY } } = {}) {
  const calls = [];
  const lines = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    return reply();
  };
  const logger = createLogger({ write: (line) => lines.push(line) });
  const t = await buildTestApp({ configOverrides: env, fetchImpl, logger });
  const login = await signIn(t.app, { username: 'budi', password: DEMO_PASSWORD });
  const ask = (body) => request(t.app).post(URL_PATH).set('Authorization', `Bearer ${login.body.accessToken}`).send(body);
  const logged = () => lines.map((line) => JSON.parse(line)).filter((line) => line.event === 'education_question');
  return { ...t, ask, calls, lines, logged };
}

const SETTLEMENT = 'Kenapa saham yang baru dibeli belum bisa dijual?';

test('needs a sign-in', async () => {
  const { app } = await buildTestApp();
  await request(app).post(URL_PATH).send({ question: SETTLEMENT }).expect(401);
});

test('ANSWERED: the model writes the answer, the server writes the citations', async () => {
  const t = await setup();
  const res = await t.ask({ question: SETTLEMENT }).expect(200);
  expect(res.body).toMatchObject({ status: 'ANSWERED', retrievalMethod: 'HYBRID_KEYWORD_GEMINI', answer: 'Jawaban.' });
  expect(res.body.citations.length).toBeGreaterThan(0);
  expect(res.body.citations.length).toBeLessThanOrEqual(3);
  expect(res.body.citations[0]).toMatchObject({ rank: 1, sourceUrl: null, truncated: false });

  const [{ url, options }] = t.calls;
  expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
  expect(options.headers['x-goog-api-key']).toBe(KEY);
  expect(JSON.parse(options.body).contents[0].parts[0].text).toContain(`Pertanyaan pengguna: ${SETTLEMENT}`);
  expect(t.logged()).toEqual([expect.objectContaining({ outcome: 'ANSWERED', matchCount: res.body.citations.length })]);
  expect(t.lines.join('\n')).not.toContain('baru dibeli');
});

test.each([
  ['OUT_OF_SCOPE', 'kenapa saham ABCD turun hari ini', 'I cannot predict prices'],
  ['NOT_FOUND', 'zzzz qqqq', 'I could not find an answer'],
])('%s does not call Gemini', async (status, question, notice) => {
  const t = await setup();
  const res = await t.ask({ question, language: 'en' }).expect(200);
  expect(res.body).toMatchObject({ status, answer: null, citations: [] });
  expect(res.body.notice.startsWith(notice)).toBe(true);
  expect(t.calls).toHaveLength(0);
});

test.each([
  [{}],
  [{ question: '  a ' }],
  [{ question: 'x'.repeat(301) }],
  [{ question: SETTLEMENT, language: 'fr' }],
  [{ question: SETTLEMENT, userId: 1 }],
])('400 VALIDATION_FAILED for %j', async (body) => {
  const t = await setup();
  const res = await t.ask(body).expect(400);
  expect(res.body.error.code).toBe('VALIDATION_FAILED');
  expect(t.logged()).toEqual([expect.objectContaining({ outcome: 'INVALID_INPUT' })]);
});

test.each([
  ['an invalid key', 502, () => new Response(`{"error":"bad key ${KEY}"}`, { status: 400 })],
  ['a rate limit', 503, () => new Response('', { status: 429 })],
  ['a timeout', 503, () => Promise.reject(Object.assign(new Error('slow'), { name: 'TimeoutError' }))],
  ['a network error', 502, () => Promise.reject(new TypeError('fetch failed'))],
  ['an empty answer', 502, () => new Response('{"candidates":[]}')],
])('%s becomes %i AI_PROVIDER_ERROR without the key', async (_name, status, reply) => {
  const t = await setup({ reply });
  const res = await t.ask({ question: SETTLEMENT }).expect(status);
  expect(res.body.error.code).toBe('AI_PROVIDER_ERROR');
  expect(JSON.stringify(res.body)).not.toContain(KEY);
  expect(t.lines.join('\n')).not.toContain(KEY);
  expect(t.logged()).toEqual([expect.objectContaining({ outcome: 'ERROR' })]);
});

test('without GEMINI_API_KEY the API runs, and a question that needs Gemini gets 503', async () => {
  const t = await setup({ env: {} });
  await t.ask({ question: SETTLEMENT }).expect(503);
  expect(t.calls).toHaveLength(0);
});
