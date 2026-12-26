/**
 * The RAG pipeline: AI switch -> refusal check -> terms -> retrieval -> Gemini -> response.
 * The question is never logged or stored, and no user or account data is read.
 */
import { AppError } from '../../shared/errors.js';
import { toResponse } from './education.mapper.js';
import { buildSystemInstruction, buildUserPrompt } from './education.prompts.js';
import { isOutOfScope, termGroups } from './education.rules.js';

const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
// Caps the cost of one answer. A thinking model spends part of it before it writes.
const MAX_OUTPUT_TOKENS = 2048;

/** `reason` goes to the log only; the client always gets the same safe message. */
function providerError(status, reason) {
  const error = new AppError(status, 'AI_PROVIDER_ERROR', 'The AI service cannot answer right now. Please try again later.');
  return Object.assign(error, { reason });
}

export function createEducationService({ db, serviceControls, config, retrieval, logger, fetchImpl = fetch }) {
  async function generate({ question, language, chunks }) {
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
          systemInstruction: { parts: [{ text: buildSystemInstruction(language) }] },
          contents: [{ role: 'user', parts: [{ text: buildUserPrompt({ question, chunks }) }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: MAX_OUTPUT_TOKENS },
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

    const answer = (candidate.content?.parts ?? [])
      .filter((part) => !part.thought)
      .map((part) => part.text ?? '')
      .join('')
      .trim();
    if (!answer) throw providerError(502, 'EMPTY_ANSWER');
    return answer;
  }

  async function answerQuestion({ question, language }) {
    await db.withConnection((connection) => serviceControls.assertEnabled(connection, 'AI'));
    if (isOutOfScope(question)) return { result: toResponse({ status: 'OUT_OF_SCOPE', language }), matchCount: 0 };

    const chunks = retrieval.search(termGroups(question), {
      minRatio: config.education.minTermRatio,
      maxMatches: config.education.maxMatches,
    });
    const notFound = { result: toResponse({ status: 'NOT_FOUND', language }), matchCount: chunks.length };
    if (chunks.length === 0) return notFound;

    const answer = await generate({ question, language, chunks });
    // The prompt asks for this word when the sections do not hold the answer.
    if (/^\W*NOT_FOUND\b/.test(answer)) return notFound;
    return { result: toResponse({ status: 'ANSWERED', language, answer, chunks }), matchCount: chunks.length };
  }

  return {
    maxQuestionChars: config.education.maxQuestionChars,

    async ask({ question, language, requestId }) {
      const started = performance.now();
      const log = (fields) =>
        logger.info({ event: 'education_question', requestId, ...fields, durationMs: Math.round(performance.now() - started) });
      try {
        const { result, matchCount } = await answerQuestion({ question, language });
        log({ outcome: result.status, matchCount });
        return result;
      } catch (error) {
        log({ outcome: 'ERROR', reason: error.reason ?? error.code });
        throw error;
      }
    },

    logInvalidInput(requestId) {
      logger.info({ event: 'education_question', requestId, outcome: 'INVALID_INPUT', matchCount: 0, durationMs: 0 });
    },
  };
}
