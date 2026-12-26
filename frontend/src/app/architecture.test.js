// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..', '..');
const src = join(root, 'src');
const walk = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));
const rel = (p) => relative(root, p).split(sep).join('/');
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const isTest = (p) => /\.test\.jsx?$/.test(p);
const all = walk(src);
const code = all.filter((p) => /\.jsx?$/.test(p) && !isTest(p) && !rel(p).startsWith('src/test/'));
const app = code.filter((p) => rel(p).startsWith('src/app/'));
const read = (p) => strip(readFileSync(p, 'utf8'));

describe('architecture of layouts, routing and state components (Batch 7)', () => {
  it('react-router is a pinned dependency (7.18.7), and no other router, i18n or state library was added (immer only as the zustand middleware of the auth store)', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    expect(pkg.dependencies['react-router']).toBe('7.18.7');
    expect(pkg.dependencies.immer).toBe('11.2.26');
    for (const name of ['react-router-dom', 'i18next', 'react-i18next', 'react-intl', 'typescript']) {
      expect(pkg.dependencies[name] ?? pkg.devDependencies[name], name).toBeUndefined();
    }
  });

  it('the access token is read only by the services and the auth store: no page, layout, hook or component holds it (so React DevTools never shows it)', () => {
    const holders = code.filter((p) => /\baccessToken\b/.test(read(p))).map(rel);
    for (const file of holders) expect(/^src\/(services|stores)\/|^src\/utils\/authContract\.js$|^src\/mocks\//.test(file), file).toBe(true);
    expect(holders).toContain('src/stores/useAuthStore.js');
  });

  it('only src/app uses the router: components, stores, hooks and services do not', () => {
    const users = code.filter((p) => /from\s+['"]react-router/.test(readFileSync(p, 'utf8'))).map(rel);
    for (const file of users) expect(file.startsWith('src/app/'), file).toBe(true);
    expect(users.length).toBeGreaterThan(0);
  });

  it('there is exactly one BrowserRouter, in App.jsx', () => {
    const users = code.filter((p) => /\bBrowserRouter\b/.test(read(p))).map(rel);
    expect(users).toEqual(['src/app/App.jsx']);
  });

  it('the app code never calls the API, never imports the mock layer, and never creates a session', () => {
    for (const file of [...app, ...code.filter((p) => rel(p).startsWith('src/components/'))]) {
      const text = read(file);
      expect(text, rel(file)).not.toMatch(/\bfetch\s*\(|createHttpClient|XMLHttpRequest/);
      expect(text, rel(file)).not.toMatch(/mocks\//);
      expect(text, rel(file)).not.toMatch(/\bsetSession\b|\bmarkAnonymous\b|\bacceptRefreshedToken\b|signIn|signOut|login\(|logout\(/);
    }
    expect(readFileSync(join(src, 'main.jsx'), 'utf8')).toMatch(/await import\('\.\/mocks\/browser\.js'\)/); // still the only mock entry
  });

  it('the app reads the one auth store and only the guard can acknowledge a notice', () => {
    const stores = all.filter((p) => /src\/stores\/[^/]+\.js$/.test(p.split(sep).join('/')) && !isTest(p)).map((p) => rel(p).split('/').pop());
    expect(stores.sort()).toEqual(['useAuthStore.js', 'usePreferencesStore.js', 'useWorkspaceStore.js']);
    for (const file of app) expect(read(file), rel(file)).not.toMatch(/useAuthStore\.(setState|getState\(\)\.(set|clear|accept|mark|update))|\.endSession\(/);
    expect(app.filter((file) => /\.consumeSessionNotice\(/.test(read(file))).map(rel)).toEqual(['src/app/guards.jsx']);
  });

  it('only the login screen (8e-1), the Beranda (9a/9b: src/features/dashboard, its route, its data service and contract) exist; the register page (18b: src/features/auth/RegisterPage.jsx) exists; no AccountSelector yet', () => {
    const names = all.map((p) => rel(p).toLowerCase()).filter((n) => !/\.test\.jsx?$/.test(n));
    expect(names.filter((n) => /registerpage|accountselector/.test(n))).toEqual(['src/features/auth/registerpage.jsx']);
    const dashboard = names.filter((n) => /loginpage|dashboard/.test(n));
    for (const name of dashboard) {
      expect(/^src\/features\/auth\/loginpage\.jsx$|^src\/features\/dashboard\/|^src\/app\/pages\/dashboardroute\.jsx$|^src\/services\/dashboardapi\.js$|^src\/utils\/dashboardcontract\.js$|^src\/test\//.test(name), name).toBe(true);
    }
    expect(dashboard).toContain('src/features/auth/loginpage.jsx');
  });

  it('the language comes from src/i18n only (ADR 0006): no i18n library (above), no locale folders, no second way to set it', () => {
    for (const file of app) expect(read(file), rel(file)).not.toMatch(/useTranslation|setLanguage|setLocale/);
    expect(all.map(rel).filter((p) => /locales?\//.test(p))).toEqual([]);
  });

  it('layouts and pages do not start timers or polling', () => {
    for (const file of app) expect(read(file), rel(file)).not.toMatch(/\bset(Timeout|Interval)\s*\(|usePolling|useReadResource/);
  });

  it('only the layouts own the page frame, and pages are plain placeholders without business content', () => {
    for (const file of app.filter((p) => rel(p).startsWith('src/app/pages/'))) {
      const text = read(file);
      expect(text, rel(file)).not.toMatch(/Rp\s?\d|BNSA|BMDK|TLNK|PNGN|<table|<input|<form|<select/);
    }
  });

  it('copied assets exist and are the original FigCraft files (names unchanged)', () => {
    const brand = readdirSync(join(root, 'public', 'assets', 'brand')).sort();
    expect(brand).toEqual(['logo_bions_teal.png', 'logo_bions_white.png', 'logo_bnisek_white.png']);
  });

  it('the staff sidebar colours are design tokens, not hard-coded values', () => {
    const css = readFileSync(join(src, 'styles', 'index.css'), 'utf8');
    expect(css).toMatch(/--color-nav-ink:\s*#c7d7d8/i);
    expect(css).toMatch(/--color-nav-active:\s*#1a5d5e/i);
    expect(read(join(src, 'app', 'layouts', 'StaffLayout.jsx'))).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it('no hex colour or arbitrary pixel width is hard-coded in layouts or state components (tokens only)', () => {
    const files = [...app.filter((p) => rel(p).includes('/layouts/')), join(src, 'components', 'organisms', 'StateViews.jsx'), join(src, 'components', 'organisms', 'ComingSoon.jsx')];
    for (const file of files) {
      const text = read(file);
      expect(text, rel(file)).not.toMatch(/#[0-9a-fA-F]{6}\b/);
      expect(text, rel(file)).not.toMatch(/(?<![-\w])w-\[\d+px\]/);
    }
  });
});
