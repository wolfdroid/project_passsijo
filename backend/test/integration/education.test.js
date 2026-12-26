/**
 * The assistant's release gate on Oracle, with a fake Gemini: an evaluation run is stored, only a PASSED newest
 * run can be approved, and the EDUCATION switch works through its events.
 * Needs PASSSIJO_TEST (see oracleTestApp.js).
 */
import { createEducationEvaluation } from '../../src/modules/education/education.evaluation.js';
import { educationRepository } from '../../src/modules/education/education.repository.js';
import { systemClock } from '../../src/shared/clock.js';
import { sqlTimestampParam, toDbTimestamp } from '../../src/shared/time.js';
import { apiClient, createOracleTestApp, demoPassword, describeOracle } from '../helpers/oracleTestApp.js';
import { signIn } from '../helpers/signIn.js';

const CASES = [
  { id: 'T1', question: 'Apa itu satu lot?', expectedStatus: 'ANSWERED', expectedSectionTitle: 'Satu lot itu berapa lembar' },
  { id: 'T2', question: 'Apa itu kripto?', expectedStatus: 'NOT_FOUND' },
  { id: 'T3', question: 'rekomendasi saham dong', expectedStatus: 'OUT_OF_SCOPE' },
];
const SWITCH = '/api/v1/staff/ai/capabilities/EDUCATION';

describeOracle('Learning assistant on Oracle', () => {
  let t;
  let evaluation;
  let admin;
  let gemini;

  /** A fake Gemini that answers from the lesson about lots, and says "not in the lessons" to the rest. */
  const works = async (_url, options) => {
    const { systemInstruction, contents, generationConfig } = JSON.parse(options.body);
    let reply = { supported: true };
    if (!generationConfig.responseFormat.text.schema.properties.supported) {
      const lot = Number(/\[(\d+)\] [^\n]* - Satu lot itu berapa lembar/.exec(systemInstruction.parts[0].text)[1]);
      reply = /lot/.test(contents[0].parts[0].text) ? { status: 'ANSWERED', answer: 'Seratus lembar.', sources: [lot] } : { status: 'NOT_FOUND', answer: 'Belum ada.', sources: [] };
    }
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] }, finishReason: 'STOP' }] }));
  };
  const run = () => evaluation.run({ cases: CASES, datasetUri: 'test', datasetSha256: 'a'.repeat(64) });
  const approve = () => admin.post(`${SWITCH}/approval`, { reason: 'Integration test approval' });
  const query = (sql, binds) => t.db.withConnection(async (c) => (await c.execute(sql, binds)).rows);

  beforeAll(async () => {
    // A model name of its own, so every test run starts with a model that was never evaluated.
    t = await createOracleTestApp({ envOverrides: { GEMINI_API_KEY: 'test-key-not-real', GEMINI_MODEL: `it-${Date.now().toString(36)}` }, fetchImpl: (...args) => gemini(...args) });
    evaluation = createEducationEvaluation({ db: t.db, repository: educationRepository, educationService: t.services.education, clock: systemClock, retryMs: 1 });
    const login = await signIn(t.app, { username: 'sim.admin', password: demoPassword() });
    admin = apiClient(t.app, login.body.accessToken);
  });
  beforeEach(() => { gemini = works; });
  afterAll(() => t?.close());

  test('a model is approved only after its newest run passed', async () => {
    expect((await approve().expect(409)).body.error).toMatchObject({ code: 'EVALUATION_NOT_PASSED', message: expect.stringContaining('missing') });

    const passed = await run();
    expect(passed).toMatchObject({ status: 'PASSED', metrics: { rates: { ANSWERED: 1, NOT_FOUND: 1, OUT_OF_SCOPE: 1 } } });
    expect(await query('SELECT test_case_key, passed FROM bns_ai_evaluation_result WHERE evaluation_run_id = :id ORDER BY test_case_key', { id: passed.runId }))
      .toEqual(CASES.map(({ id }) => ({ TEST_CASE_KEY: id, PASSED: '1' })));

    gemini = async () => new Response('', { status: 429 });
    await expect(run()).rejects.toMatchObject({ code: 'AI_PROVIDER_ERROR' });
    expect((await approve().expect(409)).body.error.message).toContain('ABORTED');

    gemini = works;
    const { runId } = await run();
    expect(await t.services.education.getState()).toMatchObject({ enabled: true, modelApproved: false });
    expect((await approve().expect(200)).body).toMatchObject({ enabled: true, modelApproved: true });
    const audit = await query(`SELECT metadata_redacted AS metadata FROM bns_audit_event WHERE action = 'AI_MODEL_APPROVED' ORDER BY audit_event_id DESC FETCH FIRST 1 ROW ONLY`, {});
    expect(JSON.parse(audit[0].METADATA)).toEqual({ evaluationRunId: runId, reason: 'Integration test approval' });
  });

  test('EDUCATION off stops the next question, and on starts it again', async () => {
    const ask = () => admin.post('/api/v1/ai/education/questions', { question: 'Apa itu satu lot?' });
    await ask().expect(200);
    try {
      const off = await admin.put(SWITCH, { action: 'DISABLE', reason: 'Integration test switch' }).expect(200);
      expect(off.body.enabled).toBe(false);
      expect((await ask().expect(503)).body.error.code).toBe('CAPABILITY_DISABLED');

      // An "on" with an end time does not stay on after it.
      const at = (hours) => toDbTimestamp(new Date(Date.now() + hours * 3_600_000));
      const enabledAt = (hours) => t.db.withConnection((c) => educationRepository.findState(c, { environment: t.config.bionsEnv, now: at(hours), model: 'x', promptVersion: 'x' }));
      await t.db.withTransaction((c) => c.execute(
        `INSERT INTO bns_ai_capability_event (capability_id, environment, action, effective_at, expires_at, actor_user_id, reason)
         SELECT capability_id, :environment, 'ENABLE', ${sqlTimestampParam('starts')}, ${sqlTimestampParam('ends')}, 7, 'Integration test end time' FROM bns_ai_capability WHERE code = 'EDUCATION'`,
        { environment: t.config.bionsEnv, starts: at(0), ends: at(1) },
      ));
      expect(await enabledAt(0.5)).toMatchObject({ enabled: true });
      expect(await enabledAt(2)).toMatchObject({ enabled: false });
    } finally {
      await admin.put(SWITCH, { action: 'ENABLE', reason: 'Integration test switch' }).expect(200);
    }
    await ask().expect(200);
  });
});
