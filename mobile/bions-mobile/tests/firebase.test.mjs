/** App dengan EXPO_PUBLIC_BACKEND=firebase: service dan store yang sama, dijawab tiruan Firebase. */
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { fakeFirebase } from './support/fakeFirebase.mjs';
import { store as secureStore } from './support/stub-secure-store.mjs';

process.env.EXPO_PUBLIC_BACKEND = 'firebase';
process.env.EXPO_PUBLIC_FIREBASE_API_KEY = 'test-key';
process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID = 'p';
delete process.env.EXPO_PUBLIC_API_BASE_URL;

const { useAuthStore } = await import('../src/store/useAuthStore.js');
const { changePassword } = await import('../src/services/authService.js');
const onboarding = await import('../src/services/onboardingService.js');
const me = await import('../src/services/meService.js');
const accounts = await import('../src/services/accountService.js');
const orders = await import('../src/services/orderService.js');
const instruments = await import('../src/services/instrumentService.js');
const transfers = await import('../src/services/transferService.js');
const { submitTransfer } = await import('../src/services/transferSubmission.js');
const community = await import('../src/services/communityService.js');
const support = await import('../src/services/supportService.js');
const notifications = await import('../src/services/notificationService.js');
const research = await import('../src/services/researchService.js');
const education = await import('../src/services/educationService.js');
const watchlists = await import('../src/services/watchlistService.js');
const documents = await import('../src/services/documentService.js');
const market = await import('../src/firebase/market.js');
const { returnPercent } = await import('../src/firebase/ledger.js');
const { answer } = await import('../src/firebase/backend.js');
const { seed } = await import('../scripts/seed-firebase.mjs');

const PASSWORD = 'sandi-contoh-panjang';
/** Senin 21 Des 2026, 10.00 WIB: sesi pertama. */
const OPEN = Date.parse('2026-12-21T10:00:00+07:00');
const realNow = Date.now;
let firebase;
const setNow = (value) => {
  Date.now = () => value;
};
const rejects = (promise, code) => assert.rejects(promise, (error) => assert.equal(error.code, code) === undefined);

beforeEach(async () => {
  await useAuthStore.getState().logout();
  firebase = fakeFirebase();
  globalThis.fetch = firebase.fetch;
  secureStore.clear();
  setNow(OPEN);
});

const signIn = (username) => useAuthStore.getState().login({ username, password: PASSWORD, deviceLabel: 'HP tes' });
async function join(username) {
  await onboarding.register({ username, email: `${username}@example.com`, password: PASSWORD });
  await signIn(username);
}
async function openAccount() {
  await me.decideConsent({ purposeCode: 'TERMS_ACCEPTANCE', version: 1, action: 'ACCEPT' });
  const { questionnaireVersion, questions } = await onboarding.getQuestionnaire();
  await onboarding.submitRiskAssessment(questionnaireVersion, Object.fromEntries(questions.map(({ id }) => [id, 'B'])));
  await onboarding.submitApplication(onboarding.newApplicationKey());
  const [account] = await accounts.getAccounts();
  return { accountId: account.accountId, paperRunId: account.activeRun.paperRunId };
}
const buy = (run, extra) => ({ ...run, instrumentId: 1, side: 'BUY', orderType: 'LIMIT', quantity: 200, timeInForce: 'DAY', ...extra });
const todayBar = async (id) => (await instruments.getBars(id, { from: '2026-12-21', to: '2026-12-21' }))[0];

test('daftar, masuk, dan memulihkan sesi', async () => {
  await join('budi.tes_1');
  const { status, user } = useAuthStore.getState();
  assert.equal(status, 'signedIn');
  assert.equal(user.username, 'budi.tes_1');
  assert.ok(Number.isSafeInteger(user.userId) && String(user.userId).length <= 15);
  assert.ok([...firebase.accounts.keys()][0].startsWith('u-budi-tes_1@'));
  await rejects(onboarding.register({ username: 'budi.tes_1', email: 'x@example.com', password: PASSWORD }), 'USERNAME_TAKEN');
  await useAuthStore.getState().restore();
  assert.equal(useAuthStore.getState().status, 'signedIn');
  await useAuthStore.getState().logout();
  await rejects(useAuthStore.getState().login({ username: 'budi.tes_1', password: 'salah' }), 'INVALID_CREDENTIALS');
});

test('ganti sandi belum ada di Firebase: ditolak dengan jujur, sandi lama dan sesinya tetap', async () => {
  await join('budi');
  await rejects(changePassword({ currentPassword: PASSWORD, newPassword: 'Sandi baru yang ke-2' }), 'FIREBASE_NOT_SUPPORTED');
  assert.equal(useAuthStore.getState().status, 'signedIn');
  assert.equal([...firebase.accounts.values()][0].password, PASSWORD);
});

test('token kedaluwarsa diperbarui; GET diulang, POST tidak', async () => {
  await join('budi');
  const old = useAuthStore.getState().accessToken;
  firebase.expired.add(old);
  assert.equal((await me.getPreferences()).languageCode, 'id');
  assert.notEqual(useAuthStore.getState().accessToken, old);
  firebase.expired.add(useAuthStore.getState().accessToken);
  await rejects(watchlists.createWatchlist('A'), 'SESSION_REFRESHED');
  assert.equal((await watchlists.getWatchlists()).length, 0);
});

test('masalah penyiapan Firebase diberi pesan yang jelas dan tidak mengeluarkan pengguna', async () => {
  await join('budi');
  const cases = [
    [403, 'PERMISSION_DENIED', 'Missing or insufficient permissions.', 'FIREBASE_RULES'],
    [404, 'NOT_FOUND', 'The database (default) does not exist for project p', 'FIREBASE_DATABASE_MISSING'],
    [429, 'RESOURCE_EXHAUSTED', 'Quota exceeded.', 'TOO_MANY_REQUESTS'],
    [503, 'UNAVAILABLE', 'x', 'SERVICE_UNAVAILABLE'],
  ];
  for (const [code, status, message, expected] of cases) {
    firebase.before = () => firebase.failWith(code, status, message);
    await rejects(me.getPreferences(), expected);
  }
  firebase.before = () => new Response(JSON.stringify({ error: { code: 400, message: 'API key not valid. Please pass a valid API key.' } }), { status: 400 });
  await useAuthStore.getState().restore();
  assert.equal(useAuthStore.getState().status, 'restoreFailed');
  assert.equal(useAuthStore.getState().restoreError.code, 'FIREBASE_KEY_INVALID');
  firebase.before = () => { throw new TypeError('offline'); };
  await rejects(me.getPreferences(), 'NETWORK_ERROR');
});

test('pendaftaran yang gagal menyimpan data melepas namanya lagi', async () => {
  firebase.before = (url) => (url.endsWith(':commit') ? firebase.failWith(403, 'PERMISSION_DENIED', 'x') : null);
  await rejects(onboarding.register({ username: 'budi', email: 'b@example.com', password: PASSWORD }), 'FIREBASE_RULES');
  assert.equal(firebase.accounts.size, 0);
});

test('akun: syarat, saldo awal, beli, settle, jual', async () => {
  await join('budi');
  await rejects(onboarding.submitApplication('k'), 'TERMS_NOT_ACCEPTED');
  const run = await openAccount();
  assert.equal((await accounts.getCash(run.accountId)).buyingPower, '10000000.00');

  const bar = await todayBar(1);
  const order = buy(run, { limitPrice: bar.upperLimit });
  const estimate = await orders.estimateOrder(order);
  assert.equal(estimate.firstStatus, 'PENDING_ACK');
  const placed = await orders.placeOrder(order, 'key-1');
  assert.equal(placed.reservedCash, estimate.estimatedTotal);
  assert.equal((await orders.placeOrder(order, 'key-1')).orderId, placed.orderId, 'kunci yang sama tidak membuat order baru');
  await rejects(orders.placeOrder({ ...order, quantity: 100 }, 'key-1'), 'IDEMPOTENCY_KEY_REUSED');
  const counts = (await orders.listOrders({ accountId: run.accountId })).counts;
  assert.deepEqual(counts, { all: 1, open: 1, finished: 0 });

  setNow(OPEN + 2 * 60_000);
  const filled = await orders.getOrder(placed.orderId);
  assert.equal(filled.status, 'FILLED');
  assert.equal(filled.fills[0].settlement.status, 'PENDING');
  assert.equal(filled.fills[0].settlement.dueAt, '2026-12-23T02:00:00.000Z');
  const cash = await accounts.getCash(run.accountId);
  assert.equal(cash.settledCash, '10000000.00');
  assert.equal(cash.reservedForBuyOrders, '0.00');
  assert.equal(BigInt(cash.buyingPower.replace('.', '')), 1000000000n - BigInt(filled.fillSummary.netAmount.replace('.', '')));
  assert.equal((await accounts.getPositions(run.accountId))[0].sellableQuantity, 200, 'bisa dijual di hari yang sama');
  await rejects(orders.placeOrder(buy(run, { side: 'SELL', quantity: 300, limitPrice: bar.lowerLimit }), 'key-2'), 'INSUFFICIENT_SHARES');
  const stored = await orders.getRequestOutcome('key-2', 'PLACE_ORDER');
  assert.equal(stored.outcome, 'REJECTED');
  assert.equal(stored.response.error.code, 'INSUFFICIENT_SHARES');

  setNow(Date.parse('2026-12-23T10:00:00+07:00'));
  assert.equal((await accounts.getPositions(run.accountId))[0].sellableQuantity, 200);
  const [day] = await instruments.getBars(1, { from: '2026-12-23', to: '2026-12-23' });
  await orders.placeOrder(buy(run, { side: 'SELL', limitPrice: day.lowerLimit }), 'key-3');
  setNow(Date.now() + 2 * 60_000);
  const performance = await accounts.getPerformance(run.accountId);
  assert.equal(performance.marketValue, '0.00');
  assert.equal(performance.netProfitLoss, performance.realizedProfitLoss);
  assert.notEqual(performance.unsettledSellReceivables, '0.00');
  assert.equal(await notifications.getUnreadCount(), 3);
  await notifications.markAllNotificationsRead();
  assert.equal(await notifications.getUnreadCount(), 0);
});

test('order: pemeriksaan harga dan lot, batal, kedaluwarsa, dan antre di luar jam bursa', async () => {
  await join('budi');
  const run = await openAccount();
  const bar = await todayBar(1);
  const refused = async (extra, issue) => {
    await assert.rejects(orders.estimateOrder(buy(run, { limitPrice: bar.lowerLimit, ...extra })), (error) => error.details[0].issue === issue);
  };
  await refused({ quantity: 150 }, 'INVALID_LOT_MULTIPLE');
  await refused({ limitPrice: '5301.00' }, 'INVALID_PRICE_STEP');
  await refused({ limitPrice: '9000.00' }, 'PRICE_OUTSIDE_LIMIT');
  await rejects(orders.estimateOrder(buy(run, { limitPrice: bar.lowerLimit, quantity: 9000 })), 'INSUFFICIENT_BUYING_POWER');

  const first = await orders.placeOrder(buy(run, { limitPrice: bar.lowerLimit }), 'a');
  await rejects(orders.cancelOrder(first.orderId, 9, 'b'), 'VERSION_CONFLICT');
  const { version } = await orders.getOrder(first.orderId);
  assert.equal((await orders.cancelOrder(first.orderId, version, 'c')).status, 'CANCELED');
  assert.equal((await accounts.getCash(run.accountId)).buyingPower, '10000000.00');
  await rejects(orders.getOrder(999), 'ORDER_NOT_FOUND');

  const second = await orders.placeOrder(buy(run, { limitPrice: bar.lowerLimit }), 'd');
  setNow(Date.parse('2026-12-21T20:00:00+07:00'));
  assert.equal((await orders.getOrder(second.orderId)).status, 'EXPIRED');
  const [next] = (await answer('/instruments/1/bars?from=2026-12-22&to=2026-12-22', { token: useAuthStore.getState().accessToken, now: OPEN + 2 * 86400_000 })).data;
  const queued = await orders.placeOrder(buy(run, { limitPrice: next.upperLimit }), 'e');
  assert.equal(queued.status, 'QUEUED');
  assert.equal(queued.sessionDate, '2026-12-22');
  setNow(Date.parse('2026-12-22T09:30:00+07:00'));
  assert.equal((await orders.getOrder(queued.orderId)).status, 'FILLED');
});

test('dana virtual: batas harian, penarikan, dan perubahan bersamaan dari HP lain', async () => {
  await join('budi');
  const run = await openAccount();
  const send = (direction, amount, key) => transfers.createTransfer({ ...run, direction, amount }, key);
  await rejects(send('TOP_UP', '100000000.01', 'a'), 'TOP_UP_LIMIT_REACHED');
  await rejects(send('TOP_UP', '100000000.01', 'a'), 'TOP_UP_LIMIT_REACHED');
  await rejects(send('WITHDRAW', '10000000.01', 'b'), 'INSUFFICIENT_FUNDS');
  let isFirst = true;
  firebase.before = (url) => {
    if (!url.endsWith(':commit') || !isFirst) return null;
    isFirst = false;
    return firebase.failWith(400, 'FAILED_PRECONDITION', 'changed');
  };
  await send('TOP_UP', '500000.50', 'c');
  assert.equal((await accounts.getCash(run.accountId)).buyingPower, '10500000.50');
  assert.deepEqual((await transfers.listTransfers({ accountId: run.accountId })).map((item) => item.status), ['COMPLETED', 'FAILED', 'FAILED']);
  await rejects(accounts.getCash(run.accountId + 1), 'ACCOUNT_NOT_FOUND');
});

test('5xx saat menyimpan tidak pasti: catatannya tetap, dan kirim ulang tidak menambah dana dua kali', async () => {
  await join('budi');
  const run = await openAccount();
  const input = { transfer: { ...run, direction: 'TOP_UP', amount: '500000.00' }, userId: useAuthStore.getState().user.userId };
  firebase.before = async (url, init) => {
    if (!url.endsWith(':commit')) return null;
    firebase.before = null;
    await firebase.fetch(url, init); // tersimpan, tetapi jawabannya gagal
    return firebase.failWith(503, 'UNAVAILABLE', 'x');
  };
  assert.equal((await submitTransfer(input)).kind, 'uncertain');
  assert.equal((await submitTransfer(input)).kind, 'accepted');
  assert.equal((await accounts.getCash(run.accountId)).buyingPower, '10500000.00');
});

test('pasar: harga tetap untuk waktu yang sama, di dalam batas dan pada fraksi', async () => {
  await join('budi');
  const list = await instruments.listInstruments({ q: 'bnsa' });
  assert.equal(list.total, 1);
  const session = await instruments.getTodaySession();
  assert.equal(session.phases.filter((phase) => phase.allowsMatching).length, 2);
  for (const id of [1, 2, 3, 4]) {
    const bars = await instruments.getBars(id, { from: '2026-01-01', to: '2026-12-31' });
    assert.ok(bars.length > 230);
    bars.forEach((bar, index) => {
      const value = (field) => Number(bar[field]);
      assert.ok(value('lowerLimit') <= value('low') && value('high') <= value('upperLimit'));
      assert.ok(value('low') <= Math.min(value('open'), value('close')) && value('high') >= Math.max(value('open'), value('close')));
      for (const field of ['open', 'high', 'low', 'close', 'lowerLimit', 'upperLimit']) assert.equal(value(field) % market.tickAt(value(field)), 0);
      if (index > 0) assert.equal(bar.previousClose, bars[index - 1].close);
    });
    assert.equal(bars.at(-1).close, (await instruments.getQuote(id)).lastPrice);
  }
  const minutes = await instruments.getMinuteBars(1);
  assert.equal(minutes.at(-1).close, (await instruments.getQuote(1)).lastPrice);
  minutes.forEach((bar, index) => assert.ok(index === 0 || (bar.startsAt > minutes[index - 1].startsAt && bar.open === minutes[index - 1].close)));
  assert.equal(market.sessionOn('2026-12-25').isTradingDay, false);
  setNow(Date.parse('2026-12-26T10:00:00+07:00'));
  assert.equal((await instruments.getQuote(1)).observedAt, '2026-12-24T08:50:00.000Z');
  await rejects(instruments.getQuote(9), 'INSTRUMENT_NOT_FOUND');
});

test('komunitas: profil unik, tulis, balas, suka, ikuti, blokir, lapor', async () => {
  await join('budi');
  const text = { body: 'Halo', conflictDisclosure: 'Tidak ada.' };
  assert.equal(await community.getMyProfile(), null);
  await rejects(community.createPost(text), 'PROFILE_REQUIRED');
  await rejects(community.saveMyProfile({ handle: 'admin_x', displayName: 'X' }), 'HANDLE_NOT_ALLOWED');
  await community.saveMyProfile({ handle: 'budi', displayName: 'Budi' });
  const post = await community.createPost({ ...text, symbols: ['BNSA'] });
  assert.equal(post.isMine, true);
  await rejects(community.createPost({ ...text, symbols: ['XXX'] }), 'UNKNOWN_TAG');
  await rejects(community.reportPost(post.postId, { revisionNo: 1, reasonCode: 'SPAM' }), 'CANNOT_REPORT_OWN_POST');

  await useAuthStore.getState().logout();
  await join('sari');
  await rejects(community.saveMyProfile({ handle: 'budi', displayName: 'Sari' }), 'HANDLE_TAKEN');
  await community.saveMyProfile({ handle: 'sari', displayName: 'Sari' });
  await community.saveMyProfile({ handle: 'sari_2', displayName: 'Sari' });
  assert.equal(firebase.documents.has('handles/sari'), false);
  setNow(OPEN + 1000);
  const answered = await community.createReply(post.postId, text);
  await rejects(community.createReply(answered.postId, text), 'CANNOT_REPLY_TO_REPLY');
  assert.deepEqual(await community.setLike(post.postId, true), { postId: post.postId, reactions: { LIKE: 1, USEFUL: 0 }, myReaction: 'LIKE' });
  const [seen] = (await community.getFeed({})).data;
  assert.equal(seen.replyCount, 1);
  assert.equal(seen.myReaction, 'LIKE');
  assert.equal(seen.author.handle, 'budi');
  assert.equal((await community.getRepliesPage(post.postId, 'last')).total, 1);
  assert.equal((await community.getFeed({ scope: 'following' })).total, 0);
  assert.equal((await community.setFollow('budi', true)).following, true);
  assert.equal((await community.getFeed({ scope: 'following' })).total, 1);
  assert.equal((await community.getProfile('budi')).stats.followers, 1);
  const followers = await community.getFollowList('budi', 'followers');
  assert.deepEqual(followers.data, [{ handle: 'sari_2', displayName: 'Sari', badge: 'NONE', isMe: true, relation: null }]);
  const [followed] = (await community.getFollowList('sari_2', 'following')).data;
  assert.deepEqual(followed.relation, { handle: 'budi', following: true, followedBy: false, blocking: false });
  assert.equal((await community.getFollowList('budi', 'following')).total, 0);
  await community.reportPost(post.postId, { revisionNo: 1, reasonCode: 'SPAM', detail: null });
  await rejects(community.reportPost(post.postId, { revisionNo: 1, reasonCode: 'SPAM' }), 'ALREADY_REPORTED');
  const blocked = await community.setBlock('budi', true);
  assert.deepEqual(blocked, { handle: 'budi', following: false, followedBy: false, blocking: true });
  assert.equal((await community.getFeed({})).total, 0);
  assert.equal((await community.getFollowList('budi', 'followers')).total, 0);
  await rejects(community.setFollow('budi', true), 'BLOCKED');
  assert.equal((await community.setLike(post.postId, false)).reactions.LIKE, 0);
});

test('pengaturan, perangkat, pantauan, bantuan, riset, dokumen', async () => {
  await join('budi');
  assert.deepEqual(await me.updatePreferences({ textScale: 1.25, theme: 'DARK' }), { languageCode: 'id', hideBalances: false, textScale: 1.25, theme: 'DARK' });
  assert.equal((await me.getPreferences()).textScale, 1.25);
  const switches = await me.updateNotificationPreferences([{ category: 'ORDER', channel: 'IN_APP', enabled: false }]);
  assert.equal(switches.find((item) => item.category === 'ORDER' && item.channel === 'IN_APP').enabled, false);
  await rejects(me.updateNotificationPreferences([{ category: 'SECURITY', channel: 'IN_APP', enabled: false }]), 'NOTIFICATION_REQUIRED');
  const list = await watchlists.createWatchlist('Utama');
  await watchlists.addWatchlistItem(list.watchlistId, 2);
  assert.equal((await watchlists.getWatchlists())[0].items[0].symbol, 'BMDK');
  assert.equal(await watchlists.removeWatchlistItem(list.watchlistId, 2), null);
  const opened = await support.createCase({ subject: 'S', category: 'OTHER', message: 'M' });
  assert.equal((await support.addMessage(opened.caseId, 'Lagi')).messages.length, 2);
  assert.equal((await support.listCases({})).data[0].messages, undefined);
  assert.equal((await research.listResearch({ symbol: 'BNSA' })).total, 2);
  assert.equal((await research.listResearch({ documentType: 'EDUCATION' })).total, 2);
  assert.equal((await research.listResearch({ documentType: 'DISCLOSURE' })).total, 0);
  assert.equal((await research.getResearch(101)).currentVersion.file.available, false);
  const { accountId } = await openAccount();
  assert.equal((await documents.listDocuments({ accountId })).total, 0);
  await rejects(documents.requestStatement(accountId, '2026-11'), 'FIREBASE_NOT_SUPPORTED');

  const [device] = await me.getDevices();
  assert.equal(device.current, true);
  assert.equal((await me.revokeDevice(device.deviceId)).currentSessionEnded, true);
  await rejects(me.getPreferences(), 'SESSION_ENDED');
  assert.equal(useAuthStore.getState().status, 'signedOut');
  await signIn('budi');
  assert.equal((await me.getDevices()).length, 1);
});

test('data contoh bisa diisi dua kali tanpa menggandakan apa pun', async () => {
  for (const now of ['2026-12-23T10:00:00+07:00', '2026-12-26T21:00:00+07:00', '2026-12-28T07:00:00+07:00']) {
    firebase = fakeFirebase();
    globalThis.fetch = firebase.fetch;
    setNow(Date.parse(now));
    await seed({ password: PASSWORD, log: () => {} });
    const before = firebase.documents.size;
    await seed({ password: PASSWORD, log: () => {} });
    assert.equal(firebase.documents.size, before, now);
    await signIn('raka_demo');
    const [account] = await accounts.getAccounts();
    const { counts, data } = await orders.listOrders({ accountId: account.accountId });
    assert.equal(counts.all, 5, now);
    assert.equal(data.filter((order) => order.status === 'FILLED').length, 4, now);
    assert.equal((await transfers.listTransfers({ accountId: account.accountId })).length, 1);
    assert.equal((await accounts.getPositions(account.accountId)).length, 3);
    assert.equal((await community.getFeed({})).total, 7);
    await useAuthStore.getState().logout();
  }
});

test.after(() => {
  Date.now = realNow;
});

test('tanpa EXPO_PUBLIC_BACKEND: mode dev memakai Firebase, app yang dibangun memakai backend BIONS', async () => {
  const chosen = process.env.EXPO_PUBLIC_BACKEND;
  const read = async (name) => (await import(`../src/firebase/config.js?${name}`)).isFirebaseBackend;
  try {
    delete process.env.EXPO_PUBLIC_BACKEND;
    globalThis.__DEV__ = true;
    assert.equal(await read('dev'), true);
    process.env.EXPO_PUBLIC_BACKEND = 'api';
    assert.equal(await read('dev-api'), false);
    delete process.env.EXPO_PUBLIC_BACKEND;
    globalThis.__DEV__ = false;
    assert.equal(await read('build'), false);
  } finally {
    process.env.EXPO_PUBLIC_BACKEND = chosen;
    delete globalThis.__DEV__;
  }
});

test('kode saham lama di data tersimpan tampil dengan kode sekarang', () => {
  assert.equal(market.currentNames('Order DEMO-B terisi, bukan DEMO-D'), 'Order BMDK terisi, bukan PNGN');
});

test('asisten: tiap pertanyaan contoh dijawab dalam kedua bahasa, lainnya tidak ditemukan', async () => {
  await join('budi');
  for (const [language, { assistantTexts }] of Object.entries({
    id: await import('../src/i18n/id/assistant.js'), en: await import('../src/i18n/en/assistant.js'),
  })) {
    const titles = [];
    for (const question of assistantTexts.assistantSamples) {
      const answer = await education.askQuestion({ question, language, history: [] });
      assert.equal(answer.status, 'ANSWERED', question);
      titles.push(answer.citations[0].sectionTitle);
    }
    assert.equal(new Set(titles).size, 4);
  }
  assert.equal((await education.askQuestion({ question: 'Cuaca besok?', language: 'id', history: [] })).status, 'NOT_FOUND');
});

test('the return is rounded half away from zero, as the server does', () => {
  assert.equal(returnPercent(-17045100n, 1500000000n), '-1.14');
  assert.equal(returnPercent(17045100n, 1500000000n), '1.14');
  assert.equal(returnPercent(1n, 0n), null);
});
