/**
 * E-mail rules (developer guide 15.3), as pure functions.
 *
 * - An e-mail is one more channel for a notification that already exists in the app. Its title and
 *   body are the same safe text (no balances, no tokens, no support message text).
 * - It goes only to a verified address of an ACTIVE user, only for types whose allowed channels
 *   include EMAIL, and only while the user's EMAIL switch (and any consent the type needs) allow it.
 *   All of this is checked again right before sending.
 * - A temporary failure (SMTP 4xx, connection trouble) is tried again after 1, 2, 4 … minutes,
 *   at most MAX_EMAIL_ATTEMPTS times. A permanent failure (SMTP 5xx, a refused address) is not.
 *   When the server refuses the address itself (a hard bounce), the address stops counting as
 *   verified, so nothing more is sent to it (isAddressRejected).
 * - The Message-ID is the same for every attempt of one notification, so if a crash makes the
 *   worker send the same e-mail twice, the copies can be recognised as one message.
 */

export const MAX_EMAIL_ATTEMPTS = 5;

/**
 * How long a worker may take to send one e-mail before another worker treats the attempt as
 * interrupted. Far above a normal send (the mailer gives up after 5 s to connect, 5 s for the
 * greeting and 10 s of silence), as guide 16.2 asks for a lease above the normal work time.
 */
export const EMAIL_SEND_LEASE_SECONDS = 300;
export const EMAIL_DOMAIN = 'bions.example';

/** Seconds to wait before attempt `failedAttempts + 1`: 60, 120, 240 … at most 3600. */
export const emailRetryDelaySeconds = (failedAttempts) => Math.min(60 * 2 ** Math.max(failedAttempts - 1, 0), 3600);

/** Nodemailer error codes that mean the message itself can never be sent as it is. */
const PERMANENT_CODES = new Set(['EENVELOPE', 'EMESSAGE']);

/**
 * Is this send error worth another try?
 * @param {Error & { responseCode?: number, code?: string }} error a Nodemailer error
 * @returns {'PERMANENT'|'TRANSIENT'}
 */
export function classifyMailError(error) {
  const status = Number(error?.responseCode);
  if (status >= 500 && status < 600) return 'PERMANENT';
  if (status >= 400 && status < 500) return 'TRANSIENT';
  if (PERMANENT_CODES.has(error?.code)) return 'PERMANENT';
  return 'TRANSIENT'; // connection refused, timeouts, DNS, TLS: the server may be back soon
}

/**
 * Does this permanent failure mean the ADDRESS is bad (a hard bounce), not just this message?
 * SMTP 550/551/553 and the enhanced status 5.1.x ("5.1.1 user unknown", "5.1.2 bad domain").
 * Then the address is no longer treated as verified: no more e-mail goes to it until the user
 * proves an address again (the next sign-in code that arrives verifies it).
 */
export function isAddressRejected(error) {
  const status = Number(error?.responseCode);
  if (status === 550 || status === 551 || status === 553) return true;
  return /\b5\.1\.\d+\b/.test(String(error?.response ?? ''));
}

/** "<bions-notification-1234@bions.example>": one id per notification, the same on every attempt. */
export const emailMessageId = (notificationId) => `<bions-notification-${notificationId}@${EMAIL_DOMAIN}>`;

const FOOTER = {
  id: [
    'Ini adalah e-mail SIMULASI dari BIONS. Tidak ada uang atau efek sungguhan yang terlibat.',
    'Anda menerima e-mail ini karena e-mail aktif di pengaturan notifikasi Anda. Ubah di aplikasi: Pengaturan > Notifikasi.',
  ],
  en: [
    'This is a SIMULATED e-mail from BIONS. No real money or securities are involved.',
    'You get this e-mail because e-mail is on in your notification settings. Change it in the app: Settings > Notifications.',
  ],
};
const OPEN_IN_APP = { id: 'Buka di aplikasi BIONS:', en: 'Open in the BIONS app:' };
const SUBJECT_PREFIX = { id: '[SIMULASI]', en: '[SIMULATED]' };

/**
 * The e-mail for one notification, as plain text (no HTML, no tracking, no links to other sites).
 * @param {{ title: string, body: string, deepLink: string|null, language: string }} n
 * @returns {{ subject: string, text: string }}
 */
export function renderEmail({ title, body, deepLink, language }) {
  const lang = language === 'en' ? 'en' : 'id';
  const lines = [body, ''];
  if (deepLink) lines.push(`${OPEN_IN_APP[lang]} ${deepLink}`, '');
  lines.push('--', ...FOOTER[lang]);
  // A subject is one line (no line breaks) and says SIMULATED once, at the front: a title that
  // already ends with "(SIMULASI)" or "(SIMULATED)" loses that ending.
  const oneLine = String(title)
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s*\((SIMULASI|SIMULATED)\)\s*$/i, '');
  const subject = `${SUBJECT_PREFIX[lang]} ${oneLine}`;
  return { subject, text: lines.join('\n') };
}
