// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Batch 12a/12b: the architecture of the Portofolio, as the repository organises it (Atomic Design: shared atoms, molecules and organisms in src/components; a feature keeps its own molecules, organisms,
 * template and page as files of its folder, like src/features/dashboard and src/features/orders). The tests check the DIRECTION of dependencies and what a layer may not do, not folder names.
 */
const root = join(import.meta.dirname, '..', '..', '..');
const src = join(root, 'src');
const walk = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));
const rel = (p) => relative(root, p).split(sep).join('/');
const read = (p) => readFileSync(join(root, p), 'utf8');
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const importsOf = (p) => [...strip(read(p)).matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((match) => match[1]);
const name = (p) => p.split('/').pop();
const all = walk(src).filter((p) => /\.jsx?$/.test(p)).map(rel);
const app = all.filter((p) => !/\.test\./.test(p) && !p.startsWith('src/test/'));
const folder = app.filter((p) => p.startsWith('src/features/portfolio/'));

const MOLECULES = ['AllocationDonut.jsx', 'AllocationLegendItem.jsx', 'CardState.jsx', 'DeferredAction.jsx', 'PortfolioCard.jsx', 'PortfolioLink.jsx', 'PortfolioMetric.jsx'];
const ORGANISMS = ['AllocationCard.jsx', 'EquitySummaryCard.jsx', 'HoldingsCard.jsx', 'LedgerCard.jsx', 'PortfolioHero.jsx', 'RunCard.jsx'];
const TEMPLATE = ['PortfolioTemplate.jsx'];
const PAGE = ['PortfolioPage.jsx'];
const HELPERS = ['portfolioFormat.js', 'portfolioLinks.js', 'messages.js'];
const DATA = ['portfolioModel.js', 'usePortfolio.js'];
const LAYERS = { molecule: MOLECULES, organism: ORGANISMS, template: TEMPLATE, page: PAGE };
const PRESENTATION = [...MOLECULES, ...ORGANISMS, ...TEMPLATE, ...PAGE, ...HELPERS];
const layerOf = (file) => Object.entries(LAYERS).find(([, names]) => names.includes(name(file)))?.[0] ?? null;
const localImports = (file) => importsOf(file).filter((i) => i.startsWith('./')).map((i) => i.replace(/^\.\//, ''));

describe('Batch 12b: the files of the Portofolio', () => {
  it('has exactly the files of its layers, its helpers and its data layer; nothing else (no preview, no fixture: the sample figures are a test file)', () => {
    expect(folder.map(name).sort()).toEqual([...PRESENTATION, ...DATA].sort());
    expect(statSync(join(src, 'app/pages/PortfolioRoute.jsx')).isFile()).toBe(true);
  });

  it('the route table sends /app/portfolio to the route and nothing else of the customer area changed', () => {
    const routes = read('src/app/routes.jsx');
    expect(routes).toContain('<Route path="portfolio" element={<PortfolioRoute />} />');
    expect(routes).not.toMatch(/path="portfolio[^"]*\/|portfolio\/:/);
    for (const kept of ['<Route index element={<DashboardRoute />} />', '<Route path="orders" element={<OrdersRoute />} />', '<Route path="market" element={<MarketRoute />} />', '<Route path="funding" element={<FundingRoute />} />']) expect(routes).toContain(kept);
  });
});

describe('Atomic Design: dependencies point one way (page → template/organisms → molecules → shared atoms)', () => {
  const RANK = { molecule: 1, organism: 2, template: 3, page: 4 };

  it('no layer imports a layer above it or beside the template: molecules import no organism, template or page; organisms import no template or page; the template imports no section', () => {
    for (const file of folder.filter((p) => layerOf(p))) {
      for (const dependency of localImports(file)) {
        const target = layerOf(dependency);
        if (target === null) continue;
        expect(RANK[target], `${name(file)} imports ${dependency}`).toBeLessThanOrEqual(RANK[layerOf(file)]);
      }
    }
    expect(localImports('src/features/portfolio/PortfolioTemplate.jsx')).toEqual([]);
    for (const file of folder.filter((p) => layerOf(p) === 'organism')) expect(localImports(file).filter((i) => ORGANISMS.includes(i)), name(file)).toEqual([]);
  });

  it('the page composes the template and the organisms; only the route imports the page, and only the route imports the data hook', () => {
    expect(localImports('src/features/portfolio/PortfolioPage.jsx')).toEqual(expect.arrayContaining(['PortfolioTemplate.jsx', ...ORGANISMS]));
    const importersOf = (target) => app.filter((p) => importsOf(p).some((i) => i.endsWith(`/${target}`) || i === `./${target}`)).map(name).sort();
    expect(importersOf('PortfolioPage.jsx')).toEqual(['PortfolioRoute.jsx']);
    expect(importersOf('usePortfolio.js')).toEqual(['PortfolioRoute.jsx']);
    expect(importersOf('portfolioModel.js')).toEqual(['usePortfolio.js']);
  });

  it('there are no circular dependencies among the files of the feature', () => {
    const graph = new Map(folder.map((p) => [name(p), localImports(p)]));
    const visiting = new Set();
    const done = new Set();
    const visit = (node, trail) => {
      if (done.has(node)) return;
      expect(visiting.has(node), `cycle: ${[...trail, node].join(' → ')}`).toBe(false);
      visiting.add(node);
      for (const next of graph.get(node) ?? []) if (graph.has(next)) visit(next, [...trail, node]);
      visiting.delete(node);
      done.add(node);
    };
    for (const node of graph.keys()) visit(node, []);
  });

  it('nothing in the shared components (src/components) or in another feature knows the Portofolio (only its own service, route, and the read transport that builds the service)', () => {
    for (const file of app.filter((p) => !p.startsWith('src/features/portfolio/') && !['src/app/pages/PortfolioRoute.jsx', 'src/app/routes.jsx', 'src/services/portfolioApi.js', 'src/services/readTransport.js'].includes(p))) {
      expect(importsOf(file).filter((i) => /portfolio/i.test(i)), file).toEqual([]);
    }
  });
});

describe('the shared atoms are reused, not copied; the layers hold no data access and no financial arithmetic', () => {
  it('money, time and buttons come from the shared components: no local MoneyText, Button, StatusBadge, Timestamp, Spinner or Icon, and no hand-made "Rp" formatting', () => {
    for (const file of folder.filter((p) => PRESENTATION.includes(name(p)))) {
      const text = strip(read(file));
      expect(text, file).not.toMatch(/(?:function|const)\s+(MoneyText|Button|StatusBadge|Timestamp|Spinner|Icon|TextInput)\b/);
      expect(text, file).not.toMatch(/['"`]Rp|formatIDR|Intl\.NumberFormat\([^)]*currency|toFixed\(/);
    }
    const usesShared = folder.filter((p) => /from '\.\.\/\.\.\/components\/index\.js'/.test(read(p))).map(name);
    expect(usesShared).toEqual(expect.arrayContaining(['EquitySummaryCard.jsx', 'HoldingsCard.jsx', 'LedgerCard.jsx', 'RunCard.jsx', 'PortfolioMetric.jsx', 'DeferredAction.jsx', 'PortfolioPage.jsx']));
  });

  it('the layers know no router, API, auth, store, mock layer, storage, timer, channel or lock; they import no hook or service', () => {
    for (const file of folder.filter((p) => PRESENTATION.includes(name(p)))) {
      const raw = read(file);
      const text = strip(raw);
      expect(raw, file).not.toMatch(/from\s+['"]react-router/);
      expect(text, file).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|createHttpClient|useAuthStore|useWorkspaceStore|useReadResource|usePolling|createPoller|localStorage|sessionStorage|document\.cookie|navigator\.locks|BroadcastChannel|\bset(?:Timeout|Interval)\b|useEffect|useState/);
      expect(importsOf(file).filter((i) => /services\/|stores\/|mocks\/|hooks\/|\/test\/|usePortfolio|portfolioModel|features\//.test(i)), file).toEqual([]);
    }
  });

  it('no financial calculation: no money arithmetic helpers, no BigInt, no reduce/sum of amounts, no parsing of money; the ring only draws the shares it is given', () => {
    for (const file of folder.filter((p) => PRESENTATION.includes(name(p)))) {
      const text = strip(read(file));
      expect(text, file).not.toMatch(/moneyToMinor|minorToMoney|compareMoney|parseMoneyInput|BigInt|parseFloat\(|Number\.parseFloat|Number\(\s*(?:holding|equity|entry|slice\.amount|run)/);
    }
    // the only arithmetic over figures is the geometry of the ring (and the whole-check of its shares)
    const arithmetic = folder.filter((p) => PRESENTATION.includes(name(p)) && /\.reduce\(/.test(strip(read(p)))).map(name);
    expect(arithmetic.sort()).toEqual(['AllocationDonut.jsx', 'portfolioFormat.js']);
  });

  it('nothing buys, sells, cancels or changes anything: no form, no input, no submit, no HTTP verb; the only write is the run card calling the runAction its page gives', () => {
    for (const file of folder.filter((p) => PRESENTATION.includes(name(p)))) {
      const text = strip(read(file));
      expect(text, file).not.toMatch(/<form|<input|<textarea|<select|type="submit"|\bPOST\b|\bPUT\b|\bPATCH\b|\bDELETE\b|onSubmit|onChange|window\.open|dialog/);
      // the only handler a card may have is the reload of a READ (a note about reads that disagree): never a write
      // "Mulai run baru" is the one other handler: the page gives it (runAction), and the card only calls it
      const allowed = ['section.reload', ...(name(file) === 'RunCard.jsx' ? ['runAction.pending ? runAction.onStatus : runAction.onStart'] : [])];
      expect([...text.matchAll(/onClick=\{([^}]*)\}/g)].map((m) => m[1]).filter((handler) => !allowed.includes(handler)), file).toEqual([]);
    }
    expect(read('src/features/portfolio/DeferredAction.jsx')).toMatch(/<Button[^>]*\bdisabled\b/);
    expect(read('src/features/portfolio/HoldingsCard.jsx')).not.toMatch(/<tr[^>]*(onClick|href|to=)/); // no clickable row: the instrument is a real link in its own cell
  });

  it('the data layer is separate: the hook reads through the read transport and the read hook only, the model is pure (no React, no request, no store), and neither touches the router, a mock or storage', () => {
    const hook = importsOf('src/features/portfolio/usePortfolio.js').sort();
    expect(hook).toEqual(['../../hooks/requestContext.js', '../../hooks/useReadResource.js', '../../i18n/index.js', '../../services/readTransport.js', '../../stores/useAuthStore.js', '../dashboard/dashboardModel.js', '../market/useWorkspaceAccount.js', './portfolioModel.js', 'react'].sort());
    expect(importsOf('src/features/portfolio/portfolioModel.js').sort()).toEqual(['../../i18n/translate.js', '../../utils/dates.js', '../../utils/money.js', '../../utils/runs.js', '../dashboard/dashboardModel.js', './messages.js']);
    for (const file of ['usePortfolio.js', 'portfolioModel.js']) {
      const raw = read(`src/features/portfolio/${file}`);
      expect(strip(raw), file).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|createHttpClient|localStorage|sessionStorage|document\.cookie|navigator\.locks|BroadcastChannel|\bset(?:Timeout|Interval)\b|createPoller|usePolling/);
      expect(raw, file).not.toMatch(/from\s+['"]react-router/);
    }
    expect(strip(read('src/features/portfolio/portfolioModel.js'))).not.toMatch(/from 'react'|useState|useEffect/);
  });

  it('exact arithmetic (BigInt) lives only in the model, and only to CHECK the contract\'s identities: the cards never calculate', () => {
    const users = folder.filter((p) => /BigInt|moneyToMinor|minorToMoney/.test(strip(read(p)))).map(name);
    expect(users).toEqual(['portfolioModel.js']);
    expect(strip(read('src/features/portfolio/portfolioModel.js'))).not.toMatch(/minorToMoney|moneyFromMinor/); // nothing computed is ever shown: no amount is made from others
  });

  it('the service offers reads of the four contract endpoints only: no write, no summary, allocation or ledger endpoint, and the transport is the read transport', () => {
    const service = strip(read('src/services/portfolioApi.js'));
    expect(service).not.toMatch(/\.(post|put|patch|delete)\(|\bPOST\b|\bPUT\b|\bPATCH\b|\bDELETE\b|fetch\s*\(/);
    expect([...service.matchAll(/accountPath\(accountId(?:, '([^']+)')?\)/g)].map((m) => m[1] ?? '').sort()).toEqual(['', '/cash', '/performance', '/positions']);
    expect(service).not.toMatch(/transfers|statements|ledger|allocation|summary/);
    expect(importsOf('src/services/portfolioApi.js').sort()).toEqual(['../utils/portfolioContract.js', './appError.js']);
    expect(read('src/services/readTransport.js')).toMatch(/createPortfolioApi\(getReadTransport\(\)\)/);
  });

  it('no application file imports the mock layer or a test fixture for the Portofolio (the data comes from the API, or from its mock, never from a sample in the bundle)', () => {
    for (const file of [...folder, 'src/app/pages/PortfolioRoute.jsx', 'src/services/portfolioApi.js', 'src/utils/portfolioContract.js']) expect(importsOf(file).filter((i) => /mocks\/|\/test\/|[Ff]ixture/.test(i)), file).toEqual([]);
    expect(importsOf('src/app/pages/PortfolioRoute.jsx').sort()).toEqual(['../../features/portfolio/PortfolioPage.jsx', '../../features/portfolio/messages.js', '../../features/portfolio/portfolioLinks.js', '../../features/portfolio/usePortfolio.js', '../../features/runCreation/NewRunDialogs.jsx', '../../features/runCreation/useNewRun.js', '../../i18n/index.js', 'react-router']);
    expect(app.filter((p) => /[Ff]ixture|Preview/.test(name(p)) && p.includes('portfolio'))).toEqual([]);
    expect(statSync(join(src, 'test/portfolioFixtures.js')).isFile()).toBe(true);
    const importers = all.filter((p) => importsOf(p).some((i) => /portfolioFixtures/.test(i)));
    expect(importers.every((p) => /\.test\./.test(p))).toBe(true);
  });
});

describe('Batch 12c: navigation from a holding goes through the route-link adapter and the contract\'s id', () => {
  it('HoldingsCard links through PortfolioLink (the context supplied by the route; no router import) to /app/market/{instrumentId} built from the instrument id, never from the symbol or the name; no new route exists', () => {
    const card = strip(read('src/features/portfolio/HoldingsCard.jsx'));
    expect(localImports('src/features/portfolio/HoldingsCard.jsx')).toContain('PortfolioLink.jsx');
    expect(card).toMatch(/to=\{`\/app\/market\/\$\{holding\.instrumentId\}`\}/);
    expect(card).not.toMatch(/\/app\/market\/\$\{holding\.(symbol|name)/);
    expect(card).toMatch(/Number\.isSafeInteger\(holding\.instrumentId\) && holding\.instrumentId > 0/);
    const routes = read('src/app/routes.jsx');
    expect([...routes.matchAll(/path="(market[^"]*)"/g)].map((m) => m[1])).toEqual(['market', 'market/:instrumentId']);
    for (const file of folder) expect(read(file), file).not.toMatch(/from\s+['"]react-router/);
  });

  it('the only thing a card may call is the reload of its own reads (section.reload): that is a GET again, never a write', () => {
    expect(read('src/features/portfolio/usePortfolio.js')).toMatch(/reload: \(\) => Promise\.all\(\[performance\.refresh\(\), cash\.refresh\(\)\]\)/);
    expect(read('src/features/portfolio/usePortfolio.js')).toMatch(/reload = \(\) => Promise\.all\(\[positions\.refresh\(\), performance\.refresh\(\)\]\)/);
  });
});

describe('the illustration is an original FigCraft file converted for the web, and the original was not touched', () => {
  it('the hero image is in public/assets/illustrations as WebP (small), and no PNG copy was added to the repository', () => {
    const asset = join(root, 'public/assets/illustrations/portofolio-hero.webp');
    expect(existsSync(asset)).toBe(true);
    expect(statSync(asset).size).toBeLessThan(120 * 1024);
    expect(existsSync(join(root, 'public/assets/illustrations/portofolio.png'))).toBe(false);
    expect(read('src/features/portfolio/PortfolioHero.jsx')).toContain('assets/illustrations/portofolio-hero.webp');
  });
});
