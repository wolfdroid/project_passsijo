// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Batch 15b built the cancellation and kept it unreachable; it is now WIRED to the order page, behind VITE_ENABLE_ORDER_CANCEL (off unless a build says true). These tests pin down WHERE it is reached from, from the SOURCE (who imports whom),
 * and the layering: the services through orderTransport.js only, the controller through ONE hook (useOrderCancel.js), the dialogs through ONE host (OrderCancelDialogs.jsx), and those two through the order page's route only. The orders feature itself
 * still knows nothing of the cancellation: it gets a plain `cancelAction` from the route. The build check (src/mocks/productionIsolation.test.js) covers the bundle.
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

const FEATURE = 'src/features/cancellation';
const SERVICES = ['src/services/orderCancelApi.js', 'src/services/orderCancelRecoveryApi.js'];
const LOGIC = [`${FEATURE}/cancelModel.js`, `${FEATURE}/cancelController.js`, `${FEATURE}/cancelContext.js`, `${FEATURE}/orderReconcile.js`, 'src/utils/cancelOrderContract.js'];
const PRESENTATION = [`${FEATURE}/CancelOrderDialog.jsx`, `${FEATURE}/CancelResultPanel.jsx`];
const PREVIEW = [`${FEATURE}/CancelPreview.jsx`, `${FEATURE}/cancelFixture.js`];
const HOST = [`${FEATURE}/useOrderCancel.js`, `${FEATURE}/OrderCancelDialogs.jsx`]; // the one hook and the one dialog host the order page uses
const WORDS = [`${FEATURE}/messages.js`]; // the ID/EN word list (src/i18n/README.md)
const CANCEL_FILES = [...SERVICES, ...LOGIC, ...PRESENTATION, ...PREVIEW];

describe('Batch 15b, wired: the cancellation files are exactly these, and the application reaches them in one place', () => {
  it('the feature folder holds the logic, the two organisms, the preview, the hook and the dialog host, and nothing else (Batch 15d: the private row copy is gone; the shared DetailRow is used)', () => {
    const files = app.filter((p) => p.startsWith(`${FEATURE}/`)).sort();
    expect(files).toEqual([...LOGIC.filter((p) => p.startsWith(FEATURE)), ...PRESENTATION, ...PREVIEW, ...WORDS, ...HOST].sort());
  });

  it('the cancel services are reached through orderTransport.js only, and the controller and its context through the one hook only', () => {
    for (const file of SERVICES) expect(importersOf(file), file).toEqual(['src/services/orderTransport.js']);
    for (const file of [`${FEATURE}/cancelController.js`, `${FEATURE}/cancelContext.js`]) expect(importersOf(file), file).toEqual([`${FEATURE}/useOrderCancel.js`]);
    expect(importersOf(`${FEATURE}/cancelModel.js`).sort()).toEqual([`${FEATURE}/cancelController.js`, `${FEATURE}/useOrderCancel.js`]);
    expect(importersOf(`${FEATURE}/orderReconcile.js`)).toEqual([`${FEATURE}/cancelController.js`]);
    expect(importersOf('src/utils/cancelOrderContract.js').sort()).toEqual([`${FEATURE}/cancelController.js`, `${FEATURE}/cancelModel.js`, ...SERVICES].sort());
  });

  it('the organisms are reached through the development preview and the dialog host only; the fixture through the preview only; the hook and the host through the order page\'s route only', () => {
    for (const file of PRESENTATION) expect(importersOf(file).sort(), file).toEqual([`${FEATURE}/CancelPreview.jsx`, `${FEATURE}/OrderCancelDialogs.jsx`]);
    for (const file of HOST) expect(importersOf(file), file).toEqual(['src/app/pages/OrderDetailRoute.jsx']);
    expect(importersOf(`${FEATURE}/cancelFixture.js`)).toEqual([`${FEATURE}/CancelPreview.jsx`]);
    expect(importersOf(`${FEATURE}/CancelPreview.jsx`)).toEqual(['src/app/pages/StockDetailRoute.jsx']);
    expect(strip(read('src/app/pages/StockDetailRoute.jsx'))).toMatch(/const CancelPreview = import\.meta\.env\.DEV && \(import\.meta\.env\.VITE_API_MODE === 'mock' \|\| !import\.meta\.env\.VITE_API_MODE\)/);
  });

  it('the orders feature knows nothing of the cancellation: its header gets a plain cancelAction from the route, and without one the button stays disabled with its reason', () => {
    const card = strip(read('src/features/orders/OrderHeaderCard.jsx'));
    expect(read('src/features/orders/OrderHeaderCard.jsx')).toMatch(/<button type="button" disabled/);
    expect(card).not.toMatch(/cancellation|cancelController|CancelOrderDialog/);
    expect([...card.matchAll(/onClick=\{([^}]*)\}/g)].map((m) => m[1])).toEqual(['pending ? cancelAction.onStatus : cancelAction.onCancel']);
    expect(strip(read('src/app/pages/OrderDetailRoute.jsx'))).toMatch(/const cancelAction = cancel\.enabled && order/); // switched off: no action, the disabled button
    for (const file of app.filter((p) => p.startsWith('src/features/orders/') || /^src\/app\/pages\/OrdersRoute/.test(p))) {
      expect(strip(read(file)), file).not.toMatch(/features\/cancellation|orderCancel|cancelController|cancelOrderContract|CancelOrderDialog|CancelResultPanel/);
    }
    expect(read('src/features/orders/OrderHeaderCard.jsx')).toMatch(/t\('header\.cancelSoon'\)/);
    expect(read('src/features/orders/messages.js')).toMatch(/'header\.cancelSoon': 'Pembatalan order belum tersedia\.'/);
  });

  it('no route, layout or store exposes a cancellation: the app files that name it are the order page, the gated preview host and the transport', () => {
    expect(strip(read('src/app/routes.jsx'))).not.toMatch(/cancel|batal/i);
    const naming = app.filter((p) => !p.startsWith(`${FEATURE}/`) && !p.startsWith('src/mocks/') && !SERVICES.includes(p) && p !== 'src/utils/cancelOrderContract.js' && /features\/cancellation|orderCancel|cancelController|cancelOrderContract|CancelPreview/.test(strip(read(p))));
    expect(naming.sort()).toEqual(['src/app/pages/OrderDetailRoute.jsx', 'src/app/pages/StockDetailRoute.jsx', 'src/config.js', 'src/services/orderTransport.js']); // config.js: the switch VITE_ENABLE_ORDER_CANCEL (features.orderCancel) only
    expect(strip(read('src/app/pages/StockDetailRoute.jsx'))).not.toMatch(/cancelController|orderCancel|createCancel|cancelOrder\(/);
    expect(strip(read('src/app/pages/OrderDetailRoute.jsx'))).not.toMatch(/cancelController|orderCancelApi|createCancel|cancelOrder\(/); // the route uses the hook, never the controller or a service
  });

  it('the application transport getters never hand out a write: readTransport.js stays GET-only and nothing in authServices wires a cancellation', () => {
    expect(strip(read('src/services/readTransport.js'))).not.toMatch(/\.(post|put|patch|delete)\s*\(|orderCancel|cancelOrder|CANCEL_ORDER|\/cancel/);
    expect(strip(read('src/services/authServices.js'))).not.toMatch(/orderCancel|cancelOrder|CANCEL_ORDER|\/cancel|cancelController/);
    expect(strip(read('src/services/authTransportSetup.js'))).not.toMatch(/orderCancel|cancelOrder|CANCEL_ORDER|\/cancel|cancelController/);
  });

  it('the demo mock answers the cancel in one place (handlers/orders.js with orderCancellation.js); the isolated test mock is still in src/test and no application or mock-layer file imports it', () => {
    expect(all.filter((p) => p.startsWith('src/mocks/') && !/\.test\./.test(p) && /\/cancel['"`\s}]|CANCEL_ORDER/.test(strip(read(p)))).sort()).toEqual(['src/mocks/handlers/orders.js', 'src/mocks/orderCancellation.js']); // the cancelled-orders record that other mock files read is not a cancel route
    for (const file of all.filter((p) => p.startsWith('src/mocks/') && !/\.test\./.test(p))) expect(strip(read(file)), file).not.toMatch(/cancelMock/);
    expect(app.filter((p) => importsOf(p).some((spec) => /cancelMock/.test(spec)))).toEqual([]);
  });
});

describe('Batch 15b: layering of the cancellation files', () => {
  it('exactly ONE POST exists in the cancellation code, in orderCancelApi.js, to the cancel path of one order; the recovery service reads only', () => {
    expect(strip(read('src/services/orderCancelApi.js')).match(/\.post\(/g)).toHaveLength(1);
    expect(strip(read('src/services/orderCancelApi.js'))).not.toMatch(/\.(put|patch|delete|get)\(|\/requests|window\.|globalThis\./);
    expect(strip(read('src/services/orderCancelRecoveryApi.js'))).not.toMatch(/\.(post|put|patch|delete)\(|\.request\(/);
    expect(strip(read('src/services/orderCancelRecoveryApi.js')).match(/['"`]\/requests\//g)).toHaveLength(1); // the one endpoint it names besides the order read (which goes through orderApi)
    // the path of the cancel is written in ONE place (the contract utility) and the service takes it from there
    expect(all.filter((p) => !/\.test\./.test(p) && !p.startsWith('src/test/') && /\/cancel['"`\s}]|\/cancel$/.test(strip(read(p)))).sort()).toEqual(['src/mocks/handlers/orders.js', 'src/utils/cancelOrderContract.js']); // and the mock's own route
  });

  it('the old services still know no cancel: orderApi, orderSubmissionApi and orderRecoveryApi are untouched by this batch', () => {
    for (const file of ['src/services/orderApi.js', 'src/services/orderSubmissionApi.js', 'src/services/orderRecoveryApi.js']) expect(strip(read(file)), file).not.toMatch(/\/cancel|CANCEL_ORDER|cancelOrder/);
  });

  it('no cancellation file imports a router, a store, storage, an auth service, the read transport, the HTTP client directly (outside the service types) or the mock layer, and none reads a clock or random', () => {
    for (const file of CANCEL_FILES) {
      const text = strip(read(file));
      expect(text, file).not.toMatch(/localStorage|sessionStorage|document\.cookie|react-router|useAuthStore|useWorkspaceStore|authServices|readTransport|\bfetch\s*\(|Math\.random|Date\.now|new Date\(|performance\.now/);
      expect(text, file).not.toMatch(/\bset(?:Timeout|Interval)\b|requestAnimationFrame|navigator\.locks|BroadcastChannel/);
      for (const spec of importsOf(file)) expect(spec, file).not.toMatch(/react-router|stores\/|authServices|readTransport|authRefreshSetup|authTransportSetup|mocks\/|\/test\/|httpClient|authTransport\b/);
    }
  });

  it('the key is made only by the shared secure generator, and only the controller asks for one; the transports and the model never make a key', () => {
    expect(importersOf('src/utils/idempotencyKey.js').filter((p) => p.includes('cancel') || p.includes('Cancel')).sort()).toEqual(['src/features/cancellation/cancelController.js', 'src/features/cancellation/cancelModel.js', 'src/services/orderCancelApi.js', 'src/services/orderCancelRecoveryApi.js']);
    for (const file of ['src/features/cancellation/cancelModel.js', 'src/services/orderCancelApi.js', 'src/services/orderCancelRecoveryApi.js']) {
      expect(strip(read(file)), file).not.toMatch(/newIdempotencyKey|randomUUID|crypto/);
    }
    expect(strip(read('src/features/cancellation/cancelController.js'))).toMatch(/newKey = newIdempotencyKey/);
    expect(strip(read('src/features/cancellation/cancelController.js')).match(/newKey\(\)/g)).toHaveLength(1); // one key per confirmed intent, at one place
  });

  it('the services own the endpoints; the model and the controller write no path; the cancel key is never an order-submission key (no submission file is imported by any cancellation file)', () => {
    for (const file of [...LOGIC, ...PRESENTATION, ...PREVIEW]) {
      for (const spec of importsOf(file)) expect(resolve(file, spec), file).not.toMatch(/submission|orderRecoveryApi|placeOrderContract|features\/ticket|\/ticket\//); // the ticket architecture test forbids any other feature to import the ticket
    }
    for (const file of [`${FEATURE}/cancelModel.js`, `${FEATURE}/cancelController.js`]) expect(strip(read(file)), file).not.toMatch(/['"`]\/(orders|requests)/);
  });

  it('the pure files know nothing of React or the browser', () => {
    for (const file of [`${FEATURE}/cancelModel.js`, `${FEATURE}/cancelContext.js`, `${FEATURE}/orderReconcile.js`, 'src/utils/cancelOrderContract.js', `${FEATURE}/cancelController.js`]) {
      for (const spec of importsOf(file)) expect(spec, file).not.toMatch(/^react|react-dom|testing-library/);
      expect(strip(read(file)), file).not.toMatch(/\bwindow\b|\bdocument\b|\bnavigator\b/);
    }
  });

  it('the organisms draw what they are given: no request, no store, no router, no session, no clock, no key, no storage, no arithmetic on money, and no service or hook import', () => {
    for (const file of PRESENTATION) {
      const text = strip(read(file));
      expect(text, file).not.toMatch(/\bfetch\s*\(|useAuthStore|useWorkspaceStore|useReadResource|react-router|navigate|localStorage|sessionStorage|document\.cookie|\bset(?:Timeout|Interval)\b|Date\.now|new Date|randomUUID|Math\.random/);
      expect(text, file).not.toMatch(/BigInt|parseFloat|parseInt|\bNumber\(|toFixed|\bMath\.|toLocaleString|Intl\./);
      for (const spec of importsOf(file)) expect(spec, file).toMatch(/^(react|react-dom|\.\.\/\.\.\/components\/index\.js|\.\.\/orders\/orderFormat\.js|\.\.\/orders\/orderStatus\.js|\.\.\/\.\.\/i18n\/index\.js|\.\/messages\.js)$/);
    }
  });

  it('shared atoms are reused, not copied: money, time and status badges come from components/, the status words from orderStatus.js, the numbers from orderFormat.js, and the rows from the existing molecule', () => {
    for (const file of PRESENTATION) {
      expect(read(file), file).toMatch(/from '\.\.\/\.\.\/components\/index\.js'/);
      expect(read(file), file).toMatch(/DetailRow/);
    }
    expect(read(`${FEATURE}/CancelResultPanel.jsx`)).toMatch(/describeOrderStatus/);
    expect(read(`${FEATURE}/CancelResultPanel.jsx`)).toMatch(/StatusBadge/);
    expect(strip(read(`${FEATURE}/CancelResultPanel.jsx`))).not.toMatch(/Terisi sebagian|PARTIALLY_FILLED|Dibatalkan sebagian/); // the status is worded in ONE place
    expect(strip(read(`${FEATURE}/cancelModel.js`))).not.toMatch(/'QUEUED'|'PENDING_ACK'|'WORKING'|'PARTIALLY_FILLED'/); // the open statuses are read from orderStatus.js, not copied
  });

  it('the presentation says nothing about money released, settlement, fees or a half-cancelled status', () => {
    for (const file of [...PRESENTATION, `${FEATURE}/cancelFixture.js`]) {
      expect(strip(read(file)), file).not.toMatch(/Dana yang dilepas|dilepas|dikembalikan|Rp\s?\d|settle|T\+2|refund|Dibatalkan sebagian|pembatalan diminta/i);
    }
  });
});

describe('Batch 15b: the auth lifecycle and the shared code were not changed', () => {
  it('the shared files this batch must not change do not mention the cancellation', () => {
    for (const file of ['src/services/authTransport.js', 'src/services/httpClient.js', 'src/services/errorNormalizer.js', 'src/services/readTransport.js', 'src/stores/useAuthStore.js', 'src/hooks/requestContext.js', 'src/hooks/useReadResource.js', 'src/utils/orderContract.js']) {
      expect(strip(read(file)), file).not.toMatch(/cancelController|cancelOrderContract|orderCancel|cancellationContext/);
    }
  });
});
