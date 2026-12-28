/**
 * The chatbot: AI and EDUCATION switches -> limits per user -> refusal check -> Gemini with every usable lesson -> a second Gemini call
 * that checks the reply against the lessons it named -> response.
 * Lessons are BIONS's own (education-content/) and the ones research publishers published. They are
 * read for every question, so a withdrawn lesson is gone from the next answer on.
 * The chat is never logged or stored, and no user or account data is read.
 */
import { createHash } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { z } from 'zod';
import { AppError, conflict, serviceUnavailable } from '../../shared/errors.js';
import { toDbTimestamp } from '../../shared/time.js';
import { createQuestionLimiter } from './education.limiter.js';
import { toResponse } from './education.mapper.js';
import { buildCheckMessage, buildSystemInstruction, buildUserMessage, CHECK_INSTRUCTION } from './education.prompts.js';
import { gateLessons, isOutOfScope, lessonSize, MAX_KNOWLEDGE_CHARS, REFUSAL_PATTERNS, TRUSTED_HOSTS } from './education.rules.js';

const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
// Caps the cost of one answer. The model's thinking counts too, and Gemini Helium thinks at "high"
// unless told otherwise: that could use up the cap before the answer is written.
const MAX_OUTPUT_TOKENS = 4096;
const THINKING_LEVEL = 'low';
const MAX_SOURCES = 3;
const BUSY_RETRIES = 2;
const BUSY_WAIT_MS = 1000;

// The same reply twice: what Gemini is told to send, and what is accepted from it.
const STATUSES = ['ANSWERED', 'CHAT', 'NOT_FOUND', 'OUT_OF_SCOPE'];
const REPLY_FORMAT = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: STATUSES },
    answer: { type: 'string' },
    sources: { type: 'array', items: { type: 'integer' }, maxItems: MAX_SOURCES },
  },
  required: ['status', 'answer', 'sources'],
};
const replySchema = z.object({ status: z.enum(STATUSES), answer: z.string(), sources: z.array(z.number().int()) });
const CHECK_FORMAT = { type: 'object', properties: { supported: { type: 'boolean' } }, required: ['supported'] };
const checkSchema = z.object({ supported: z.boolean() });

/** Who may switch EDUCATION on or off and approve a model (guide 10.4). */
export const CAPABILITY_ROLES = Object.freeze(['AI_OPS', 'ADMIN']);

// Made from the rules themselves, so a changed prompt can never run on the approval of the old one.
const PROMPT_VERSION = `EDU-${createHash('sha256')
  .update(JSON.stringify([buildSystemInstruction({ language: 'id', lessons: [] }), buildSystemInstruction({ language: 'en', lessons: [] }), CHECK_INSTRUCTION, THINKING_LEVEL, REFUSAL_PATTERNS]))
  .digest('hex')
  .slice(0, 12)}`;

/** `reason` goes to the log only; the client always gets the same safe message. */
function providerError(status, reason) {
  const error = new AppError(status, 'AI_PROVIDER_ERROR', 'The AI service cannot answer right now. Please try again later.');
  return Object.assign(error, { reason });
}

export function createEducationService({ db, repository, serviceControls, researchRepository, auditRepository, config, clock, lessons: ownLessons, logger, fetchImpl = fetch }) {
  const environment = config.bionsEnv;
  const release = Object.freeze({ model: config.gemini.model, promptVersion: PROMPT_VERSION });
  const limited = createQuestionLimiter({ perDay: config.education.dailyLimit, perDayTotal: config.education.totalDailyLimit, atOnce: config.education.concurrentLimit, clock });
  const readState = async (connection) => ({
    code: 'EDUCATION',
    ...(await repository.findState(connection, { environment, now: toDbTimestamp(clock.now()), ...release })),
    ...release,
  });

  /** Read for every question, never cached, so a switch works at once. */
  async function assertOpen(connection) {
    await serviceControls.assertEnabled(connection, 'AI');
    const { enabled, modelApproved } = await readState(connection);
    let reason = null;
    if (!enabled) reason = 'SWITCHED_OFF';
    // Without a key no question gets an answer, today or tomorrow: "try again later" would be wrong.
    else if (!config.gemini.apiKey) reason = 'GEMINI_API_KEY_MISSING';
    // DEV and TEST may try a model before its approval: it has to run somewhere to be evaluated.
    else if (environment === 'PAPER_PROD' && !modelApproved) reason = 'MODEL_NOT_APPROVED';
    if (reason) throw Object.assign(serviceUnavailable('CAPABILITY_DISABLED', 'The learning assistant is switched off for now. Please try again later.'), { reason });
  }

  const gatedLessons = async (connection) => gateLessons([...ownLessons, ...(await researchRepository.listPublishedLessons(connection))]);

  async function callGemini({ instruction, message, format, schema, signal }) {
    const { apiKey, model } = config.gemini;

    let response;
    let payload;
    try {
      const send = () => fetchImpl(`${GEMINI_BASE_URL}/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        // The key goes in a header, never in the URL.
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: instruction }] },
          contents: [{ role: 'user', parts: [{ text: message }] }],
          generationConfig: {
            maxOutputTokens: MAX_OUTPUT_TOKENS,
            thinkingConfig: { thinkingLevel: THINKING_LEVEL },
            responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema: format } },
          },
          // Paid projects made since October 2026 otherwise keep every question and answer for 55 days.
          store: false,
        }),
        signal,
      });
      response = await send();
      // Busy at Google, which often passes in a moment. The deadline of the question ends the waiting too.
      for (let left = BUSY_RETRIES; response.status === 503 && left > 0; left -= 1) {
        await setTimeout(BUSY_WAIT_MS, undefined, { signal });
        response = await send();
      }
      if (response.ok) payload = await response.json();
    } catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      throw providerError(timedOut ? 503 : 502, timedOut ? 'TIMEOUT' : 'NETWORK_OR_BAD_BODY');
    }
    if (!response.ok) throw providerError(response.status === 429 ? 503 : 502, `HTTP_${response.status}`);

    // Anything but STOP is cut off or blocked: half an answer must not look like a whole one.
    const candidate = payload?.candidates?.[0];
    if (candidate?.finishReason !== 'STOP') throw providerError(502, `FINISH_${candidate?.finishReason ?? 'NONE'}`);

    const text = (candidate.content?.parts ?? [])
      .filter((part) => !part.thought)
      .map((part) => part.text ?? '')
      .join('');
    try {
      return schema.parse(JSON.parse(text));
    } catch {
      throw providerError(502, 'BAD_REPLY');
    }
  }

  async function answerQuestion({ question, language, history }) {
    const gated = await db.withConnection(gatedLessons);
    if (isOutOfScope(question)) return { response: toResponse({ status: 'OUT_OF_SCOPE', language }) };

    const lessons = gated.filter((item) => !item.withheld).map((item) => item.lesson);
    // One deadline for both calls: the web app stops waiting after 30 seconds.
    const signal = AbortSignal.timeout(config.gemini.timeoutMs);
    const reply = await callGemini({
      instruction: buildSystemInstruction({ language, lessons }),
      message: buildUserMessage({ question, history }),
      format: REPLY_FORMAT,
      schema: replySchema,
      signal,
    });
    const { status } = reply;
    const answer = reply.answer.trim();
    if (!answer) throw providerError(502, 'EMPTY_ANSWER');

    const used = status === 'ANSWERED' ? [...new Set(reply.sources)].map((number) => lessons[number - 1]).filter(Boolean).slice(0, MAX_SOURCES) : [];
    // Nothing Gemini wrote is shown unless it names its lessons (an answer) and passes the check (any reply).
    const refused = { response: toResponse({ status: status === 'OUT_OF_SCOPE' ? status : 'NOT_FOUND', language }), blocked: true };
    if (status === 'ANSWERED' && used.length === 0) return refused;
    const { supported } = await callGemini({
      instruction: CHECK_INSTRUCTION,
      message: buildCheckMessage({ question, history, answer, used, lessons }),
      format: CHECK_FORMAT,
      schema: checkSchema,
      signal,
    });
    return supported ? { response: toResponse({ status, language, answer, lessons: used }) } : refused;
  }

  return {
    maxQuestionChars: config.education.maxQuestionChars,
    release,

    /** For the evaluation only: without the switches, the limits and the log. */
    answer: answerQuestion,

    async ask({ userId, question, language, history, requestId }) {
      const started = performance.now();
      const log = (fields) =>
        logger.info({ event: 'education_question', requestId, ...fields, durationMs: Math.round(performance.now() - started) });
      try {
        // Before the limits: a question asked while the assistant is off does not use up the user's day.
        await db.withConnection(assertOpen);
        const { response, blocked = false } = await limited(userId, () => answerQuestion({ question, language, history }));
        log({ outcome: response.status, sourceCount: response.citations.length, blocked });
        return response;
      } catch (error) {
        log({ outcome: 'ERROR', reason: error.reason ?? error.code });
        throw error;
      }
    },

    /** For staff: every lesson, which ones the assistant uses, and why the others are held back. */
    async knowledge() {
      const gated = await db.withConnection(gatedLessons);
      return {
        usedChars: gated.filter((item) => !item.withheld).reduce((sum, item) => sum + lessonSize(item.lesson), 0),
        maxChars: MAX_KNOWLEDGE_CHARS,
        trustedHosts: TRUSTED_HOSTS,
        lessons: gated.map(({ lesson, withheld }) => ({
          sectionTitle: lesson.sectionTitle,
          documentTitle: lesson.documentTitle,
          documentId: lesson.documentId ?? null,
          publisher: lesson.publisher,
          sourceUrl: lesson.canonicalUrl,
          versionNo: lesson.versionNo,
          publishedAt: lesson.publishedAt ?? null,
          withheld,
        })),
      };
    },

    getState: () => db.withConnection(readState),

    switchCapability({ actorUserId, action, reason, requestId }) {
      return db.withTransaction(async (connection) => {
        const now = toDbTimestamp(clock.now());
        const before = await readState(connection);
        await repository.addCapabilityEvent(connection, { environment, action, now, actorUserId, reason });
        await auditRepository.addEvent(connection, {
          actorUserId,
          action: 'AI_CAPABILITY_CHANGED',
          resourceType: 'ai_capability',
          resourceKey: `${environment}:EDUCATION`,
          correlationId: requestId,
          occurredAt: now,
          metadata: { enabledBefore: before.enabled, action, reason },
        });
        return readState(connection);
      });
    },

    /** The reviewer's decision. Only the newest run counts, so a later failure cannot be passed over. */
    approveModel({ actorUserId, reason, requestId }) {
      return db.withTransaction(async (connection) => {
        const run = await repository.findNewestRun(connection, release);
        if (run?.status !== 'PASSED') throw conflict('EVALUATION_NOT_PASSED', `The newest evaluation of this model is ${run?.status ?? 'missing'}; only a PASSED one can be approved.`);
        await repository.approveRelease(connection, { ...release, runId: run.runId });
        await auditRepository.addEvent(connection, {
          actorUserId,
          action: 'AI_MODEL_APPROVED',
          resourceType: 'ai_model_release',
          resourceKey: `${release.model}:${release.promptVersion}`,
          correlationId: requestId,
          occurredAt: toDbTimestamp(clock.now()),
          metadata: { evaluationRunId: run.runId, reason },
        });
        return readState(connection);
      });
    },

    logInvalidInput(requestId) {
      logger.info({ event: 'education_question', requestId, outcome: 'INVALID_INPUT', durationMs: 0 });
    },
  };
}
