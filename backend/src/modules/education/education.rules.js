/**
 * Pure rules of the education chatbot: what is refused, and how words are compared.
 * No database, no environment and no clock: only the input and the word lists.
 */
import { MAX_GROUPS, STOP_WORDS, VARIANT_GROUPS } from './education.synonyms.js';

const STOP = new Set(STOP_WORDS);

const PRICE_PREDICTION = /\b(besok naik|akan naik|akan turun|pasti untung|pasti naik|prediksi harga|will .*\b(go up|go down|rise|fall|drop)\b|predict)/i;
const RECOMMENDATION = /\b(rekomendasi|beli apa|jual apa|harus jual|harus beli|saham (apa|mana) yang bagus|recommend|should i (buy|sell)|(which|what|best) (stock|share)s? (should|to|do|can|right|now))/i;
// A stock code is four capitals standing alone, so this one is case-sensitive.
const STOCK_CODE = /\b[A-Z]{4}\b/;
const MOVEMENT = /\b(hari ini|kemarin|tadi|barusan|today|yesterday|rose|fell|dropped|(naik|turun|anjlok|melonjak)(nya)?)\b/i;

/** True for price predictions, buy/sell advice and questions about one stock's movement. */
export function isOutOfScope(question) {
  const text = question.replace(/\s+/g, ' ').trim();
  return PRICE_PREDICTION.test(text) || RECOMMENDATION.test(text) || (STOCK_CODE.test(text) && MOVEMENT.test(text));
}

/** Lower-case words. "+" and "_" stay inside a word, so "t+2" and "partially_filled" are one token. */
export function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+_]+/gu, ' ')
    .split(' ')
    .filter((token) => /[\p{L}\p{N}]/u.test(token));
}

// Every variant as a list of words, longest first, so a phrase wins over its single words.
const VARIANTS = VARIANT_GROUPS.flatMap((group) => group.map((variant) => ({ words: tokenize(variant), group }))).sort(
  (a, b) => b.words.length - a.words.length,
);

const startsAt = (tokens, words, index) => words.every((word, offset) => tokens[index + offset] === word);

/**
 * The terms of a question: one group of synonyms per meaningful word or phrase, without
 * duplicates, at most MAX_GROUPS. An empty list means there is nothing to search for.
 */
export function termGroups(question) {
  const tokens = tokenize(question);
  const groups = new Set();
  const singles = new Map();
  for (let i = 0; i < tokens.length; ) {
    const phrase = VARIANTS.find((variant) => variant.words.length > 1 && startsAt(tokens, variant.words, i));
    if (phrase) {
      groups.add(phrase.group);
      i += phrase.words.length;
      continue;
    }
    const token = tokens[i];
    i += 1;
    if (STOP.has(token)) continue;
    let group = VARIANT_GROUPS.find((candidate) => candidate.includes(token));
    if (!group) {
      if (!singles.has(token)) singles.set(token, [token]);
      group = singles.get(token);
    }
    groups.add(group);
  }
  return [...groups].slice(0, MAX_GROUPS);
}

/** How often any variant of the group appears in the tokens, as whole words ("lot" is not in "slot"). */
export function countMatches(tokens, group) {
  let count = 0;
  for (const variant of group) {
    const words = tokenize(variant);
    for (let i = 0; i + words.length <= tokens.length; i += 1) {
      if (startsAt(tokens, words, i)) count += 1;
    }
  }
  return count;
}

/**
 * The best chunks for a question.
 * ratio = question groups found in the chunk / all question groups. Ties go to the chunk where the
 * words appear more often.
 * @param {string[][]} groups from termGroups()
 * @param {Array<{ searchText: string }>} chunks
 */
export function rankChunks(groups, chunks, { minRatio, maxMatches }) {
  if (groups.length === 0) return [];
  return chunks
    .map((chunk) => {
      const tokens = tokenize(chunk.searchText);
      const counts = groups.map((group) => countMatches(tokens, group));
      const found = counts.filter((count) => count > 0).length;
      return { chunk, found, ratio: found / groups.length, occurrences: counts.reduce((sum, count) => sum + count, 0) };
    })
    .filter((match) => match.found > 0 && match.ratio >= minRatio)
    .sort((a, b) => b.ratio - a.ratio || b.occurrences - a.occurrences)
    .slice(0, maxMatches)
    .map((match) => match.chunk);
}
