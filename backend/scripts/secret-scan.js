/**
 * Looks for committed secrets (developer guide 19.2: scan the repository and the image).
 *
 *   node scripts/secret-scan.js               every file git tracks in this repository
 *   node scripts/secret-scan.js --dir /app    every file under a folder (CI runs this inside the image)
 *
 * It fails on: a .env file (other than *.example), a private key, a .npmrc with an auth token, a
 * .git folder inside an image, and a literal password/secret/token value in code or config. It
 * prints file and line only, never the value. A test value that is meant to be public can carry
 * the marker "secret-scan: allow" on its line. Under test/ the literal-password rule is off.
 *
 * This checks the current files only. Secrets that are in the git history must be changed
 * (rotated); deleting them from the files does not make them safe.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const MAX_BYTES = 2 * 1024 * 1024;
const SKIP_DIRS = new Set(['node_modules', '.git']);

const BAD_NAMES = [
  { test: (name) => /(^|\/)\.env(\.[^/]*)?$/.test(name) && !name.endsWith('.example'), why: 'a .env file' },
  { test: (name) => /\.(pem|key|p12|pfx|jks)$/i.test(name) || /(^|\/)id_(rsa|ecdsa|ed25519)$/.test(name), why: 'a key file' },
  { test: (name) => /(^|\/)(cwallet\.sso|ewallet\.p12)$/.test(name), why: 'an Oracle wallet' },
];

const BAD_LINES = [
  { re: /-----BEGIN (RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/, why: 'a private key' },
  { re: /\/\/[^\s/]+\/:_authToken=[^\s$]/, why: 'an npm auth token' },
  // KEY=value in env-like files, when the value is not empty and not a ${...} placeholder.
  { re: /^\s*(export\s+)?[A-Z0-9_]*(PASSWORD|SECRET|TOKEN|_KEY)[A-Z0-9_]*\s*=\s*[^\s$#'"][^\s#]{7,}/, why: 'a secret assignment', envOnly: true },
  // A password, secret or token written as a long string literal in code. Not applied under test/:
  // tests sign up throw-away users with made-up passwords, and real test secrets live in .env.test,
  // which the name rules catch.
  { re: /\b(password|passwd|secret|token|apiKey|api_key)\w*\s*[:=]\s*['"`][^'"`\s]{12,}['"`]/i, why: 'a literal secret', notInTests: true },
];

const TEST_FILE = /(^|\/)test\//;
const ENV_LIKE = /(^|\/)(\.env[^/]*|[^/]+\.(env|ini|properties|conf|cfg|ya?ml|toml|sh))$/;

function listRepoFiles() {
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const names = execFileSync('git', ['-C', root, 'ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0').filter(Boolean);
  return { root, names };
}

function listDirFiles(dir) {
  const names = [];
  const problems = [];
  const walk = (folder) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const full = join(folder, entry.name);
      const name = relative(dir, full).split(sep).join('/');
      if (entry.isDirectory()) {
        if (entry.name === '.git') problems.push({ file: name, why: 'a .git folder' });
        if (!SKIP_DIRS.has(entry.name)) walk(full);
      } else if (entry.isFile()) {
        names.push(name);
      }
    }
  };
  walk(dir);
  // Names only inside node_modules: third-party packages are not read line by line.
  const modules = join(dir, 'node_modules');
  try {
    const walkNames = (folder) => {
      for (const entry of readdirSync(folder, { withFileTypes: true })) {
        const full = join(folder, entry.name);
        const name = relative(dir, full).split(sep).join('/');
        if (entry.isDirectory()) walkNames(full);
        else if (entry.name === '.npmrc' || /(^|\/)\.env$/.test(name)) problems.push({ file: name, why: entry.name === '.npmrc' ? 'an .npmrc' : 'a .env file' });
      }
    };
    walkNames(modules);
  } catch {
    // no node_modules: nothing to check there
  }
  return { root: dir, names, problems };
}

function scan({ root, names, problems = [] }) {
  for (const name of names) {
    for (const rule of BAD_NAMES) if (rule.test(name)) problems.push({ file: name, why: rule.why });
    const full = join(root, name);
    let text;
    try {
      if (statSync(full).size > MAX_BYTES) continue;
      const bytes = readFileSync(full);
      if (bytes.includes(0)) continue; // binary
      text = bytes.toString('utf8');
    } catch {
      continue; // deleted in the working tree, or unreadable
    }
    const lines = text.split(/\r?\n/);
    lines.forEach((line, index) => {
      if (line.includes('secret-scan: allow')) return;
      for (const rule of BAD_LINES) {
        if (rule.envOnly && !ENV_LIKE.test(name)) continue;
        if (rule.notInTests && TEST_FILE.test(name)) continue;
        if (rule.re.test(line)) problems.push({ file: `${name}:${index + 1}`, why: rule.why });
      }
    });
  }
  return { count: names.length, problems };
}

const dirIndex = process.argv.indexOf('--dir');
const target = dirIndex > -1 ? listDirFiles(process.argv[dirIndex + 1]) : listRepoFiles();
const { count, problems } = scan(target);
for (const problem of problems) console.log(`SECRET? ${problem.file}: ${problem.why}`);
console.log(`secret scan: ${count} file(s) checked, ${problems.length} problem(s)`);
process.exit(problems.length > 0 ? 1 : 0);
