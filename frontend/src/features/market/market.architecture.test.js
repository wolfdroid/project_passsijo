// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..', '..', '..');
const src = join(root, 'src');
const walk = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));
const rel = (p) => relative(root, p).split(sep).join('/');
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const code = walk(src).filter((p) => /\.jsx?$/.test(p) && !/\.test\./.test(p) && !rel(p).startsWith('src/test/'));
const market = code.filter((p) => rel(p).startsWith('src/features/market/'));
const read = (p) => strip(readFileSync(join(root, p), 'utf8'));
const importsOf = (p) => [...read(p).matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((match) => match[1]);

const PRESENTATION = ['Card.jsx', 'Fact.jsx', 'IndexSummaryCards.jsx', 'LearnDiscussCard.jsx', 'MarketHero.jsx', 'MarketLink.jsx', 'MarketPage.jsx', 'Missing.jsx', 'PantauanStrip.jsx', 'PositionCard.jsx', 'PriceChange.jsx', 'StockChartPanel.jsx', 'StockDetailPage.jsx', 'StockListCard.jsx', 'TradingInfoCard.jsx', 'WatchlistAction.jsx', 'chartModel.js', 'chartRanges.js', 'format.js', 'marketLinks.js', 'messages.js', 'sessionReference.js'];
const DATA = ['pantauanContext.js', 'useMarketPage.js', 'usePantauan.js', 'useStockDetail.js', 'useWorkspaceAccount.js'];
const name = (p) => p.split(sep).pop();

describe('Batch 10b/10c: Pasar and Detail saham draw state; the data layer is separate', () => {
  it('has the expected files in src/features/market: presentation, three read hooks, and nothing else (no preview, no fixture)', () => {
    expect(market.map(name).sort()).toEqual([...PRESENTATION, ...DATA].sort());
    for (const file of ['MarketRoute.jsx', 'StockDetailRoute.jsx']) expect(statSync(join(src, 'app/pages', file)).isFile()).toBe(true);
  });

  it('the presentation knows no router, API, auth, store, mock layer, storage, timer, channel or lock: it draws what it is given', () => {
    for (const file of market.filter((p) => PRESENTATION.includes(name(p)))) {
      const text = read(rel(file));
      expect(readFileSync(file, 'utf8'), rel(file)).not.toMatch(/from\s+['"]react-router/);
      expect(text, rel(file)).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|createHttpClient|useAuthStore|useWorkspaceStore|useReadResource|localStorage|sessionStorage|document\.cookie|navigator\.locks|BroadcastChannel|\bset(Timeout|Interval)\s*\(|navigate\(|usePolling/);
      expect(importsOf(rel(file)).filter((i) => /services\/|stores\/|mocks\/|hooks\//.test(i)), rel(file)).toEqual([]);
    }
  });

  it('the read hooks read through the existing read transport and read hook only: no fetch, no HTTP client, no mock layer, no router, no storage, no timer, no write; the one poll is the 1-minute chart, once a minute', () => {
    for (const file of market.filter((p) => DATA.includes(name(p)))) {
      // the two timers: one marks the price on screen old after the server's age limit, one the market phase ended; they read nothing
      const text = read(rel(file)).replace('setTimeout(() => setExpired(quote.data)', '').replace('setTimeout(() => setEnded(phase.data)', '')
        .replace("import { usePolling } from '../../hooks/usePolling.js'", '').replace('usePolling(() => Promise.all([minutes.refresh(), quote.refresh()]), { intervalMs: MINUTE, enabled: perMinute,', '');
      expect(readFileSync(file, 'utf8'), rel(file)).not.toMatch(/from\s+['"]react-router/);
      expect(text, rel(file)).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|createHttpClient|createAuthTransport|authServices|localStorage|sessionStorage|document\.cookie|navigator\.locks|BroadcastChannel|\bset(Timeout|Interval)\s*\(|usePolling|\.(post|put|patch|delete)\s*\(/);
      expect(importsOf(rel(file)).filter((i) => /mocks\/|authServices|httpClient|authTransport/.test(i)), rel(file)).toEqual([]);
      expect(importsOf(rel(file)).filter((i) => /services\//.test(i) && !/\/(readTransport|appError)\.js$/.test(i)), rel(file)).toEqual([]); // the read transport (and its error type) only
    }
  });

  it('the chart is SVG drawn by the panel itself: no charting library is imported, and the bars are read only by the hook through the service', () => {
    for (const file of market) expect(importsOf(rel(file)).filter((i) => /recharts|chart\.js|d3|victory|visx|echarts|lightweight-charts/.test(i)), rel(file)).toEqual([]);
    expect(read('src/features/market/useStockDetail.js')).toMatch(/market\.getBars/);
    expect(code.filter((p) => /getBars/.test(readFileSync(p, 'utf8'))).map(rel).sort()).toEqual(['src/features/market/useStockDetail.js', 'src/services/marketApi.js']);
  });

  it('the chart ranges never read this device\'s clock: no clock call (`new Date()`, `Date.now`), time zone or locale call in the ranges, the session reference or the detail hook (the server\'s day comes from the default bars answer)', () => {
    for (const file of ['chartRanges.js', 'sessionReference.js', 'useStockDetail.js']) {
      expect(read(`src/features/market/${file}`), file).not.toMatch(/new Date\(\)|Date\.now|Intl\.|getTimezoneOffset|toLocale|referenceDay|performance\.now/);
    }
    expect(read('src/features/market/useStockDetail.js')).toMatch(/serverToday = base\.hasLoaded \? base\.data\.to : null/);
  });

  it('nothing sends an order: no form, no input of a price or quantity, no submit, in the detail screens', () => {
    for (const file of ['StockDetailPage.jsx', 'PositionCard.jsx', 'TradingInfoCard.jsx', 'StockChartPanel.jsx']) {
      const text = read(`src/features/market/${file}`);
      expect(text, file).not.toMatch(/<form|<input|type="submit"|onSubmit|onChange=|createOrder|submitOrder/);
    }
  });

  it('no mock figure is part of the application: the preview files and fixture are gone, and no application file reads the test fixture or the mock layer', () => {
    for (const file of ['MarketPreview.jsx', 'StockPreview.jsx', 'marketPreviewData.js']) expect(market.map(name)).not.toContain(file);
    expect(code.filter((p) => /marketFixtures|marketPreviewData|MarketPreview|StockPreview/.test(readFileSync(p, 'utf8'))).map(rel)).toEqual([]);
    const marketRoute = readFileSync(join(src, 'app/pages/MarketRoute.jsx'), 'utf8');
    expect(marketRoute).not.toMatch(/import\.meta\.env|lazy\(|mocks\/|isMock/); // the screens are the same in every mode: the data layer decides where the data comes from
    // Detail saham is the same in every mode, except the build-time-gated, lazily loaded development preview of the order REVIEW dialog (Batch 13c; see features/ticket): never data, never the mock layer.
    const detailRoute = readFileSync(join(src, 'app/pages/StockDetailRoute.jsx'), 'utf8');
    expect(detailRoute).not.toMatch(/mocks\/|isMock|marketFixtures/);
    expect([...detailRoute.matchAll(/lazy\(\(\) => import\('([^']+)'\)\)/g)].map((m) => m[1])).toEqual(['../../features/ticket/OrderReviewPreview.jsx', '../../features/ticket/SubmissionResultPreview.jsx', '../../features/cancellation/CancelPreview.jsx', '../../features/runCreation/NewRunPreview.jsx']); // Batch 15c: the fourth, the new-run preview, behind the SAME gate; Batch 14c: the second development preview, same build-time gate; Batch 15b: the third, the cancellation preview, behind the SAME gate (the next line)
    expect(detailRoute).toMatch(/import\.meta\.env\.DEV && \(import\.meta\.env\.VITE_API_MODE === 'mock'/);
  });

  it('only the market data service names the market paths (plus the Beranda\'s own, from Batch 9b); the routes use hooks, not services', () => {
    expect(code.filter((p) => rel(p).startsWith('src/services/') && /\/instruments|\/market\//.test(read(rel(p)))).map(rel).sort()).toEqual(['src/services/dashboardApi.js', 'src/services/marketApi.js']);
    for (const route of ['MarketRoute.jsx', 'StockDetailRoute.jsx']) expect(importsOf(`src/app/pages/${route}`).filter((i) => /services|stores/.test(i))).toEqual([]);
    const api = read('src/services/marketApi.js');
    expect(api).not.toMatch(/\.(post|put|patch|delete)\s*\(|\/search|\/market\/dashboard|interval|resolution/);
    expect(api).toMatch(/\/bars/);
    expect(api).toMatch(/to === undefined \? \{ from \} : \{ from, to \}/); // the only parameters the contract has for the bars
    expect(api).toMatch(/query: \{ page, pageSize, \.\.\.\(q === '' \? \{\} : \{ q \}\) \}/); // MKT-08: the search is the server's
  });

  it('no charting library was added (Recharts is not in the project; the chart is SVG, see docs/backend-dependencies.md MKT-18)', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    for (const name of ['recharts', 'chart.js', 'd3', 'victory', 'visx', 'echarts']) expect(pkg.dependencies[name] ?? pkg.devDependencies[name], name).toBeUndefined();
  });

  it('the route table sends the two market routes to their routes and nothing else of the customer area changed', () => {
    const routes = readFileSync(join(src, 'app/routes.jsx'), 'utf8');
    expect(routes).toMatch(/<Route path="market" element=\{<MarketRoute \/>\} \/>/);
    expect(routes).toMatch(/<Route path="market\/:instrumentId" element=\{<StockDetailRoute \/>\} \/>/);
    expect(routes).toMatch(/<Route index element=\{<DashboardRoute \/>\} \/>/);
    expect(routes).toMatch(/<Route path="portfolio" element=\{<PortfolioRoute \/>\} \/>/); // Batch 12a: the Portofolio has its own route (before it was a placeholder)
    expect(routes).toMatch(/<Route path="orders" element=\{<OrdersRoute \/>\} \/>/); // Batch 11a: the order screens have their own routes
    expect(routes).toMatch(/<Route path="orders\/:orderId" element=\{<OrderDetailRoute \/>\} \/>/);
  });

  it('the layout\'s only market change is the Pantauan strip (one read, one provider); the illustrations are original FigCraft files in public/assets', () => {
    const layout = readFileSync(join(src, 'app/layouts/CustomerLayout.jsx'), 'utf8');
    expect(layout).toMatch(/usePantauan\(\)/);
    expect(layout).not.toMatch(/MarketPage|StockDetailPage|useMarketPage|useStockDetail|marketPreview|fixture/);
    expect(importsOf('src/app/layouts/CustomerLayout.jsx').filter((i) => /features\/market/.test(i)).map((i) => i.split('/').pop()).sort()).toEqual(['PantauanStrip.jsx', 'marketLinks.js', 'pantauanContext.js', 'usePantauan.js']);
    for (const name of ['pasar-hero.webp', 'detail-saham-belajar.webp']) expect(statSync(join(root, 'public', 'assets', 'illustrations', name)).size, name).toBeGreaterThan(1000);
    for (const file of market) for (const tag of readFileSync(file, 'utf8').match(/<img[\s\S]*?\/>/g) ?? []) expect(tag, rel(file)).toMatch(/alt=""/);
  });

});
