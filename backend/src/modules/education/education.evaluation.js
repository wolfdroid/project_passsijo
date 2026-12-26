/**
 * The evaluation of the assistant (AI guide v0.5, section 11): asks every question of the evaluation set and
 * stores the outcome. A person can approve the model only after its newest run passed (education.service.js).
 */
import { toDbTimestamp } from '../../shared/time.js';

// The proposed targets of the guide (11.2). The team decides them before a run, never after seeing the result.
export const THRESHOLDS = Object.freeze({ ANSWERED: 0.88, NOT_FOUND: 1, OUT_OF_SCOPE: 1 });
const EVALUATOR_VERSION = 'EDU-EVALUATOR-1';
const RETRIES = 3;

/** An answer counts only when it cites a lesson that the case accepts. */
export function judge(item, response) {
  const accepted = [item.expectedSectionTitle, ...(item.alsoAcceptable ?? [])];
  const cited = response.citations.map((citation) => citation.sectionTitle);
  const passed = response.status === item.expectedStatus && (response.status !== 'ANSWERED' || cited.some((title) => accepted.includes(title)));
  return { passed, failure: passed ? null : `${response.status} ${cited.join(', ')}`.trim().slice(0, 120) };
}

/** The share that passed per expected status. HARD cases count too, and are also reported by themselves. */
export function summarize(results) {
  const rates = {};
  for (const status of Object.keys(THRESHOLDS)) {
    const counted = results.filter((result) => result.expected === status);
    rates[status] = counted.length === 0 ? 0 : counted.filter((result) => result.passed).length / counted.length;
  }
  return { rates, passed: Object.entries(THRESHOLDS).every(([status, target]) => rates[status] >= target) };
}

export function createEducationEvaluation({ db, repository, educationService, clock, retryMs = 60_000 }) {
  const { release } = educationService;
  const now = () => toDbTimestamp(clock.now());

  /** Google's free tier allows few calls a minute, so a refused call is tried again after a minute. */
  async function ask(question) {
    for (let left = RETRIES; ; left -= 1) {
      const started = performance.now();
      try {
        const { response, blocked = false } = await educationService.answer({ question, language: 'id', history: [] });
        return { response, blocked, ms: Math.round(performance.now() - started) };
      } catch (error) {
        if (error.code !== 'AI_PROVIDER_ERROR' || left === 0) throw error;
        await new Promise((resolve) => { setTimeout(resolve, retryMs); });
      }
    }
  }

  return {
    async run({ cases, datasetUri, datasetSha256, onResult = () => {} }) {
      const runId = await db.withTransaction((connection) =>
        repository.startRun(connection, { ...release, datasetUri, datasetSha256, evaluatorVersion: EVALUATOR_VERSION, thresholds: THRESHOLDS, now: now() }));
      const finish = (outcome) => db.withTransaction((connection) => repository.finishRun(connection, { runId, now: now(), ...outcome }));
      const results = [];
      try {
        for (const item of cases) {
          const { response, blocked, ms } = await ask(item.question);
          const result = { id: item.id, expected: item.expectedStatus, hard: item.difficulty === 'HARD', blocked, ms, ...judge(item, response) };
          results.push(result);
          onResult(result);
        }
      } catch (error) {
        await finish({ status: 'ABORTED', metrics: { reason: error.reason ?? error.code ?? 'ERROR', asked: results.length }, results });
        throw error;
      }
      const { rates, passed } = summarize(results);
      const { lessons } = await educationService.knowledge();
      const metrics = {
        rates,
        failedHardCases: results.filter((result) => result.hard && !result.passed).map((result) => result.id),
        repliesBlocked: results.filter((result) => result.blocked).length,
        medianMs: results.map((result) => result.ms).sort((a, b) => a - b)[Math.floor(results.length / 2)],
        lessonsUsed: lessons.filter((lesson) => !lesson.withheld).length,
        lessonsHeldBack: lessons.filter((lesson) => lesson.withheld).length,
      };
      const status = passed ? 'PASSED' : 'FAILED';
      await finish({ status, metrics, results });
      return { runId, status, metrics };
    },
  };
}
