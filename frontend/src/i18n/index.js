import { useCallback } from 'react';
import { usePreferencesStore } from '../stores/usePreferencesStore.js';
import { NUMBER_LOCALES, translate } from './translate.js';

/**
 * The language of the screens: Indonesian (the default) or English. See src/i18n/README.md for how a page uses it.
 *
 * Every folder that shows text keeps it in a `messages.js` next to its files: one list per language, made with
 * defineMessages, with the same keys in both. A page asks for a sentence by key with useT and never writes the words itself
 * (src/i18n/rawText.test.js fails when it does).
 * Models and contracts, which have no React, use src/i18n/translate.js and get the language as an argument.
 * A value is a sentence with `{name}` gaps, or a function of the values for a sentence that changes with them (an English plural).
 */

export { DEFAULT_LANGUAGE, defineMessages, LANGUAGE_NAMES, LANGUAGES, NUMBER_LOCALES, translate, wordsIn } from './translate.js';

/** The language chosen now. */
export function useLanguage() {
  return usePreferencesStore((state) => state.language);
}

/**
 * `t(key, values)` for the sentences of one folder, in the language chosen now; a page draws again when it changes.
 *
 * @param {{ id: object, en: object }} messages from defineMessages
 * @returns {(key: string, values?: Record<string, string | number>) => string}
 */
export function useT(messages) {
  const language = useLanguage();
  return useCallback((key, values) => translate(messages, language, key, values), [messages, language]);
}

/** The language and the Intl locale for numbers and dates (replaces a fixed 'id-ID'). */
export function useLocale() {
  const language = useLanguage();
  return { language, numberLocale: NUMBER_LOCALES[language] };
}
