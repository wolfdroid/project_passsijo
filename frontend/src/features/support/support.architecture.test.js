// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Batch 19b/19c: the boundaries of the customer Support (the reads of 19b and the two writes of 19c). Source scanning, like the other architecture tests. */
const root = join(import.meta.dirname, '..', '..', '..');
const walk = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));
const rel = (p) => relative(root, p).split(sep).join('/');
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const read = (file) => strip(readFileSync(join(root, file), 'utf8'));
const importsOf = (file) => [...read(file).matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
const all = walk(join(root, 'src')).map(rel).filter((file) => /\.jsx?$/.test(file));
const isTest = (file) => /\.test\.jsx?$/.test(file) || file.startsWith('src/test/');
const own = all.filter((file) => file.startsWith('src/features/support/') && !isTest(file));
const FILES = ['CaseStatusBadge.jsx', 'SupportCard.jsx', 'SupportCaseForm.jsx', 'SupportCaseList.jsx', 'SupportCasePage.jsx', 'SupportCaseRow.jsx', 'SupportLink.jsx', 'SupportMessage.jsx', 'SupportPage.jsx', 'SupportReplyForm.jsx', 'SupportThread.jsx', 'messages.js', 'supportLinks.js', 'supportModel.js', 'useOpenSupportCase.js', 'useReplySupportCase.js', 'useSupportCase.js', 'useSupportCases.js'];
const WRITE_HOOKS = ['useOpenSupportCase.js', 'useReplySupportCase.js'];
const HOOKS = FILES.filter((name) => /^use[A-Z]/.test(name));
const PRESENTATION = FILES.filter((name) => !/^use[A-Z]/.test(name));
const IO = /\bfetch\s*\(|XMLHttpRequest|createHttpClient|useAuthStore|useWorkspaceStore|useReadResource|localStorage|sessionStorage|indexedDB|document\.cookie|navigator\.locks|BroadcastChannel|navigate\(|readTransport|accountWrite|authServices|\/mocks\/|\/test\//;
const UNSAFE_HTML = /dangerously[S]etInnerHTML|innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\s*\(|new Function|marked|markdown|linkify|autolink|DOMParser|window\.open|location\.(href|assign|replace)/i;

describe('Batch 19b/19c: the customer Support feature', () => {
  it('holds exactly these files, and nothing else (no fixture, no preview)', () => {
    expect(own.map((file) => file.split('/').pop()).sort()).toEqual([...FILES].sort());
  });

  it('the presentation and the model know no router, HTTP, store, storage, mock layer or write service: they draw what they are given', () => {
    for (const name of PRESENTATION) {
      const file = `src/features/support/${name}`;
      expect(readFileSync(join(root, file), 'utf8'), file).not.toMatch(/from\s+['"]react-router/);
      expect(read(file), file).not.toMatch(IO);
    }
  });

  it('only the hooks reach the data: the two reads through the read service, the two writes through the Support write setup; no second HTTP client, no auth service, no storage, no direct POST', () => {
    for (const name of HOOKS) expect(read(`src/features/support/${name}`), name).not.toMatch(/createHttpClient|\bfetch\s*\(|authServices|authTransport|localStorage|sessionStorage|sessionStorage|indexedDB|document\.cookie|\.(post|put|patch|delete)\s*\(/);
    expect(all.filter((file) => /getSupportApi/.test(read(file)) && !isTest(file) && !file.endsWith('readTransport.js') && !file.endsWith('supportWriteSetup.js')).sort()).toEqual(['src/features/support/useSupportCase.js', 'src/features/support/useSupportCases.js']);
    expect(all.filter((file) => /getSupportWriteApi/.test(read(file)) && !isTest(file) && !file.endsWith('supportWriteSetup.js')).sort()).toEqual(WRITE_HOOKS.map((name) => `src/features/support/${name}`));
    expect(importsOf('src/services/supportApi.js').sort()).toEqual(['../utils/identifiers.js', '../utils/supportContract.js', './appError.js']);
  });

  it('the router lives only in src/app: the routes supply the links and the two pages through one context', () => {
    expect(all.filter((file) => /^src\/features\//.test(file) && !isTest(file) && /from\s+['"]react-router/.test(readFileSync(join(root, file), 'utf8')) && file.startsWith('src/features/support/'))).toEqual([]);
    expect(importsOf('src/app/pages/SupportRoute.jsx').sort()).toEqual(['../../features/support/SupportPage.jsx', '../../features/support/supportLinks.js', '../../features/support/useOpenSupportCase.js', '../../features/support/useSupportCases.js', '../../utils/pageParam.js', 'react', 'react-router']);
    expect(importsOf('src/app/pages/SupportCaseRoute.jsx').sort()).toEqual(['../../features/support/SupportCasePage.jsx', '../../features/support/supportLinks.js', '../../features/support/useReplySupportCase.js', '../../features/support/useSupportCase.js', '../../utils/identifiers.js', './NotFoundPage.jsx', 'react-router']);
  });

  it('text is drawn as plain text: no HTML injection, no Markdown, no automatic link, no way to open an address; the only anchors are the internal links of SupportLink', () => {
    for (const file of [...own, 'src/utils/supportContract.js', 'src/services/supportApi.js']) expect(read(file), file).not.toMatch(UNSAFE_HTML);
    for (const name of FILES.filter((item) => item !== 'SupportLink.jsx')) expect(read(`src/features/support/${name}`), name).not.toMatch(/<a[\s>]|href=/);
    expect(read('src/features/support/SupportMessage.jsx')).toMatch(/\{message\.body\}/);
    expect(read('src/features/support/SupportMessage.jsx')).toMatch(/whitespace-pre-wrap/);
  });

  it('no polling, timer, push, stream or browser permission: nothing starts one', () => {
    for (const file of [...own, 'src/services/supportApi.js']) expect(read(file), file).not.toMatch(/\bset(Timeout|Interval)\s*\(|requestAnimationFrame|usePolling|createPoller|EventSource|WebSocket|serviceWorker|requestPermission/);
  });

  it('Support writes are EXACTLY two (open a case, reply), on their own transport: nothing else of Support is sent, nothing staff, no header, no Idempotency-Key, no replay', () => {
    const policy = read('src/services/supportWritePolicy.js');
    expect([...policy.matchAll(/name: '([A-Za-z]+)'/g)].map((m) => m[1]).sort()).toEqual(['openCase', 'replyCase']);
    expect(policy).toMatch(/path: '\/support\/cases'/);
    expect(policy).toMatch(/\^\\\/support\\\/cases\\\/\(\[1-9\]/);
    expect(policy).not.toMatch(/'(PUT|PATCH|DELETE|GET)'|\/staff|attachment/);
    const transport = read('src/services/supportWriteTransport.js');
    expect(transport).toMatch(/replay: 'never'/);
    expect(transport).toMatch(/auth: 'bearer'/);
    expect(transport).not.toMatch(/Idempotency-Key|headers\s*[:=]|setTimeout|setInterval|localStorage|sessionStorage|console\./);
    expect(importsOf('src/services/supportWriteTransport.js').sort()).toEqual(['./appError.js', './supportWritePolicy.js']);
    expect(importsOf('src/services/supportWritePolicy.js').sort()).toEqual(['../utils/identifiers.js', '../utils/supportContract.js']);
    expect(importsOf('src/services/supportWriteSetup.js').sort()).toEqual(['../stores/useAuthStore.js', './authServices.js', './readTransport.js', './supportWriteApi.js', './supportWriteTransport.js']);
    // the read service and the read transport still can not write
    expect(read('src/services/supportApi.js')).not.toMatch(/Idempotency-Key|\.post\s*\(|\.put\s*\(|\.delete\s*\(/);
    expect(read('src/services/readTransport.js')).not.toMatch(/post:|put:|delete:|supportWrite/);
    // nothing but the write API sends a Support path, and the app has no staff Support call or other Support mutation
    const production = all.filter((file) => !isTest(file) && !file.startsWith('src/mocks/'));
    const STAFF_SUPPORT_FILES = ['src/services/staffReadTransport.js', 'src/services/staffSupportWritePolicy.js', 'src/services/staffSupportWriteTransport.js', 'src/services/staffSupportWriteApi.js', 'src/services/staffSupportApi.js', 'src/features/staffSupport/CaseRow.jsx', 'src/features/staffSupport/SupportCasePage.jsx', 'src/features/staffSupport/SupportQueueScreen.jsx', 'src/app/pages/StaffRoutes.jsx'];
    for (const file of production) {
      const text = read(file);
      // Batch 21d: the STAFF Support files (and nothing else) name their own staff routes; no file of the CUSTOMER Support does
      if (!STAFF_SUPPORT_FILES.includes(file)) expect(text, file).not.toMatch(/\/staff\/support/);
      if (file !== 'src/services/supportWriteApi.js') expect(text, file).not.toMatch(/\.(post|put|patch|delete)\(\s*[`'"]\/support/);
    }
    expect(read('src/services/supportWriteApi.js').match(/writeTransport\.request\(/g)).toHaveLength(2);
  });

  it('a draft is memory only, never the address or storage: the two forms and the two write hooks read no storage, address, cookie or window', () => {
    for (const name of [...WRITE_HOOKS, 'SupportCaseForm.jsx', 'SupportReplyForm.jsx']) {
      expect(read(`src/features/support/${name}`), name).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|window\.|location\.|URLSearchParams|useSearchParams|console\./);
    }
    expect(read('src/features/support/SupportCaseForm.jsx')).not.toMatch(/orderId|paperTransferId|type="file"|APPEAL/);
    expect(read('src/features/support/SupportReplyForm.jsx')).not.toMatch(/type="file"|tutup|buka kembali|prioritas|hapus/i);
  });

  it('the existing write allowlists were NOT widened: still the six operations of 17a, the three of onboarding, one of registration; the order and community policies do not mention Support', () => {
    expect([...read('src/services/accountWritePolicy.js').matchAll(/name: '([A-Za-z]+)'/g)].map((m) => m[1]).sort()).toEqual(['addWatchlistItem', 'createWatchlist', 'markAllNotificationsRead', 'markNotificationRead', 'removeWatchlistItem', 'revokeDevice']);
    expect([...read('src/services/onboardingWritePolicy.js').matchAll(/name: '([A-Za-z]+)'/g)].map((m) => m[1]).sort()).toEqual(['recordConsent', 'submitApplication', 'submitRiskAssessment']);
    for (const file of ['src/services/accountWritePolicy.js', 'src/services/onboardingWritePolicy.js', 'src/services/orderWritePolicy.js', 'src/services/communityWritePolicy.js', 'src/services/registrationWritePolicy.js']) expect(read(file), file).not.toMatch(/\/support/);
  });

  it('the mock Support state is imported only by the mock layer and tests; the test hook is not on window.bionsMock', () => {
    const importers = all.filter((file) => /supportState/.test(read(file)) && !/supportState/.test(file)).filter((file) => !isTest(file) || file === 'src/test/mockServer.js').sort();
    expect(importers).toEqual(['src/mocks/handlers/staffReveal.js', 'src/mocks/handlers/staffSupport.js', 'src/mocks/handlers/support.js', 'src/test/mockServer.js']); // Batch 21d: the staff handlers work on the SAME cases
    expect(read('src/mocks/browser.js')).not.toMatch(/support|seedSupportCasesFor/i);
    expect(all.filter((file) => /seedSupportCasesFor/.test(read(file)) && !isTest(file)).sort()).toEqual(['src/mocks/supportState.js']);
  });

  it('the mock handler is fail-closed: it authenticates with the Bearer check of the backend, never the owner/ownership fallback of the older handlers', () => {
    const text = read('src/mocks/handlers/support.js');
    expect(text).toMatch(/authenticateBearer/);
    expect(text).not.toMatch(/isIsolatedCaller|ownerOf|ownershipHandlers|demo/);
  });

  it('no import cycles in the Support files', () => {
    const set = new Set([...own, 'src/services/supportApi.js', 'src/utils/supportContract.js', 'src/app/pages/SupportRoute.jsx', 'src/app/pages/SupportCaseRoute.jsx']);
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
