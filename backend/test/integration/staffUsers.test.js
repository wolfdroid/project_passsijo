/**
 * Staff user tools on Oracle (guide 7.3, 19): suspend and reinstate, sign out everywhere, remove a
 * staff role. Each test makes its own users, so it can run in parallel with the other files.
 */
import { afterAll, beforeAll, expect, test } from '@jest/globals';
import request from 'supertest';
import { returningId } from '../../src/db/oracle.js';
import { apiClient, createOracleTestApp, demoPassword, describeOracle, newCustomer } from '../helpers/oracleTestApp.js';
import { signIn, startSignIn } from '../helpers/signIn.js';

describeOracle('Staff user tools on Oracle', () => {
  let app;
  let db;
  let close;
  const sql = (text, binds = {}) => db.withConnection(async (c) => (await c.execute(text, binds)).rows);

  beforeAll(async () => {
    ({ app, db, close } = await createOracleTestApp({ envOverrides: { LOGIN_RATE_LIMIT_PER_15_MIN: '1000' } }));
  });
  afterAll(async () => {
    await close?.();
  });

  const admin = async () => apiClient(app, (await signIn(app, { username: 'sim.admin', password: demoPassword() })).body.accessToken);
  const auditCount = async (action, userId) =>
    Number((await sql('SELECT COUNT(*) AS n FROM bns_audit_event WHERE action = :action AND resource_key = :id', { action, id: String(userId) }))[0].N);

  test('suspending ends every session at once; reinstating lets the user sign in again', async () => {
    const ops = await admin();
    const customer = await newCustomer(app);
    const theirs = apiClient(app, customer.accessToken);
    await theirs.get('/api/v1/me').expect(200);

    const found = await ops.get(`/api/v1/staff/users?username=${customer.username}`).expect(200);
    expect(found.body).toMatchObject({ userId: customer.userId, role: 'CUSTOMER', status: 'ACTIVE', staffRoles: [] });
    expect(found.body.activeSessions).toBeGreaterThanOrEqual(1);
    expect(found.body.email).toBeUndefined();

    const suspended = await ops.put(`/api/v1/staff/users/${customer.userId}/status`, { status: 'SUSPENDED', reason: 'Test: account takeover drill' }).expect(200);
    expect(suspended.body).toMatchObject({ status: 'SUSPENDED', activeSessions: 0 });
    expect((await theirs.get('/api/v1/me').expect(401)).body.error.code).toBe('SESSION_ENDED');
    expect((await startSignIn(app, { username: customer.username, password: customer.password })).status).toBe(401);
    expect((await ops.put(`/api/v1/staff/users/${customer.userId}/status`, { status: 'SUSPENDED', reason: 'Test: suspend twice' }).expect(409)).body.error.code).toBe('STATUS_UNCHANGED');

    await ops.put(`/api/v1/staff/users/${customer.userId}/status`, { status: 'ACTIVE', reason: 'Test: drill finished' }).expect(200);
    const back = await signIn(app, { username: customer.username, password: customer.password });
    await apiClient(app, back.body.accessToken).get('/api/v1/me').expect(200);
    expect(await auditCount('USER_SUSPENDED', customer.userId)).toBe(1);
    expect(await auditCount('USER_REINSTATED', customer.userId)).toBe(1);
  });

  test('sign out everywhere ends every session but keeps the user active', async () => {
    const ops = await admin();
    const customer = await newCustomer(app);
    const second = await signIn(app, { username: customer.username, password: customer.password });
    const ended = await ops.post(`/api/v1/staff/users/${customer.userId}/sessions/revoke`, { reason: 'Test: lost phone reported' }).expect(200);
    expect(ended.body).toEqual({ userId: customer.userId, sessionsEnded: 2 });
    await apiClient(app, customer.accessToken).get('/api/v1/me').expect(401);
    await apiClient(app, second.body.accessToken).get('/api/v1/me').expect(401);
    const refresh = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: second.body.refreshToken });
    expect(refresh.status).toBe(401);
    // A revoked refresh token is handled like a reused one (the same rule as after logout).
    expect(refresh.body.error.code).toBe('REFRESH_TOKEN_REUSED');
    const again = await signIn(app, { username: customer.username, password: customer.password });
    expect(again.status).toBe(200);
    expect(await auditCount('USER_SESSIONS_REVOKED', customer.userId)).toBe(1);
  });

  test('a staff role grant can be removed; nobody changes themselves; customers cannot use the tools', async () => {
    const ops = await admin();
    // A staff member with one SUPPORT grant, made directly (no sign-in needed for this test).
    const username = `it.staff.${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
    const staffId = await db.withTransaction(async (c) => {
      const user = await c.execute(
        "INSERT INTO bns_app_users (username, role, status) VALUES (:username, 'STAFF', 'ACTIVE') RETURNING user_id INTO :id",
        { username, id: returningId() },
      );
      const userId = Number(user.outBinds.id[0]);
      await c.execute(
        `INSERT INTO bns_user_role (user_id, role_id, valid_from, grant_reason)
         VALUES (:userId, (SELECT role_id FROM bns_role WHERE code = 'SUPPORT'), SYS_EXTRACT_UTC(SYSTIMESTAMP) - INTERVAL '1' HOUR, 'Test grant')`,
        { userId },
      );
      return userId;
    });
    const before = await ops.get(`/api/v1/staff/users/${staffId}`).expect(200);
    expect(before.body.staffRoles.map((g) => g.code)).toEqual(['SUPPORT']);
    const grantId = before.body.staffRoles[0].userRoleId;

    const after = await ops.post(`/api/v1/staff/users/${staffId}/roles/${grantId}/revoke`, { reason: 'Test: moved to another team' }).expect(200);
    expect(after.body.staffRoles).toEqual([]);
    expect((await ops.post(`/api/v1/staff/users/${staffId}/roles/${grantId}/revoke`, { reason: 'Test: remove twice' }).expect(404)).body.error.code).toBe('ROLE_GRANT_NOT_FOUND');
    expect(await auditCount('STAFF_ROLE_REVOKED', staffId)).toBe(1);

    const me = (await ops.get('/api/v1/staff/users?username=sim.admin').expect(200)).body;
    expect((await ops.post(`/api/v1/staff/users/${me.userId}/sessions/revoke`, { reason: 'Test: sign myself out' }).expect(403)).body.error.code).toBe('SELF_CHANGE_NOT_ALLOWED');

    const customer = await newCustomer(app);
    await apiClient(app, customer.accessToken).get(`/api/v1/staff/users/${staffId}`).expect(403);
  });
});
