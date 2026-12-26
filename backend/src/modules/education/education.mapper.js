/** Builds the response. The model only names lessons by number; the text of a citation is always our own. */
import { NOTICES } from './education.texts.js';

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

export function toCitation(lesson, index) {
  return {
    rank: index + 1,
    sourceCode: lesson.sourceCode,
    documentTitle: lesson.documentTitle,
    sectionTitle: lesson.sectionTitle,
    publisher: lesson.publisher,
    versionNo: lesson.versionNo,
    ...toExcerpt(lesson.body),
    sourceUrl: lesson.canonicalUrl,
  };
}

export function toResponse({ status, language, answer = null, lessons = [] }) {
  return {
    status,
    answer,
    citations: lessons.map(toCitation),
    notice: NOTICES[answer && status !== 'ANSWERED' ? 'CHAT' : status][language],
  };
}
