/**
 * Sends e-mail over SMTP with Nodemailer.
 *
 * In DEV the SMTP server is Mailpit, a local test inbox: every message lands at
 * http://localhost:8025 and nothing leaves the machine. The interface is one function, so tests can
 * pass a fake with the same shape:
 *
 *   send({ to, subject, text, messageId }) -> Promise<{ messageId }>   (throws Nodemailer errors)
 *
 * Short timeouts keep a slow mail server from holding a worker (and its locked row) for long.
 * File and URL access is switched off: a message can never attach a local file or fetch a URL.
 */
import nodemailer from 'nodemailer';

/**
 * Nodemailer transport options. A sign-in (`auth`) is only used over TLS: `secure` (port 465) or
 * `requireTls` (STARTTLS; the send fails rather than going on unencrypted). config.js refuses
 * any other combination at startup.
 * @param {{ host: string, port: number, secure: boolean, requireTls?: boolean, auth?: { user: string, pass: string } | null }} smtp
 */
export function smtpTransportOptions(smtp) {
  return {
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    requireTLS: Boolean(smtp.requireTls),
    ...(smtp.auth ? { auth: { user: smtp.auth.user, pass: smtp.auth.pass } } : {}),
    connectionTimeout: 5_000,
    greetingTimeout: 5_000,
    socketTimeout: 10_000,
    disableFileAccess: true,
    disableUrlAccess: true,
  };
}

/**
 * @param {object} options
 * @param {{ host: string, port: number, secure: boolean, requireTls?: boolean, auth?: object | null }} options.smtp
 * @param {string} options.from   e.g. "BIONS Simulasi <no-reply@bions.example>"
 */
export function createMailer({ smtp, from }) {
  const transport = nodemailer.createTransport(smtpTransportOptions(smtp));

  return {
    async send({ to, subject, text, messageId }) {
      const info = await transport.sendMail({ from, to, subject, text, messageId });
      return { messageId: info.messageId };
    },
  };
}
