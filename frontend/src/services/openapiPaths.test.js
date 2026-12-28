// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { handlers } from '../mocks/handlers/index.js';
import { ownershipHandlers } from '../mocks/handlers/ownership.js';

/**
 * The paths this app calls exist in the backend's contract (backend/docs/openapi.yaml). Every other test runs against the mock API, so without this a path renamed in the backend would leave them all green.
 * The contract is outside this package: when it is not there (a build of the frontend alone) the tests are skipped, and the title says why.
 */
const contractFile = join(import.meta.dirname, '..', '..', '..', 'backend', 'docs', 'openapi.yaml');
const hasContract = existsSync(contractFile);

/** 'GET /orders/{}' for every operation of the contract. Read line by line: this package has no YAML library, and the file always writes a path with two spaces and a method with four. */
function readOperations() {
  const operations = new Set();
  let path = null;
  for (const line of readFileSync(contractFile, 'utf8').split(/\r?\n/)) {
    const start = /^ {2}(\/\S+):$/.exec(line);
    if (start) path = start[1].replace(/^\/api\/v1/, '').replace(/\{\w+\}/g, '{}');
    else if (/^\S/.test(line)) path = null;
    const method = /^ {4}(get|post|put|patch|delete):$/.exec(line);
    if (method && path !== null) operations.add(`${method[1].toUpperCase()} ${path}`);
  }
  return operations;
}

/** The ends that marketApi.js and portfolioApi.js put behind the id themselves (`/accounts/${id}${name}`), with what stands before them. */
const TAILS = { '/quote': '/instruments/{}', '/bars': '/instruments/{}', '/minute-bars': '/instruments/{}', '/performance': '/accounts/{}', '/cash': '/accounts/{}', '/cash/activity': '/accounts/{}', '/positions': '/accounts/{}' };

/** The one assistant is named in the address; the contract has `{code}` there. */
const withoutCode = (path) => path.replace('/capabilities/EDUCATION', '/capabilities/{}');

function calledPaths() {
  const found = [];
  for (const file of readdirSync(import.meta.dirname).filter((name) => /\.js$/.test(name) && !/\.test\.js$/.test(name))) {
    const code = readFileSync(join(import.meta.dirname, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    for (const [, , text] of code.matchAll(/(['`])(\/[a-z][^'`\n]*)\1/g)) {
      const path = withoutCode(text.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '{}'));
      found.push({ file, path: Object.hasOwn(TAILS, path) ? TAILS[path] + path : path });
    }
  }
  return found;
}

describe.skipIf(!hasContract)(`the paths of the services and backend/docs/openapi.yaml${hasContract ? '' : ' (skipped: the file is not here)'}`, () => {
  const operations = hasContract ? readOperations() : new Set();
  const paths = [...new Set([...operations].map((operation) => operation.split(' ')[1]))];

  it('every path in src/services exists in the contract', () => {
    expect(paths.length).toBeGreaterThan(80); // the contract was really read
    const called = calledPaths();
    expect(called.length).toBeGreaterThan(80);
    // A part filled in at run time may be an id ({} in the contract) or a fixed word (`/support/cases/{}/${action}`); the mock handlers below name those words. A path may also end in one more such part.
    const matches = ({ path }) => {
      const pattern = new RegExp(`^${path.split('{}').map((part) => part.replace(/[.*+?^$()|[\]\\]/g, '\\$&')).join('(?:/?[\\w{}-]+)')}$`);
      return paths.some((known) => pattern.test(known));
    };
    expect(called.filter((one) => !matches(one))).toEqual([]);
  });

  it('every endpoint of the mock API, with its method, exists in the contract', () => {
    const endpoints = handlers.filter((handler) => !ownershipHandlers.includes(handler)); // the gate answers whole families of addresses, not endpoints
    const mocked = endpoints.map(({ info }) => `${info.method} ${withoutCode(String(info.path).replace(/^.*\/api\/v1/, '').replace(/:\w+/g, '{}'))}`);
    expect(mocked.length).toBeGreaterThan(80);
    expect([...new Set(mocked)].filter((operation) => !operations.has(operation))).toEqual([]);
  });
});
