/**
 * Tries the keys of the outside services in the environment, without changing anything: sends one message through the mail
 * server (to TEST_MESSAGE_TO), and asks Google for the Gemini model. infra/vps/set-keys.sh runs it before it uses new keys.
 *
 * Prints no key. Exit code 0 = everything that is set works.
 */
import { loadConfig } from '../src/config.js';
import { createMailer } from '../src/shared/mailer.js';

const { email, gemini } = loadConfig(process.env);
const checks = [];

const to = process.env.TEST_MESSAGE_TO;
if (to) {
  checks.push(['E-mail', async () => {
    const text = 'E-mail dari BIONS berfungsi.\n\nBIONS can send e-mail now.\n\n-- BIONS (aplikasi simulasi, bukan layanan efek sungguhan)';
    // Never through the test mailbox: it would accept anything.
    await createMailer({ ...email, testMailboxHost: '' }).send({ to, subject: '[SIMULASI] Pesan uji BIONS', text });
    return `a test message is on its way to ${to}`;
  }]);
}
if (gemini.apiKey) {
  checks.push(['AI assistant', async () => {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(gemini.model)}`, {
      headers: { 'x-goog-api-key': gemini.apiKey },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`Google answered ${response.status}: ${(await response.json().catch(() => null))?.error?.message ?? 'no reason given'}`);
    return `the key works for ${gemini.model}`;
  }]);
}

if (checks.length === 0) console.log('Nothing to check: no mail recipient and no Gemini key.');
for (const [name, check] of checks) {
  try {
    console.log(`ok    ${name}: ${await check()}`);
  } catch (error) {
    // A mail server may repeat the user name in its answer, never the password.
    console.log(`FAIL  ${name}: ${error.message}`);
    process.exitCode = 1;
  }
}
