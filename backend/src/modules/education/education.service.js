/**
 * The chatbot: AI switch -> refusal check -> Gemini with every lesson -> response.
 * The chat is never logged or stored, and no user or account data is read.
 */
import { z } from 'zod';
import { AppError } from '../../shared/errors.js';
import { toResponse } from './education.mapper.js';
import { buildSystemInstruction, buildUserMessage } from './education.prompts.js';
import { isOutOfScope } from './education.rules.js';

const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
// Caps the cost of one answer. The model's thinking counts too, and Gemini Helium thinks at "high"
// unless told otherwise: that could use up the cap before the answer is written.
const MAX_OUTPUT_TOKENS = 4096;
const THINKING_LEVEL = 'low';
const MAX_SOURCES = 3;

// The same reply twice: what Gemini is told to send, and what is accepted from it.
const STATUSES = ['ANSWERED', 'NOT_FOUND', 'OUT_OF_SCOPE'];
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

/** `reason` goes to the log only; the client always gets the same safe message. */
function providerError(status, reason) {
  const error = new AppError(status, 'AI_PROVIDER_ERROR', 'The AI service cannot answer right now. Please try again later.');
  return Object.assign(error, { reason });
}

export function createEducationService({ db, serviceControls, config, lessons, logger, fetchImpl = fetch }) {
  async function generate({ question, language, history }) {
    const { apiKey, model, timeoutMs } = config.gemini;
    if (!apiKey) throw providerError(503, 'GEMINI_API_KEY_MISSING');

    let response;
    let payload;
    try {
      response = await fetchImpl(`${GEMINI_BASE_URL}/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        // The key goes in a header, never in the URL.
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: buildSystemInstruction({ language, lessons }) }] },
          contents: [{ role: 'user', parts: [{ text: buildUserMessage({ question, history }) }] }],
          generationConfig: {
            maxOutputTokens: MAX_OUTPUT_TOKENS,
            thinkingConfig: { thinkingLevel: THINKING_LEVEL },
            responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema: REPLY_FORMAT } },
          },
          // Paid projects made since October 2026 otherwise keep every question and answer for 55 days.
          store: false,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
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
      return replySchema.parse(JSON.parse(text));
    } catch {
      throw providerError(502, 'BAD_REPLY');
    }
  }

  async function answerQuestion({ question, language, history }) {
    await db.withConnection((connection) => serviceControls.assertEnabled(connection, 'AI'));
    if (isOutOfScope(question)) return toResponse({ status: 'OUT_OF_SCOPE', language });

    const { status, answer, sources } = await generate({ question, language, history });
    if (status !== 'ANSWERED') return toResponse({ status, language });
    if (!answer.trim()) throw providerError(502, 'EMPTY_ANSWER');

    const used = [...new Set(sources)].map((number) => lessons[number - 1]).filter(Boolean).slice(0, MAX_SOURCES);
    // An answer that names no lesson was not taken from the lessons.
    if (used.length === 0) return toResponse({ status: 'NOT_FOUND', language });
    return toResponse({ status, language, answer: answer.trim(), lessons: used });
  }

  return {
    maxQuestionChars: config.education.maxQuestionChars,

    async ask({ question, language, history, requestId }) {
      const started = performance.now();
      const log = (fields) =>
        logger.info({ event: 'education_question', requestId, ...fields, durationMs: Math.round(performance.now() - started) });
      try {
        const result = await answerQuestion({ question, language, history });
        log({ outcome: result.status, sourceCount: result.citations.length });
        return result;
      } catch (error) {
        log({ outcome: 'ERROR', reason: error.reason ?? error.code });
        throw error;
      }
    },

    logInvalidInput(requestId) {
      logger.info({ event: 'education_question', requestId, outcome: 'INVALID_INPUT', durationMs: 0 });
    },
  };
}
