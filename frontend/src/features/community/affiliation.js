import { createContext } from 'react';
import { translate } from '../../i18n/translate.js';
import { COMMUNITY_MESSAGES } from './messages.js';

/**
 * The affiliation of a writer with the stocks of a post or reply, asked as Ya / Tidak (it used to be free text).
 * The contract still takes a text (`conflictDisclosure`, required, at most 500 characters), so the choice is sent as a fixed sentence in the writer's language.
 * Until the writer picks, the answer follows the portfolio: "Ya" when a held stock is named in the post (its codes, or its text), else "Tidak".
 */

/** What the page knows of the holdings (see features/portfolio/useHeldSymbols.js). Without a provider nothing is known and the writer chooses. */
export const HeldSymbolsContext = createContext({ status: 'unknown', symbols: [] });

// A stored text that says "no": the sentence this form sends in either language, and the free text of before ("Tidak ada", "Penulis tidak memegang saham yang disebut.", "None").
const NO = /^\s*(tidak|tak|bukan|none|no\b|n\/a|-\s*$)|\btidak (ada|memegang|memiliki|punya)\b|\bno (affiliation|holding|position|interest)|\bdoes not (hold|own)\b/i;

/** The choice of a stored text: '' (none yet), 'yes' or 'no'. */
export const choiceOf = (text) => (typeof text !== 'string' || text.trim() === '' ? '' : NO.test(text) ? 'no' : 'yes');

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The held stocks a draft is about: named in its codes, or written in its text as a whole code ("BMDK", not "BMDKX").
 * @param {readonly string[]} held
 * @param {{ symbols?: readonly string[], texts?: readonly string[] }} draft
 */
export function heldIn(held, { symbols = [], texts = [] }) {
  const named = new Set(symbols.map((symbol) => symbol.trim().toUpperCase()).filter(Boolean));
  const words = texts.filter(Boolean).join('\n').toUpperCase();
  return held.filter((code) => {
    const upper = code.toUpperCase();
    return named.has(upper) || new RegExp(`(^|[^A-Z0-9-])${escape(upper)}($|[^A-Z0-9-])`).test(words);
  });
}

/** The answer of the portfolio, or null while it is not known. */
export const autoChoice = (held, hits) => (held.status === 'ready' ? (hits.length > 0 ? 'yes' : 'no') : null);

/** The sentence that is sent for a choice; '' for none (the contract then says it is missing). */
export function disclosureText(choice, hits, language = 'id') {
  if (choice === 'yes') return hits.length > 0 ? translate(COMMUNITY_MESSAGES, language, 'aff.text.holds', { symbols: hits.join(', ') }) : translate(COMMUNITY_MESSAGES, language, 'aff.text.yes');
  if (choice === 'no') return translate(COMMUNITY_MESSAGES, language, 'aff.text.no');
  return '';
}
