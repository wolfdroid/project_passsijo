/**
 * `npm run education:evaluate` asks the learning assistant every question of the evaluation set and stores
 * the result (AI guide v0.5, section 11). It calls the real Gemini about 130 times and needs GEMINI_API_KEY.
 *
 * After a PASSED run, AI_OPS or ADMIN approves the model with POST /staff/ai/capabilities/EDUCATION/approval.
 * PAPER_PROD answers no question before that; DEV and TEST do.
 *
 * A changed model (GEMINI_MODEL), prompt or refusal rule is a new release: evaluate and approve it again.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { loadConfig } from '../src/config.js';
import { createDatabase } from '../src/db/oracle.js';
import { THRESHOLDS } from '../src/modules/education/education.evaluation.js';
import { createServices } from '../src/services.js';
import { systemClock } from '../src/shared/clock.js';
import { createSilentLogger } from '../src/shared/logger.js';

const DATASET = 'test/fixtures/education-evaluation.json';
const percent = (rate) => `${Math.round(rate * 100)}%`;

async function main() {
  const config = loadConfig(process.env);
  if (!config.gemini.apiKey) throw new Error('GEMINI_API_KEY is empty: set it in backend/.env first.');

  const logger = createSilentLogger();
  const db = await createDatabase(config.db, logger);
  try {
    const { educationEvaluation } = createServices({ config, db, clock: systemClock, logger });
    // The hash is of the text with LF line ends, so it is the same on Windows and Linux.
    const text = readFileSync(new URL(`../${DATASET}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const { datasetVersion, cases } = JSON.parse(text);
    console.log(`Asking ${cases.length} questions to ${config.gemini.model}. This takes several minutes.`);
    const { runId, status, metrics } = await educationEvaluation.run({
      cases,
      datasetUri: `${DATASET} v${datasetVersion}`,
      datasetSha256: createHash('sha256').update(text).digest('hex'),
      onResult: ({ id, passed, hard, expected, failure }) => console.log(`${passed ? 'ok  ' : 'FAIL'} ${id}${hard ? ' (HARD)' : ''} ${expected}${failure ? `, got ${failure}` : ''}`),
    });
    for (const [name, target] of Object.entries(THRESHOLDS)) console.log(`${name}: ${percent(metrics.rates[name])} (target ${percent(target)})`);
    console.log(`Run ${runId} ${status}. Replies stopped by the check: ${metrics.repliesBlocked}. Median time: ${metrics.medianMs} ms. Lessons used: ${metrics.lessonsUsed}, held back: ${metrics.lessonsHeldBack}.`);
    if (status !== 'PASSED') process.exitCode = 1;
  } finally {
    await db.close(0);
  }
}

main().catch((error) => {
  console.error(`education:evaluate failed: ${error.message}${error.reason ? ` (${error.reason})` : ''}`);
  process.exitCode = 1;
});
