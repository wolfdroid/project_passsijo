/**
 * Incidents on Oracle (guide 19, 20.2): open one, record steps, and name it on a service switch.
 * Only the AI switch is used (nothing else in the suites reads it), so this file can run in
 * parallel with the others.
 */
import { afterAll, beforeAll, expect, test } from '@jest/globals';
import { apiClient, createOracleTestApp, demoPassword, describeOracle, newCustomer } from '../helpers/oracleTestApp.js';
import { signIn } from '../helpers/signIn.js';

describeOracle('Incidents on Oracle', () => {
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

  test('open, switch a service for it, record steps, close; every change is audited', async () => {
    const ops = await admin();
    const opened = await ops.post('/api/v1/staff/ops/incidents', { severity: 'SEV3', summary: 'Test: AI answers time out', serviceCode: 'AI' }).expect(201);
    const incidentId = opened.body.incidentId;
    expect(opened.headers.location).toBe(`/api/v1/staff/ops/incidents/${incidentId}`);
    expect(opened.body).toMatchObject({ severity: 'SEV3', serviceCode: 'AI', status: 'OPEN', switches: [] });
    expect(opened.body.incidentNumber).toMatch(/^INC-\d{8}-[0-9A-F]{6}$/);
    expect(opened.body.events.map((e) => e.eventType)).toEqual(['DETECTED']);

    // A switch for another service cannot name this incident; nothing is switched.
    const wrong = await ops.put('/api/v1/staff/ops/service-controls/ORDER_SUBMISSION', { action: 'DISABLE', reason: 'Test: wrong incident', incidentId }).expect(400);
    expect(wrong.body.error.details[0]).toMatchObject({ field: 'incidentId', issue: 'INCIDENT_NOT_USABLE' });
    const orders = (await ops.get('/api/v1/staff/ops/service-controls').expect(200)).body.data.find((s) => s.serviceCode === 'ORDER_SUBMISSION');
    expect(orders.enabled).toBe(true);

    const off = await ops.put('/api/v1/staff/ops/service-controls/AI', { action: 'DISABLE', reason: 'Test: pause AI for the incident', incidentId }).expect(200);
    try {
      expect(off.body).toMatchObject({ serviceCode: 'AI', enabled: false, lastChange: { action: 'DISABLE', incidentId } });
      await ops.post(`/api/v1/staff/ops/incidents/${incidentId}/events`, { eventType: 'MITIGATED', detail: 'AI paused' }).expect(200);
    } finally {
      await ops.put('/api/v1/staff/ops/service-controls/AI', { action: 'ENABLE', reason: 'Test: AI back on after the drill', incidentId }).expect(200);
    }
    await ops.post(`/api/v1/staff/ops/incidents/${incidentId}/events`, { eventType: 'RECOVERED', detail: 'Answers are fast again' }).expect(200);
    const closed = await ops.post(`/api/v1/staff/ops/incidents/${incidentId}/events`, { eventType: 'CLOSED', detail: 'Drill finished' }).expect(200);
    expect(closed.body.status).toBe('CLOSED');
    expect(closed.body.switches.map((s) => s.action)).toEqual(['DISABLE', 'ENABLE']);
    expect(closed.body.events.map((e) => e.eventType)).toEqual(['DETECTED', 'NOTE', 'MITIGATED', 'NOTE', 'RECOVERED', 'CLOSED']);

    // Closed: no more steps, no more switches.
    expect((await ops.post(`/api/v1/staff/ops/incidents/${incidentId}/events`, { eventType: 'NOTE', detail: 'late note' }).expect(409)).body.error.code).toBe('INCIDENT_CLOSED');
    await ops.put('/api/v1/staff/ops/service-controls/AI', { action: 'ENABLE', reason: 'Test: switch on a closed incident', incidentId }).expect(400);

    const audit = await sql(
      `SELECT action, COUNT(*) AS n FROM bns_audit_event WHERE resource_type = 'incident' AND resource_key = :id GROUP BY action ORDER BY action`,
      { id: String(incidentId) },
    );
    expect(audit.map((r) => [r.ACTION, Number(r.N)])).toEqual([['INCIDENT_OPENED', 1], ['INCIDENT_STEP', 3]]);

    const list = await ops.get('/api/v1/staff/ops/incidents?openOnly=true').expect(200);
    expect(list.body.data.some((i) => i.incidentId === incidentId)).toBe(false);
    await ops.get('/api/v1/staff/ops/incidents/999999999').expect(404);
  });

  test('customers cannot see incidents', async () => {
    const customer = await newCustomer(app);
    await apiClient(app, customer.accessToken).get('/api/v1/staff/ops/incidents').expect(403);
  });
});
