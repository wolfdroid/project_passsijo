import { getConfig } from '../config.js';
import { AppError, ERROR_CODES } from './appError.js';
import { getAuthTransport } from './authServices.js';

/** The learning assistant is shown only when the build switches it on (VITE_ENABLE_AI). The server has its own switch: the AI service control. */
export const isAiEnabled = () => getConfig().features.ai === true;

const STATUSES = ['ANSWERED', 'CHAT', 'NOT_FOUND', 'OUT_OF_SCOPE'];
const isText = (value) => typeof value === 'string' && value !== '';

function readCitation(item) {
  if (![item?.documentTitle, item?.sectionTitle, item?.excerpt].every(isText)) throw new TypeError('not a citation');
  return {
    documentTitle: item.documentTitle,
    sectionTitle: item.sectionTitle,
    excerpt: item.excerpt,
    truncated: item.truncated === true,
    publisher: isText(item.publisher) ? item.publisher : null,
    versionNo: item.versionNo ?? null,
    sourceUrl: /^https:\/\//i.test(item.sourceUrl) ? item.sourceUrl : null, // it becomes a link, so nothing but https
  };
}

function readAnswer(body) {
  if (!STATUSES.includes(body?.status) || !isText(body.notice) || !Array.isArray(body.citations)) throw new TypeError('not an answer');
  const citations = body.citations.map(readCitation);
  if (body.status === 'ANSWERED' && (!isText(body.answer) || citations.length === 0)) throw new TypeError('an answer without its text or its sources');
  return { status: body.status, answer: isText(body.answer) ? body.answer : null, citations, notice: body.notice };
}

// The most the server accepts of the chat before a question.
const MAX_HISTORY = 3;
const MAX_HISTORY_ANSWER_CHARS = 2000;

/**
 * POST /ai/education/questions: one question, one answer. The server keeps no conversation, so a follow-up question brings the last answers along.
 * @param {{ question: string, language: 'id' | 'en', history: { question: string, answer: string }[], generation: number, signal: AbortSignal }} input
 */
export async function askEducationQuestion({ question, language, history, generation, signal }) {
  const transport = getAuthTransport();
  const options = { auth: 'bearer', generation, signal };
  const recent = history.slice(-MAX_HISTORY).map((turn) => ({ question: turn.question, answer: turn.answer.slice(0, MAX_HISTORY_ANSWER_CHARS) }));
  const send = () => transport.post('/ai/education/questions', { question, language, history: recent }, options);

  let response;
  try {
    response = await send();
  } catch (error) {
    // People read here for longer than a token lives, and only a GET renews one. The server refused this question before reading it, so it can be asked again.
    if (error?.code !== 'TOKEN_EXPIRED') throw error;
    await transport.get('/me', options);
    response = await send();
  }
  try {
    return readAnswer(response.data);
  } catch (cause) {
    throw new AppError('The answer could not be read.', { code: ERROR_CODES.INVALID_RESPONSE, cause });
  }
}
