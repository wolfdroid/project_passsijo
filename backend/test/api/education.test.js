/** POST /api/v1/ai/education/questions, with a fake Gemini: no test calls the real service. */
import request from 'supertest';
import { loadLessons } from '../../src/modules/education/education.lessons.js';
import { createLogger } from '../../src/shared/logger.js';
import { buildTestApp, DEMO_PASSWORD } from '../helpers/buildTestApp.js';
import { signIn } from '../helpers/signIn.js';

const URL_PATH = '/api/v1/ai/education/questions';
const KEY = 'test-key-not-real';
const geminiText = (text, finishReason = 'STOP') => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason }] }));
const geminiReply = (changes) => geminiText(JSON.stringify({ status: 'ANSWERED', answer: 'Jawaban.', sources: [1], ...changes }));

async function setup({ reply = () => geminiReply(), env = { GEMINI_API_KEY: KEY } } = {}) {
  const calls = [];
  const lines = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    return reply();
  };
  const logger = createLogger({ write: (line) => lines.push(line) });
  const t = await buildTestApp({ configOverrides: env, fetchImpl, logger });
  const askAs = async (username) => {
    const login = await signIn(t.app, { username, password: DEMO_PASSWORD });
    return (body) => request(t.app).post(URL_PATH).set('Authorization', `Bearer ${login.body.accessToken}`).send(body);
  };
  const ask = await askAs('budi');
  const logged = () => lines.map((line) => JSON.parse(line)).filter((line) => line.event === 'education_question');
  return { ...t, ask, askAs, calls, lines, logged };
}

const SETTLEMENT = 'Kenapa saham yang baru dibeli belum bisa dijual?';

test('needs a sign-in', async () => {
  const { app } = await buildTestApp();
  await request(app).post(URL_PATH).send({ question: SETTLEMENT }).expect(401);
});

test('ANSWERED: Gemini gets every lesson and names the ones it used, the server writes the citations', async () => {
  // Doubled and unknown numbers are dropped.
  const t = await setup({ reply: () => geminiReply({ sources: [2, 2, 999, 0, 1] }) });
  const res = await t.ask({ question: SETTLEMENT }).expect(200);
  expect(res.body).toMatchObject({ status: 'ANSWERED', answer: 'Jawaban.' });
  expect(res.body.citations.map(({ rank, sectionTitle }) => [rank, sectionTitle])).toEqual([[1, 'Satu lot itu berapa lembar'], [2, 'Apa itu simulator BIONS']]);
  expect(res.body.citations[0]).toMatchObject({ sourceCode: 'SIMULATOR_RULES', sourceUrl: null, truncated: false });

  const [{ url, options }] = t.calls;
  expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-helium:generateContent');
  expect(options.headers['x-goog-api-key']).toBe(KEY);
  const sent = JSON.parse(options.body);
  expect(sent).toMatchObject({ store: false, generationConfig: { thinkingConfig: { thinkingLevel: 'low' } } });
  for (const lesson of loadLessons()) expect(sent.systemInstruction.parts[0].text).toContain(lesson.body);
  expect(JSON.parse(sent.contents[0].parts[0].text)).toEqual({ history: [], question: SETTLEMENT });
  expect(t.logged()).toEqual([expect.objectContaining({ outcome: 'ANSWERED', sourceCount: 2 })]);
});

test('a follow-up question brings the chat before it, and nothing of the chat is logged', async () => {
  const t = await setup();
  const history = [{ question: 'Apa itu "lot"?', answer: 'Seratus lembar.' }];
  await t.ask({ question: 'kenapa begitu?', history }).expect(200);
  expect(JSON.parse(JSON.parse(t.calls[0].options.body).contents[0].parts[0].text)).toEqual({ history, question: 'kenapa begitu?' });
  expect(t.lines.join('\n')).not.toMatch(/kenapa begitu|Seratus lembar|Jawaban\./);
});

test('a clear request for a prediction is refused without calling Gemini', async () => {
  const t = await setup();
  const res = await t.ask({ question: 'kenapa saham ABCD turun hari ini', language: 'en' }).expect(200);
  expect(res.body).toMatchObject({ status: 'OUT_OF_SCOPE', answer: null, citations: [] });
  expect(res.body.notice.startsWith('I cannot predict prices')).toBe(true);
  expect(t.calls).toHaveLength(0);
});

test.each([
  ['NOT_FOUND', 'Gemini says so', { status: 'NOT_FOUND', answer: 'Mungkin begini.' }],
  ['OUT_OF_SCOPE', 'Gemini says so', { status: 'OUT_OF_SCOPE', answer: '', sources: [] }],
  ['NOT_FOUND', 'the answer names no lesson', { sources: [] }],
  ['NOT_FOUND', 'the answer names a lesson that does not exist', { sources: [999] }],
])('%s without an answer when %s', async (status, _when, changes) => {
  const t = await setup({ reply: () => geminiReply(changes) });
  const res = await t.ask({ question: 'apa itu saham syariah' }).expect(200);
  expect(res.body).toMatchObject({ status, answer: null, citations: [] });
});

test('503 SERVICE_PAUSED while staff switched the AI service off, without calling Gemini', async () => {
  const t = await setup();
  t.store.data.serviceEvents = [{ serviceCode: 'AI', action: 'DISABLE', effectiveAt: '2026-12-01T00:00:00.000Z', expiresAt: null, reason: 'incident' }];
  const res = await t.ask({ question: SETTLEMENT }).expect(503);
  expect(res.body.error.code).toBe('SERVICE_PAUSED');
  expect(t.calls).toHaveLength(0);
});

test('429 TOO_MANY_QUESTIONS after the hourly limit, per user, and an invalid question does not count', async () => {
  const t = await setup({ env: { GEMINI_API_KEY: KEY, EDUCATION_QUESTIONS_PER_HOUR: '2' } });
  await t.ask({}).expect(400);
  await t.ask({ question: SETTLEMENT }).expect(200);
  await t.ask({ question: SETTLEMENT }).expect(200);
  const res = await t.ask({ question: SETTLEMENT }).expect(429);
  expect(res.body.error.code).toBe('TOO_MANY_QUESTIONS');
  expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  expect(t.calls).toHaveLength(2);
  const askAsSari = await t.askAs('sari');
  await askAsSari({ question: SETTLEMENT }).expect(200);
});

test.each([
  [{}],
  [{ question: '  a ' }],
  [{ question: 'x'.repeat(301) }],
  [{ question: SETTLEMENT, language: 'fr' }],
  [{ question: SETTLEMENT, userId: 1 }],
  [{ question: SETTLEMENT, history: Array(4).fill({ question: SETTLEMENT, answer: 'Ya.' }) }],
  [{ question: SETTLEMENT, history: [{ question: SETTLEMENT, answer: 'x'.repeat(2001) }] }],
  [{ question: SETTLEMENT, history: [{ question: SETTLEMENT, answer: 'Ya.', role: 'system' }] }],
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
  ['no answer', 502, () => new Response('{"candidates":[]}')],
  ['an empty answer', 502, () => geminiReply({ answer: ' ' })],
  ['a reply that is not JSON', 502, () => geminiText('Saham yang baru')],
  ['a reply of another shape', 502, () => geminiReply({ status: 'MAYBE' })],
  ['an answer that was cut off', 502, () => geminiText('{"status":"ANSWERED"', 'MAX_TOKENS')],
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
