/**
 * Backend sementara di atas Firebase: menjawab path /api/v1 yang sama dengan bentuk jawaban yang sama, jadi service
 * dan layar tidak tahu bedanya. Dipanggil hanya oleh services/apiClient.js.
 */
import { getOrCreateDeviceKey } from '../services/secureStorage';
import * as community from './community';
import { answerQuestion } from './education';
import { firebaseConfig } from './config';
import { fail } from './failure';
import * as ledger from './ledger';
import * as market from './market';
import * as me from './me';
import { listResearch, readResearch } from './research';
import { CONFLICT, deleteSignIn, exchangeRefreshToken, openDatabase, readToken, signIn, signUp, writeSet } from './rest';
import { jakartaDate } from '../utils/market';

const USERNAME = /^[a-z0-9._]{3,50}$/;
const ALIAS = /^u-([a-z0-9_-]{3,50})@users\.bions\.example$/;
const MAX_TRIES = 4;

/**
 * Firebase masuk dengan email, app dengan nama pengguna. Akunnya memakai alamat buatan dari nama pengguna, sehingga
 * nama pasti unik dan tidak perlu daftar nama → email yang bisa dibaca umum. Titik diganti "-", yang tidak boleh ada
 * di nama pengguna.
 */
const aliasOf = (username) => `u-${username.replace(/\./g, '-')}@users.bions.example`;
const usernameOf = (alias) => ALIAS.exec(alias)?.[1].replace(/-/g, '.') ?? 'pengguna';

const clone = (value) => JSON.parse(JSON.stringify(value));
const idOf = (value) => (/^[1-9]\d{0,14}$/.test(value ?? '') ? Number(value) : fail(400, 'VALIDATION_FAILED'));

function readQuery(text = '') {
  const decode = (part) => decodeURIComponent(part.replace(/\+/g, ' '));
  return Object.fromEntries(text.split('&').filter(Boolean).map((pair) => {
    const [name, ...rest] = pair.split('=');
    return [decode(name), decode(rest.join('='))];
  }));
}

// ----------------------------------------------------------------------------------------- dokumen users/{uid}

let tellOrders = () => {};
/** Naik setiap perubahan tersimpan: jawaban baca yang dimulai sebelumnya sudah basi untuk jadwal notifikasi. */
let changes = 0;
/** @param {(userId: number, upcoming: () => object[]) => void} listener Dipanggil setiap data pengguna dibaca atau disimpan. */
export const watchOrders = (listener) => {
  tellOrders = listener;
};

function openUser(ctx) {
  const path = `users/${ctx.uid}`;
  /** Pengguna yang dokumennya belum ada (mis. koneksi putus saat mendaftar) dibuatkan saat pertama dibaca. */
  const read = async ({ isSigningIn = false } = {}) => {
    const row = await ctx.db.get(path);
    const user = row ? row.data : me.newUser({ uid: ctx.uid, username: usernameOf(ctx.email), email: null, now: ctx.now });
    for (const order of user.orders ?? []) order.symbol = market.currentNames(order.symbol);
    for (const item of user.notifications ?? []) item.title = market.currentNames(item.title);
    if (!isSigningIn && me.isRemoved(user, me.deviceMark(await getOrCreateDeviceKey()))) fail(401, 'SESSION_ENDED');
    return { row, user };
  };

  /**
   * Baca, ubah, simpan. Bila dokumen berubah di antaranya (HP lain), dibaca ulang dan dihitung lagi. `mutate` boleh
   * mengembalikan { failure } supaya penolakannya tetap ikut tersimpan.
   */
  ctx.changeUser = async (mutate, extraWrites = [], options) => {
    for (let attempt = 1; ; attempt += 1) {
      const { row, user } = await read(options);
      ledger.advance(user, ctx.now);
      const result = mutate(user);
      try {
        await ctx.db.commit([writeSet(path, clone(user), row), ...extraWrites]);
      } catch (error) {
        if (error.code !== CONFLICT) throw error;
        if (attempt >= MAX_TRIES) fail(503, 'DATABASE_BUSY');
        continue;
      }
      changes += 1;
      tellOrders(user.userId, () => ledger.upcomingNotices(user, ctx.now));
      if (result?.failure) throw result.failure;
      return result;
    }
  };

  /** Data terbaru. Order yang maju karena waktu disimpan bila bisa; bila gagal, pembacaan berikutnya menghitung lagi. */
  ctx.readUser = async () => {
    const seen = changes;
    const { row, user } = await read();
    if (ledger.advance(user, ctx.now) || !row) await ctx.db.commit([writeSet(path, clone(user), row)]).catch(() => {});
    if (seen === changes) tellOrders(user.userId, () => ledger.upcomingNotices(user, ctx.now));
    return user;
  };
}

/** Pengguna yang akun simulasinya cocok dengan `accountId` di path. */
async function readAccount(ctx) {
  const user = await ctx.readUser();
  ledger.requireAccount(user, ctx.params.accountId);
  return user;
}

const changeOnce = (ctx, operation, fingerprint, run) =>
  ctx
    .changeUser((user) => ledger.once(user, { key: ctx.key, operation, fingerprint, now: ctx.now }, () => run(user)))
    .then((result) => result.value);

// --------------------------------------------------------------------------------------------------------- auth

async function tokensFor(ctx, session, device) {
  Object.assign(ctx, { token: session.idToken, ...readToken(session.idToken) });
  ctx.db = openDatabase(ctx.token, ctx.signal);
  openUser(ctx);
  const user = await ctx.changeUser((data) => {
    if (device) me.rememberDevice(data, { ...device, now: ctx.now });
    return data;
  }, [], { isSigningIn: true });
  return {
    accessToken: session.idToken, refreshToken: session.refreshToken, user: me.meView(user),
    accessTokenExpiresAt: new Date(ctx.now + Number(session.expiresIn) * 1000).toISOString(),
  };
}

async function login(ctx) {
  const { username = '', password = '', deviceKey, deviceLabel } = ctx.body ?? {};
  const name = username.trim().toLowerCase();
  if (!USERNAME.test(name) || !password) fail(401, 'INVALID_CREDENTIALS');
  const session = await signIn(aliasOf(name), password, ctx.signal);
  return tokensFor(ctx, session, { mark: me.deviceMark(deviceKey ?? ''), label: deviceLabel });
}

async function register(ctx) {
  const { username = '', email = '', password = '' } = ctx.body ?? {};
  if (!USERNAME.test(username) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 15) fail(400, 'VALIDATION_FAILED');
  const session = await signUp(aliasOf(username), password, ctx.signal);
  const { uid } = readToken(session.idToken);
  const user = me.newUser({ uid, username, email, now: ctx.now });
  try {
    await openDatabase(session.idToken, ctx.signal).commit([writeSet(`users/${uid}`, user, null)]);
  } catch (error) {
    // Tanpa dokumen, namanya terpakai padahal pendaftaran gagal. Dilepas supaya bisa dicoba lagi.
    await deleteSignIn(session.idToken).catch(() => {});
    throw error;
  }
  return { userId: user.userId, username };
}

async function refresh(ctx) {
  const data = await exchangeRefreshToken(ctx.body?.refreshToken ?? '', ctx.signal);
  return {
    accessToken: data.id_token, refreshToken: data.refresh_token,
    accessTokenExpiresAt: new Date(ctx.now + Number(data.expires_in) * 1000).toISOString(),
  };
}

// ----------------------------------------------------------------------------------------------------- akun

const runOf = ({ paperRunId, runNumber, startedAt }) => ({ paperRunId, runNumber, startedAt });
const accountView = ({ account }) => ({
  accountId: account.accountId, label: account.label, mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', createdAt: account.createdAt,
  activeRun: runOf(account),
});

function readBars(ctx) {
  const instrument = requireInstrument(ctx);
  const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') && !Number.isNaN(Date.parse(value));
  const { from, to } = ctx.query;
  if (!isDate(from) || !isDate(to)) fail(400, 'VALIDATION_FAILED');
  if (from > to) fail(400, 'AFTER_TO');
  if ((Date.parse(to) - Date.parse(from)) / 86400000 >= 366) fail(400, 'RANGE_TOO_LONG');
  const { instrumentId, symbol } = instrument;
  return { instrumentId, symbol, synthetic: true, from, to, data: market.barsOf(instrumentId, from, to, ctx.now) };
}
function readMinuteBars(ctx) {
  const { instrumentId, symbol } = requireInstrument(ctx);
  return { instrumentId, symbol, synthetic: true, ...market.minuteBarsOf(instrumentId, ctx.now) };
}
const requireInstrument = (ctx) => market.findInstrument(ctx.params.instrumentId) ?? fail(404, 'INSTRUMENT_NOT_FOUND');
const notSupported = () => fail(409, 'FIREBASE_NOT_SUPPORTED');

/** [method, pola path, penangan, terbuka tanpa token?] */
const ROUTES = [
  ['POST', '/auth/login', login, true],
  ['POST', '/auth/register', register, true],
  ['POST', '/auth/refresh', refresh, true],
  // Firebase tidak punya "akhiri satu sesi" dari sisi app; token di HP sudah dihapus sebelum ini dipanggil.
  ['POST', '/auth/logout', () => null, true],
  ['POST', '/auth/password', notSupported],
  ['GET', '/me', async (ctx) => me.meView(await ctx.readUser())],

  ['GET', '/accounts', async (ctx) => {
    const user = await ctx.readUser();
    return { data: user.account ? [accountView(user)] : [] };
  }],
  ['GET', '/accounts/:accountId', async (ctx) => {
    const user = await readAccount(ctx);
    return { ...accountView(user), runs: [{ ...runOf(user.account), status: 'ACTIVE', endedAt: null }] };
  }],
  ['GET', '/accounts/:accountId/cash', async (ctx) => ledger.cashView(await readAccount(ctx), ctx.now)],
  ['GET', '/accounts/:accountId/performance', async (ctx) => ledger.performanceView(await readAccount(ctx), ctx.now)],
  ['GET', '/accounts/:accountId/positions', async (ctx) => ({ data: ledger.positionsView(await readAccount(ctx), ctx.now) })],
  ['GET', '/accounts/:accountId/transfers', async (ctx) => ctx.page((await readAccount(ctx)).transfers ?? [])],
  ['POST', '/accounts/:accountId/transfers', (ctx) => {
    ledger.checkTransfer(ctx.body ?? {});
    const { paperRunId, direction, amount } = ctx.body;
    return changeOnce(ctx, direction, [ctx.params.accountId, paperRunId, direction, amount], (user) => {
      ledger.requireAccount(user, ctx.params.accountId, paperRunId);
      return ledger.transfer(user, { direction, amount }, ctx.now);
    });
  }],
  ['GET', '/accounts/:accountId/documents', async (ctx) => {
    await readAccount(ctx);
    return ctx.page([]);
  }],
  ['POST', '/accounts/:accountId/statements', notSupported],
  ['GET', '/documents/:documentId', () => fail(404, 'DOCUMENT_NOT_FOUND')],
  ['GET', '/documents/:documentId/download', () => fail(404, 'DOCUMENT_NOT_FOUND')],

  ['GET', '/instruments', (ctx) => ctx.page(market.listInstruments(ctx.query.q, ctx.now))],
  ['GET', '/instruments/:instrumentId', (ctx) => market.instrumentDetail(requireInstrument(ctx).instrumentId)],
  ['GET', '/instruments/:instrumentId/quote', (ctx) => market.quoteOf(requireInstrument(ctx).instrumentId, ctx.now)],
  ['GET', '/instruments/:instrumentId/bars', readBars],
  ['GET', '/instruments/:instrumentId/minute-bars', readMinuteBars],
  ['GET', '/market/sessions/today', (ctx) => market.sessionOn(jakartaDate(ctx.now))],

  ['GET', '/orders', async (ctx) => {
    const user = await ctx.readUser();
    ledger.requireAccount(user, Number(ctx.query.accountId));
    const { rows, counts } = ledger.orderList(user, { paperRunId: Number(ctx.query.paperRunId) || null, group: ctx.query.group });
    return { ...ctx.page(rows), counts };
  }],
  ['GET', '/orders/estimate', async (ctx) => {
    const { accountId, paperRunId, instrumentId, quantity, side, limitPrice } = ctx.query;
    const order = { accountId: idOf(accountId), paperRunId: idOf(paperRunId), instrumentId: idOf(instrumentId), quantity: idOf(quantity), side, limitPrice };
    return ledger.assessOrder(await ctx.readUser(), order, ctx.now);
  }],
  ['GET', '/orders/:orderId', async (ctx) => ledger.orderDetail(await ctx.readUser(), ctx.params.orderId, ctx.now)],
  ['POST', '/orders', (ctx) => {
    const { accountId, paperRunId, instrumentId, side, quantity, limitPrice } = ctx.body ?? {};
    return changeOnce(ctx, 'PLACE_ORDER', [accountId, paperRunId, instrumentId, side, quantity, limitPrice], (user) =>
      ledger.placeOrder(user, ctx.body ?? {}, ctx.now));
  }],
  ['POST', '/orders/:orderId/cancel', (ctx) =>
    changeOnce(ctx, 'CANCEL_ORDER', [ctx.params.orderId, ctx.body?.expectedVersion ?? null], (user) =>
      ledger.cancelOrder(user, ctx.params.orderId, ctx.body?.expectedVersion, ctx.now))],
  ['GET', '/requests/:key', async (ctx) => ledger.outcomeView(await ctx.readUser(), ctx.params.key, ctx.query.operation)],

  ['GET', '/watchlists', async (ctx) => ({ data: ((await ctx.readUser()).watchlists ?? []).map((list) => me.watchlistView(list, ctx.now)) })],
  ['POST', '/watchlists', async (ctx) => me.watchlistView(await ctx.changeUser((user) => me.addWatchlist(user, ctx.body?.name)), ctx.now)],
  ['POST', '/watchlists/:watchlistId/items', async (ctx) =>
    me.watchlistView(await ctx.changeUser((user) => me.watch(user, ctx.params.watchlistId, ctx.body?.instrumentId)), ctx.now)],
  ['DELETE', '/watchlists/:watchlistId/items/:instrumentId', async (ctx) => {
    await ctx.changeUser((user) => me.unwatch(user, ctx.params.watchlistId, ctx.params.instrumentId));
    return null;
  }],

  ['GET', '/me/preferences', async (ctx) => me.preferencesView(await ctx.readUser())],
  ['PUT', '/me/preferences', (ctx) => ctx.changeUser((user) => me.savePreferences(user, ctx.body))],
  ['GET', '/me/notification-preferences', async (ctx) => ({ data: me.notificationPreferences(await ctx.readUser()) })],
  ['PUT', '/me/notification-preferences', async (ctx) => ({
    data: await ctx.changeUser((user) => me.saveNotificationPreferences(user, ctx.body?.preferences)),
  })],
  ['GET', '/me/devices', async (ctx) => ({ data: me.devicesView(await ctx.readUser(), me.deviceMark(await getOrCreateDeviceKey())) })],
  ['POST', '/me/devices/:deviceId/revoke', async (ctx) => {
    const mark = me.deviceMark(await getOrCreateDeviceKey());
    return ctx.changeUser((user) => me.removeDevice(user, ctx.params.deviceId, mark));
  }],
  ['GET', '/legal', () => me.legalText(), true],
  ['GET', '/me/consents', async (ctx) => ({ data: me.consentsView(await ctx.readUser()) })],
  ['POST', '/me/consents', (ctx) => ctx.changeUser((user) => me.decideConsent(user, ctx.body ?? {}, ctx.now))],
  ['GET', '/me/profile', community.myProfile],
  ['PUT', '/me/profile', community.saveProfile],

  ['GET', '/risk-questionnaire', me.questionnaire],
  ['POST', '/risk-assessments', (ctx) => ctx.changeUser((user) => me.assessRisk(user, ctx.body, ctx.now))],
  ['POST', '/applications', (ctx) => changeOnce(ctx, 'OPEN_ACCOUNT', [], (user) => me.apply(user, ctx.now))],

  ['GET', '/feed', community.feed],
  ['POST', '/posts', (ctx) => community.write(ctx, null)],
  ['GET', '/posts/:postId', community.readPost],
  ['GET', '/posts/:postId/replies', community.listReplies],
  ['POST', '/posts/:postId/replies', (ctx) => community.write(ctx, ctx.params.postId)],
  ['PUT', '/posts/:postId/reaction', (ctx) => community.react(ctx, true)],
  ['DELETE', '/posts/:postId/reaction', (ctx) => community.react(ctx, false)],
  ['POST', '/posts/:postId/reports', community.report],
  ['GET', '/posts/:postId/attachments/:attachmentId', () => fail(404, 'ATTACHMENT_NOT_FOUND')],
  ['POST', '/uploads', () => fail(503, 'UPLOADS_DISABLED')], // Firebase dipakai tanpa penyimpanan file
  ['GET', '/profiles/:handle', community.publicProfile],
  ['GET', '/profiles/:handle/posts', community.profilePosts],
  ['GET', '/profiles/:handle/followers', (ctx) => community.followList(ctx, 'from')],
  ['GET', '/profiles/:handle/following', (ctx) => community.followList(ctx, 'to')],
  ['PUT', '/profiles/:handle/follow', (ctx) => community.setRelation(ctx, 'follows', true)],
  ['DELETE', '/profiles/:handle/follow', (ctx) => community.setRelation(ctx, 'follows', false)],
  ['PUT', '/profiles/:handle/block', (ctx) => community.setRelation(ctx, 'blocks', true)],
  ['DELETE', '/profiles/:handle/block', (ctx) => community.setRelation(ctx, 'blocks', false)],

  ['GET', '/notifications', async (ctx) => {
    const rows = me.shownNotifications(await ctx.readUser());
    const unread = rows.filter((item) => !item.readAt);
    return { ...ctx.page(ctx.query.unreadOnly === 'true' ? unread : rows), unreadCount: unread.length };
  }],
  ['POST', '/notifications/read-all', (ctx) => ctx.changeUser((user) => me.readAllNotifications(user, ctx.now))],
  ['POST', '/notifications/:notificationId/read', (ctx) => ctx.changeUser((user) => me.readNotification(user, ctx.params.notificationId, ctx.now))],

  ['GET', '/research', (ctx) => ctx.page(listResearch(ctx.query))],
  ['GET', '/research/:documentId', (ctx) => readResearch(ctx.params.documentId)],
  ['GET', '/research/:documentId/versions/:versionNo/download', () => fail(409, 'FILE_NOT_AVAILABLE')],

  ['POST', '/ai/education/questions', answerQuestion],

  ['GET', '/support/cases', async (ctx) => ctx.page(me.casesView(await ctx.readUser()))],
  ['POST', '/support/cases', (ctx) => ctx.changeUser((user) => me.openCase(user, ctx.body, ctx.now))],
  ['GET', '/support/cases/:caseId', async (ctx) => me.findCase(await ctx.readUser(), ctx.params.caseId)],
  ['POST', '/support/cases/:caseId/messages', (ctx) => ctx.changeUser((user) => me.addCaseMessage(user, ctx.params.caseId, ctx.body?.body, ctx.now))],
].map(([method, pattern, handler, isOpen = false]) => ({ method, parts: pattern.split('/'), handler, isOpen }));

function findRoute(method, path) {
  const parts = path.split('/');
  for (const route of ROUTES) {
    if (route.method !== method || route.parts.length !== parts.length) continue;
    if (!route.parts.every((part, index) => part.startsWith(':') || part === parts[index])) continue;
    const params = {};
    route.parts.forEach((part, index) => {
      if (!part.startsWith(':')) return;
      const name = part.slice(1);
      const value = decodeURIComponent(parts[index]);
      params[name] = name === 'handle' || name === 'key' ? value : idOf(value);
    });
    return { ...route, params };
  }
  return fail(404, 'NOT_FOUND');
}

/**
 * Jawab satu permintaan.
 *
 * @param {string} path Path setelah /api/v1, dengan query.
 * @param {{ method?: string, body?: any, headers?: Record<string, string>, token?: string|null, signal?: AbortSignal, now?: number }} options
 * @returns {Promise<any>} Isi jawaban, atau null untuk jawaban tanpa isi.
 * @throws {import('./failure').BackendFailure}
 */
export async function answer(path, { method = 'GET', body, headers = {}, token = null, signal, now = Date.now() }) {
  if (!firebaseConfig.apiKey || !firebaseConfig.projectId) fail(0, 'FIREBASE_CONFIG_MISSING');
  const [pathname, search] = path.split('?');
  const { handler, isOpen, params } = findRoute(method, pathname);
  const query = readQuery(search);
  const page = Math.max(1, Number(query.page) || 1);
  const pageSize = Math.min(30, Math.max(1, Number(query.pageSize) || 20)); // 30 = batas nilai saringan IN di Firestore
  const ctx = {
    params, query, body, signal, now, token, key: headers['Idempotency-Key'],
    page: (rows) => ({ data: rows.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total: rows.length }),
  };
  if (!isOpen) {
    if (!token) fail(401, 'UNAUTHENTICATED');
    Object.assign(ctx, readToken(token));
    ctx.db = openDatabase(token, signal);
    openUser(ctx);
  }
  return (await handler(ctx)) ?? null;
}
