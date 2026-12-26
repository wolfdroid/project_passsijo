import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.EXPO_PUBLIC_API_BASE_URL = 'http://api.test';
const { useAuthStore } = await import('../src/store/useAuthStore.js');
const { useAssistantStore } = await import('../src/store/useAssistantStore.js');
const { askQuestion } = await import('../src/services/educationService.js');

const realFetch = globalThis.fetch;
let calls;
let reply;
const source = {
  rank: 1, sourceCode: 'X', documentTitle: 'Aturan', sectionTitle: 'Lot', publisher: null, versionNo: 1,
  excerpt: '1 lot = 100 lembar.', truncated: false, sourceUrl: 'javascript:alert(1)',
};
const good = { status: 'ANSWERED', answer: 'a'.repeat(2500), citations: [source], notice: 'Untuk belajar.' };

beforeEach(() => {
  calls = [];
  reply = () => [200, good];
  useAuthStore.setState({ status: 'signedIn', accessToken: 'tok', user: { userId: 1, username: 'sim.budi' } });
  useAssistantStore.getState().reset();
  globalThis.fetch = async (url, init) => {
    calls.push(JSON.parse(init.body));
    const [status, body] = await reply(init);
    return new Response(JSON.stringify(body), { status });
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

test('a question brings the last three answers, shortened; only https becomes a link', async () => {
  const { ask } = useAssistantStore.getState();
  for (const question of ['q1', 'q2', 'q3', 'q4', 'q5']) assert.equal(await ask(question), true);
  assert.deepEqual(calls[4].history.map((turn) => turn.question), ['q2', 'q3', 'q4']);
  assert.equal(calls[4].history[0].answer.length, 2000);
  assert.equal(calls[4].language, 'id');
  assert.equal(useAssistantStore.getState().turns[0].answer.citations[0].sourceUrl, null);
});

test('an answer without its sources is refused', async () => {
  reply = () => [200, { ...good, citations: [] }];
  await assert.rejects(askQuestion({ question: 'q1', language: 'id', history: [] }), { code: 'INVALID_RESPONSE' });
});

test('one question at a time, and a failed one stays out of the history', async () => {
  reply = () => [429, { error: { code: 'TOO_MANY_QUESTIONS' } }];
  const first = useAssistantStore.getState().ask('q1');
  assert.equal(await useAssistantStore.getState().ask('q2'), false);
  assert.equal(await first, false);
  assert.equal(calls.length, 1);
  assert.equal(useAssistantStore.getState().turns[0].error.code, 'TOO_MANY_QUESTIONS');
  reply = () => [200, good];
  await useAssistantStore.getState().ask('q3');
  assert.deepEqual(calls[1].history, []);
});

test('signing out clears the conversation and ignores a late answer', async () => {
  let release;
  reply = () => new Promise((resolve) => { release = () => resolve([200, good]); });
  const pending = useAssistantStore.getState().ask('q1');
  await new Promise(setImmediate);
  useAuthStore.setState({ status: 'signedOut', accessToken: null, user: null });
  release();
  await pending;
  assert.deepEqual(useAssistantStore.getState().turns, []);
  assert.equal(useAssistantStore.getState().isAsking, false);
});
