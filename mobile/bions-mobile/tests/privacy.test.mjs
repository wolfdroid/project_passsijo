/** Tombol mata adalah pilihan yang disimpan di akun, seperti di web (keputusan pemilik 28 Des 2026). */
import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
process.env.EXPO_PUBLIC_API_BASE_URL = 'http://api.test';
const { useAuthStore } = await import('../src/store/useAuthStore.js');
const { selectHidesBalances, usePreferencesStore } = await import('../src/store/usePreferencesStore.js');
const { useUiStore } = await import('../src/store/useUiStore.js');
const { store: device } = await import('./support/stub-secure-store.mjs');

const realFetch = globalThis.fetch;
const store = () => usePreferencesStore.getState();
const isHidden = () => selectHidesBalances(store());
let calls;
let saved;
/** Server yang mengingat pilihannya; `answer` menggantikan satu jawaban. */
let answer;
beforeEach(() => {
  calls = [];
  saved = false;
  answer = null;
  globalThis.fetch = async (_url, init) => {
    calls.push(init.method);
    const special = answer?.(init);
    if (special) return special;
    if (init.method === 'PUT') saved = JSON.parse(init.body).hideBalances;
    return new Response(JSON.stringify({ hideBalances: saved }), { status: 200 });
  };
  useAuthStore.setState({ status: 'signedOut', user: null, accessToken: null });
  useAuthStore.setState({ status: 'signedIn', accessToken: 'tok', user: { userId: 1 } });
});
afterEach(() => {
  globalThis.fetch = realFetch;
});
const busy = () => new Response(JSON.stringify({ error: { code: 'DATABASE_BUSY' } }), { status: 503 });

test('hidden until the choice is read, then as chosen; signing in again brings the choice back', async () => {
  assert.equal(isHidden(), true);
  await store().load();
  assert.equal(isHidden(), false);
  await store().saveHideBalances(true);
  assert.equal(isHidden(), true);
  await store().saveHideBalances(false);
  useAuthStore.setState({ status: 'signedOut', user: null, accessToken: null });
  assert.equal(isHidden(), true);
  useAuthStore.setState({ status: 'signedIn', accessToken: 'tok', user: { userId: 1 } });
  await store().load();
  assert.equal(isHidden(), false);
});

test('a failed read keeps the balance hidden, and the eye still opens it', async () => {
  answer = (init) => (init.method === 'GET' ? busy() : null);
  await store().load();
  assert.equal(isHidden(), true);
  await store().saveHideBalances(false);
  assert.equal(isHidden(), false);
});

test('an older answer does not undo the eye, and a choice that was not saved is sent again', async () => {
  saved = true;
  const reading = store().load();
  answer = (init) => (init.method === 'PUT' ? busy() : null);
  await assert.rejects(store().saveHideBalances(false));
  await reading;
  assert.equal(isHidden(), false);
  answer = null;
  await store().load();
  await store().saveHideBalances(false); // menunggu antrean
  assert.equal(isHidden(), false);
  assert.equal(saved, false);
});

test('pressing quickly sends one at a time and ends with the last choice', async () => {
  await store().load();
  await Promise.all([true, false, true].map((next) => store().saveHideBalances(next)));
  assert.equal(saved, true);
  assert.equal(isHidden(), true);
  assert.deepEqual(calls, ['GET', 'PUT'], 'the choices in between are not sent');
});

test('a choice still waiting is never sent for the next person', async () => {
  await store().load();
  const saving = store().saveHideBalances(true);
  useAuthStore.setState({ user: { userId: 2 } });
  assert.equal(isHidden(), true);
  await saving;
  assert.deepEqual(calls, ['GET']);
  assert.equal(saved, false);
});

test('covering while the app is away changes no choice and sends nothing', async () => {
  await store().load();
  useUiStore.getState().setCovered(true);
  assert.equal(isHidden(), false);
  useUiStore.getState().setCovered(false);
  assert.deepEqual(calls, ['GET']);
});

test('compact rows stay on this phone: nothing is sent, and signing out keeps the choice', () => {
  const before = useUiStore.getState();
  useUiStore.getState().setCompactRows(true);
  assert.equal(useUiStore.getState().prefs.compactRows, true);
  assert.equal(before.prefs.compactRows, false, 'Immer publishes a new object and leaves the old one alone');
  assert.deepEqual(JSON.parse(device.get('bions.compactRows')).state, { prefs: { compactRows: true, orderNotices: false } }, 'the cover is not kept');
  useAuthStore.setState({ status: 'signedOut', user: null, accessToken: null });
  assert.equal(useUiStore.getState().prefs.compactRows, true);
  assert.deepEqual(calls, []);
  useUiStore.getState().setCompactRows(false);
});
