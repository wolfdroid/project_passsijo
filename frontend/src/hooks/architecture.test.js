// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, dirname, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..', '..');
const src = join(root, 'src');
const walk = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));
const rel = (p) => relative(root, p).split(sep).join('/');
const isTest = (p) => /\.test\.jsx?$/.test(p);
const code = walk(src).filter((p) => /\.jsx?$/.test(p) && !isTest(p) && !rel(p).startsWith('src/mocks/') && !rel(p).startsWith('src/test/'));
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

/** Static import graph between application files: file -> files it imports. */
function graph() {
  const known = new Set(code);
  const edges = new Map();
  for (const file of code) {
    const targets = [];
    for (const match of strip(readFileSync(file, 'utf8')).matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
      const target = resolve(dirname(file), match[1]);
      for (const candidate of [target, `${target}.js`, `${target}.jsx`]) if (known.has(candidate)) targets.push(candidate);
    }
    edges.set(file, targets);
  }
  return edges;
}

function findCycle(edges) {
  const state = new Map();
  const stack = [];
  const visit = (node) => {
    state.set(node, 1);
    stack.push(node);
    for (const next of edges.get(node) ?? []) {
      if (state.get(next) === 1) return [...stack.slice(stack.indexOf(next)), next];
      if (!state.has(next)) {
        const cycle = visit(next);
        if (cycle) return cycle;
      }
    }
    stack.pop();
    state.set(node, 2);
    return null;
  };
  for (const node of edges.keys()) if (!state.has(node)) {
    const cycle = visit(node);
    if (cycle) return cycle.map(rel);
  }
  return null;
}

const importsOf = (file) => (graph().get(join(root, file)) ?? []).map(rel);
const read = (file) => strip(readFileSync(join(root, file), 'utf8'));

describe('architecture of stores and hooks (Batch 6)', () => {
  it('has no circular import anywhere in the application code', () => {
    expect(findCycle(graph())).toBeNull();
  });

  it('the HTTP client and the stores do not import each other', () => {
    expect(importsOf('src/services/httpClient.js').filter((f) => f.startsWith('src/stores/') || f.startsWith('src/hooks/'))).toEqual([]);
    for (const store of ['useAuthStore', 'useWorkspaceStore', 'usePreferencesStore']) {
      expect(importsOf(`src/stores/${store}.js`).filter((f) => f.includes('httpClient') || f.startsWith('src/hooks/') || f.startsWith('src/components/'))).toEqual([]);
    }
  });

  it('the stores make no request: no fetch, no HTTP client, no service call', () => {
    for (const store of ['useAuthStore', 'useWorkspaceStore', 'usePreferencesStore']) {
      const text = read(`src/stores/${store}.js`);
      expect(text, store).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|createHttpClient|axios/);
      expect(importsOf(`src/stores/${store}.js`).filter((f) => f.startsWith('src/services/'))).toEqual([]);
    }
  });

  it('hooks hold no UI and no navigation, and import only stores and the error helper', () => {
    for (const file of walk(join(src, 'hooks')).filter((p) => !isTest(p) && /\.jsx?$/.test(p)).map(rel)) {
      const text = read(file);
      expect(text, file).not.toMatch(/react-router|useNavigate|window\.location|<[A-Z][A-Za-z]*[\s/>]|createRoot/);
      expect(importsOf(file).filter((f) => f.startsWith('src/components/') || f.startsWith('src/app/') || f.startsWith('src/features/')), file).toEqual([]);
      expect(text, file).not.toMatch(/\bfetch\s*\(|createHttpClient/);
    }
  });

  it('only the two persisted stores, the sign-out marker wrapper and the note of unresolved orders touch browser storage', () => {
    const users = code.filter((p) => /localStorage|sessionStorage/.test(strip(readFileSync(p, 'utf8')))).map(rel);
    expect(users.sort()).toEqual(['src/services/signOutMarker.js', 'src/services/unresolvedOrderStore.js', 'src/stores/useAuthStore.js', 'src/stores/usePreferencesStore.js']);
  });

  it('only the preferences and auth stores use the zustand middlewares, and persist always has a partialize allowlist', () => {
    const users = code.filter((p) => /zustand\/middleware/.test(readFileSync(p, 'utf8'))).map(rel);
    expect(users.sort()).toEqual(['src/stores/useAuthStore.js', 'src/stores/usePreferencesStore.js']);
    expect(read('src/stores/usePreferencesStore.js')).toMatch(/partialize:\s*partializePreferences/);
    expect(read('src/stores/useAuthStore.js')).toMatch(/partialize:\s*partializeAuth/);
    expect(read('src/stores/useWorkspaceStore.js')).not.toMatch(/persist|immer/); // the workspace stays in memory
  });

  it('zustand and immer are pinned dependencies (immer only for the auth store), and the project is still JavaScript only', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    expect(pkg.dependencies.zustand).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pkg.dependencies.immer).toMatch(/^\d+\.\d+\.\d+$/);
    expect(code.filter((p) => /from ['"](?:immer|zustand\/middleware\/immer)['"]/.test(readFileSync(p, 'utf8'))).map(rel)).toEqual(['src/stores/useAuthStore.js']);
    expect(pkg.devDependencies.typescript).toBeUndefined();
    expect(walk(src).filter((p) => /\.tsx?$/.test(p))).toEqual([]);
  });

  it('timers are created only inside the poller, the HTTP client and the masked value (which hides itself again)', () => {
    const users = code.filter((p) => /\bset(Timeout|Interval)\s*\(/.test(strip(readFileSync(p, 'utf8')))).map(rel);
    expect(users).toEqual(['src/components/molecules/MaskedValue.jsx', 'src/hooks/createPoller.js', 'src/services/httpClient.js']);
  });
});
