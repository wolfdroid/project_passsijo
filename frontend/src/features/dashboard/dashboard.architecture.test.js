// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..', '..', '..');
const src = join(root, 'src');
const walk = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));
const rel = (p) => relative(root, p).split(sep).join('/');
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const code = walk(src).filter((p) => /\.jsx?$/.test(p) && !/\.test\./.test(p) && !rel(p).startsWith('src/test/'));
const dashboard = code.filter((p) => rel(p).startsWith('src/features/dashboard/'));
const read = (p) => strip(readFileSync(join(root, p), 'utf8'));
const importsOf = (p) => [...read(p).matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((match) => match[1]);

describe('Batch 9a/9b: the Beranda is presentation on top of a data layer', () => {
  it('has the expected files in src/features/dashboard: no fixture, no preview, no chart of an invented series', () => {
    expect(dashboard.map((p) => p.split(sep).pop()).sort()).toEqual([
      'CommunityCard.jsx', 'DashboardHero.jsx', 'DashboardLink.jsx', 'DashboardPage.jsx', 'EquityCard.jsx', 'IndexCard.jsx', 'Missing.jsx', 'NextStepCards.jsx',
      'Panel.jsx', 'PositionsCard.jsx', 'RecentOrdersCard.jsx', 'ResearchCard.jsx', 'SectionView.jsx', 'dashboardFormat.js', 'dashboardLinks.js', 'dashboardModel.js',
      'messages.js', 'useDashboardData.js',
    ]);
  });

  it('presentation components fetch nothing and know no service, store, router, mock or storage: they draw the props they are given', () => {
    const pure = dashboard.filter((p) => /\.jsx$/.test(p));
    expect(pure.length).toBeGreaterThan(8);
    for (const file of pure) {
      const text = read(rel(file));
      expect(readFileSync(file, 'utf8'), rel(file)).not.toMatch(/from\s+['"]react-router/);
      expect(text, rel(file)).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|createHttpClient|useAuthStore|useWorkspaceStore|localStorage|sessionStorage|document\.cookie|navigator\.locks|BroadcastChannel|\bset(Timeout|Interval)\s*\(|navigate\(|useReadResource/);
      expect(importsOf(rel(file)).filter((i) => /services\/|stores\/|mocks\/|hooks\//.test(i)), rel(file)).toEqual([]);
    }
  });

  it('only the hook useDashboardData reaches the data service, the read hook and the stores', () => {
    const users = dashboard.filter((p) => importsOf(rel(p)).some((i) => /services\/|stores\/|hooks\//.test(i))).map(rel);
    expect(users).toEqual(['src/features/dashboard/useDashboardData.js']);
    expect(importsOf('src/features/dashboard/useDashboardData.js').sort()).toEqual([
      '../../hooks/requestContext.js', '../../hooks/syncWorkspaceAccounts.js', '../../hooks/useReadResource.js', '../../i18n/index.js', '../../services/readTransport.js', '../../stores/useAuthStore.js', '../../stores/useWorkspaceStore.js',
      './dashboardModel.js', 'react',
    ]);
  });

  it('no file of the application imports the mock layer or a fixture for the Beranda (the data comes from the API, or from its mock)', () => {
    for (const file of code) {
      const text = read(rel(file));
      if (file.startsWith(join(src, 'mocks'))) continue;
      expect(text, rel(file)).not.toMatch(/dashboardFixture|DashboardPreview/);
    }
    expect(importsOf('src/app/pages/DashboardRoute.jsx').sort()).toEqual([
      '../../features/dashboard/DashboardPage.jsx', '../../features/dashboard/dashboardLinks.js', '../../features/dashboard/useDashboardData.js', '../../features/onboarding/onboardingModel.js', '../../services/educationApi.js', 'react-router', // Batch 18c: the pure "server confirmed no account" check (D-05)
    ]);
  });

  it('the data service only reads: its source has no write method, and it never builds its own client', () => {
    const service = read('src/services/dashboardApi.js');
    expect(service).not.toMatch(/\.(post|put|patch|delete|request)\(|createHttpClient|fetch\(|localStorage|sessionStorage|useAuthStore|getState/);
    expect(importsOf('src/services/dashboardApi.js').sort()).toEqual(['../utils/dashboardContract.js', './appError.js']);
    const transport = read('src/services/readTransport.js');
    expect(transport).toMatch(/Object\.freeze\(\{ get: \(path, options = \{\}\) => transport\.get\(path, \{ \.\.\.options, auth: 'bearer' \}\) \}\)/);
    expect(transport).not.toMatch(/\.(post|put|patch|delete|request)\(/);
  });

  it('the contract helpers are pure: no React, store, network, storage or timer', () => {
    expect(importsOf('src/utils/dashboardContract.js').sort()).toEqual(['./dates.js', './identifiers.js', './money.js', './profileContract.js']);
    expect(read('src/utils/dashboardContract.js')).not.toMatch(/localStorage|sessionStorage|fetch\(|useAuthStore|setTimeout|\bwindow\b|\bdocument\b/);
  });

  it('the read hook stays the only place that starts a read: no polling and no timer in the dashboard', () => {
    for (const file of dashboard) expect(read(rel(file)), rel(file)).not.toMatch(/usePolling|createPoller|\bset(Timeout|Interval)\s*\(/);
  });

  it('every picture is decorative (empty alt) and a dashboard illustration is an original FigCraft file copied to public/assets', () => {
    for (const file of dashboard) {
      for (const tag of readFileSync(file, 'utf8').match(/<img[\s\S]*?\/>/g) ?? []) expect(tag, rel(file)).toMatch(/alt=""/);
    }
    for (const name of ['beranda-hero.webp', 'beranda-pelajari.webp', 'beranda-latih-order.webp', 'beranda-evaluasi.webp']) {
      expect(statSync(join(root, 'public', 'assets', 'illustrations', name)).size, name).toBeGreaterThan(1000);
    }
  });

  it('the route table sends /app to the Beranda route and no other customer page changed', () => {
    const routes = readFileSync(join(src, 'app/routes.jsx'), 'utf8');
    expect(routes).toMatch(/<Route index element=\{<DashboardRoute \/>\} \/>/);
    expect(routes.match(/<DashboardRoute/g)).toHaveLength(1);
    expect(routes).toMatch(/<Route path="market" element=\{<MarketRoute \/>\} \/>/); // Batch 10a
    expect(routes).toMatch(/<Route path="portfolio" element=\{<PortfolioRoute \/>\} \/>/); // Batch 12a: the Portofolio has its own route (before it was a placeholder)
  });

  it('the layout was not changed for the Beranda: the page uses the existing frame (the layout\'s only change is the Pantauan strip of Batch 10d, which knows nothing of the Beranda)', () => {
    const layout = readFileSync(join(src, 'app/layouts/CustomerLayout.jsx'), 'utf8');
    expect(layout).toMatch(/<PantauanStrip section=\{pantauan\}/);
    expect(layout).not.toMatch(/dashboard/i);
  });

  it('the mock layer answers the three new reads and only reads them', () => {
    for (const file of ['src/mocks/handlers/research.js', 'src/mocks/handlers/community.js']) {
      const text = read(file);
      expect(text).toMatch(/http\.get\(/);
      if (!file.endsWith('community.js')) expect(text).not.toMatch(/http\.(post|put|patch|delete)\(/); // community.js also has the profile screens' changes (src/mocks/architecture.test.js lists them)
    }
    expect(read('src/mocks/handlers/market.js')).toMatch(/apiPath\('\/market\/indices'\)/);
    // the three files that hold the Beranda's presentation figures must not be reachable from the application
    const roots = code.filter((p) => !rel(p).startsWith('src/mocks/') && rel(p) !== 'src/main.jsx'); // main.jsx is the one dev-only mock entry
    expect(roots.filter((p) => importsOf(rel(p)).some((i) => /mocks\//.test(i))).map(rel)).toEqual([]);
    expect(dirname(resolve(src))).toBe(root);
  });
});
