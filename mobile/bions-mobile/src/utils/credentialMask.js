/** Topeng data masuk di layar, hasilnya sama dengan web (frontend/src/utils/credentialMask.js). Bukan batas keamanan: nilai aslinya tetap di memori. */

/**
 * @param {string|null|undefined} username
 * @returns {string} "raka_demo" → "ra***o"; nama sampai 3 huruf hanya menyisakan huruf pertama.
 */
export function maskUsername(username) {
  const chars = [...(username ?? '').trim()];
  if (chars.length === 0) return '';
  if (chars.length <= 3) return `${chars[0]}***`;
  return `${chars[0]}${chars[1]}***${chars[chars.length - 1]}`;
}

/**
 * @param {string|null|undefined} email
 * @returns {string} "raka.demo@example.test" → "r***@e***.test"
 */
export function maskEmail(email) {
  const text = (email ?? '').trim();
  if (text === '') return '';
  const [first] = text;
  const at = text.lastIndexOf('@');
  if (at < 1 || at === text.length - 1) return `${first}***`; // bukan alamat: ditutup seperti nama
  const domain = text.slice(at + 1);
  const dot = domain.indexOf('.');
  return `${first}***@${[...domain][0]}***${dot > 0 ? domain.slice(dot) : ''}`;
}
