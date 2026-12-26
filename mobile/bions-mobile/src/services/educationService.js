import { ApiError, request } from './apiClient';

const STATUSES = ['ANSWERED', 'CHAT', 'NOT_FOUND', 'OUT_OF_SCOPE'];
export const QUESTION_MIN_CHARS = 2;
export const QUESTION_MAX_CHARS = 300;
/** Percakapan sebelumnya yang diterima server bersama satu pertanyaan. */
const MAX_HISTORY = 3;
const MAX_HISTORY_ANSWER_CHARS = 2000;
/** Server memanggil AI sampai dua kali, masing-masing paling lama 25 detik. */
const ASK_TIMEOUT_MS = 60000;

const isText = (value) => typeof value === 'string' && value !== '';

/** @returns {EducationAnswer|null} Null bila isinya tidak sesuai kontrak. */
function readAnswer(body) {
  if (!STATUSES.includes(body?.status) || !isText(body.notice) || !Array.isArray(body.citations)) return null;
  if (!body.citations.every((item) => [item?.documentTitle, item?.sectionTitle, item?.excerpt].every(isText))) return null;
  if (body.status === 'ANSWERED' && (!isText(body.answer) || body.citations.length === 0)) return null;
  return {
    status: body.status,
    answer: isText(body.answer) ? body.answer : null,
    notice: body.notice,
    citations: body.citations.map((item) => ({
      documentTitle: item.documentTitle,
      sectionTitle: item.sectionTitle,
      excerpt: item.excerpt,
      truncated: item.truncated === true,
      publisher: isText(item.publisher) ? item.publisher : null,
      versionNo: item.versionNo ?? null,
      sourceUrl: /^https:\/\//i.test(item.sourceUrl) ? item.sourceUrl : null, // menjadi tautan, jadi hanya https
    })),
  };
}

/**
 * @typedef {object} EducationAnswer
 * @property {'ANSWERED'|'CHAT'|'NOT_FOUND'|'OUT_OF_SCOPE'} status
 * @property {string|null} answer
 * @property {string} notice
 * @property {Array<{ documentTitle: string, sectionTitle: string, excerpt: string, truncated: boolean,
 *   publisher: string|null, versionNo: number|null, sourceUrl: string|null }>} citations
 */

/**
 * POST /ai/education/questions. Server tidak menyimpan percakapan, jadi jawaban terakhir ikut dikirim.
 * @param {{ question: string, language: 'id'|'en', history: Array<{ question: string, answer: string }> }} input
 * @param {AbortSignal} [signal]
 * @returns {Promise<EducationAnswer>}
 */
export async function askQuestion({ question, language, history }, signal) {
  const recent = history
    .slice(-MAX_HISTORY)
    .map((turn) => ({ question: turn.question, answer: turn.answer.slice(0, MAX_HISTORY_ANSWER_CHARS) }));
  const send = () =>
    request('/ai/education/questions', {
      method: 'POST', body: { question, language, history: recent }, signal, timeoutMs: ASK_TIMEOUT_MS,
    });
  let body;
  try {
    body = await send();
  } catch (error) {
    // Server menolak sebelum membaca pertanyaannya, dan bertanya dua kali tidak mengubah data.
    if (error.code !== 'SESSION_REFRESHED') throw error;
    body = await send();
  }
  const answer = readAnswer(body);
  if (!answer) throw new ApiError({ code: 'INVALID_RESPONSE' });
  return answer;
}
