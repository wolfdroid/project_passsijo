import { NUMBER_LOCALES, translate } from '../../i18n/translate.js';
import { STAFF_MESSAGES } from './messages.js';

/** The icon of each domain page, the same one as in the menu (app/navigation.js). */
export const PAGE_ICONS = Object.freeze({ support: 'support-agent', moderation: 'gavel', research: 'menu-book', serviceStatus: 'monitor-heart', serviceControls: 'toggle-on' });

/** Rows per page of every staff list: a screenful a person can keep in mind (at most seven), and even in two columns. */
export const LIST_PAGE_SIZE = 6;
export const pagesOf = (total) => Math.max(1, Math.ceil(total / LIST_PAGE_SIZE));

/** A whole number as the language writes it. */
export const formatCount = (value, language = 'id') => new Intl.NumberFormat(NUMBER_LOCALES[language]).format(value);

/** What a failed read says to a person: about THEIR access for 403, never the server's own text. */
export function describeStaffReadError(error, language = 'id') {
  const key = error?.status === 403 ? (error?.code === 'MFA_REQUIRED' ? 'mfa' : 'role') : error?.status === 429 ? 'busy' : 'failed';
  return translate(STAFF_MESSAGES, language, `read.${key}`);
}

const REFUSED_ACCESS = Object.freeze({ MFA_REQUIRED: 'mfa', STAFF_ONLY: 'staffOnly' });
/** What a REFUSED write says to a person, from the status and the code only (never the server's text). The domains word their own 404 and 409 first. */
export function describeStaffRefusal(error, language = 'id') {
  const key = error?.status === 401 ? 'session' : error?.status === 403 ? (REFUSED_ACCESS[error.code] ?? 'role') : error?.status === 400 ? 'input' : 'refused';
  return { message: translate(STAFF_MESSAGES, language, `write.${key}`) };
}
export const describeNotSent = (language = 'id') => ({ message: translate(STAFF_MESSAGES, language, 'write.notSent') });

/** The size of a file, in the unit a person reads. */
export function formatFileSize(bytes, language = 'id') {
  if (bytes < 1024) return `${bytes} byte`;
  const kb = bytes / 1024;
  return kb < 1024 ? `${Math.round(kb)} KB` : `${new Intl.NumberFormat(NUMBER_LOCALES[language], { maximumFractionDigits: 1 }).format(kb / 1024)} MB`;
}
