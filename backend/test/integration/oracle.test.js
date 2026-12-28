/**
 * Integration tests against a real Oracle database.
 *
 * They prove what fakes cannot: the SQL is valid, constraints and types behave as expected,
 * transactions roll back, and the whole sign-in flow works end to end.
 *
 * How to run:
 *   1. Copy .env.test.example to .env.test and fill it in.
 *   2. Set INTEGRATION_DB_CONFIRM to the same value as DB_USER (safety switch).
 *   3. Run `npm run seed:dev` once so the demo users have DEV_DEMO_PASSWORD.
 *   4. npm run test:integration
 * Without .env.test (or without the confirmation) the tests are skipped, not failed.
 *
 * The tests create sign-in sessions and refresh tokens (they end revoked). Use a schema you can
 * rebuild at any time with database_template/db/00-run-all.sql.
 */
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { checkSchema } from '../../src/db/schemaCheck.js';
import { createPasswordService } from '../../src/modules/identity/passwords.js';
import { createStaffProvisioning } from '../../src/modules/identity/staffProvisioning.js';
import { auditRepository } from '../../src/modules/ops/audit.repository.js';
import { toDbTimestamp } from '../../src/shared/time.js';
import { createOracleTestApp, demoPassword, describeOracle, newCustomer } from '../helpers/oracleTestApp.js';
import { mailerOf, signIn as signInWithCode, startSignIn, testDeviceKey } from '../helpers/signIn.js';

const provisionStaffUser = createStaffProvisioning({ auditRepository });

describeOracle('Oracle integration', () => {
  let db;
  let app;
  let close;

  const password = demoPassword();

  beforeAll(async () => {
    ({ app, db, close } = await createOracleTestApp());
  });

  afterAll(async () => {
    await close?.();
  });

  const signIn = async (username) => {
    const res = await signInWithCode(app, { username, password });
    return res.body;
  };

  test('schema matches what the code expects', async () => {
    const result = await db.withConnection(checkSchema);
    // Every table and column of version 1.1, with its type and size; no unknown ones either.
    expect(result).toEqual({ ok: true, version: '1.1', missing: [], different: [], extra: [] });
  });

  test('/health/ready reaches the database', async () => {
    await request(app).get('/health/ready').expect(200, { status: 'ready' });
  });

  test('withTransaction rolls everything back when the work fails', async () => {
    const marker = `it.rollback.${Date.now().toString(36)}`;
    await expect(
      db.withTransaction(async (connection) => {
        await connection.execute(`INSERT INTO bns_app_users (username, role, status) VALUES (:marker, 'CUSTOMER', 'ACTIVE')`, { marker });
        throw new Error('stop on purpose');
      }),
    ).rejects.toThrow('stop on purpose');
    const left = await db.withConnection((connection) =>
      connection.execute('SELECT COUNT(*) AS n FROM bns_app_users WHERE username = :marker', { marker }),
    );
    expect(left.rows[0].N).toBe('0');
  });

  test('the database refuses a plain-text password', async () => {
    await expect(
      db.withTransaction((connection) =>
        connection.execute(`UPDATE bns_app_users SET password_hash = 'plain-text' WHERE username = 'sim.budi'`),
      ),
    ).rejects.toMatchObject({ errorNum: 2290 });
  });

  test('sign in, read own data, cannot read another customer\'s account', async () => {
    const tokens = await signIn('sim.budi');
    const auth = { Authorization: `Bearer ${tokens.accessToken}` };

    const me = await request(app).get('/api/v1/me').set(auth).expect(200);
    expect(me.body).toMatchObject({ username: 'sim.budi', role: 'CUSTOMER' });

    const accounts = await request(app).get('/api/v1/accounts').set(auth).expect(200);
    expect(accounts.body.data.map((a) => a.accountId)).toEqual([1]);

    // Account 2 belongs to sim.sari.
    await request(app).get('/api/v1/accounts/2').set(auth).expect(404);
    await request(app).post('/api/v1/auth/logout').set(auth).expect(204);
  });

  test('refresh rotation and reuse detection are stored in the database', async () => {
    const first = await signIn('sim.budi');
    const second = (await request(app).post('/api/v1/auth/refresh').send({ refreshToken: first.refreshToken }).expect(200)).body;
    await request(app).post('/api/v1/auth/refresh').send({ refreshToken: first.refreshToken }).expect(401);

    const sessionId = JSON.parse(Buffer.from(second.accessToken.split('.')[1], 'base64url')).sid;
    const row = await db.withConnection(async (connection) => {
      const session = await connection.execute('SELECT status, revoke_reason FROM bns_auth_session WHERE auth_session_id = :sessionId', { sessionId });
      const tokens = await connection.execute(
        'SELECT status, COUNT(*) AS n FROM bns_refresh_token WHERE auth_session_id = :sessionId GROUP BY status ORDER BY status',
        { sessionId },
      );
      return { session: session.rows[0], tokens: Object.fromEntries(tokens.rows.map((r) => [r.STATUS, r.N])) };
    });
    expect(row.session).toEqual({ STATUS: 'REVOKED', REVOKE_REASON: 'REFRESH_REUSE' });
    expect(row.tokens).toEqual({ REVOKED: '1', ROTATED: '1' });
  });

  // AUTH-04 "concurrent refresh". Defined behavior: the token row is locked (FOR UPDATE), so the
  // refreshes run one after the other. Exactly one rotates the token; every other one sees an
  // already-ROTATED token, which is treated as reuse and ends the whole session, including the
  // winner's new tokens. Clients must therefore refresh one at a time (one shared "refresh in
  // progress" promise per app), never in parallel tabs or requests.
  test('the same refresh token sent five times at once: one rotation, then the session ends (AUTH-04)', async () => {
    const first = await signIn('sim.budi');
    const results = await Promise.all(
      Array.from({ length: 5 }, () => request(app).post('/api/v1/auth/refresh').send({ refreshToken: first.refreshToken })),
    );
    const winners = results.filter((r) => r.status === 200);
    expect(winners).toHaveLength(1);
    expect(results.filter((r) => r.status === 401).map((r) => r.body.error.code)).toEqual(Array(4).fill('REFRESH_TOKEN_REUSED'));

    // The winner's new credentials died with the session.
    const winner = winners[0].body;
    await request(app).get('/api/v1/me').set('Authorization', `Bearer ${winner.accessToken}`).expect(401);
    await request(app).post('/api/v1/auth/refresh').send({ refreshToken: winner.refreshToken }).expect(401);

    const sessionId = JSON.parse(Buffer.from(winner.accessToken.split('.')[1], 'base64url')).sid;
    const row = await db.withConnection(async (connection) => {
      const session = await connection.execute('SELECT status, revoke_reason FROM bns_auth_session WHERE auth_session_id = :sessionId', { sessionId });
      const tokens = await connection.execute('SELECT status, parent_token_id FROM bns_refresh_token WHERE auth_session_id = :sessionId', { sessionId });
      return { session: session.rows[0], tokens: tokens.rows };
    });
    expect(row.session).toEqual({ STATUS: 'REVOKED', REVOKE_REASON: 'REFRESH_REUSE' });
    expect(row.tokens.filter((t) => t.STATUS === 'ACTIVE')).toEqual([]);
    expect(row.tokens.filter((t) => t.PARENT_TOKEN_ID !== null)).toHaveLength(1); // rotated exactly once
  });

  test('changing the password ends every other session and every waiting sign-in, in one transaction', async () => {
    const customer = await newCustomer(app, { acceptTerms: false });
    const { username, userId } = customer;
    const bearer = (token) => ({ Authorization: `Bearer ${token}` });
    const change = (body) => request(app).post('/api/v1/auth/password').set(bearer(customer.accessToken)).send(body);
    const other = (await signInWithCode(app, { username, password: customer.password })).body;
    const deviceKey = testDeviceKey(`${username} waiting`);
    const waiting = await startSignIn(app, { username, password: customer.password, deviceKey }).expect(202);
    const newPassword = randomBytes(15).toString('base64url');

    const wrong = await change({ currentPassword: 'a-wrong-passphrase-123', newPassword }).expect(403);
    expect(wrong.body.error.code).toBe('CURRENT_PASSWORD_WRONG');
    await request(app).get('/api/v1/me').set(bearer(other.accessToken)).expect(200);

    // Sign-ins with the old password at the same moment: each is either refused or ended (3, so the account is not locked).
    const [changed] = await Promise.all([
      change({ currentPassword: customer.password, newPassword }),
      ...Array.from({ length: 3 }, () => startSignIn(app, { username, password: customer.password })),
    ]);
    expect(changed.status).toBe(204);
    const sessions = (await db.withConnection((c) => c.execute('SELECT status, revoke_reason FROM bns_auth_session WHERE user_id = :userId', { userId }))).rows;
    expect(sessions.filter((s) => s.STATUS === 'ACTIVE')).toHaveLength(1);
    expect(sessions.filter((s) => s.STATUS !== 'ACTIVE').every((s) => s.REVOKE_REASON === 'PASSWORD_CHANGED')).toBe(true);
    await request(app).get('/api/v1/me').set(bearer(customer.accessToken)).expect(200); // this session goes on
    await request(app).get('/api/v1/me').set(bearer(other.accessToken)).expect(401);
    await request(app).post('/api/v1/auth/refresh').send({ refreshToken: other.refreshToken }).expect(401);
    const late = await request(app).post('/api/v1/auth/login/verify').send({ challengeId: waiting.body.challengeId, code: '000000', deviceKey }).expect(401);
    expect(late.body.error.code).toBe('CODE_CHALLENGE_ENDED');

    await startSignIn(app, { username, password: customer.password }).expect(401);
    await startSignIn(app, { username, password: newPassword }).expect(200);
    const audit = (await db.withConnection((c) =>
      c.execute("SELECT actor_user_id, correlation_id, metadata_redacted FROM bns_audit_event WHERE action = 'PASSWORD_CHANGED' AND resource_key = :id", { id: String(userId) }),
    )).rows;
    expect(audit).toEqual([{ ACTOR_USER_ID: String(userId), CORRELATION_ID: changed.headers['x-request-id'], METADATA_REDACTED: JSON.stringify({ sessionsEnded: sessions.length - 1 }) }]);
  });

  test('a forgotten password: the e-mailed code sets a new one, also for a user who never signed in', async () => {
    const customer = await newCustomer(app, { acceptTerms: false });
    const { username, userId } = customer;
    const forgot = (email) => request(app).post('/api/v1/auth/password/forgot').send({ email }).expect(202);
    const reset = (body) => request(app).post('/api/v1/auth/password/reset').send(body);
    const query = async (sql, binds) => (await db.withConnection((c) => c.execute(sql, binds))).rows;
    const [{ EMAIL: email }] = await query('SELECT email_normalized AS email FROM bns_app_users WHERE user_id = :userId', { userId });

    // Six at the same moment: three codes, no more.
    const answers = await Promise.all(Array.from({ length: 6 }, () => forgot(email)));
    const codes = await query("SELECT status FROM bns_device_verification WHERE user_id = :userId AND purpose = 'RECOVERY'", { userId });
    expect(codes.map((row) => row.STATUS)).toEqual(['PENDING', 'PENDING', 'PENDING']);

    const newPassword = randomBytes(15).toString('base64url');
    const code = mailerOf(app).codeFor(username);
    const results = await Promise.all(answers.map(({ body }) => reset({ challengeId: body.challengeId, code, newPassword })));
    expect(results.filter((r) => r.status === 204)).toHaveLength(1);
    expect(results.filter((r) => r.status >= 500)).toEqual([]);
    expect(await query("SELECT 1 FROM bns_device_verification WHERE user_id = :userId AND status = 'PENDING'", { userId })).toEqual([]);
    await request(app).get('/api/v1/me').set('Authorization', `Bearer ${customer.accessToken}`).expect(401);
    await startSignIn(app, { username, password: customer.password }).expect(401);
    await signInWithCode(app, { username, password: newPassword });

    const fresh = `uji.baru.${randomBytes(5).toString('hex')}`;
    await request(app).post('/api/v1/auth/register').send({ username: fresh, email: `${fresh}@example.com`, password: newPassword }).expect(201);
    const { challengeId } = (await forgot(`${fresh}@example.com`)).body;
    await reset({ challengeId, code: mailerOf(app).codeFor(fresh), newPassword: customer.password }).expect(204);
    await signInWithCode(app, { username: fresh, password: customer.password });
  });

  test('market reads return exact prices and the calendar', async () => {
    const { accessToken } = await signIn('sim.sari');
    const auth = { Authorization: `Bearer ${accessToken}` };
    const list = await request(app).get('/api/v1/instruments?pageSize=100').set(auth).expect(200);
    expect(list.body.total).toBeGreaterThanOrEqual(6);
    const quote = await request(app).get('/api/v1/instruments/1/quote').set(auth).expect(200);
    expect(quote.body.lastPrice).toMatch(/^\d+\.\d{2}$/);
    expect(quote.body.synthetic).toBe(true);
    const today = await request(app).get('/api/v1/market/sessions/today').set(auth).expect(200);
    expect(today.body.timeZone).toBe('Asia/Jakarta');
    await request(app).post('/api/v1/auth/logout').set(auth).expect(204);
  });

  // Developer guide D17. This test needs no demo data, so it also passes on a build made with
  // 00-run-reference.sql: npm run test:integration -- oracle -t "staff provisioning"
  test('staff provisioning: one transaction makes the user, its roles and an audit record (D17)', async () => {
    const username = `it.staff.${Date.now().toString(36)}`;
    const staffPassword = randomBytes(15).toString('base64url');
    const passwordHash = await createPasswordService({ cost: 4, minLength: 8 }).hash(staffPassword);
    const base = { username, email: `${username}@it.bions.test`, passwordHash, reason: 'Integration test operator', now: toDbTimestamp(new Date()), correlationId: `it-${username}`, operator: 'jest' };
    const countUsers = async () =>
      (await db.withConnection((c) => c.execute('SELECT COUNT(*) AS n FROM bns_app_users WHERE username = :username', { username }))).rows[0].N;

    // A bad role stops everything: no user is left behind.
    await expect(db.withTransaction((c) => provisionStaffUser(c, { ...base, roleCodes: ['TRADING_OPS', 'BOSS'] }))).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(db.withTransaction((c) => provisionStaffUser(c, { ...base, roleCodes: ['CUSTOMER'] }))).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await countUsers()).toBe('0');

    const created = await db.withTransaction((c) => provisionStaffUser(c, { ...base, roleCodes: ['trading_ops', 'ADMIN'], approvalReference: 'IT-1', expiresAt: '2099-12-31T17:00:00.000Z' }));
    expect(created.roles).toEqual(['ADMIN', 'TRADING_OPS']);
    await expect(db.withTransaction((c) => provisionStaffUser(c, { ...base, roleCodes: ['ADMIN'] }))).rejects.toMatchObject({ code: 'USERNAME_TAKEN' });
    expect(await countUsers()).toBe('1');

    const audit = await db.withConnection((c) =>
      c.execute('SELECT action, resource_key, metadata_redacted FROM bns_audit_event WHERE audit_event_id = :id', { id: created.auditEventId }),
    );
    expect(audit.rows[0]).toMatchObject({ ACTION: 'STAFF_USER_CREATED', RESOURCE_KEY: String(created.userId) });
    expect(audit.rows[0].METADATA_REDACTED).not.toContain(staffPassword);
    expect(audit.rows[0].METADATA_REDACTED).not.toContain(passwordHash);

    // The new operator signs in with the e-mailed code (every staff sign-in needs one) and reaches a staff route.
    const login = await signInWithCode(app, { username, password: staffPassword, clientType: 'WEB' });
    expect(login.codeRequired).toBe(true);
    const status = await request(app).get('/api/v1/staff/ops/status').set('Authorization', `Bearer ${login.body.accessToken}`).expect(200);
    // The queue counts come from real tables (documents, e-mail attempts, uploads waiting for a scan).
    for (const queue of ['documents', 'email', 'scans']) expect(status.body[queue]).toEqual(expect.any(Object));
    expect(typeof status.body.documents.pending).toBe('number');
    expect(typeof status.body.email.queued).toBe('number');
    expect(typeof status.body.scans.failed).toBe('number');

    // The roles end by themselves on the given day, and staff change their own password like customers do.
    const auth = { Authorization: `Bearer ${login.body.accessToken}` };
    const me = await request(app).get('/api/v1/me').set(auth).expect(200);
    expect(me.body.staffRoles.map((role) => role.expiresAt)).toEqual(['2099-12-31T17:00:00.000Z', '2099-12-31T17:00:00.000Z']);
    const newPassword = randomBytes(15).toString('base64url');
    await request(app).post('/api/v1/auth/password').set(auth).send({ currentPassword: staffPassword, newPassword }).expect(204);
    await startSignIn(app, { username, password: staffPassword }).expect(401);
    await signInWithCode(app, { username, password: newPassword });
  });
});
