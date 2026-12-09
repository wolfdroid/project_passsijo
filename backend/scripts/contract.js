/**
 * npm run test:contract: runs the Bruno collection in bruno/ against a running API (developer
 * guide 18.1, "Contract / smoke"). Start the API (npm run dev) and Mailpit first.
 *
 * - The demo password is read from DEV_DEMO_PASSWORD in backend/.env and handed to Bruno as
 *   BIONS_DEMO_PASSWORD. Nothing else from .env is passed on, and nothing is printed. When
 *   BIONS_DEMO_PASSWORD is already set (CI does this), .env is not read at all.
 * - The run signs in as a MOBILE device. Its device key is made once and kept in
 *   var/contract-device-key (var/ is not committed). The first run on a machine needs the e-mailed
 *   code, which the collection reads from Mailpit; later runs use the trusted device.
 * - Extra arguments go to "bru run", e.g. npm run test:contract -- --reporter-junit var/contract.xml
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const backend = fileURLToPath(new URL('..', import.meta.url));

/** The demo password: BIONS_DEMO_PASSWORD when set, otherwise DEV_DEMO_PASSWORD from backend/.env. */
function demoPassword() {
  if (process.env.BIONS_DEMO_PASSWORD) return process.env.BIONS_DEMO_PASSWORD;
  const envFile = join(backend, '.env');
  if (!existsSync(envFile)) {
    console.error('backend/.env was not found. Create it first (copy .env.example and fill it in).');
    process.exit(1);
  }
  const password = parseEnv(readFileSync(envFile, 'utf8')).DEV_DEMO_PASSWORD;
  if (!password) {
    console.error('DEV_DEMO_PASSWORD is not set in backend/.env. Set it, then run npm run seed:dev.');
    process.exit(1);
  }
  return password;
}
const password = demoPassword();

const keyFile = join(backend, 'var', 'contract-device-key');
let deviceKey = existsSync(keyFile) ? readFileSync(keyFile, 'utf8').trim() : '';
if (!/^[A-Za-z0-9_-]{43}$/.test(deviceKey)) {
  deviceKey = randomBytes(32).toString('base64url');
  mkdirSync(dirname(keyFile), { recursive: true });
  writeFileSync(keyFile, `${deviceKey}\n`, { mode: 0o600 });
}

// Start the CLI with this Node, so it works the same on Windows, macOS and Linux.
const require = createRequire(import.meta.url);
const bruCli = join(dirname(require.resolve('@usebruno/cli/package.json')), 'bin', 'bru.js');
const child = spawn(process.execPath, [bruCli, 'run', '-r', '--env', 'local', ...process.argv.slice(2)], {
  cwd: join(backend, 'bruno'),
  stdio: 'inherit',
  env: { ...process.env, BIONS_DEMO_PASSWORD: password, BIONS_CONTRACT_DEVICE_KEY: deviceKey },
});
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
