/** The education assistant and its knowledge overview, with a fake Gemini: no test calls the real service. */
import request from 'supertest';
import { loadLessons } from '../../src/modules/education/education.lessons.js';
import { createEducationService } from '../../src/modules/education/education.service.js';
import { createLogger } from '../../src/shared/logger.js';
import { buildTestApp, DEMO_PASSWORD } from '../helpers/buildTestApp.js';
import { signIn } from '../helpers/signIn.js';

const URL_PATH = '/api/v1/ai/education/questions';
const KEY = 'test-key-not-real';
const geminiText = (text, finishReason = 'STOP') => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason }] }));
const geminiReply = (changes) => geminiText(JSON.stringify({ status: 'ANSWERED', answer: 'Jawaban.', sources: [1], ...changes }));

/** `calls` are the questions Gemini got, `checks` the replies it was asked to check. */
async function setup({ reply = () => geminiReply(), check = () => geminiText('{"supported":true}'), env = { GEMINI_API_KEY: KEY } } = {}) {
  const calls = [];
  const checks = [];
  const lines = [];
  const fetchImpl = async (url, options) => {
    const sent = JSON.parse(options.body);
    if (sent.generationConfig.responseFormat.text.schema.properties.supported) {
      checks.push(JSON.parse(sent.contents[0].parts[0].text));
      return check();
    }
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
  return { ...t, ask, askAs, calls, checks, lines, logged };
}

const SETTLEMENT = 'Kenapa saham yang baru dibeli belum bisa dijual?';

test('needs a sign-in', async () => {
  const { app } = await buildTestApp();
  await request(app).post(URL_PATH).send({ question: SETTLEMENT }).expect(401);
});

test('ANSWERED: Gemini gets every usable lesson and names the ones it used, the server writes the citations', async () => {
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
  const instruction = sent.systemInstruction.parts[0].text;
  for (const lesson of loadLessons()) expect(instruction).toContain(lesson.body);
  expect(JSON.parse(sent.contents[0].parts[0].text)).toEqual({ history: [], question: SETTLEMENT });
  expect(t.logged()).toEqual([expect.objectContaining({ outcome: 'ANSWERED', sourceCount: 2, blocked: false })]);
});

test('small talk and an honest "I cannot answer that" are shown as Gemini wrote them, without citations', async () => {
  for (const status of ['CHAT', 'NOT_FOUND', 'OUT_OF_SCOPE']) {
    const t = await setup({ reply: () => geminiReply({ status, answer: 'Halo! Mau belajar apa?' }) });
    const res = await t.ask({ question: 'hi' }).expect(200);
    expect(res.body).toMatchObject({ status, answer: 'Halo! Mau belajar apa?', citations: [] });
    expect(res.body.notice).toMatch(/^Aku asisten AI/);
    // No lesson was named, so any fact in the reply fails the check.
    expect(t.checks).toEqual([expect.objectContaining({ answer: 'Halo! Mau belajar apa?', lessons: [] })]);
  }
});

test('the check sees the questions, the reply and only the lessons it named', async () => {
  const t = await setup({ reply: () => geminiReply({ sources: [2] }) });
  await t.ask({ question: 'kalau 5 lot?', history: [{ question: 'Apa itu lot?', answer: 'Seratus lembar.' }] }).expect(200);
  expect(t.checks).toHaveLength(1);
  expect(t.checks[0]).toMatchObject({ questions: ['Apa itu lot?', 'kalau 5 lot?'], answer: 'Jawaban.', lessons: [{ title: 'Satu lot itu berapa lembar' }] });
  expect(t.checks[0].topics).toContain('Apa itu simulator BIONS');
});

test.each([
  ['ANSWERED', 'NOT_FOUND'],
  ['CHAT', 'NOT_FOUND'],
  ['NOT_FOUND', 'NOT_FOUND'],
  ['OUT_OF_SCOPE', 'OUT_OF_SCOPE'],
])('a reply (%s) with something outside the lessons is held back: %s without a word of it', async (status, shown) => {
  const t = await setup({ reply: () => geminiReply({ status, answer: 'ABCD pasti naik.' }), check: () => geminiText('{"supported":false}') });
  const res = await t.ask({ question: SETTLEMENT }).expect(200);
  expect(res.body).toMatchObject({ status: shown, answer: null, citations: [] });
  expect(t.logged()).toEqual([expect.objectContaining({ outcome: shown, blocked: true })]);
});

test('no answer is shown when the check itself fails', async () => {
  const t = await setup({ check: () => new Response('', { status: 500 }) });
  const res = await t.ask({ question: SETTLEMENT }).expect(502);
  expect(JSON.stringify(res.body)).not.toContain('Jawaban.');
});

const PUBLISHED = {
  sourceCode: 'RESEARCH_70', documentId: 70, documentTitle: 'Mengenal Reksa Dana', publisher: 'OJK', canonicalUrl: 'https://sikapiuangmu.ojk.go.id/reksa-dana',
  versionNo: 2, publishedAt: '2026-12-01T03:00:00.000Z', sectionTitle: 'Reksa dana syariah', body: 'Dikelola menurut prinsip syariah.',
};

test('a lesson that research publishers published is used and cited, and is gone after a withdrawal', async () => {
  const t = await setup({ reply: () => geminiReply({ sources: [loadLessons().length + 1] }) });
  t.store.data.publishedLessons = [PUBLISHED, { ...PUBLISHED, documentId: 71, canonicalUrl: 'https://ojk.go.id.example.com/x', body: 'Dari blog.' }];
  const res = await t.ask({ question: 'apa itu reksa dana syariah' }).expect(200);
  expect(res.body.citations).toEqual([expect.objectContaining({ sourceCode: 'RESEARCH_70', sectionTitle: 'Reksa dana syariah', sourceUrl: PUBLISHED.canonicalUrl })]);
  expect(t.calls[0].options.body).not.toContain('Dari blog.');

  t.store.data.publishedLessons = [];
  expect((await t.ask({ question: 'apa itu reksa dana syariah' }).expect(200)).body.status).toBe('NOT_FOUND');
  expect(t.calls[1].options.body).not.toContain(PUBLISHED.body);
});

test('GET /staff/ai/knowledge: research publishers see every lesson, the limit and why some are held back', async () => {
  const t = await setup();
  t.store.data.publishedLessons = [{ ...PUBLISHED, documentId: 71, documentTitle: 'Dari blog', canonicalUrl: null }, PUBLISHED];
  const get = async (username) => {
    const login = await signIn(t.app, { username, password: DEMO_PASSWORD });
    return request(t.app).get('/api/v1/staff/ai/knowledge').set('Authorization', `Bearer ${login.body.accessToken}`);
  };
  expect((await get('budi')).body.error.code).toBe('STAFF_ONLY');
  expect((await get('admin')).body.error.code).toBe('ROLE_REQUIRED');
  t.store.data.roleGrants.push({ userId: 3, code: 'RESEARCH_PUBLISHER', validFrom: '2026-01-01T00:00:00.000Z', expiresAt: null, revokedAt: null });

  const res = await get('admin');
  expect(res.status).toBe(200);
  expect(res.body).toMatchObject({ maxChars: 120_000, trustedHosts: expect.arrayContaining(['ojk.go.id', 'idx.co.id']) });
  expect(res.body.usedChars).toBeGreaterThan(1000);
  const { lessons } = res.body;
  // Every lesson that ships with BIONS has its official source and fits.
  expect(lessons.filter((lesson) => lesson.withheld).map((lesson) => [lesson.documentTitle, lesson.withheld])).toEqual([['Dari blog', 'NO_TRUSTED_SOURCE']]);
  expect(lessons.at(-1)).toEqual({
    sectionTitle: 'Reksa dana syariah', documentTitle: 'Mengenal Reksa Dana', documentId: 70, publisher: 'OJK', sourceUrl: PUBLISHED.canonicalUrl,
    versionNo: 2, publishedAt: PUBLISHED.publishedAt, withheld: null,
  });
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
  ['names no lesson', []],
  ['names a lesson that does not exist', [999]],
])('NOT_FOUND without an answer when the answer %s', async (_when, sources) => {
  const t = await setup({ reply: () => geminiReply({ sources }) });
  const res = await t.ask({ question: 'apa itu saham syariah' }).expect(200);
  expect(res.body).toMatchObject({ status: 'NOT_FOUND', answer: null, citations: [] });
  expect(t.checks).toHaveLength(0);
});

test('503 SERVICE_PAUSED while staff switched the AI service off, without calling Gemini', async () => {
  const t = await setup();
  t.store.data.serviceEvents = [{ serviceCode: 'AI', action: 'DISABLE', effectiveAt: '2026-12-01T00:00:00.000Z', expiresAt: null, reason: 'incident' }];
  const res = await t.ask({ question: SETTLEMENT }).expect(503);
  expect(res.body.error.code).toBe('SERVICE_PAUSED');
  expect(t.calls).toHaveLength(0);
});

test('503 CAPABILITY_DISABLED while EDUCATION is off, without calling Gemini or using up the day', async () => {
  const t = await setup({ env: { GEMINI_API_KEY: KEY, EDUCATION_DAILY_LIMIT: '1' } });
  t.store.data.educationState.enabled = false;
  const res = await t.ask({ question: SETTLEMENT }).expect(503);
  expect(res.body.error.code).toBe('CAPABILITY_DISABLED');
  expect(t.calls).toHaveLength(0);
  expect(t.logged()).toEqual([expect.objectContaining({ outcome: 'ERROR', reason: 'SWITCHED_OFF' })]);
  t.store.data.educationState.enabled = true;
  await t.ask({ question: SETTLEMENT }).expect(200);
});

test('PAPER_PROD answers only with an approved model', async () => {
  const t = await buildTestApp();
  const service = createEducationService({
    db: t.db,
    repository: { findState: async () => ({ ...t.store.data.educationState }) },
    serviceControls: { assertEnabled: async () => {} },
    researchRepository: { listPublishedLessons: async () => [] },
    config: { ...t.config, bionsEnv: 'PAPER_PROD', gemini: { ...t.config.gemini, apiKey: KEY } },
    clock: t.clock,
    lessons: loadLessons(),
    logger: { info: () => {} },
  });
  const ask = () => service.ask({ userId: 1, question: 'rekomendasi saham dong', language: 'id', history: [] });
  await expect(ask()).rejects.toMatchObject({ code: 'CAPABILITY_DISABLED', reason: 'MODEL_NOT_APPROVED' });
  t.store.data.educationState.modelApproved = true;
  await expect(ask()).resolves.toMatchObject({ status: 'OUT_OF_SCOPE' });
});

test('an admin reads and changes the EDUCATION switch; a customer cannot', async () => {
  const t = await setup();
  const url = '/api/v1/staff/ai/capabilities';
  const clientOf = async (username) => {
    const login = await signIn(t.app, { username, password: DEMO_PASSWORD });
    return (method, path) => request(t.app)[method](path).set('Authorization', `Bearer ${login.body.accessToken}`);
  };
  const asStaff = await clientOf('admin');
  const off = { action: 'DISABLE', reason: 'Wrong answers about fees' };
  expect((await asStaff('get', url).expect(200)).body.data).toEqual([{ code: 'EDUCATION', enabled: true, modelApproved: false, model: 'gemini-helium', promptVersion: expect.stringMatching(/^EDU-[0-9a-f]{12}$/) }]);
  await asStaff('put', `${url}/EDUCATION`).send({ action: 'DISABLE', reason: 'short' }).expect(400);
  await asStaff('put', `${url}/PORTFOLIO_EXPLANATION`).send(off).expect(400);
  expect((await asStaff('put', `${url}/EDUCATION`).send(off).expect(200)).body).toMatchObject({ code: 'EDUCATION', enabled: false });
  expect(t.store.data.auditEvents.at(-1)).toMatchObject({ action: 'AI_CAPABILITY_CHANGED', metadata: { enabledBefore: true, ...off } });
  await t.ask({ question: SETTLEMENT }).expect(503);
  await (await clientOf('budi'))('put', `${url}/EDUCATION`).send(off).expect(403);
});

test('429 TOO_MANY_QUESTIONS after the daily limit, per user, and an invalid question does not count', async () => {
  const t = await setup({ env: { GEMINI_API_KEY: KEY, EDUCATION_DAILY_LIMIT: '2' } });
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

test('a busy Google (503) is asked again; a rate limit is not', async () => {
  const replies = [new Response('', { status: 503 }), geminiReply()];
  const busy = await setup({ reply: () => replies.shift() });
  expect((await busy.ask({ question: SETTLEMENT }).expect(200)).body.status).toBe('ANSWERED');
  expect(busy.calls).toHaveLength(2);
  const limited = await setup({ reply: () => new Response('', { status: 429 }) });
  await limited.ask({ question: SETTLEMENT }).expect(503);
  expect(limited.calls).toHaveLength(1);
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

test('without GEMINI_API_KEY the API runs, and the assistant is off: CAPABILITY_DISABLED, never the daily limit', async () => {
  const t = await setup({ env: { EDUCATION_DAILY_LIMIT: '1' } });
  for (let i = 0; i < 2; i += 1) expect((await t.ask({ question: SETTLEMENT }).expect(503)).body.error.code).toBe('CAPABILITY_DISABLED');
  expect(t.calls).toHaveLength(0);
  expect(t.logged()[0]).toMatchObject({ outcome: 'ERROR', reason: 'GEMINI_API_KEY_MISSING' });
});
