/**
 * `npm run test:acceptance`: the acceptance checks S02 to S08 of the security and deployment guide, against
 * services that are really running: web address -> API -> worker and Oracle, with sign-in codes from Mailpit.
 *
 * One new fictional customer uses a browser (cookies) and a phone (device key) at the same time; a second one must
 * not see anything of the first. The rules themselves are tested by test:integration; this proves the parts fit.
 *
 * - The address is the one a browser would use (default http://localhost:5173, or give another one as an argument).
 *   The sign-in cookies only pass there, because the API accepts them only from an origin in CORS_ORIGINS.
 * - An https address on this computer is the gateway of infra/compose.yml, so its page, file and cookie rules are
 *   checked too. Its certificate is signed here: name that authority in NODE_EXTRA_CA_CERTS (docs/integration/README.md).
 * - The address of a demo server (VPS or AWS) runs the same checks. Name its host in ACCEPTANCE_TEST_HOST as well, and forward the mailbox
 *   of that server to this computer (MAILPIT_URL when it is not port 8025).
 * - Nobody can open an account on the web before an ADMIN approved the terms (staff page of the service switches), so
 *   S06 fails until then.
 * - Every run leaves two test customers (`uji.…`) in the database. The order it places is cancelled again.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

const BASE = (process.argv[2] ?? 'http://localhost:5173').replace(/\/+$/, '');
const MAILPIT = process.env.MAILPIT_URL ?? 'http://localhost:8025';

// It creates customers, so another computer has to be named twice: as the address and as the TEST host.
const { hostname, protocol } = new URL(BASE);
const isLocal = ['localhost', '127.0.0.1'].includes(hostname);
if (!isLocal && !(protocol === 'https:' && hostname === process.env.ACCEPTANCE_TEST_HOST)) {
  console.error('The acceptance checks create test customers, so they only run against this computer, or over https against the one host in ACCEPTANCE_TEST_HOST.');
  process.exit(1);
}

const results = [];

/** Runs one check, prints its line and goes on after a failure, so one run shows everything. */
async function check(id, title, work) {
  try {
    await work();
    results.push(true);
    console.log(`PASS ${id} ${title}`);
  } catch (error) {
    results.push(false);
    console.log(`FAIL ${id} ${title}\n       ${error.message}`);
  }
}

function equal(actual, expected, what) {
  const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (a !== b) throw new Error(`${what}: expected ${b}, got ${a}`);
}

/** A browser keeps cookies and sends its origin; a phone keeps its tokens itself and has neither. */
const newBrowser = () => ({ type: 'WEB', cookies: new Map(), cookieLines: [], token: null });
const newPhone = () => ({ type: 'MOBILE', deviceKey: randomBytes(32).toString('base64url'), token: null, refreshToken: null });

async function call(client, method, path, { body, key, origin = BASE, base = BASE } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (key) headers['Idempotency-Key'] = key;
  if (client.token) headers.Authorization = `Bearer ${client.token}`;
  if (client.cookies) {
    headers.Origin = origin;
    headers.Cookie = [...client.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }
  const response = await fetch(`${base}/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error' });
  for (const line of client.cookies ? response.headers.getSetCookie() : []) {
    const [, name, value] = /^([^=]+)=([^;]*)/.exec(line);
    client.cookieLines.push(line);
    if (value) client.cookies.set(name, value);
    else client.cookies.delete(name);
  }
  const text = await response.text();
  if (text && !response.headers.get('content-type')?.includes('application/json')) throw new Error(`${method} ${path} did not answer with JSON`);
  return { status: response.status, body: text ? JSON.parse(text) : null, headers: response.headers };
}

/** The same call, but anything other than the expected status is a failure that names the error code. */
async function expect(status, client, method, path, options) {
  const answer = await call(client, method, path, options);
  if (answer.status !== status) throw new Error(`${method} ${path}: expected ${status}, got ${answer.status} ${answer.body?.error?.code ?? ''}`);
  return answer.body;
}

const usedMails = new Set();

/** The newest sign-in code for this address that has not been used yet. Other mail may arrive after it. */
async function readCode(email) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const found = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email} "sign-in code is"`)}&limit=1`)).json();
    const id = found.messages[0]?.ID;
    if (id && !usedMails.has(id)) {
      usedMails.add(id);
      const mail = await (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json();
      return /sign-in code is (\d{6})\b/.exec(mail.Text)[1];
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('no sign-in code arrived in Mailpit');
}

async function register() {
  const username = `uji.${randomBytes(5).toString('hex')}`;
  const customer = { username, password: randomBytes(18).toString('base64url'), email: `${username}@example.com` };
  await expect(201, newPhone(), 'POST', '/auth/register', { body: customer });
  return customer;
}

const startSignIn = (client, { username, password }) =>
  expect(202, client, 'POST', '/auth/login', { body: { username, password, clientType: client.type, ...(client.deviceKey && { deviceKey: client.deviceKey }) } });

async function finishSignIn(client, challengeId, code) {
  const tokens = await expect(200, client, 'POST', '/auth/login/verify', { body: { challengeId, code, ...(client.deviceKey && { deviceKey: client.deviceKey }) } });
  client.token = tokens.accessToken;
  client.refreshToken = tokens.refreshToken ?? null;
}

async function signIn(client, customer) {
  const { challengeId } = await startSignIn(client, customer);
  await finishSignIn(client, challengeId, await readCode(customer.email));
}

/** Terms, risk profile and application: the steps of a new customer up to an account with virtual cash. */
async function openAccount(client) {
  const consents = await expect(200, client, 'GET', '/me/consents');
  const terms = consents.data.find((consent) => consent.purposeCode === 'TERMS_ACCEPTANCE');
  // The web lets nobody accept a text that cannot be read; without a token, as a visitor.
  equal((await expect(200, newPhone(), 'GET', '/legal')).version, terms.version, 'the version of the published terms');
  await expect(201, client, 'POST', '/me/consents', { body: { purposeCode: terms.purposeCode, version: terms.version, action: 'ACCEPT' } });
  const { questionnaireVersion, questions } = await expect(200, client, 'GET', '/risk-questionnaire');
  const answers = Object.fromEntries(questions.map((question) => [question.id, question.options[1].code]));
  await expect(201, client, 'POST', '/risk-assessments', { body: { questionnaireVersion, answers } });
  await expect(201, client, 'POST', '/applications', { key: randomUUID(), body: { accountLabel: 'Akun Simulasi' } });
}

/** Forwards to BASE, but cuts the connection after the server has answered: the reply is lost, the work is done. */
async function startReplyLoser() {
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { host: _host, connection: _connection, 'content-length': _length, 'transfer-encoding': _encoding, ...headers } = req.headers;
    await (await fetch(`${BASE}${req.url}`, { method: req.method, headers, body: Buffer.concat(chunks) })).arrayBuffer();
    res.destroy();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, stop: () => server.close() };
}

async function main() {
  console.log(`Acceptance checks against ${BASE}`);
  const web = newBrowser();
  const phone = newPhone();
  const customer = await register();

  await check('S02', 'an unknown API address and a request without a token stay JSON errors, never a web page', async () => {
    equal((await call(web, 'GET', '/tidak-ada')).status, 404, 'unknown address');
    const answer = await call(web, 'GET', '/accounts');
    equal([answer.status, answer.headers.get('cache-control')], [401, 'no-store'], 'private address');
  });

  await check('S03', 'a new browser needs the e-mailed code; a wrong code and a strange origin are refused', async () => {
    const { challengeId } = await startSignIn(web, customer);
    equal((await call(web, 'GET', '/me')).status, 401, '/me before the code');
    const code = await readCode(customer.email);
    const wrong = await call(web, 'POST', '/auth/login/verify', { body: { challengeId, code: code === '000000' ? '000001' : '000000' } });
    equal([wrong.status, wrong.body.error.code], [401, 'CODE_INVALID'], 'wrong code');
    await finishSignIn(web, challengeId, code);
    const strange = await call(web, 'POST', '/auth/refresh', { body: {}, origin: 'https://evil.example' });
    equal([strange.status, strange.body.error.code], [403, 'ORIGIN_NOT_ALLOWED'], 'strange origin');
    web.token = (await expect(200, web, 'POST', '/auth/refresh', { body: {} })).accessToken;
  });

  if (BASE.startsWith('https:')) {
    await check('S02', 'the gateway: a deep link opens the web, a missing file does not, inner addresses are hidden, cookies are for HTTPS only', async () => {
      const get = (path) => fetch(`${BASE}${path}`);
      const page = await get('/app/market/1');
      equal([page.status, page.headers.get('cache-control')], [200, 'no-cache'], 'deep link');
      equal(page.headers.get('content-security-policy').includes("frame-ancestors 'none'"), true, 'content security policy');
      const html = await page.text();
      const [file] = /\/assets\/[^"]+\.js/.exec(html);
      equal((await get(file)).headers.get('cache-control'), 'public, max-age=31536000, immutable', 'script file');
      const missing = await get('/assets/tidak-ada.js');
      if (isLocal) {
        equal([missing.status, missing.headers.get('cache-control')], [404, null], 'missing file');
        for (const path of ['/health/ready', '/docs', '/metrics']) equal((await get(path)).status, 404, path);
      } else {
        // The VPS hides these with a 404, as the gateway does. CloudFront: S3 says 403 or 404, and every other address opens
        // the web app (infra/aws/page-rule.js). Never an answer of the API.
        equal([403, 404].includes(missing.status), true, 'missing file');
        for (const path of ['/health/ready', '/docs', '/metrics']) {
          const inner = await get(path);
          equal(inner.status === 404 || (await inner.text()) === html, true, `${path} is hidden`);
        }
      }
      const isSafe = (line) => ['HttpOnly', 'Secure', 'SameSite='].every((flag) => line.includes(`; ${flag}`));
      equal([web.cookieLines.length > 0, web.cookieLines.filter((line) => !isSafe(line)).length], [true, 0], 'cookies without a flag');
    });
  }

  let ids;
  await check('S06', 'the phone signs in on its own and sees the same account, run and cash as the browser', async () => {
    await openAccount(web);
    await signIn(phone, customer);
    const [onWeb, onPhone] = [await expect(200, web, 'GET', '/accounts'), await expect(200, phone, 'GET', '/accounts')];
    equal(onPhone, onWeb, 'accounts');
    const [account] = onWeb.data;
    ids = { accountId: account.accountId, paperRunId: account.activeRun.paperRunId };
  });

  const cash = (client) => expect(200, client, 'GET', `/accounts/${ids.accountId}/cash?paperRunId=${ids.paperRunId}`);
  const orders = async (client) => (await expect(200, client, 'GET', `/orders?accountId=${ids.accountId}&paperRunId=${ids.paperRunId}`)).data;
  let order;
  let orderKey;
  let intent;
  await check('S06', 'a BUY placed on the phone is the same order in the browser, with the same hold', async () => {
    const { data } = await expect(200, phone, 'GET', '/instruments?pageSize=100');
    const stock = data.find((item) => item.status === 'ACTIVE' && item.lotSize && item.latestDay?.lastPrice);
    const draft = { ...ids, instrumentId: stock.instrumentId, side: 'BUY', quantity: stock.lotSize, limitPrice: stock.latestDay.lastPrice };
    const estimate = await expect(200, phone, 'GET', `/orders/estimate?${new URLSearchParams(draft)}`);
    // The lowest price allowed today: it stays open while the market trades, so it can be cancelled below.
    intent = { ...draft, limitPrice: estimate.lowerLimit, orderType: 'LIMIT', timeInForce: 'DAY' };
    const before = await cash(web);
    const key = randomUUID();
    const copies = await Promise.all([1, 2].map(() => call(phone, 'POST', '/orders', { key, body: intent })));
    equal(copies.map((copy) => copy.status), [201, 201], 'S07 two quick confirmations');
    equal(copies[1].body.orderId, copies[0].body.orderId, 'S07 one order for both');
    const changed = await call(phone, 'POST', '/orders', { key, body: { ...intent, quantity: intent.quantity * 2 } });
    equal([changed.status, changed.body.error.code], [409, 'IDEMPOTENCY_KEY_REUSED'], 'S07 same key, other order');
    // The market may accept the order between two reads; then both read it again.
    let onPhone;
    for (let tries = 0; tries < 3 && (!order || onPhone.version !== order.version); tries += 1) {
      order = await expect(200, web, 'GET', `/orders/${copies[0].body.orderId}`);
      onPhone = await expect(200, phone, 'GET', `/orders/${order.orderId}`);
    }
    equal(onPhone, order, 'the order on both');
    orderKey = key;
    equal((await orders(web)).length, 1, 'orders in the browser');
    const after = await cash(web);
    equal(await cash(phone).then((view) => view.buyingPower), after.buyingPower, 'buying power on both');
    equal((Number(before.buyingPower) - Number(after.buyingPower)).toFixed(2), copies[0].body.reservedCash, 'one hold');
  });

  await check('S08', 'a lost reply is found again with the same key, and there is no second order', async () => {
    const loser = await startReplyLoser();
    const key = randomUUID();
    const lost = await call(phone, 'POST', '/orders', { key, body: intent, base: loser.url }).then(() => false, () => true);
    loser.stop();
    equal(lost, true, 'the reply was lost');
    const receipt = await expect(200, phone, 'GET', `/requests/${key}?operation=PLACE_ORDER`);
    equal([receipt.outcome, receipt.httpStatus], ['COMPLETED', 201], 'receipt');
    // Not its status: the market may have accepted the order since the receipt.
    equal((await expect(200, web, 'GET', `/orders/${receipt.response.orderId}`)).orderId, receipt.response.orderId, 'the order in the browser');
    equal((await orders(web)).length, 2, 'orders after the lost reply');
    equal((await call(phone, 'GET', `/requests/${randomUUID()}?operation=PLACE_ORDER`)).body.error.code, 'REQUEST_NOT_FOUND', 'unknown key');
  });

  await check('S05', 'a second customer sees nothing of the first, and no customer reaches a staff address', async () => {
    const other = newPhone();
    await signIn(other, await register());
    for (const path of [`/orders/${order.orderId}`, `/accounts/${ids.accountId}`, `/accounts/${ids.accountId}/cash?paperRunId=${ids.paperRunId}`]) {
      equal((await call(other, 'GET', path)).status, 404, `GET ${path}`);
    }
    equal((await call(other, 'GET', `/requests/${orderKey}?operation=PLACE_ORDER`)).status, 404, 'the answer to the order');
    equal((await call(other, 'POST', `/orders/${order.orderId}/cancel`, { key: randomUUID(), body: {} })).status, 404, 'cancel');
    equal((await call(other, 'GET', '/staff/ops/status')).status, 403, 'staff address');
  });

  await check('S10', 'the browser cancels with the version it read; the phone sees it and the hold is gone', async () => {
    const stale = await call(web, 'POST', `/orders/${order.orderId}/cancel`, { key: randomUUID(), body: { expectedVersion: order.version + 5 } });
    equal([stale.status, stale.body.error.code], [409, 'VERSION_CONFLICT'], 'old version');
    for (const { orderId, version } of await orders(web)) {
      await expect(200, web, 'POST', `/orders/${orderId}/cancel`, { key: randomUUID(), body: { expectedVersion: version } });
    }
    equal((await orders(phone)).map((item) => item.status), ['CANCELED', 'CANCELED'], 'orders on the phone');
    const view = await cash(phone);
    equal([view.reservedForBuyOrders, view.buyingPower], ['0.00', view.settledCash], 'cash');
  });

  await check('S04', 'the browser signs the phone out; its tokens stop at once and signing out ends the browser too', async () => {
    const { data } = await expect(200, web, 'GET', '/me/devices');
    const device = data.find((item) => item.clientType === 'MOBILE');
    await expect(200, web, 'POST', `/me/devices/${device.deviceId}/revoke`, { body: {} });
    equal((await call(phone, 'GET', '/me')).status, 401, 'the phone after the revoke');
    equal((await call(phone, 'POST', '/auth/refresh', { body: { refreshToken: phone.refreshToken } })).status, 401, 'refresh on the phone');
    await expect(204, web, 'POST', '/auth/logout', { body: {} });
    equal((await call(web, 'GET', '/me')).status, 401, 'the browser after signing out');
    equal((await call(web, 'POST', '/auth/refresh', { body: {} })).status, 401, 'refresh in the browser');
  });

  const failed = results.filter((passed) => !passed).length;
  console.log(failed === 0 ? `Acceptance checks passed: ${results.length} of ${results.length}.` : `Acceptance checks FAILED: ${failed} of ${results.length}.`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`Acceptance checks stopped: ${error.message}${error.cause ? ` (${error.cause.code ?? error.cause.message})` : ''}`);
  process.exitCode = 1;
});
