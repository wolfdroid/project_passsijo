/**
 * Isi proyek Firebase dev dengan data contoh: npm run seed:firebase
 *
 * Skrip ini masuk sebagai pengguna contoh dan memakai kode yang sama dengan app, jadi melewati aturan Firestore yang
 * sama dan tidak butuh service account. Aman dijalankan lagi: yang sudah ada dilewati, tidak ada yang dihapus.
 *
 * Kata sandi pengguna contoh = FIREBASE_SEED_PASSWORD di .env.development.local. Bila kosong, dibuatkan dan disimpan
 * di file itu (tidak ikut ke git, tidak ditampilkan di terminal).
 */
import { randomBytes } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { answer } from '../src/firebase/backend.js';
import { firebaseConfig } from '../src/firebase/config.js';
import { orderSession, tradingDayAfter } from '../src/firebase/market.js';
import { texts } from '../src/i18n/texts.js';
import { jakartaDate } from '../src/utils/market.js';

const ENV_FILE = '.env.development.local';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const NO_INTEREST = 'Tidak memegang saham yang disebut.';

export const PEOPLE = [
  ['raka_demo', 'Raka D.', 'Belajar investasi sedikit demi sedikit. Suka mencatat alasan di balik setiap order latihan.'],
  ['nadia_p', 'Nadia P.', 'Pemula yang rajin bertanya. Fokus ke cara memasang limit.'],
  ['arif_s', 'Arif S.', null],
  ['dimas_w', 'Dimas W.', 'Menulis cara membaca laporan keuangan, bukan rekomendasi pribadi.'],
];

/** [penulis, hari yang lalu, isi, saham, disukai oleh, balasan [penulis, isi]] */
const POSTS = [
  ['nadia_p', 9, 'Halo semua, saya baru mulai. Minggu pertama hanya membaca dan melihat grafik.', [], ['raka_demo', 'arif_s'], []],
  ['raka_demo', 7, 'Percobaan pertama memasang order limit di bawah harga pasar. Tidak terisi, tetapi saya jadi tahu alasannya.', [], ['dimas_w'],
    [['dimas_w', 'Tidak terisi juga pelajaran. Catat jarak limitnya.']]],
  ['nadia_p', 5, 'Baru paham bedanya kas tersedia dan kas yang ditahan order. Kalau order belum terisi, uangnya belum bisa dipakai lagi.', [], ['raka_demo'],
    [['arif_s', 'Kalau order dibatalkan, kas yang ditahan langsung kembali.']]],
  ['raka_demo', 4, 'Minggu ini saya menulis alasan sebelum mengirim order. Ternyata dua dari lima order tidak punya alasan yang jelas, jadi tidak saya kirim.', [], ['nadia_p', 'arif_s'],
    [['nadia_p', 'Ide bagus. Alasannya ditulis di mana?'], ['raka_demo', 'Di buku catatan biasa. Satu kalimat saja sudah cukup.']]],
  ['dimas_w', 3, 'Saya memulai dari arus kas, baru ke laba. Laba yang naik tanpa kas yang ikut naik perlu ditanya sebabnya.', ['BNSA'], ['raka_demo', 'nadia_p', 'arif_s'],
    [['nadia_p', 'Arus kas operasi dilihat di bagian mana laporannya?'], ['dimas_w', 'Di laporan arus kas, kelompok pertama. Bandingkan dengan laba bersih pada periode yang sama.']]],
  ['arif_s', 2, 'Catatan latihan minggu ini: coba bagi dana jadi tiga order kecil, bukan satu order besar.', [], ['nadia_p'],
    [['raka_demo', 'Saya coba minggu depan. Perlu dihitung juga biayanya kalau order dipecah.']]],
  ['nadia_p', 1, 'Order beli BMDK saya kedaluwarsa karena limitnya di bawah harga. Kalian pasang limit berapa?', ['BMDK'], ['raka_demo', 'dimas_w'],
    [['dimas_w', 'Saya biasanya lihat dulu jarak bid dan ask. Limit yang terlalu jauh di bawah bid jarang terisi di hari yang sama.'],
      ['arif_s', 'Satu atau dua langkah harga di bawah harga terakhir. Kalau tidak terisi, saya anggap memang belum waktunya.']]],
];

/** [hari bursa yang lalu, saham, sisi, lembar] */
const TRADES = [[12, 1, 'BUY', 500], [10, 2, 'BUY', 1000], [6, 4, 'BUY', 300], [4, 2, 'SELL', 400]];

/** Kunci tetap per langkah, supaya langkah yang jawabannya hilang tidak dikerjakan dua kali. */
const keyOf = (number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;

const ignore = (...codes) => (error) => {
  if (!codes.includes(error.code)) throw error;
  return null;
};

function tradingDaysAgo(count, now) {
  let date = jakartaDate(now - (count * 2 + 12) * DAY);
  const days = [];
  for (const today = jakartaDate(now); date < today; date = tradingDayAfter(date)) days.push(date);
  return days[days.length - count];
}

/** Masuk; bila belum ada, daftar dulu. @returns {Promise<(method: string, path: string, body?: any, options?: object) => Promise<any>>} */
async function enter(username, password) {
  const body = { username, password, clientType: 'MOBILE', deviceKey: 'seed', deviceLabel: 'Pengisian data contoh' };
  const signIn = () => answer('/auth/login', { method: 'POST', body });
  const session = await signIn().catch(async (error) => {
    if (error.code !== 'INVALID_CREDENTIALS') throw error;
    await answer('/auth/register', { method: 'POST', body: { username, password, email: `${username}@example.com` } });
    return signIn();
  });
  return (method, path, data, options) => answer(path, { method, body: data, token: session.accessToken, ...options });
}

async function seedAccount(call, now, { isTrader }) {
  if ((await call('GET', '/accounts')).data.length > 0) return false;
  const start = isTrader ? Date.parse(`${tradingDaysAgo(14, now)}T10:00:00+07:00`) : now;
  await call('POST', '/me/consents', { purposeCode: 'TERMS_ACCEPTANCE', version: 1, action: 'ACCEPT' }, { now: start });
  const { questionnaireVersion, questions } = await call('GET', '/risk-questionnaire');
  await call('POST', '/risk-assessments', { questionnaireVersion, answers: Object.fromEntries(questions.map(({ id }) => [id, 'B'])) }, { now: start });
  await call('POST', '/applications', {}, { now: start, headers: { 'Idempotency-Key': keyOf(1) } });
  return true;
}

async function seedTrading(call, now) {
  const [{ accountId, activeRun }] = (await call('GET', '/accounts')).data;
  const { total } = await call('GET', `/orders?accountId=${accountId}`);
  if (total > TRADES.length) return;
  const send = async (index, instrumentId, side, quantity, limitPrice, at) =>
    call('POST', '/orders', { accountId, paperRunId: activeRun.paperRunId, instrumentId, side, orderType: 'LIMIT', quantity, limitPrice, timeInForce: 'DAY' },
      { now: at, headers: { 'Idempotency-Key': keyOf(100 + index) } });
  for (const [index, [ago, instrumentId, side, quantity]] of TRADES.entries()) {
    if (index < total) continue;
    const date = tradingDaysAgo(ago, now);
    const [bar] = (await call('GET', `/instruments/${instrumentId}/bars?from=${date}&to=${date}`)).data;
    await send(index, instrumentId, side, quantity, side === 'BUY' ? bar.upperLimit : bar.lowerLimit, Date.parse(`${date}T10:00:00+07:00`));
  }
  await call('POST', `/accounts/${accountId}/transfers`, { paperRunId: activeRun.paperRunId, direction: 'TOP_UP', amount: '5000000.00' },
    { now: Date.parse(`${tradingDaysAgo(3, now)}T11:00:00+07:00`), headers: { 'Idempotency-Key': keyOf(200) } });
  // Satu order yang masih menunggu, dengan harga terendah yang boleh, untuk mencoba Detail order dan Batal.
  const estimate = await call('GET', `/instruments/3/bars?from=${orderSession(now).sessionDate}&to=${orderSession(now).sessionDate}`, undefined, { now: now + 7 * DAY });
  await send(TRADES.length, 3, 'BUY', 500, estimate.data[0].lowerLimit, now);
}

async function seedPrivate(call, now, name) {
  if (name !== 'raka_demo') return;
  if ((await call('GET', '/watchlists')).data.length === 0) {
    const { watchlistId } = await call('POST', '/watchlists', { name: 'Pantauan Utama' });
    for (const instrumentId of [1, 2, 3]) await call('POST', `/watchlists/${watchlistId}/items`, { instrumentId });
  }
  if ((await call('GET', '/support/cases')).total === 0) {
    await call('POST', '/support/cases', { subject: 'Kapan dana hasil jual bisa ditarik?', category: 'TRANSFER', message: 'Saya baru menjual saham simulasi. Kapan uangnya bisa ditarik?' }, { now: now - DAY });
  }
}

async function seedPosts(people, now) {
  let added = 0;
  for (const [author, daysAgo, body, symbols, likers, replies] of POSTS) {
    const call = people[author];
    const at = Date.parse(`${jakartaDate(now - daysAgo * DAY)}T10:00:00+07:00`);
    const existing = (await call('GET', `/profiles/${author}/posts?pageSize=30`)).data.find((post) => post.content.body === body);
    const post = existing ?? (await call('POST', '/posts', { body, conflictDisclosure: NO_INTEREST, symbols }, { now: at }));
    if (!existing) added += 1;
    for (const liker of likers) await people[liker]('PUT', `/posts/${post.postId}/reaction`, { type: 'LIKE' });
    for (const [index, [writer, text]] of replies.entries()) {
      if (index < post.replyCount) continue;
      await people[writer]('POST', `/posts/${post.postId}/replies`, { body: text, conflictDisclosure: NO_INTEREST }, { now: at + (index + 1) * 25 * MINUTE });
    }
  }
  return added;
}

/** @param {{ password: string, now?: number, log?: (line: string) => void }} options */
export async function seed({ password, now = Date.now(), log = console.log }) {
  const people = {};
  for (const [name, displayName, bio] of PEOPLE) {
    const call = await enter(name, password);
    people[name] = call;
    await call('PUT', '/me/profile', { handle: name, displayName, bio });
    const isNew = await seedAccount(call, now, { isTrader: name === 'raka_demo' });
    if (name === 'raka_demo') await seedTrading(call, now);
    await seedPrivate(call, now, name);
    log(`${name}: ${isNew ? 'dibuat' : 'sudah ada'}`);
  }
  for (const [from, to] of [['raka_demo', 'dimas_w'], ['nadia_p', 'raka_demo'], ['nadia_p', 'dimas_w'], ['arif_s', 'nadia_p']]) {
    await people[from]('PUT', `/profiles/${to}/follow`).catch(ignore('BLOCKED'));
  }
  log(`Postingan baru: ${await seedPosts(people, now)}`);
}

function readPassword() {
  const saved = process.env.FIREBASE_SEED_PASSWORD?.trim();
  if (saved) return saved;
  const created = randomBytes(12).toString('hex');
  appendFileSync(ENV_FILE, `\n# Kata sandi semua pengguna contoh (dibuat oleh npm run seed:firebase).\nFIREBASE_SEED_PASSWORD=${created}\n`);
  return created;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    if (!firebaseConfig.apiKey || !firebaseConfig.projectId) throw Object.assign(new Error(), { code: 'FIREBASE_CONFIG_MISSING' });
    console.log(`Mengisi proyek ${firebaseConfig.projectId} ...`);
    await seed({ password: readPassword() });
    console.log(`Selesai. Masuk dengan salah satu nama di atas; kata sandinya FIREBASE_SEED_PASSWORD di ${ENV_FILE}.`);
  } catch (error) {
    const isTaken = error.code === 'USERNAME_TAKEN';
    console.error(isTaken ? `Pengguna contoh sudah ada dengan kata sandi lain. Isi FIREBASE_SEED_PASSWORD di ${ENV_FILE}.` : (texts.errors[error.code] ?? error));
    process.exitCode = 1;
  }
}
