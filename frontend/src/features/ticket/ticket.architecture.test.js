// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Batch 13a/13b: the architecture of the order ticket, as the repository organises it (Atomic Design: shared atoms and molecules in src/components; a feature keeps its own molecules and organisms as files of
 * its folder). The ticket is a card of Detail saham, so it has no template or page of its own: the page (StockDetailPage) and its grid are the existing ones. The tests check the DIRECTION of dependencies
 * and what a layer may not do, not folder names.
 */
const root = join(import.meta.dirname, '..', '..', '..');
const src = join(root, 'src');
const walk = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));
const rel = (p) => relative(root, p).split(sep).join('/');
/** Each file is read and searched once: these rules look at every source file many times. */
const once = (work, known = new Map()) => (p) => known.get(p) ?? known.set(p, work(p)).get(p);
const read = once((p) => readFileSync(join(root, p), 'utf8'));
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const importsOf = once((p) => [...strip(read(p)).matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((match) => match[1]));
const name = (p) => p.split('/').pop();
const all = walk(src).filter((p) => /\.jsx?$/.test(p)).map(rel);
const app = all.filter((p) => !/\.test\./.test(p) && !p.startsWith('src/test/'));
const folder = app.filter((p) => p.startsWith('src/features/ticket/'));

const MOLECULES = ['SideSelector.jsx', 'TicketField.jsx', 'TicketRow.jsx', 'ReviewSummary.jsx'];
const FRAME = 'src/components/organisms/ModalFrame.jsx'; // the one place with dialog behaviour (focus, keyboard, inert background); shared with the profile pages
const ORGANISMS = ['OrderTicket.jsx', 'OrderReviewDialog.jsx', 'OrderDialogs.jsx'];
const RESULT = ['SubmissionResultPanel.jsx']; // Batch 14c: the result panel (organism). It MAY say received/uncertain: it is not the ticket or the review, shown by OrderDialogs.jsx and by the development preview (submission.architecture.test.js)
const PREVIEW = ['OrderReviewPreview.jsx', 'reviewFixture.js', 'SubmissionResultPreview.jsx', 'resultFixture.js']; // Batch 13c: the development preview of the review dialog (illustrative data)
const MODELS = ['ticketModel.js', 'estimateModel.js', 'reviewModel.js']; // the pure rules
const LOGIC = [...MODELS, 'useOrderTicket.js']; // and the hook that reads and holds the form
const SUBMISSION = ['submissionModel.js', 'submissionController.js', 'submissionContext.js', 'useOrderSubmission.js']; // Batch 14b and 14e: the pure model, the controller of ONE submission attempt and the hook that gives it to the ticket
const PRESENTATION = [...MOLECULES, ...ORGANISMS];
/** Batch 14b: the ONLY service allowed to name a write to /orders. Who reaches it: submission.architecture.test.js. */
const SUBMISSION_SERVICE = 'src/services/orderSubmissionApi.js';
const WORDS = ['messages.js']; // the ID/EN word list of the ticket (src/i18n/README.md); any file of the folder may read it
const localImports = (file) => importsOf(file).filter((i) => i.startsWith('./') && i !== './messages.js').map((i) => i.replace(/^\.\//, ''));

describe('Batch 13b: the files of the ticket', () => {
  it('has exactly its molecules, its organism, the review dialog, its pure rules, its hook and the development preview of the review; nothing else (no service of its own)', () => {
    expect(folder.map(name).sort()).toEqual([...PRESENTATION, ...RESULT, ...LOGIC, ...SUBMISSION, ...PREVIEW, ...WORDS].sort());
  });

  it('the old inert placeholder of Detail saham is gone, and the page draws the ticket (or the preview, through the route) in its place', () => {
    expect(app.map(name)).not.toContain('OrderPanelDeferred.jsx');
    expect(importsOf('src/features/market/StockDetailPage.jsx')).toContain('../ticket/OrderTicket.jsx');
    expect(read('src/features/market/StockDetailPage.jsx')).toMatch(/renderTicket \? renderTicket\(\{ symbol: stock\.symbol, lotSize: stock\.lotSize \}\) : <OrderTicket symbol=\{stock\.symbol\} lotSize=\{stock\.lotSize\} ticket=\{ticket\} \/>/);
  });

  it('there is no route of its own: the route table has no ticket path, and Detail saham is still the only place of the ticket', () => {
    const routes = read('src/app/routes.jsx');
    expect(routes).not.toMatch(/path="[^"]*(ticket|tiket|order\/new|orders\/new)[^"]*"/i);
    expect([...routes.matchAll(/path="(market[^"]*)"/g)].map((m) => m[1])).toEqual(['market', 'market/:instrumentId']);
    expect(app.filter((p) => importsOf(p).some((i) => /(features|\.\.)\/ticket\//.test(i))).map(name).sort()).toEqual(['StockDetailPage.jsx', 'StockDetailRoute.jsx']);
    expect(importsOf('src/app/pages/StockDetailRoute.jsx').filter((i) => /ticket\//.test(i)).sort()).toEqual(['../../features/ticket/OrderDialogs.jsx', '../../features/ticket/OrderReviewPreview.jsx', '../../features/ticket/SubmissionResultPreview.jsx', '../../features/ticket/useOrderTicket.js']);
  });
});

describe('Atomic Design: dependencies point one way (page → organism → molecules → shared atoms)', () => {
  it('molecules import no organism (only another molecule); the ticket organism imports its molecules; the dialogs import the frame and what they show; the models import no React and nothing of the data layer; only the hook imports the models and the data layer, and only the route imports the hook and the preview', () => {
    for (const file of ['SideSelector.jsx', 'TicketField.jsx', 'TicketRow.jsx']) expect(localImports(`src/features/ticket/${file}`), file).toEqual([]);
    expect(localImports('src/features/ticket/ReviewSummary.jsx')).toEqual(['TicketRow.jsx']);
    expect(localImports('src/features/ticket/OrderTicket.jsx').sort()).toEqual(['SideSelector.jsx', 'TicketField.jsx', 'TicketRow.jsx']);
    expect(localImports(FRAME)).toEqual([]);
    expect(localImports('src/features/ticket/OrderReviewDialog.jsx').sort()).toEqual(['ReviewSummary.jsx']);
    expect(localImports('src/features/ticket/OrderDialogs.jsx').sort()).toEqual(['OrderReviewDialog.jsx', 'SubmissionResultPanel.jsx']);
    expect(localImports('src/features/ticket/ticketModel.js')).toEqual([]);
    expect(localImports('src/features/ticket/reviewModel.js')).toEqual(['ticketModel.js']);
    expect(localImports('src/features/ticket/estimateModel.js')).toEqual(['ticketModel.js']);
    for (const file of MODELS) expect(importsOf(`src/features/ticket/${file}`).filter((i) => !i.startsWith('./') && !/utils\/(money|priceSteps)\.js$|services\/appError\.js$|i18n\/translate\.js$/.test(i)), file).toEqual([]);
    expect(localImports('src/features/ticket/useOrderTicket.js').sort()).toEqual(['estimateModel.js', 'reviewModel.js', 'ticketModel.js', 'useOrderSubmission.js']);
    const importersOf = (target) => app.filter((p) => importsOf(p).some((i) => i.endsWith(`/${target}`) || i === `./${target}`)).map(name).sort();
    expect(importersOf('useOrderTicket.js')).toEqual(['StockDetailRoute.jsx']);
    expect(importersOf('ticketModel.js')).toEqual(['estimateModel.js', 'reviewModel.js', 'useOrderTicket.js']);
    expect(importersOf('reviewModel.js')).toEqual(['reviewFixture.js', 'useOrderTicket.js']);
    // the dialogs are drawn by the route, next to the page; the ticket and the page do not know them. The preview is only loaded by the gated, lazy import of the route
    expect(importersOf('OrderDialogs.jsx')).toEqual(['StockDetailRoute.jsx']);
    expect(importersOf('OrderReviewDialog.jsx')).toEqual(['OrderDialogs.jsx', 'OrderReviewPreview.jsx']);
    expect(importersOf('reviewFixture.js')).toEqual(['OrderReviewPreview.jsx']);
    expect(importersOf('OrderReviewPreview.jsx')).toEqual(['StockDetailRoute.jsx']);
    const route = read('src/app/pages/StockDetailRoute.jsx');
    expect(route).toMatch(/lazy\(\(\) => import\('\.\.\/\.\.\/features\/ticket\/OrderReviewPreview\.jsx'\)\)/);
    expect(route).not.toMatch(/^import .*OrderReviewPreview/m);
    expect(route).toMatch(/import\.meta\.env\.DEV && \(import\.meta\.env\.VITE_API_MODE === 'mock'[^)]*\)\s*\?\s*\{ Component: lazy/); // constants in a build: the preview, its param and its fixture are not part of it
    expect(read('src/features/ticket/OrderTicket.jsx')).not.toMatch(/OrderReviewDialog|reviewModel/); // the ticket draws no review: it calls what it is given
    expect(importsOf('src/features/ticket/useOrderTicket.js').filter((i) => /Dialog|Preview|Fixture/.test(i))).toEqual([]);
    expect(importsOf('src/features/ticket/useOrderTicket.js').filter((i) => /components\//.test(i))).toEqual([]); // the hook draws nothing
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

  it('nothing in the shared components or in another feature knows the ticket, except the Detail saham page that draws it and the route that gives it its hook', () => {
    for (const file of app.filter((p) => !p.startsWith('src/features/ticket/') && !['src/features/market/StockDetailPage.jsx', 'src/app/pages/StockDetailRoute.jsx'].includes(p))) {
      expect(importsOf(file).filter((i) => /features\/ticket|\.\.\/ticket\//.test(i)), file).toEqual([]);
    }
  });
});

describe('the shared atoms are reused, not copied; the layers hold no data access and no arithmetic', () => {
  it('buttons, fields, labels and money come from the shared components: no local Button, TextInput, FormField, MoneyText or StatusBadge, and no hand-made money formatting', () => {
    for (const file of PRESENTATION) {
      const text = strip(read(`src/features/ticket/${file}`));
      expect(text, file).not.toMatch(/(?:function|const)\s+(MoneyText|Button|TextInput|FormField|StatusBadge|Spinner|Icon)\b/);
      expect(text, file).not.toMatch(/['"`]Rp|formatIDR|Intl\.NumberFormat|toLocaleString|toFixed\(/);
    }
    expect(importsOf('src/features/ticket/TicketField.jsx')).toContain('../../components/index.js');
    expect(importsOf('src/features/ticket/OrderTicket.jsx')).toContain('../../components/index.js');
    expect(read('src/features/ticket/TicketField.jsx')).toMatch(/<FormField/);
    expect(read('src/features/ticket/TicketField.jsx')).toMatch(/<TextInput/);
    expect(read('src/features/ticket/OrderTicket.jsx')).toMatch(/<MoneyText/);
  });

  it('the layers know no router, API, auth, store, mock layer, storage, timer, channel or lock, and import no hook of the data layer or service (the pure model is as plain as the presentation)', () => {
    for (const file of [...PRESENTATION, ...PREVIEW, ...MODELS]) {
      const raw = read(`src/features/ticket/${file}`);
      const text = strip(raw);
      expect(raw, file).not.toMatch(/from\s+['"]react-router/);
      expect(text, file).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|createHttpClient|useAuthStore|useWorkspaceStore|useReadResource|usePolling|createPoller|localStorage|sessionStorage|document\.cookie|navigator\.locks|BroadcastChannel|\bset(?:Timeout|Interval)\b|useEffect/);
      expect(importsOf(`src/features/ticket/${file}`).filter((i) => /services\/(?!appError)|stores\/|mocks\/|hooks\/|\/test\//.test(i)), file).toEqual([]);
    }
  });

  it('no arithmetic over a price, a quantity or an amount: no multiplication, no parsing of numbers, no BigInt, no money helpers; the estimate is a string the caller gives', () => {
    for (const file of PRESENTATION) {
      const text = strip(read(`src/features/ticket/${file}`));
      expect(text, file).not.toMatch(/parseFloat|parseInt|Number\(|BigInt|moneyToMinor|minorToMoney|compareMoney|parseMoneyInput|\.reduce\(|Math\./);
      expect(text.replace(/className=(?:"[^"]*"|\{[^}]*\})/g, '').replace(/\/\*[\s\S]*?\*\//g, ''), file).not.toMatch(/[A-Za-z0-9_)\]]\s\*\s[A-Za-z0-9_(]/);
    }
  });

  it('the arithmetic and the parsing of a price or a quantity live in the pure model only (BigInt, never a float); the hook does none and the model never touches a float', () => {
    const model = strip(read('src/features/ticket/ticketModel.js'));
    expect(model).toMatch(/BigInt/);
    expect(model).not.toMatch(/parseFloat|parseInt|Number\(|Math\.|toFixed\(|\.toLocaleString/);
    expect(model).not.toMatch(/useState|useEffect|fetch\(|localStorage|sessionStorage|Date\.now|new Date/);
    expect(strip(read('src/features/ticket/useOrderTicket.js'))).not.toMatch(/parseFloat|parseInt|Number\(|BigInt|Math\.|moneyToMinor|\.reduce\(/);
  });

  it('the ticket keeps nothing outside memory: no storage, no cookie, no timer, no store of its own, no autosave', () => {
    for (const file of ['useOrderTicket.js', 'ticketModel.js']) {
      const text = strip(read(`src/features/ticket/${file}`));
      expect(text, file).not.toMatch(/localStorage|sessionStorage|document\.cookie|indexedDB|BroadcastChannel|\bset(?:Timeout|Interval)\b|\bcreate\(|useEffect/);
    }
    expect(strip(read('src/features/ticket/useOrderTicket.js'))).not.toMatch(/useWorkspaceStore\.(setState|getState)|useAuthStore\.(setState|getState)/); // reads the stores, never changes them
  });

  it('the form belongs to one context: the key holds the session, the account, the run and the instrument, and a form of another key is discarded, not only hidden', () => {
    const hook = strip(read('src/features/ticket/useOrderTicket.js'));
    expect(hook).toMatch(/const key = `\$\{authGeneration\}:\$\{accountId\}:\$\{runId\}:\$\{instrumentId\}`/);
    expect(hook).toMatch(/if \(stored\.key !== key\) \{\s*setStored\(initialForm\(key, initialSide\)\);\s*setAsked\([^;]*NO_REVIEW[^;]*;\s*setResultOpen\(false\);/);
  });

  it('the hook reads only what it needs: the cash of the account and run, and the estimate of one reviewed order; the instrument, quote and position are not read again', () => {
    const hook = strip(read('src/features/ticket/useOrderTicket.js'));
    expect(hook.match(/useReadResource\(/g)).toHaveLength(2);
    expect(hook).toMatch(/portfolio\.getCash\(/);
    expect(hook).toMatch(/orders\.estimateOrder\([\s\S]*?enabled: reviewed \}/); // only for the exact order the customer asked to review
    expect(hook.match(/orders\./g)).toHaveLength(1);
    expect(hook).not.toMatch(/getMarketApi|getDashboardApi|getInstrument|getQuote|listPositions|useWorkspaceAccount|useStockDetail/);
  });

  it('the only local state is the Beli / Jual choice of the static ticket (one useState, in the organism): the molecules have none', () => {
    expect(read('src/features/ticket/OrderTicket.jsx').match(/useState\(/g)).toHaveLength(1);
    expect(read('src/features/ticket/OrderTicket.jsx')).toMatch(/useState\('BUY'\)/);
    for (const file of MOLECULES) expect(strip(read(`src/features/ticket/${file}`)), file).not.toMatch(/useState|useReducer|useRef/);
  });
});

describe('an order is sent from one button only, and the ticket itself never says it succeeded', () => {
  it('no form, no submit, no verb in the presentation; the handlers are the ones given; a field is disabled in the source until the ticket opens it', () => {
    const writeWords = /<form|type="submit"|onSubmit|\bPOST\b|\bPUT\b|\bPATCH\b|\bDELETE\b|window\.open|createOrder|submitOrder|placeOrder|reviewOrder|confirmOrder/;
    const handlers = (file) => [...strip(read(`src/features/ticket/${file}`)).matchAll(/onClick=\{([^}]*)\}/g)].map((m) => m[1]);
    for (const file of PRESENTATION) expect(strip(read(`src/features/ticket/${file}`)), file).not.toMatch(writeWords);
    for (const file of [...MOLECULES, 'OrderDialogs.jsx']) expect(handlers(file), file).toEqual([]);
    expect(handlers('OrderReviewDialog.jsx')).toEqual(['onClose', 'onClose', 'onRetry', 'onSend']);
    expect(read('src/features/ticket/OrderReviewDialog.jsx')).toMatch(/<Button disabled=\{!review\.confirmable\}[^>]*onClick=\{onSend\}/); // sending needs the server's estimate
    expect(handlers('OrderTicket.jsx').sort()).toEqual(['funds.retry', 'max.onPick', 'ticket.expiredNote.onDismiss', 'ticket?.pending ? ticket.pending.onOpen : ticket?.review.onOpen']); // Batch 17b-PM: "Mengerti" on the note of an expired order record
    const field = strip(read('src/features/ticket/TicketField.jsx'));
    expect(field).toMatch(/<TextInput[\s\S]*?disabled=\{disabled\}/); // the input is disabled unless the ticket opens it (disabled defaults to true)
    expect(field).toMatch(/disabled = true/);
  });

  it('no word of a result: the ticket never says an order was received, sent or succeeded', () => {
    for (const file of PRESENTATION) expect(strip(read(`src/features/ticket/${file}`)), file).not.toMatch(/diterima|berhasil|terkirim|sukses|Order diterima|Hasil order/i);
  });

  it('only the submission service names a write to /orders (cancelling an order is a later batch)', () => {
    const services = all.filter((p) => p.startsWith('src/services/') && !/\.test\./.test(p) && p !== SUBMISSION_SERVICE); // Batch 14b: the submission service is the one deliberate exception, isolated by submission.architecture.test.js
    for (const file of services) expect(strip(read(file)), file).not.toMatch(/post\(\s*['"`]\/orders|\.post\([^)]*orders/);
  });
});

describe('the review dialog and its model decide and store nothing', () => {
  it('the dialogs share one frame for focus and keyboard, and hold nothing of a data layer: no request, no session, no router, no store, no timer, no storage; its model has no estimate arithmetic', () => {
    expect(strip(read(FRAME))).toMatch(/useLayoutEffect/);
    const dialog = ['src/features/ticket/OrderReviewDialog.jsx', FRAME, 'src/features/ticket/OrderDialogs.jsx'].map((file) => strip(read(file))).join('\n');
    expect(dialog).not.toMatch(/\bfetch\s*\(|useAuthStore|useWorkspaceStore|useReadResource|localStorage|sessionStorage|document\.cookie|\bset(?:Timeout|Interval)\b|useEffect\b|react-router|navigate/);
    expect(dialog).not.toMatch(/parseFloat|parseInt|Number\(|BigInt|Math\.|\.reduce\(/);
    for (const file of ['reviewModel.js', 'estimateModel.js', 'reviewFixture.js']) {
      const text = strip(read(`src/features/ticket/${file}`));
      expect(text, file).not.toMatch(/parseFloat|parseInt|Number\(|Math\.|toFixed\(|\.reduce\(|moneyToMinor|minorToMoney|BigInt|\bfetch\s*\(|localStorage|sessionStorage/);
    }
  });
  it('the review model never multiplies a price by a quantity, and it is confirmable only with an estimate of the server', () => {
    const model = strip(read('src/features/ticket/reviewModel.js'));
    expect(model).not.toMatch(/[A-Za-z0-9_)\]]\s\*\s[A-Za-z0-9_(]/);
    expect(model).toMatch(/const data = estimate\.status === 'ready' \? estimate\.data : null;/);
    expect(model).toMatch(/confirmable: data !== null/);
    expect(model).not.toMatch(/reservedCash/); // a figure of a PLACED order
  });
  it('no review route and no write to /orders anywhere else in the services; the estimate is a GET', () => {
    const routes = read('src/app/routes.jsx');
    expect(routes).not.toMatch(/path="[^"]*(review|tinjau)[^"]*"/i);
    for (const file of all.filter((p) => p.startsWith('src/services/') && !/\.test\./.test(p) && p !== SUBMISSION_SERVICE)) expect(strip(read(file)), file).not.toMatch(/orders\/(review|preview)|\/orders-review|\.post\([^)]*orders/i);
  });
});
