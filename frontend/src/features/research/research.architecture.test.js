// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Batch 20b: the boundaries of the customer Research (read only). Source scanning, like the other architecture tests. */
const root = join(import.meta.dirname, '..', '..', '..');
const walk = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));
const rel = (p) => relative(root, p).split(sep).join('/');
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const read = (file) => strip(readFileSync(join(root, file), 'utf8'));
const importsOf = (file) => [...read(file).matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
const all = walk(join(root, 'src')).map(rel).filter((file) => /\.jsx?$/.test(file));
const isTest = (file) => /\.test\.jsx?$/.test(file) || file.startsWith('src/test/');
const own = all.filter((file) => file.startsWith('src/features/research/') && !isTest(file));
const FILES = ['ResearchAuthors.jsx', 'ResearchCard.jsx', 'ResearchDetailPage.jsx', 'ResearchDownload.jsx', 'ResearchFeatured.jsx', 'ResearchFilters.jsx', 'ResearchHero.jsx', 'ResearchLink.jsx', 'ResearchList.jsx', 'ResearchPage.jsx', 'ResearchPanel.jsx', 'ResearchStocks.jsx', 'ResearchVersionList.jsx', 'messages.js', 'researchLinks.js', 'researchModel.js', 'useResearchDetail.js', 'useResearchDownload.js', 'useResearchList.js'];
const HOOKS = FILES.filter((name) => /^use[A-Z]/.test(name));
const PRESENTATION = FILES.filter((name) => !/^use[A-Z]/.test(name));
const IO = /\bfetch\s*\(|XMLHttpRequest|createHttpClient|useAuthStore|useWorkspaceStore|useReadResource|localStorage|sessionStorage|indexedDB|document\.cookie|navigator\.locks|BroadcastChannel|navigate\(|readTransport|accountWrite|authServices|\/mocks\/|\/test\//;
const UNSAFE = /dangerously[S]etInnerHTML|innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\s*\(|new Function|marked|markdown|linkify|autolink|DOMParser|window\.open|location\.(href|assign|replace)/i;

describe('Batch 20b: the customer Research feature (read only)', () => {
  it('holds exactly these files, and nothing else (no fixture, no preview, no write)', () => {
    expect(own.map((file) => file.split('/').pop()).sort()).toEqual([...FILES].sort());
  });

  it('the presentation and the model know no router, HTTP, store, storage or mock layer: they draw what they are given', () => {
    for (const name of PRESENTATION) {
      const file = `src/features/research/${name}`;
      expect(readFileSync(join(root, file), 'utf8'), file).not.toMatch(/from\s+['"]react-router/);
      expect(read(file), file).not.toMatch(IO);
    }
  });

  it('only the three hooks reach the data, through the read services (research, and the stock list as the Komunitas does); no second HTTP client, no auth service, no storage, no write call', () => {
    for (const name of HOOKS) expect(read(`src/features/research/${name}`), name).not.toMatch(/createHttpClient|\bfetch\s*\(|authServices|authTransport|localStorage|sessionStorage|indexedDB|document\.cookie|\.(post|put|patch|delete)\s*\(/);
    expect(all.filter((file) => /getResearchApi/.test(read(file)) && !isTest(file) && !file.endsWith('readTransport.js')).sort()).toEqual(['src/features/research/useResearchDetail.js', 'src/features/research/useResearchDownload.js', 'src/features/research/useResearchList.js']);
    expect(importsOf('src/services/researchApi.js').sort()).toEqual(['../utils/identifiers.js', '../utils/researchContract.js', '../utils/researchFilters.js', './appError.js']);
  });

  it('the router lives only in src/app, which supplies the links through one context', () => {
    expect(importsOf('src/app/pages/ResearchRoute.jsx').sort()).toEqual(['../../features/research/ResearchPage.jsx', '../../features/research/researchLinks.js', '../../features/research/useResearchList.js', '../../services/educationApi.js', '../../utils/researchFilters.js', 'react-router']);
    expect(importsOf('src/app/pages/ResearchDetailRoute.jsx').sort()).toEqual(['../../features/research/ResearchDetailPage.jsx', '../../features/research/researchLinks.js', '../../features/research/useResearchDetail.js', '../../features/research/useResearchDownload.js', '../../utils/identifiers.js', '../../utils/researchFilters.js', './NotFoundPage.jsx', 'react-router']);
  });

  it('text is drawn as plain text: no HTML injection, no Markdown, no auto link, no way to open an address; the only anchors are the internal links of ResearchLink', () => {
    for (const file of [...own, 'src/utils/researchContract.js', 'src/services/researchApi.js']) expect(read(file), file).not.toMatch(UNSAFE);
    for (const name of FILES.filter((item) => item !== 'ResearchLink.jsx')) expect(read(`src/features/research/${name}`), name).not.toMatch(/<a[\s>]|href=/);
    expect(read('src/utils/researchContract.js')).not.toMatch(/canonicalUrl:/); // the publisher's link is dropped, not kept
  });

  it('nothing is written and nothing is made up: no mutation, no polling or timer, no AI call, no trading idea, no article text field', () => {
    for (const file of [...own, 'src/services/researchApi.js', 'src/mocks/handlers/research.js']) {
      expect(read(file), file).not.toMatch(/\bset(Timeout|Interval)\s*\(|requestAnimationFrame|usePolling|EventSource|WebSocket|serviceWorker|requestPermission/);
      expect(read(file), file).not.toMatch(/\.(post|put|patch|delete)\s*\(|http\.(post|put|patch|delete)\(/);
    }
    for (const file of own) expect(read(file), file).not.toMatch(/tradingIdeas|entryLow|targetPrice|stopPrice|\/ai\b|\/assistant/i);
    expect(read('src/services/researchApi.js')).not.toMatch(/Idempotency-Key/);
    expect(importsOf('src/services/researchApi.js').some((spec) => /Write|Transport|authServices/.test(spec))).toBe(false);
  });

  it('the write allowlists were NOT touched: no Research path in any write policy, and the read transport still offers GET only', () => {
    for (const file of ['src/services/accountWritePolicy.js', 'src/services/onboardingWritePolicy.js', 'src/services/orderWritePolicy.js', 'src/services/communityWritePolicy.js', 'src/services/registrationWritePolicy.js', 'src/services/supportWritePolicy.js']) expect(read(file), file).not.toMatch(/\/research/);
    expect(read('src/services/readTransport.js')).not.toMatch(/post:|put:|delete:/);
    expect(all.filter((file) => /research/i.test(file.split('/').pop()) && /(Write|Transport|Policy)/.test(file.split('/').pop()) && !isTest(file))).toEqual(['src/features/staffResearch/useStaffResearchWrites.js', 'src/services/staffResearchWriteApi.js', 'src/services/staffResearchWritePolicy.js', 'src/services/staffResearchWriteTransport.js']); // Batch 21f: the STAFF write boundary, its own three files; the customer Research has none
  });

  it('Community and Profile were left alone: no file of features/community or features/profile imports the Research feature, and Research imports neither', () => {
    for (const file of all.filter((item) => /^src\/features\/(community|profile)\//.test(item))) expect(importsOf(file).some((spec) => /research/i.test(spec)), file).toBe(false);
    for (const file of own) expect(importsOf(file).some((spec) => /features\/(community|profile)|\.\.\/(community|profile)\//.test(spec)), file).toBe(false);
  });

  it('the mock Research state and fixtures are imported only by the mock layer and tests; the hooks are not on window.bionsMock', () => {
    const importers = all.filter((file) => /researchState|researchDocuments/.test(read(file)) && !/researchState|researchDocuments/.test(file)).filter((file) => !isTest(file) || file === 'src/test/mockServer.js').sort();
    expect(importers).toEqual(['src/mocks/handlers/research.js', 'src/mocks/researchStaffState.js', 'src/services/staffReadTransport.js', 'src/test/mockServer.js']); // the staff read list names its operation "researchDocuments" (a name, not an import) // Batch 21f: the staff research state is the one more importer (it opens the seams of researchState.js)
    expect(read('src/mocks/browser.js')).not.toMatch(/research|grantResearchTo|seedResearchDocuments/i);
  });

  it('the mock handler is fail-closed with NO exception: it authenticates with the Bearer check, has no bypass for any token (the old sentinel included) and no token name appears in it', () => {
    const text = readFileSync(join(root, 'src/mocks/handlers/research.js'), 'utf8');
    const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    expect(code).toMatch(/authenticateBearer/);
    expect(code).not.toMatch(/publicOnly|Unissued|UNISSUED|lookupAccessToken|bearerTokenOf|UNKNOWN|test-only-token|sentinel/i);
    expect(code).not.toMatch(/isIsolatedCaller|ownerOf|USER_ID/);
    expect(code.match(/auth\.response/g)).toHaveLength(2); // asReader returns the answer of the Bearer check as it is
    expect(code).toMatch(/if \(auth\.response\) return auth\.response;/);
  });

  it('no test setup grants the Research a token by name: the shared test helper issues a token of the auth mock (never the sentinel) and the handler does not know the test helpers', () => {
    const helper = readFileSync(join(root, 'src/test/routerHelpers.jsx'), 'utf8');
    expect(helper).toMatch(/issueAccessToken\(createSession\(/);
    expect(readFileSync(join(root, 'src/mocks/handlers/research.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/from '[^']*\/test\//);
  });

  it('no import cycles in the Research files', () => {
    const set = new Set([...own, 'src/services/researchApi.js', 'src/utils/researchContract.js', 'src/utils/researchFilters.js', 'src/app/pages/ResearchRoute.jsx', 'src/app/pages/ResearchDetailRoute.jsx']);
    const graph = new Map([...set].map((file) => [file, importsOf(file).filter((spec) => spec.startsWith('.')).map((spec) => rel(join(root, file, '..', spec))).filter((target) => set.has(target))]));
    const visiting = new Set();
    const done = new Set();
    const visit = (file) => {
      expect(visiting.has(file), `cycle through ${file}`).toBe(false);
      if (done.has(file)) return;
      visiting.add(file);
      for (const next of graph.get(file)) visit(next);
      visiting.delete(file);
      done.add(file);
    };
    for (const file of set) visit(file);
  });
});
