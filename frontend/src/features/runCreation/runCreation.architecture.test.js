// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Batch 15c built "Mulai run baru" and kept it unreachable; it is now WIRED to the Portfolio page, behind VITE_ENABLE_RUN_RESET (off unless a build says true). These tests pin down WHERE it is reached from, from the SOURCE (who imports whom),
 * and the layering: the services through orderTransport.js only, the controller and the sync through ONE hook (useNewRun.js), the dialogs through ONE host (NewRunDialogs.jsx), and those two through the Portfolio route only. The portfolio feature
 * itself still knows nothing of the run creation: its run card gets a plain `runAction`. The build check (src/mocks/productionIsolation.test.js) covers the bundle.
 */
const root = join(import.meta.dirname, '..', '..', '..');
const walk = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));
const rel = (p) => relative(root, p).split(sep).join('/');
/** Each file is read and searched once: these rules look at every source file many times. */
const once = (work, known = new Map()) => (p) => known.get(p) ?? known.set(p, work(p)).get(p);
const read = once((p) => readFileSync(join(root, p), 'utf8'));
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const importsOf = once((p) => [...strip(read(p)).matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((match) => match[1]));
const all = walk(join(root, 'src')).filter((p) => /\.jsx?$/.test(p)).map(rel);
const app = all.filter((p) => !/\.test\./.test(p) && !p.startsWith('src/test/'));
const resolve = (from, spec) => (spec.startsWith('.') ? rel(join(root, from, '..', spec)) : spec);
const importersOf = (file) => app.filter((p) => importsOf(p).some((spec) => resolve(p, spec).replace(/\.jsx?$/, '') === file.replace(/\.jsx?$/, '')));

const FEATURE = 'src/features/runCreation';
const SERVICES = ['src/services/runCreationApi.js', 'src/services/runCreationRecoveryApi.js'];
const CONTRACT = 'src/utils/newRunContract.js';
const LOGIC = [`${FEATURE}/newRunModel.js`, `${FEATURE}/newRunController.js`, `${FEATURE}/newRunContext.js`, `${FEATURE}/runSync.js`];
const PRESENTATION = [`${FEATURE}/NewRunDialog.jsx`, `${FEATURE}/NewRunResultPanel.jsx`];
const PREVIEW = [`${FEATURE}/NewRunPreview.jsx`, `${FEATURE}/newRunFixture.js`];
const HOST = [`${FEATURE}/useNewRun.js`, `${FEATURE}/NewRunDialogs.jsx`]; // the one hook and the one dialog host the Portfolio page uses
const WORDS = [`${FEATURE}/messages.js`]; // the ID/EN word list (src/i18n/README.md)
const RUN_FILES = [...SERVICES, CONTRACT, ...LOGIC, ...PRESENTATION, ...PREVIEW];

describe('Batch 15c, wired: the run-creation files are exactly these, and the application reaches them in one place', () => {
  it('the feature folder holds the logic, the two organisms and the preview, and nothing else; the shared additions are the DetailRow molecule (15c), the InlineNotice molecule (17b) and the motion molecules Reveal, Skeleton and Disclosure', () => {
    // Reveal, Skeleton (6bf5f09) and Disclosure belong to the motion work, not to the run creation.
    expect(app.filter((p) => p.startsWith(`${FEATURE}/`)).sort()).toEqual([...LOGIC, ...PRESENTATION, ...PREVIEW, ...WORDS, ...HOST].sort());
    expect(app.filter((p) => p.startsWith('src/components/molecules/')).map((p) => p.split('/').pop()).sort()).toEqual(['ChoiceGroup.jsx', 'DetailRow.jsx', 'Disclosure.jsx', 'FormField.jsx', 'InlineNotice.jsx', 'MaskedValue.jsx', 'ModeSwitch.jsx', 'QuoteSummary.jsx', 'Reveal.jsx', 'SearchBar.jsx', 'Skeleton.jsx', 'index.js']);
  });

  it('the services are reached through orderTransport.js only; the controller, the context, the model and the synchronization through the one hook (and the controller) only', () => {
    for (const file of SERVICES) expect(importersOf(file), file).toEqual(['src/services/orderTransport.js']);
    for (const file of [`${FEATURE}/newRunController.js`, `${FEATURE}/newRunContext.js`]) expect(importersOf(file), file).toEqual([`${FEATURE}/useNewRun.js`]);
    expect(importersOf(`${FEATURE}/newRunModel.js`).sort()).toEqual([`${FEATURE}/newRunController.js`, `${FEATURE}/useNewRun.js`]);
    expect(importersOf(CONTRACT).sort()).toEqual([`${FEATURE}/newRunController.js`, `${FEATURE}/newRunModel.js`, ...SERVICES].sort());
    expect(importersOf(`${FEATURE}/runSync.js`).sort()).toEqual([`${FEATURE}/newRunController.js`, `${FEATURE}/useNewRun.js`]); // the controller plans; the hook APPLIES a verified plan, once, when the customer closes the result
    expect(app.filter((p) => /applyRunSyncPlan/.test(strip(read(p))) && p !== `${FEATURE}/runSync.js`)).toEqual([`${FEATURE}/useNewRun.js`]);
  });

  it('the organisms are reached through the development preview and the dialog host only; the fixture through the preview only; the hook and the host through the Portfolio route only', () => {
    for (const file of PRESENTATION) expect(importersOf(file).sort(), file).toEqual([`${FEATURE}/NewRunDialogs.jsx`, `${FEATURE}/NewRunPreview.jsx`]);
    for (const file of HOST) expect(importersOf(file), file).toEqual(['src/app/pages/PortfolioRoute.jsx']);
    expect(importersOf(`${FEATURE}/newRunFixture.js`)).toEqual([`${FEATURE}/NewRunPreview.jsx`]);
    expect(importersOf(`${FEATURE}/NewRunPreview.jsx`)).toEqual(['src/app/pages/StockDetailRoute.jsx']);
    expect(strip(read('src/app/pages/StockDetailRoute.jsx'))).toMatch(/const RunPreview = import\.meta\.env\.DEV && \(import\.meta\.env\.VITE_API_MODE === 'mock' \|\| !import\.meta\.env\.VITE_API_MODE\)/);
  });

  it('the portfolio knows nothing of the run creation: its run card gets a plain runAction from the route, and without one "Mulai run baru" stays the disabled DeferredAction with its reason', () => {
    const card = read('src/features/portfolio/RunCard.jsx');
    expect(card).toMatch(/<DeferredAction reason=\{t\('run\.newReason'\)\} className="w-full">\{t\('run\.new'\)\}<\/DeferredAction>/);
    expect(read('src/features/portfolio/messages.js')).toMatch(/'run\.newReason': 'Memulai run baru belum tersedia\.'/);
    expect(strip(card)).not.toMatch(/runCreation|newRun|NewRun|createRun/);
    expect([...strip(card).matchAll(/onClick=\{([^}]*)\}/g)].map((m) => m[1])).toEqual(['runAction.pending ? runAction.onStatus : runAction.onStart']);
    expect(strip(read('src/app/pages/PortfolioRoute.jsx'))).toMatch(/const runAction = newRun\.enabled && view\.status === 'ready'/); // switched off: no action, the disabled button
    for (const file of app.filter((p) => p.startsWith('src/features/portfolio/'))) {
      expect(strip(read(file)), file).not.toMatch(/features\/runCreation|runCreation(Recovery)?Api|newRunController|newRunContract|NewRunDialog|NewRunResultPanel|runSync/);
    }
    expect(read('src/features/portfolio/DeferredAction.jsx')).toMatch(/disabled/);
  });

  it('no route, layout or store exposes a run creation: the app files that name it are the Portfolio page, the gated preview host and the transport', () => {
    expect(strip(read('src/app/routes.jsx'))).not.toMatch(/mulai run|run baru|newRun|\/runs/i);
    const naming = app.filter((p) => !p.startsWith(`${FEATURE}/`) && !p.startsWith('src/mocks/') && !SERVICES.includes(p) && p !== CONTRACT && /features\/runCreation|runCreation(Recovery)?Api|newRunController|newRunContract|NewRunPreview/.test(strip(read(p))));
    expect(naming.sort()).toEqual(['src/app/pages/PortfolioRoute.jsx', 'src/app/pages/StockDetailRoute.jsx', 'src/services/orderTransport.js']);
    for (const file of ['src/app/pages/StockDetailRoute.jsx', 'src/app/pages/PortfolioRoute.jsx']) expect(strip(read(file)), file).not.toMatch(/newRunController|runCreation(Recovery)?Api|createRun\(|applyRunSyncPlan|planActiveRunSync/);
    expect(strip(read('src/stores/useWorkspaceStore.js'))).not.toMatch(/runSync|newRun|createRun/);
  });

  it('the application transport getters never hand out a write: readTransport.js stays GET-only and nothing in authServices wires a run creation', () => {
    for (const file of ['src/services/readTransport.js', 'src/services/authServices.js', 'src/services/authTransportSetup.js']) {
      expect(strip(read(file)), file).not.toMatch(/runCreation|createRun|newRunContract|RESET_RUN|\/runs/);
    }
    expect(strip(read('src/services/readTransport.js'))).not.toMatch(/\.(post|put|patch|delete)\s*\(/);
  });

  it('the demo mock answers the new run in one place (handlers/accounts.js with runReset.js; the receipt through handlers/orders.js); the isolated test mock is still in src/test and nothing in the app or the mock layer imports it', () => {
    expect(all.filter((p) => p.startsWith('src/mocks/') && !/\.test\./.test(p) && /accounts\/:accountId\/runs|RESET_RUN|RUN_RESET_BLOCKED/.test(strip(read(p)))).sort()).toEqual(['src/mocks/handlers/accounts.js', 'src/mocks/handlers/orders.js', 'src/mocks/runReset.js']);
    for (const file of all.filter((p) => p.startsWith('src/mocks/') && !/\.test\./.test(p))) expect(strip(read(file)), file).not.toMatch(/newRunMock/);
    expect(app.filter((p) => importsOf(p).some((spec) => /newRunMock/.test(spec)))).toEqual([]);
  });
});

describe('Batch 15c: layering of the run-creation files', () => {
  it('exactly ONE POST exists in the run-creation code, in runCreationApi.js; the recovery service reads only', () => {
    expect(strip(read('src/services/runCreationApi.js')).match(/\.post\(/g)).toHaveLength(1);
    expect(strip(read('src/services/runCreationApi.js'))).not.toMatch(/\.(put|patch|delete|get)\(|\/requests|window\.|globalThis\./);
    expect(strip(read('src/services/runCreationRecoveryApi.js'))).not.toMatch(/\.(post|put|patch|delete)\(|\.request\(/);
    expect(strip(read('src/services/runCreationRecoveryApi.js')).match(/[`'"]\/requests\//g)).toHaveLength(1);
    // the path of the new run is written in ONE place (the contract utility); the account read goes through the existing portfolio service
    expect(all.filter((p) => !/\.test\./.test(p) && !p.startsWith('src/test/') && /\/runs[`'"\s}]|\/runs$/.test(strip(read(p)))).sort()).toEqual(['src/mocks/handlers/accounts.js', CONTRACT]); // and the mock's own route
  });

  it('the older services still know no run creation: portfolioApi, dashboardApi and the order services are untouched', () => {
    for (const file of ['src/services/portfolioApi.js', 'src/services/dashboardApi.js', 'src/services/orderApi.js', 'src/services/orderSubmissionApi.js', 'src/services/orderRecoveryApi.js', 'src/services/orderCancelApi.js', 'src/services/orderCancelRecoveryApi.js']) {
      expect(strip(read(file)), file).not.toMatch(/RESET_RUN|createRun|newRunContract|runCreation/);
    }
  });

  it('no run-creation file imports a router, a store, storage, an auth service, the read transport, the HTTP client directly or the mock layer, and none reads a clock or random', () => {
    for (const file of RUN_FILES) {
      const text = strip(read(file));
      expect(text, file).not.toMatch(/localStorage|sessionStorage|document\.cookie|react-router|useAuthStore|useWorkspaceStore|authServices|readTransport|\bfetch\s*\(|Math\.random|Date\.now|new Date\(|performance\.now/);
      expect(text, file).not.toMatch(/\bset(?:Timeout|Interval)\b|requestAnimationFrame|navigator\.locks|BroadcastChannel/);
      for (const spec of importsOf(file)) expect(spec, file).not.toMatch(/react-router|stores\/|authServices|readTransport|authRefreshSetup|authTransportSetup|mocks\/|\/test\/|httpClient|authTransport\b/);
    }
  });

  it('the key is made only by the shared secure generator, and only the controller asks for one; the transports and the model never make a key', () => {
    expect(importersOf('src/utils/idempotencyKey.js').filter((p) => /runCreation|newRun/.test(p)).sort()).toEqual([`${FEATURE}/newRunController.js`, `${FEATURE}/newRunModel.js`, ...SERVICES].sort());
    for (const file of [`${FEATURE}/newRunModel.js`, ...SERVICES]) expect(strip(read(file)), file).not.toMatch(/newIdempotencyKey|randomUUID|crypto/);
    expect(strip(read(`${FEATURE}/newRunController.js`))).toMatch(/newKey = newIdempotencyKey/);
    expect(strip(read(`${FEATURE}/newRunController.js`)).match(/newKey\(\)/g)).toHaveLength(1); // one key per confirmed intent, at one place
  });

  it('the services own the endpoints; the model, the controller and the synchronization write no path; no run-creation file imports a submission, cancellation or ticket file (feature-private code is not shared across features)', () => {
    for (const file of [...LOGIC, ...PRESENTATION, ...PREVIEW]) {
      for (const spec of importsOf(file)) expect(resolve(file, spec), file).not.toMatch(/submission|orderRecoveryApi|placeOrderContract|orderCancel|cancelOrderContract|features\/ticket|features\/cancellation|features\/orders\/(?!orderStatus|orderFormat)/);
    }
    for (const file of [`${FEATURE}/newRunModel.js`, `${FEATURE}/newRunController.js`, `${FEATURE}/runSync.js`]) expect(strip(read(file)), file).not.toMatch(/['"`]\/(orders|requests|accounts)/);
  });

  it('the synchronization imports nothing at all (it is given the workspace), and the pure files know nothing of React or the browser', () => {
    expect(importsOf(`${FEATURE}/runSync.js`)).toEqual([]);
    for (const file of [...LOGIC, CONTRACT]) {
      for (const spec of importsOf(file)) expect(spec, file).not.toMatch(/^react|react-dom|testing-library/);
      expect(strip(read(file)), file).not.toMatch(/\bwindow\b|\bdocument\b|\bnavigator\b/);
    }
  });

  it('the organisms draw what they are given: no request, no store, no router, no session, no clock, no key, no storage, no arithmetic on money, and no service or hook import', () => {
    for (const file of PRESENTATION) {
      const text = strip(read(file));
      expect(text, file).not.toMatch(/\bfetch\s*\(|useAuthStore|useWorkspaceStore|useReadResource|react-router|navigate|localStorage|sessionStorage|document\.cookie|\bset(?:Timeout|Interval)\b|Date\.now|new Date|randomUUID|Math\.random/);
      expect(text, file).not.toMatch(/BigInt|parseFloat|parseInt|\bNumber\(|toFixed|\bMath\.|toLocaleString|Intl\./);
      for (const spec of importsOf(file)) expect(spec, file).toMatch(/^(react|react-dom|\.\.\/\.\.\/components\/index\.js|\.\.\/\.\.\/i18n\/index\.js|\.\/messages\.js)$/);
    }
  });

  it('shared atoms and molecules are reused, not copied: buttons, money, time and the labelled row come from components/', () => {
    for (const file of PRESENTATION) {
      expect(read(file), file).toMatch(/from '\.\.\/\.\.\/components\/index\.js'/);
      expect(read(file), file).toMatch(/DetailRow/);
      expect(strip(read(file)), file).not.toMatch(/(?:function|const)\s+(Button|DetailRow|MoneyText|Timestamp|StatusBadge)\b/);
    }
    expect(read(`${FEATURE}/NewRunResultPanel.jsx`)).toMatch(/MoneyText/);
    expect(read(`${FEATURE}/NewRunResultPanel.jsx`)).toMatch(/Timestamp/);
  });

  it('the presentation never says a run, its orders or its history are deleted, or invents a figure: no deletion words, no "Rp" amount, no released funds, no fee', () => {
    for (const file of [...PRESENTATION, `${FEATURE}/newRunFixture.js`]) {
      const text = strip(read(file)).replace(/'[^']*bukan[^']*'/g, '');
      expect(text, file).not.toMatch(/menghapus|dihapus|hapus semua|reset seluruh|Rp\s?\d|dikembalikan|dilepas|refund|biaya reset/i);
    }
    expect(strip(read(`${FEATURE}/NewRunDialog.jsx`))).not.toMatch(/\bhapus/i);
  });
});

describe('Batch 15c: the auth lifecycle, the workspace store and the shared code were not changed', () => {
  it('the shared files this batch must not change do not mention the run creation', () => {
    for (const file of ['src/services/authTransport.js', 'src/services/httpClient.js', 'src/services/errorNormalizer.js', 'src/services/readTransport.js', 'src/stores/useAuthStore.js', 'src/stores/useWorkspaceStore.js', 'src/hooks/requestContext.js', 'src/hooks/useReadResource.js', 'src/hooks/syncWorkspaceAccounts.js', 'src/utils/portfolioContract.js']) {
      expect(strip(read(file)), file).not.toMatch(/newRunController|newRunContract|runCreation|newRunContext|runSync|RESET_RUN/);
    }
  });

  it('the shared error normalizer still drops the entries of RUN_RESET_BLOCKED (the reason the blockers are not shown): it was not changed to read them', () => {
    expect(strip(read('src/services/errorNormalizer.js'))).toMatch(/const hasContent = fieldError\.field \|\| fieldError\.issue \|\| fieldError\.message;/);
    expect(strip(read('src/services/errorNormalizer.js'))).not.toMatch(/blocker/i);
  });
});
