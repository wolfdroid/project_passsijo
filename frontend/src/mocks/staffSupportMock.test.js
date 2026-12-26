// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { createHttpClient } from '../services/httpClient.js';
import { setupMockServer } from '../test/mockServer.js';
import { authClock, createRegisteredUser, createSession, findMockUserByUsername, issueAccessToken, resetAuthMock, revokeSession, setStaffGrantsForTests } from './auth/index.js';
import { setStaffSupportFaultForTests, staffSupportWritesForTests } from './supportState.js';

/**
 * Batch 21d: the Staff Support routes of the MOCK (handlers/staffSupport.js) for every identity, on the SAME cases as the customer's Support, through a real HTTP client. It documents the behaviour of the MOCK, which follows the order
 * of the backend (authenticate, requireStaffRole, validate, then the case; backend/src/modules/support, read only). The main point is CONFIDENTIALITY: what a customer's own API answers is read from the real payload, never from the screen.
 */
setupMockServer();
const client = createHttpClient({ baseUrl: 'http://localhost/api/v1' });
afterEach(() => resetAuthMock());

const as = (token) => (token === null ? {} : { headers: { Authorization: `Bearer ${token}` } });
const outcome = (promise) => promise.then((answer) => ({ status: answer.status, data: answer.data }), (error) => ({ status: error.status ?? 'network', code: error.code, details: error.details }));
const tokenOf = (userId, { mfaVerified = true } = {}) => issueAccessToken(createSession({ userId, mfaVerified }).sessionId).token;
const signIn = (username, options) => {
  const user = findMockUserByUsername(username);
  return { token: tokenOf(user.userId, options), userId: user.userId };
};
const newCustomer = (username) => {
  const made = createRegisteredUser({ username, email: `${username}@example.test`, password: 'synthetic-test-password-one' });
  return { token: tokenOf(made.userId), userId: made.userId };
};
const OPEN = { subject: 'Order saya belum terisi', category: 'TRADING', message: 'Kenapa order saya belum terisi?' };
const openCase = async (customer, body = OPEN) => (await outcome(client.post('/support/cases', body, as(customer.token)))).data;

const queue = (token, query = {}) => outcome(client.get('/staff/support/cases', { ...as(token), query }));
const detail = (token, id) => outcome(client.get(`/staff/support/cases/${id}`, as(token)));
const assign = (token, id) => outcome(client.post(`/staff/support/cases/${id}/assign`, undefined, as(token)));
const say = (token, id, body) => outcome(client.post(`/staff/support/cases/${id}/messages`, body, as(token)));
const resolve = (token, id, body) => outcome(client.post(`/staff/support/cases/${id}/resolve`, body, as(token)));
const customerCase = (customer, id) => outcome(client.get(`/support/cases/${id}`, as(customer.token)));
const SECRET = 'RAHASIA-INTERNAL-7731';

describe('the gate comes first, on all five operations', () => {
  const all = (token) => [() => queue(token), () => detail(token, 901), () => assign(token, 901), () => say(token, 901, { body: 'x', visibility: 'CUSTOMER' }), () => resolve(token, 901, { note: 'catatan sepuluh huruf' })];

  it('anonymous 401 AUTH_REQUIRED; a token the mock never issued (the sentinel included) 401 TOKEN_INVALID; an ended session 401 SESSION_ENDED; an expired token 401 TOKEN_EXPIRED', async () => {
    for (const call of all(null)) expect(await call()).toMatchObject({ status: 401, code: 'AUTH_REQUIRED' });
    for (const call of all('test-only-token')) expect(await call()).toMatchObject({ status: 401, code: 'TOKEN_INVALID' });
    const sinta = signIn('sinta_ops');
    revokeSession(Number(sinta.token.split('.')[1]));
    for (const call of all(sinta.token)) expect(await call()).toMatchObject({ status: 401 });
    const old = signIn('sinta_ops');
    authClock.advance(2 * 60 * 60 * 1000);
    for (const call of all(old.token)) expect(await call()).toMatchObject({ status: 401, code: 'TOKEN_EXPIRED' });
    expect(staffSupportWritesForTests()).toEqual([]);
  });

  it('a customer (the demo customer, a new one) is 403 STAFF_ONLY on every operation, and nothing changes', async () => {
    for (const call of all(signIn('raka_demo').token)) expect(await call()).toMatchObject({ status: 403, code: 'STAFF_ONLY' });
    for (const call of all(newCustomer('pelanggan_a').token)) expect(await call()).toMatchObject({ status: 403, code: 'STAFF_ONLY' });
    expect(staffSupportWritesForTests()).toEqual([]);
  });

  it('a staff session without the code step is 403 MFA_REQUIRED even with SUPPORT or ADMIN', async () => {
    for (const username of ['sinta_ops', 'admin_bayu']) for (const call of all(signIn(username, { mfaVerified: false }).token)) expect(await call()).toMatchObject({ status: 403, code: 'MFA_REQUIRED' });
  });

  it('MODERATOR, RESEARCH_PUBLISHER, TRADING_OPS, COMPLIANCE and a staff member with no grant are 403 ROLE_REQUIRED (ADMIN is not the only way in, and Staff is not enough)', async () => {
    for (const username of ['moderator_dina', 'penerbit_hadi', 'ops_trading_aji', 'ops_keamanan_tio', 'staf_lain']) for (const call of all(signIn(username).token)) expect(await call(), username).toMatchObject({ status: 403, code: 'ROLE_REQUIRED' });
    const bare = signIn('sinta_ops');
    setStaffGrantsForTests(bare.userId, []);
    for (const call of all(bare.token)) expect(await call()).toMatchObject({ status: 403, code: 'ROLE_REQUIRED' });
    expect(staffSupportWritesForTests()).toEqual([]);
  });

  it('a grant revoked between two requests blocks the second; a grant that is only SUPPORT through another staff member (multi-grant) works', async () => {
    const sinta = signIn('sinta_ops');
    expect((await queue(sinta.token)).status).toBe(200);
    setStaffGrantsForTests(sinta.userId, [{ code: 'MODERATOR', expiresAt: null }]);
    expect(await queue(sinta.token)).toMatchObject({ status: 403, code: 'ROLE_REQUIRED' });
    expect((await queue(signIn('staf_multi_sari').token)).status).toBe(200);
  });

  it('the gate is before the validation: a bad body from a customer or a moderator is 403, not 400', async () => {
    expect((await say(signIn('raka_demo').token, 901, { nonsense: 1 })).status).toBe(403);
    expect((await resolve(signIn('moderator_dina').token, 'abc', {})).status).toBe(403);
  });
});

describe('the lifecycle on the SAME cases as the customer: open, take, reply, note, resolve', () => {
  it('a customer opens a case: staff see it in the queue with the customer name; a customer of another account does not see it; the case has no agent', async () => {
    const a = newCustomer('pelanggan_a');
    const b = newCustomer('pelanggan_b');
    const created = await openCase(a);
    const sinta = signIn('sinta_ops').token;
    const list = (await queue(sinta, { scope: 'queue' })).data;
    const mine = list.data.find((item) => item.caseId === created.caseId);
    expect(mine).toMatchObject({ status: 'OPEN', assignedTo: null, customer: { userId: a.userId, username: 'pe***a' }, caseNumber: created.caseNumber });
    expect(mine.messages).toBeUndefined();
    expect((await detail(sinta, created.caseId)).data.messages).toEqual([expect.objectContaining({ authorType: 'CUSTOMER', visibility: 'CUSTOMER', authorUsername: 'pe***a', body: OPEN.message })]);
    expect((await customerCase(b, created.caseId)).status).toBe(404);
  });

  it('the queue is the server order (earliest first-response deadline first), not a client sort: the seeded cases come in the order of their deadlines', async () => {
    const sinta = signIn('sinta_ops').token;
    const { data } = await queue(sinta, { scope: 'queue' });
    expect(data.data.map((item) => item.caseId)).toEqual([901, 902, 903]);
    expect(data).toMatchObject({ scope: 'queue', page: 1, pageSize: 20, total: 3 });
  });

  it('the scopes: all = the queue plus MY assigned cases; mine = only mine; the demo case 2 (assigned to sinta_ops) is mine for sinta_ops and nobody else', async () => {
    const sinta = signIn('sinta_ops').token;
    const staffB = signIn('staf_multi_sari').token;
    expect((await queue(sinta, { scope: 'all' })).data.data.map((item) => item.caseId).sort((a, b) => a - b)).toEqual([2, 901, 902, 903]);
    expect((await queue(sinta, { scope: 'mine' })).data.data.map((item) => item.caseId)).toEqual([2]);
    expect((await queue(staffB, { scope: 'mine' })).data.data).toEqual([]);
    expect((await queue(staffB, { scope: 'all' })).data.total).toBe(3);
  });

  it('assignment: one winner. A takes the case, B gets 409 CASE_NOT_ASSIGNABLE with the status now, B can not read it (404), ADMIN can read it but not take it or write on it', async () => {
    const sinta = signIn('sinta_ops').token;
    const staffB = signIn('staf_multi_sari').token;
    const admin = signIn('admin_bayu').token;
    const won = await assign(sinta, 901);
    expect(won).toMatchObject({ status: 200, data: { caseId: 901, status: 'ASSIGNED', assignedTo: { username: 'sinta_ops' } } });
    expect(await assign(staffB, 901)).toMatchObject({ status: 409, code: 'CASE_NOT_ASSIGNABLE' });
    expect((await assign(staffB, 901)).details.values).toEqual({ status: 'ASSIGNED' });
    expect((await detail(staffB, 901)).status).toBe(404);
    expect((await detail(admin, 901)).status).toBe(200);
    expect((await detail(admin, 901)).data.assignedTo.username).toBe('sinta_ops');
    expect((await assign(admin, 901)).status).toBe(409);
    expect(await say(admin, 901, { body: 'Saya Admin', visibility: 'CUSTOMER' })).toMatchObject({ status: 409, code: 'CASE_NOT_ASSIGNED_TO_YOU' });
    expect(await resolve(admin, 901, { note: 'Saya Admin menyelesaikan' })).toMatchObject({ status: 409, code: 'CASE_NOT_ASSIGNED_TO_YOU' });
    expect((await queue(admin, { scope: 'all' })).data.data.some((item) => item.caseId === 901)).toBe(false); // the list of an ADMIN is not "every case"
    expect(staffSupportWritesForTests()).toEqual([{ operation: 'assign', caseId: 901, by: 3 }]);
  });

  it('two staff take the same case at once: exactly one 200 and one 409, and one assignment is committed', async () => {
    const a = signIn('sinta_ops').token;
    const b = signIn('staf_multi_sari').token;
    const answers = await Promise.all([assign(a, 902), assign(b, 902)]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect(staffSupportWritesForTests().filter((write) => write.operation === 'assign')).toHaveLength(1);
  });

  it('only the assigned agent works: an unassigned OPEN case answers 409 CASE_NOT_ASSIGNED_TO_YOU to a reply and a resolve; after taking it the writes work', async () => {
    const sinta = signIn('sinta_ops').token;
    expect(await say(sinta, 903, { body: 'Halo', visibility: 'CUSTOMER' })).toMatchObject({ status: 409, code: 'CASE_NOT_ASSIGNED_TO_YOU' });
    expect((await resolve(sinta, 903, { note: 'catatan sepuluh huruf' })).status).toBe(409);
    await assign(sinta, 903);
    expect((await say(sinta, 903, { body: 'Halo', visibility: 'CUSTOMER' })).status).toBe(201);
  });

  it('CONFIDENTIALITY: an INTERNAL note is in the staff payload and in NO customer payload (the case, the list, the other customer, the notifications, the errors); a CUSTOMER reply is in both', async () => {
    const a = newCustomer('pelanggan_a');
    const created = await openCase(a);
    const sinta = signIn('sinta_ops').token;
    await assign(sinta, created.caseId);
    const reply = await say(sinta, created.caseId, { body: 'Harga limit Anda di bawah harga pasar.', visibility: 'CUSTOMER' });
    const note = await say(sinta, created.caseId, { body: SECRET, visibility: 'INTERNAL' });
    expect(reply.status).toBe(201);
    expect(note.status).toBe(201);
    const staffSide = (await detail(sinta, created.caseId)).data;
    expect(staffSide.messages.map((message) => [message.authorType, message.visibility])).toEqual([['CUSTOMER', 'CUSTOMER'], ['STAFF', 'CUSTOMER'], ['STAFF', 'INTERNAL']]);
    expect(JSON.stringify(staffSide)).toContain(SECRET);

    const seen = await customerCase(a, created.caseId);
    expect(JSON.stringify(seen.data)).not.toContain(SECRET);
    expect(seen.data.messages.map((message) => message.body)).toEqual([OPEN.message, 'Harga limit Anda di bawah harga pasar.']);
    for (const message of seen.data.messages) expect(Object.keys(message).sort()).toEqual(['authorType', 'body', 'createdAt', 'messageId']);
    expect(Object.keys(seen.data)).not.toEqual(expect.arrayContaining(['assignedTo']));
    expect(JSON.stringify(seen.data)).not.toMatch(/visibility|authorUsername|assignedTo|sinta_ops|customer"/);
    const list = await outcome(client.get('/support/cases', as(a.token)));
    expect(JSON.stringify(list.data)).not.toMatch(new RegExp(`${SECRET}|assignedTo|sinta_ops|visibility`));
    const other = newCustomer('pelanggan_b');
    expect((await customerCase(other, created.caseId)).status).toBe(404);
    // the customer replying again does not expose it either, and the reply of the customer is visible to staff
    const back = await outcome(client.post(`/support/cases/${created.caseId}/messages`, { body: 'Terima kasih' }, as(a.token)));
    expect(JSON.stringify(back.data)).not.toContain(SECRET);
    expect((await detail(sinta, created.caseId)).data.messages.at(-1)).toMatchObject({ authorType: 'CUSTOMER', body: 'Terima kasih' });
  });

  it('resolution: the note is a CUSTOMER-visible message, the status is RESOLVED for both, and a resolved case takes no more replies from either side', async () => {
    const a = newCustomer('pelanggan_a');
    const created = await openCase(a);
    const sinta = signIn('sinta_ops').token;
    await assign(sinta, created.caseId);
    const done = await resolve(sinta, created.caseId, { note: 'Order Anda sudah terisi sebagian. Kasus selesai.' });
    expect(done).toMatchObject({ status: 200, data: { status: 'RESOLVED' } });
    expect(done.data.resolvedAt).not.toBeNull();
    expect(done.data.messages.at(-1)).toMatchObject({ visibility: 'CUSTOMER', authorType: 'STAFF', body: 'Order Anda sudah terisi sebagian. Kasus selesai.' });
    const seen = (await customerCase(a, created.caseId)).data;
    expect(seen.status).toBe('RESOLVED');
    expect(seen.messages.at(-1).body).toBe('Order Anda sudah terisi sebagian. Kasus selesai.');
    expect(await say(sinta, created.caseId, { body: 'Tambahan', visibility: 'CUSTOMER' })).toMatchObject({ status: 409, code: 'CASE_NOT_ASSIGNED_TO_YOU' });
    expect(await outcome(client.post(`/support/cases/${created.caseId}/messages`, { body: 'Masih ada pertanyaan' }, as(a.token)))).toMatchObject({ status: 409, code: 'CASE_CLOSED' });
    expect((await detail(sinta, created.caseId)).status).toBe(200); // the agent can still read it
    expect((await detail(signIn('staf_multi_sari').token, created.caseId)).status).toBe(404);
  });

  it('the text is cleaned like the backend (line ends, trailing spaces, empty lines), and the stored text is what the customer reads', async () => {
    const a = newCustomer('pelanggan_a');
    const created = await openCase(a);
    const sinta = signIn('sinta_ops').token;
    await assign(sinta, created.caseId);
    await say(sinta, created.caseId, { body: '  Baris satu  \r\n\r\n\r\n\r\nBaris dua\u0007  ', visibility: 'CUSTOMER' });
    expect((await customerCase(a, created.caseId)).data.messages.at(-1).body).toBe('Baris satu\n\nBaris dua');
  });
});

describe('the validation, in the order of the backend', () => {
  it('a bad body is 400 (before the case is looked at: a bad body on a case that is not yours is 400, not 409)', async () => {
    const sinta = signIn('sinta_ops').token;
    for (const body of [{}, { body: 'x' }, { body: 'x', visibility: 'PUBLIK' }, { body: '', visibility: 'CUSTOMER' }, { body: 'x', visibility: 'CUSTOMER', extra: 1 }, { body: 'a'.repeat(4001), visibility: 'CUSTOMER' }, { body: '😀'.repeat(1001), visibility: 'INTERNAL' }, 'texto', null, { body: 5, visibility: 'CUSTOMER' }]) {
      expect(await say(sinta, 903, body), JSON.stringify(body).slice(0, 40)).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
    }
    for (const body of [{}, { note: 'pendek' }, { note: 'catatan sepuluh huruf', extra: 1 }, { note: 5 }, null]) expect((await resolve(sinta, 903, body)).status, JSON.stringify(body)).toBe(400);
    expect(staffSupportWritesForTests()).toEqual([]);
  });

  it('a bad id is 400, an unknown case 404, a query that is not the contract 400', async () => {
    const sinta = signIn('sinta_ops').token;
    for (const id of ['0', 'abc', '-1', '1.5']) expect((await detail(sinta, id)).status, id).toBe(400);
    expect((await detail(sinta, 99999)).status).toBe(404);
    expect((await assign(sinta, 99999)).status).toBe(404);
    for (const query of [{ scope: 'semua' }, { page: 0 }, { pageSize: 101 }, { foo: 1 }]) expect((await queue(sinta, query)).status, JSON.stringify(query)).toBe(400);
  });

  it('the status of the case is in a 409 (details.status), and nothing else about the case leaks into an error', async () => {
    const sinta = signIn('sinta_ops').token;
    await assign(sinta, 901);
    const refused = await assign(signIn('staf_multi_sari').token, 901);
    expect(refused.details.values).toEqual({ status: 'ASSIGNED' });
    expect(JSON.stringify(refused)).not.toMatch(/sinta_ops|pelanggan|Tidak bisa melihat/);
  });
});

describe('the notification of the customer (the worker of the backend, here at once, for the demo customer)', () => {
  const notifications = async () => (await outcome(client.get('/notifications', as(signIn('raka_demo').token)))).data;

  it('a customer-visible reply adds ONE SUPPORT_REPLY notification that names the case and never repeats the text, with the deep link to the customer\'s case; an INTERNAL note adds none; a resolution adds one that says so', async () => {
    const before = (await notifications()).total;
    const sinta = signIn('sinta_ops').token; // the demo case 2 is assigned to sinta_ops
    await say(sinta, 2, { body: SECRET, visibility: 'INTERNAL' });
    expect((await notifications()).total).toBe(before);
    await say(sinta, 2, { body: 'Teks balasan yang tidak boleh bocor ke notifikasi', visibility: 'CUSTOMER' });
    const afterReply = await notifications();
    expect(afterReply.total).toBe(before + 1);
    expect(afterReply.data[0]).toMatchObject({ type: 'SUPPORT_REPLY', title: 'Balasan dari tim dukungan', deepLink: '/support/cases/2', readAt: null });
    expect(afterReply.data[0].body).toMatch(/^Ada balasan baru untuk kasus SUP-\d{8}-[A-Z0-9]{6}\. Buka aplikasi untuk membacanya\.$/);
    expect(JSON.stringify(afterReply)).not.toMatch(new RegExp(`${SECRET}|tidak boleh bocor`));
    await resolve(sinta, 2, { note: 'Catatan penyelesaian yang panjangnya cukup' });
    const afterResolve = await notifications();
    expect(afterResolve.total).toBe(before + 2);
    expect(afterResolve.data[0]).toMatchObject({ title: 'Kasus dukungan selesai', deepLink: '/support/cases/2' });
    expect(JSON.stringify(afterResolve)).not.toMatch(/Catatan penyelesaian yang panjang/);
    expect((await outcome(client.get('/support/cases/2', as(signIn('raka_demo').token)))).data.status).toBe('RESOLVED');
  });

  it('a write that was refused adds nothing', async () => {
    const before = (await notifications()).total;
    await say(signIn('staf_multi_sari').token, 2, { body: 'Bukan kasus saya', visibility: 'CUSTOMER' });
    expect((await notifications()).total).toBe(before);
  });
});

describe('a write that WAS committed but whose answer is lost, fails or is unreadable', () => {
  it.each([['lost', 'network'], ['error500', 500], ['garbage', 200]])('fault %s on an assignment: committed once, the caller sees %s, and a second attempt is 409', async (fault, expected) => {
    const sinta = signIn('sinta_ops').token;
    setStaffSupportFaultForTests(fault);
    expect((await assign(sinta, 901)).status).toBe(expected);
    expect(staffSupportWritesForTests()).toEqual([{ operation: 'assign', caseId: 901, by: 3 }]);
    expect((await detail(sinta, 901)).data.status).toBe('ASSIGNED');
    expect((await assign(sinta, 901)).status).toBe(409);
  });

  it('a reply whose answer was lost IS saved (one message), and sending it again would make a second one: the mock does not hide that', async () => {
    const sinta = signIn('sinta_ops').token;
    await assign(sinta, 901);
    setStaffSupportFaultForTests('lost');
    expect((await say(sinta, 901, { body: 'Satu balasan', visibility: 'CUSTOMER' })).status).toBe('network');
    expect((await detail(sinta, 901)).data.messages.filter((message) => message.body === 'Satu balasan')).toHaveLength(1);
    await say(sinta, 901, { body: 'Satu balasan', visibility: 'CUSTOMER' });
    expect((await detail(sinta, 901)).data.messages.filter((message) => message.body === 'Satu balasan')).toHaveLength(2);
  });

  it('rejects an unknown fault, and every test starts clean', async () => {
    expect(() => setStaffSupportFaultForTests('boom')).toThrow(RangeError);
    expect((await detail(signIn('sinta_ops').token, 901)).data).toMatchObject({ status: 'OPEN', assignedTo: null });
    expect(staffSupportWritesForTests()).toEqual([]);
  });
});
