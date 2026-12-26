/**
 * Plain user text: cleaning it and measuring it. Pure functions, used by every module that stores
 * text typed by a person (community, research, moderation, support), and masking a username for staff.
 */

/** Oracle VARCHAR2 columns here count BYTES (UTF-8): an emoji takes 4 of them. */
export const utf8Bytes = (text) => Buffer.byteLength(text, 'utf8');

/** Cuts text to at most `maxBytes` UTF-8 bytes without splitting a character in half. */
export function truncateToBytes(text, maxBytes) {
  let bytes = 0;
  let kept = '';
  for (const character of text) {
    bytes += utf8Bytes(character);
    if (bytes > maxBytes) break;
    kept += character;
  }
  return kept;
}

// Control characters except tab (\u0009) and line feed (\u000A), and invisible characters that
// can disguise text: zero-width space, the byte-order mark and the bidirectional overrides (which
// can make "evil.exe" look like "exe.live"). The zero-width joiner stays: emoji need it.
// Also the soft hyphen (U+00AD), zero-width non-joiner (U+200C), the word joiner and the invisible
// operators (U+2060-U+2064).
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARACTERS = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;

/**
 * What staff see of a customer's username until they ask for it: "raka_demo" -> "ra***o", "abc" -> "a***".
 * Always three stars, so the mask does not tell the length. Same rule as frontend/src/utils/credentialMask.js.
 */
export function maskUsername(username) {
  const characters = [...username];
  return characters.length <= 3 ? `${characters[0]}***` : `${characters[0]}${characters[1]}***${characters.at(-1)}`;
}

/**
 * Cleans user text before it is saved: one Unicode form (NFC), Windows/Mac line breaks become
 * "\n", unsafe invisible characters are removed, spaces at line ends and more than one empty line
 * in a row are dropped, and the text is trimmed. HTML is NOT removed or escaped: it is kept as
 * plain text, so "<b>" is shown as the four characters "<b>".
 * @param {string} text
 * @returns {string}
 */
export function cleanText(text) {
  return String(text)
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(UNSAFE_CHARACTERS, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
