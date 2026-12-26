/** Builds the response. Citations come only from the retrieved chunks, never from the model. */
import { NOTICES } from './education.texts.js';

export const RETRIEVAL_METHOD = 'HYBRID_KEYWORD_GEMINI';
export const EXCERPT_MAX_CHARS = 800;

/** Plain text of at most 800 characters, cut after a sentence or line when possible. */
export function toExcerpt(body, max = EXCERPT_MAX_CHARS) {
  const text = body
    .replace(/<[^>]*>/g, '')
    .replace(/\*\*|`/g, '')
    .trim();
  if (text.length <= max) return { excerpt: text, truncated: false };
  const head = text.slice(0, max);
  const sentenceEnd = Math.max(...['. ', '.\n', '? ', '! ', '\n'].map((mark) => head.lastIndexOf(mark)));
  const cut = sentenceEnd > 0 ? head.slice(0, sentenceEnd + 1) : head.slice(0, head.lastIndexOf(' ') > 0 ? head.lastIndexOf(' ') : max);
  return { excerpt: cut.trim(), truncated: true };
}

export function toCitation(chunk, index) {
  return {
    rank: index + 1,
    sourceCode: chunk.sourceCode,
    documentTitle: chunk.documentTitle,
    sectionTitle: chunk.sectionTitle,
    publisher: chunk.publisher,
    versionNo: chunk.versionNo,
    ...toExcerpt(chunk.body),
    sourceUrl: chunk.canonicalUrl,
  };
}

export function toResponse({ status, language, answer = null, chunks = [] }) {
  return {
    status,
    retrievalMethod: RETRIEVAL_METHOD,
    answer,
    citations: chunks.map(toCitation),
    notice: NOTICES[status][language],
  };
}
