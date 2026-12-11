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
import { createOracleTestApp, demoPassword, describeOracle } from '../helpers/oracleTestApp.js';
import { signIn as signInWithCode } from '../helpers/signIn.js';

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

    const created = await db.withTransaction((c) => provisionStaffUser(c, { ...base, roleCodes: ['trading_ops', 'ADMIN'], approvalReference: 'IT-1' }));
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
  });
});
