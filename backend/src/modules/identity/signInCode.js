/**
 * The e-mails that carry a one-time code (a sign-in, slice E1, or a forgotten password), and the short notice after a password change.
 *
 * The code is sent during the sign-in request, not through the outbox: the outbox would have to
 * store the code until the worker sends it, and the code must never be stored. If sending fails,
 * the user simply signs in again and gets a new code.
 *
 * The code is in the body only, never in the subject, so it does not show on a locked phone.
 */
import { EMAIL_DOMAIN } from '../notification/email.rules.js';

const MINUTES = (seconds) => Math.round(seconds / 60);

/**
 * The subject and text of a code e-mail. Indonesian first, a short English line after it.
 * @param {{ code: string, purpose: string, ttlSeconds: number, username: string }} input
 */
export function renderSignInCodeEmail({ code, purpose, ttlSeconds, username }) {
  const why =
    purpose === 'STAFF_SIGN_IN'
      ? 'Setiap kali staf masuk ke konsol BIONS, kode ini diperlukan.'
      : 'Kami belum mengenal perangkat yang Anda pakai untuk masuk.';
  const minutes = MINUTES(ttlSeconds);
  return {
    subject: '[SIMULASI] Kode masuk BIONS',
    text: [
      `Halo ${username},`,
      '',
      `${why} Kode masuk Anda:`,
      '',
      `    ${code}`,
      '',
      `Kode berlaku ${minutes} menit dan hanya bisa dipakai sekali. Jangan berikan kode ini kepada siapa pun, termasuk petugas BIONS.`,
      'Jika Anda tidak sedang masuk, abaikan e-mail ini dan segera ganti kata sandi Anda.',
      '',
      `Your BIONS sign-in code is ${code}. It is valid for ${minutes} minutes. Never share it with anyone.`,
      '',
      '-- BIONS (aplikasi simulasi, bukan layanan efek sungguhan)',
    ].join('\n'),
  };
}

/** The code for a forgotten password. It names the user name, because people forget that too. */
export function renderRecoveryCodeEmail({ code, ttlSeconds, username }) {
  const minutes = MINUTES(ttlSeconds);
  return {
    subject: '[SIMULASI] Kode atur ulang sandi BIONS',
    text: [
      `Halo ${username},`,
      '',
      `Ada permintaan untuk mengatur ulang sandi akun BIONS Anda. Nama pengguna Anda: ${username}. Kode Anda:`,
      '',
      `    ${code}`,
      '',
      `Kode berlaku ${minutes} menit dan hanya bisa dipakai sekali. Jangan berikan kode ini kepada siapa pun, termasuk petugas BIONS.`,
      'Jika bukan Anda yang memintanya, abaikan e-mail ini. Sandi Anda tidak berubah.',
      '',
      `Your code to reset your BIONS password is ${code} (user name: ${username}). It is valid for ${minutes} minutes. Not you? Ignore this e-mail.`,
      '',
      '-- BIONS (aplikasi simulasi, bukan layanan efek sungguhan)',
    ].join('\n'),
  };
}

/** Tells the owner that the password was changed. No code, link or address in it. */
export const renderPasswordChangedEmail = ({ username }) => ({
  subject: '[SIMULASI] Kata sandi BIONS diganti',
  text: [
    `Halo ${username},`,
    '',
    'Kata sandi akun BIONS Anda baru saja diganti. Perangkat lain yang masih masuk sudah dikeluarkan.',
    'Jika bukan Anda yang menggantinya, segera hubungi dukungan BIONS.',
    '',
    'Your BIONS password was just changed and your other devices were signed out. If this was not you, contact BIONS support now.',
    '',
    '-- BIONS (aplikasi simulasi, bukan layanan efek sungguhan)',
  ].join('\n'),
});

/** A stable Message-ID per challenge, so a resent copy is recognisable. */
export const signInCodeMessageId = (verificationId) => `<bions-signin-${verificationId}@${EMAIL_DOMAIN}>`;
