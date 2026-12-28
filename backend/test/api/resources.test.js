/**
 * Accounts, market data, document input checks and the staff route. Matches acceptance case AUTH-03 (a customer cannot
 * read another customer's data) and the staff permission rules.
 */
import request from 'supertest';
import { buildTestApp, DEMO_PASSWORD } from '../helpers/buildTestApp.js';
import { signIn as fullSignIn } from '../helpers/signIn.js';

/** Audit records other than the sign-in ones (staff sign-ins add DEVICE_TRUSTED on a new device). */
const serviceAudits = (store) => store.data.auditEvents.filter((e) => e.action !== 'DEVICE_TRUSTED');

/** Signs in (with the e-mailed code when needed) and returns the Authorization header. */
async function signIn(app, username) {
  const res = await fullSignIn(app, { username, password: DEMO_PASSWORD });
  return { Authorization: `Bearer ${res.body.accessToken}` };
}

describe('accounts (AUTH-03)', () => {
  test('lists only my accounts, with the active run', async () => {
    const { app } = await buildTestApp();
    const res = await request(app).get('/api/v1/accounts').set(await signIn(app, 'budi')).expect(200);
    expect(res.body.data).toEqual([expect.objectContaining({ accountId: 11, mode: 'PAPER', activeRun: expect.objectContaining({ paperRunId: 101, runNumber: 1 }) })]);
    expect(JSON.stringify(res.body)).not.toMatch(/userId/);
  });

  test("another customer's account looks exactly like a missing one", async () => {
    const { app } = await buildTestApp();
    const auth = await signIn(app, 'budi');
    const someoneElses = await request(app).get('/api/v1/accounts/22').set(auth).expect(404);
    const missing = await request(app).get('/api/v1/accounts/999').set(auth).expect(404);
    expect(someoneElses.body.error.code).toBe('ACCOUNT_NOT_FOUND');
    expect(missing.body.error.code).toBe('ACCOUNT_NOT_FOUND');
  });

  test('my account includes its runs; a bad id is a 400', async () => {
    const { app } = await buildTestApp();
    const auth = await signIn(app, 'budi');
    const res = await request(app).get('/api/v1/accounts/11').set(auth).expect(200);
    expect(res.body.runs).toHaveLength(1);
    expect(res.body.runs[0]).toMatchObject({ paperRunId: 101, runNumber: 1 }); // the id is global, the number is the account's own
    await request(app).get('/api/v1/accounts/abc').set(auth).expect(400);
  });
});

describe('market data', () => {
  test('instrument list is paged and sorted by symbol', async () => {
    const { app } = await buildTestApp();
    const res = await request(app).get('/api/v1/instruments?page=1&pageSize=1').set(await signIn(app, 'budi')).expect(200);
    expect(res.body).toEqual({ data: [expect.objectContaining({ symbol: 'AAAA' })], page: 1, pageSize: 1, total: 2 });
    await request(app).get('/api/v1/instruments?pageSize=500').set(await signIn(app, 'budi')).expect(400);
  });

  test('a fresh quote is not stale; the same quote later is', async () => {
    const { app, clock } = await buildTestApp(); // clock 10 s after the quote, policy allows 15 s
    const auth = await signIn(app, 'budi');
    const fresh = await request(app).get('/api/v1/instruments/1/quote').set(auth).expect(200);
    expect(fresh.body).toMatchObject({ symbol: 'BNSA', lastPrice: '5025.00', synthetic: true, ageSeconds: 10, isStale: false });
    clock.advance(30 * 1000);
    const old = await request(app).get('/api/v1/instruments/1/quote').set(auth).expect(200);
    expect(old.body.isStale).toBe(true);
  });

  test('after the last phase of the day the stock is CLOSED, though its newest quote still says TRADING; a halt stays a halt', async () => {
    const { app, clock, store } = await buildTestApp(); // inside SESSION_1, which ends at 05:00 UTC
    const status = async () => (await request(app).get('/api/v1/instruments/1/quote').set(await signIn(app, 'budi')).expect(200)).body.tradingStatus;
    expect(await status()).toBe('TRADING');
    clock.advance(2 * 60 * 60 * 1000);
    expect(await status()).toBe('CLOSED');
    store.data.quotes[0].tradingStatus = 'HALTED';
    expect(await status()).toBe('HALTED');
  });

  test('missing instrument or quote -> 404', async () => {
    const { app } = await buildTestApp();
    const auth = await signIn(app, 'budi');
    expect((await request(app).get('/api/v1/instruments/77').set(auth).expect(404)).body.error.code).toBe('INSTRUMENT_NOT_FOUND');
    expect((await request(app).get('/api/v1/instruments/2/quote').set(auth).expect(404)).body.error.code).toBe('QUOTE_NOT_FOUND');
  });

  test("today's session shows the current phase", async () => {
    const { app } = await buildTestApp(); // 03:00:10 UTC = 10:00 WIB, inside SESSION_1
    const res = await request(app).get('/api/v1/market/sessions/today').set(await signIn(app, 'budi')).expect(200);
    expect(res.body).toMatchObject({ sessionDate: '2026-12-02', isTradingDay: true, currentPhase: 'SESSION_1' });
  });

  test('daily bars: default is the last 30 days; ranges are checked', async () => {
    const { app } = await buildTestApp(); // today is 2026-12-02 in Jakarta
    const auth = await signIn(app, 'budi');
    const res = await request(app).get('/api/v1/instruments/1/bars').set(auth).expect(200);
    expect(res.body).toMatchObject({ symbol: 'BNSA', synthetic: true, from: '2026-11-03', to: '2026-12-02' });
    expect(res.body.data.map((b) => [b.sessionDate, b.close, b.isFinal])).toEqual([['2026-12-01', '5025.00', true], ['2026-12-02', '5025.00', false]]);

    const one = await request(app).get('/api/v1/instruments/1/bars?from=2026-12-01&to=2026-12-01').set(auth).expect(200);
    expect(one.body.data).toHaveLength(1);
    const backwards = await request(app).get('/api/v1/instruments/1/bars?from=2026-12-02&to=2026-12-01').set(auth).expect(400);
    expect(backwards.body.error.details[0].issue).toBe('AFTER_TO');
    const tooLong = await request(app).get('/api/v1/instruments/1/bars?from=2025-01-01&to=2026-12-01').set(auth).expect(400);
    expect(tooLong.body.error.details[0].issue).toBe('RANGE_TOO_LONG');
    await request(app).get('/api/v1/instruments/1/bars?from=12/01/2026').set(auth).expect(400);
    expect((await request(app).get('/api/v1/instruments/77/bars').set(auth).expect(404)).body.error.code).toBe('INSTRUMENT_NOT_FOUND');
  });

  test('minute bars: only the newest day with a price; the running minute is not final; a stock without a price has none', async () => {
    const { app } = await buildTestApp(); // 03:00:10 UTC on 2026-12-02
    const auth = await signIn(app, 'budi');
    const res = await request(app).get('/api/v1/instruments/1/minute-bars').set(auth).expect(200);
    expect(res.body).toMatchObject({ instrumentId: 1, symbol: 'BNSA', synthetic: true, sessionDate: '2026-12-02' });
    expect(res.body.data).toEqual([
      { startsAt: '2026-12-02T02:59:00.000Z', open: '5000.00', high: '5050.00', low: '5000.00', close: '5025.00', isFinal: true },
      { startsAt: '2026-12-02T03:00:00.000Z', open: '5025.00', high: '5025.00', low: '5025.00', close: '5025.00', isFinal: false },
    ]);
    expect((await request(app).get('/api/v1/instruments/2/minute-bars').set(auth).expect(200)).body).toMatchObject({ sessionDate: null, data: [] });
    expect((await request(app).get('/api/v1/instruments/77/minute-bars').set(auth).expect(404)).body.error.code).toBe('INSTRUMENT_NOT_FOUND');
    await request(app).get('/api/v1/instruments/abc/minute-bars').set(auth).expect(400);
    await request(app).get('/api/v1/instruments/1/minute-bars').expect(401);
  });

  test('indices show their newest level and say when it is older than the stock prices', async () => {
    const { app } = await buildTestApp();
    const res = await request(app).get('/api/v1/market/indices').set(await signIn(app, 'budi')).expect(200);
    expect(res.body).toMatchObject({ synthetic: true, newestMarketSessionDate: '2026-12-02' });
    expect(res.body.data).toEqual([
      expect.objectContaining({ code: 'SIMCOMP', close: '7231.8000', sessionDate: '2026-03-02', isStale: true }),
      expect.objectContaining({ code: 'SIMNEW', close: null, isStale: true }),
    ]);
  });

  test('a day missing from the calendar is reported, not guessed', async () => {
    const { app, clock } = await buildTestApp();
    clock.advance(24 * 60 * 60 * 1000); // the fake calendar only has 2026-12-02
    const auth = await signIn(app, 'budi');
    const res = await request(app).get('/api/v1/market/sessions/today').set(auth).expect(503);
    expect(res.body.error.code).toBe('CALENDAR_NOT_AVAILABLE');
  });
});

describe('documents (input checks; the Oracle test covers the rest)', () => {
  test('every document route needs a signed-in user', async () => {
    const { app } = await buildTestApp();
    await request(app).get('/api/v1/accounts/11/documents').expect(401);
    await request(app).post('/api/v1/accounts/11/statements').send({ month: '2026-11' }).expect(401);
    await request(app).get('/api/v1/documents/1').expect(401);
    await request(app).get('/api/v1/documents/1/download').expect(401);
  });

  test('bad months, filters and ids are refused before any data is read', async () => {
    const { app } = await buildTestApp();
    const auth = await signIn(app, 'budi');
    for (const body of [{ month: '2026-13' }, { month: '2026-1' }, {}, { month: '2026-11', paperRunId: '101' }, { month: '2026-11', extra: true }]) {
      const res = await request(app).post('/api/v1/accounts/11/statements').set(auth).send(body).expect(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    }
    await request(app).get('/api/v1/accounts/11/documents?documentType=INVOICE').set(auth).expect(400);
    await request(app).get('/api/v1/documents/abc/download').set(auth).expect(400);
  });
});

describe('community and moderation (input checks; the Oracle test covers the rest)', () => {
  test('every community and moderation route needs a signed-in user', async () => {
    const { app } = await buildTestApp();
    await request(app).get('/api/v1/feed').expect(401);
    await request(app).put('/api/v1/me/profile').send({ handle: 'budi_x', displayName: 'Budi' }).expect(401);
    await request(app).post('/api/v1/posts').send({ body: 'x', conflictDisclosure: 'Tidak ada' }).expect(401);
    await request(app).put('/api/v1/profiles/budi_sim/follow').expect(401);
    await request(app).get('/api/v1/profiles/budi_sim/followers').expect(401);
    await request(app).get('/api/v1/profiles/budi_sim/following').expect(401);
    await request(app).post('/api/v1/posts/1/reports').send({ revisionNo: 1, reasonCode: 'SPAM' }).expect(401);
    await request(app).get('/api/v1/staff/moderation/queue').expect(401);
  });

  test('bad posts, replies, reactions and reports are refused before any data is read', async () => {
    const { app } = await buildTestApp();
    const auth = await signIn(app, 'budi');
    const post = { body: 'Analisis BNSA', conflictDisclosure: 'Tidak memiliki saham BNSA' };
    for (const body of [
      {},
      { ...post, body: '   ' }, // empty after cleaning
      { ...post, conflictDisclosure: undefined },
      { ...post, body: 'x'.repeat(3001) },
      { ...post, body: '🚀'.repeat(1001) }, // 1001 characters but 4004 bytes
      { ...post, title: 'é'.repeat(101) }, // 101 characters but 202 bytes (the column holds 200)
      { ...post, topics: ['a', 'b', 'c', 'd'] },
      { ...post, symbols: ['BNSA', 'BNSA'] },
      { ...post, symbols: ['bnsa'] },
      { ...post, status: 'PUBLISHED' },
    ]) {
      const res = await request(app).post('/api/v1/posts').set(auth).send(body).expect(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    }
    await request(app).put('/api/v1/posts/1').set(auth).send(post).expect(400); // no expectedRevisionNo
    await request(app).post('/api/v1/posts/1/replies').set(auth).send({ ...post, title: 'x' }).expect(400);
    await request(app).put('/api/v1/posts/1/reaction').set(auth).send({ type: 'LOVE' }).expect(400);
    await request(app).post('/api/v1/posts/1/reports').set(auth).send({ reasonCode: 'SPAM' }).expect(400);
    await request(app).post('/api/v1/posts/1/reports').set(auth).send({ revisionNo: 1, reasonCode: 'BORING' }).expect(400);
    await request(app).get('/api/v1/feed?scope=friends').set(auth).expect(400);
    await request(app).get('/api/v1/posts/abc').set(auth).expect(400);
    await request(app).put('/api/v1/me/profile').set(auth).send({ handle: 'budi', displayName: '' }).expect(400);
  });

  test('moderation needs the MODERATOR role: customers and ADMIN alone are refused', async () => {
    const { app } = await buildTestApp();
    expect((await request(app).get('/api/v1/staff/moderation/queue').set(await signIn(app, 'budi')).expect(403)).body.error.code).toBe('STAFF_ONLY');
    expect((await request(app).get('/api/v1/staff/moderation/queue').set(await signIn(app, 'admin')).expect(403)).body.error.code).toBe('ROLE_REQUIRED');
  });
});

describe('uploads and research (input checks; the Oracle test covers the rest)', () => {
  /** The demo admin also becomes a research publisher (the fake store only knows ADMIN). */
  async function publisherApp(configOverrides) {
    const built = await buildTestApp({ configOverrides });
    built.store.data.roleGrants.push({ userId: 3, code: 'RESEARCH_PUBLISHER', validFrom: '2026-01-01T00:00:00.000Z', expiresAt: null, revokedAt: null });
    return { ...built, staff: await signIn(built.app, 'admin') };
  }

  test('every upload and research route needs a signed-in user', async () => {
    const { app } = await buildTestApp();
    await request(app).post('/api/v1/uploads').set('Content-Type', 'image/png').send(Buffer.from('x')).expect(401);
    await request(app).get('/api/v1/uploads/1').expect(401);
    await request(app).get('/api/v1/research').expect(401);
    await request(app).get('/api/v1/research/1/versions/1/download').expect(401);
    await request(app).post('/api/v1/staff/research/uploads').set('Content-Type', 'application/pdf').send(Buffer.from('%PDF-')).expect(401);
    await request(app).get('/api/v1/staff/research/documents').expect(401);
    await request(app).get('/api/v1/posts/1/attachments/1').expect(401);
  });

  test('research tools need the RESEARCH_PUBLISHER role; uploads are off unless a scanner is configured', async () => {
    const { app } = await buildTestApp();
    const customer = await signIn(app, 'budi');
    expect((await request(app).get('/api/v1/staff/research/documents').set(customer).expect(403)).body.error.code).toBe('STAFF_ONLY');
    expect((await request(app).get('/api/v1/staff/research/documents').set(await signIn(app, 'admin')).expect(403)).body.error.code).toBe('ROLE_REQUIRED');
    // The raw body passes requireJson (no 415 UNSUPPORTED_MEDIA_TYPE) and is refused by the switch.
    const off = await request(app).post('/api/v1/uploads').set(customer).set('Content-Type', 'image/png').send(Buffer.from('x')).expect(503);
    expect(off.body.error.code).toBe('UPLOADS_DISABLED');
    // A JSON body to a normal route is still required.
    await request(app).post('/api/v1/posts').set(customer).set('Content-Type', 'image/png').send(Buffer.from('x')).expect(415);
  });

  test('types and declared sizes are refused before anything is stored', async () => {
    const { app } = await buildTestApp({ configOverrides: { UPLOADS_ENABLED: 'true', CLAMAV_HOST: '127.0.0.1', UPLOAD_IMAGE_MAX_BYTES: '2048' } });
    const customer = await signIn(app, 'budi');
    const send = (type, body) => request(app).post('/api/v1/uploads').set(customer).set('Content-Type', type).send(body);
    expect((await send('image/svg+xml', Buffer.from('<svg/>')).expect(415)).body.error.code).toBe('UNSUPPORTED_FILE_TYPE');
    expect((await send('text/html', Buffer.from('<p>')).expect(415)).body.error.code).toBe('UNSUPPORTED_FILE_TYPE');
    expect((await send('image/png', Buffer.alloc(2049)).expect(413)).body.error).toMatchObject({ code: 'FILE_TOO_LARGE', details: { maxBytes: 2048 } });
    await request(app).post('/api/v1/uploads?purpose=RESEARCH_VERSION').set(customer).set('Content-Type', 'image/png').send(Buffer.from('x')).expect(400);
  });

  test('bad research requests are refused before any data is read', async () => {
    const { app, staff } = await publisherApp();
    const doc = { title: 'Riset', publisher: 'BIONS Riset', accessClass: 'PUBLIC', licenseReference: 'SIM-LIC', documentType: 'COMPANY' };
    for (const body of [
      { ...doc, accessClass: 'SECRET' },
      { ...doc, documentType: 'RUMOUR' },
      { ...doc, canonicalUrl: 'http://insecure.example/x' }, // https only
      { ...doc, symbols: ['BNSA', 'BNSA'] },
      { ...doc, status: 'APPROVED' },
    ]) {
      expect((await request(app).post('/api/v1/staff/research/documents').set(staff).send(body).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
    }
    const author = { authorId: 1, role: 'LEAD', conflictDisclosure: 'Tidak ada.' };
    const idea = { symbol: 'BNSA', direction: 'BUY', entryLow: 4500, validFrom: '2026-12-01T00:00:00Z', validUntil: '2027-01-01T00:00:00Z', investmentHorizon: '1 bulan', riskStatement: 'Simulasi.' };
    for (const body of [
      { authors: [author] }, // no file
      { fileId: 1, authors: [] },
      { fileId: 1, authors: [{ ...author, conflictDisclosure: '' }] },
      { fileId: 1, authors: [author], tradingIdeas: [idea] }, // money as a number
      { fileId: '1', authors: [author] },
    ]) {
      expect((await request(app).post('/api/v1/staff/research/documents/1/versions').set(staff).send(body).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
    }
    const workflow = (body) => request(app).post('/api/v1/staff/research/documents/1/versions/1/workflow').set(staff).send(body);
    await workflow({ action: 'archive' }).expect(400);
    await workflow({ action: 'withdraw' }).expect(400); // needs a reason
    await workflow({ action: 'requestChanges', reason: 'short' }).expect(400);
    await workflow({ action: 'publish', scheduledPublishAt: '2027-01-01T00:00:00Z' }).expect(400); // only approve schedules
    await workflow({ action: 'approve', scheduledPublishAt: '2027-01-01 00:00' }).expect(400); // needs a zone
    await request(app).post('/api/v1/staff/research/documents/1/grants').set(staff).send({ userId: 'budi' }).expect(400);
    await request(app).patch('/api/v1/staff/research/documents/1').set(staff).send({}).expect(400);
    await request(app).get('/api/v1/research?documentType=GOSSIP').set(staff).expect(400);
  });

  test('bad attachments and research links on posts are refused', async () => {
    const { app } = await buildTestApp();
    const auth = await signIn(app, 'budi');
    const post = { body: 'Analisis BNSA', conflictDisclosure: 'Tidak memiliki saham BNSA' };
    for (const body of [
      { ...post, attachments: [1, 2, 3, 4, 5] },
      { ...post, attachments: [1, 1] },
      { ...post, attachments: ['1'] },
      { ...post, researchLinks: [{ documentId: 1, versionNo: 1, relationship: 'LIKES' }] },
      { ...post, researchLinks: [1, 2, 3, 4].map((documentId) => ({ documentId, versionNo: 1, relationship: 'SUPPORTS' })) },
      { ...post, researchLinks: [1, 1].map((documentId) => ({ documentId, versionNo: 1, relationship: 'SUPPORTS' })) },
    ]) {
      expect((await request(app).post('/api/v1/posts').set(auth).send(body).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
    }
    await request(app).get('/api/v1/posts/1/attachments/abc').set(auth).expect(400);
  });
});

describe('staff service controls', () => {
  test('customers are refused', async () => {
    const { app } = await buildTestApp();
    const res = await request(app).get('/api/v1/staff/ops/service-controls').set(await signIn(app, 'budi')).expect(403);
    expect(res.body.error.code).toBe('STAFF_ONLY');
  });

  test('staff with an active ADMIN grant see every switch', async () => {
    const { app, store } = await buildTestApp();
    store.data.serviceEvents = [{ serviceCode: 'AI', action: 'DISABLE', effectiveAt: '2026-12-01T00:00:00.000Z', expiresAt: null, reason: 'incident' }];
    const res = await request(app).get('/api/v1/staff/ops/service-controls').set(await signIn(app, 'admin')).expect(200);
    expect(res.body.data).toHaveLength(6);
    expect(res.body.data.find((s) => s.serviceCode === 'AI')).toMatchObject({ enabled: false });
    expect(res.body.data.find((s) => s.serviceCode === 'ORDER_SUBMISSION')).toMatchObject({ enabled: true, lastChange: null });
  });

  test('an expired or revoked grant stops working at once', async () => {
    const { app, store } = await buildTestApp();
    const auth = await signIn(app, 'admin');
    const [grant] = store.data.roleGrants;
    for (const ended of [{ expiresAt: '2026-12-02T03:00:00.000Z' }, { expiresAt: null, revokedAt: '2026-12-02T03:00:00.000Z' }]) {
      Object.assign(grant, ended);
      const res = await request(app).get('/api/v1/staff/ops/service-controls').set(auth).expect(403);
      expect(res.body.error.code).toBe('ROLE_REQUIRED');
    }
  });

  test('staff switch a service off with a reason; the change is audited with the request id', async () => {
    const { app, store } = await buildTestApp();
    const res = await request(app)
      .put('/api/v1/staff/ops/service-controls/ORDER_SUBMISSION')
      .set(await signIn(app, 'admin'))
      .send({ action: 'DISABLE', reason: 'Incident 7: quotes are stale', expiresAt: '2026-12-02T05:00:00Z' })
      .expect(200);
    expect(res.body).toMatchObject({ environment: 'TEST', serviceCode: 'ORDER_SUBMISSION', enabled: false, lastChange: { action: 'DISABLE' } });
    expect(serviceAudits(store)).toEqual([
      expect.objectContaining({
        actorUserId: 3,
        action: 'SERVICE_CONTROL_CHANGED',
        resourceKey: 'TEST:ORDER_SUBMISSION',
        correlationId: res.headers['x-request-id'],
        metadata: expect.objectContaining({ enabledBefore: true, action: 'DISABLE', reason: 'Incident 7: quotes are stale' }),
      }),
    ]);
    const list = await request(app).get('/api/v1/staff/ops/service-controls').set(await signIn(app, 'admin')).expect(200);
    expect(list.body.data.find((s) => s.serviceCode === 'ORDER_SUBMISSION')).toMatchObject({ enabled: false });
  });

  test('a change needs a known service, a real reason and a future end time only for DISABLE', async () => {
    const { app, store } = await buildTestApp();
    const auth = await signIn(app, 'admin');
    const put = (code, body) => request(app).put(`/api/v1/staff/ops/service-controls/${code}`).set(auth).send(body);
    expect((await put('COFFEE', { action: 'DISABLE', reason: 'Out of coffee beans' }).expect(400)).body.error.details[0].field).toBe('serviceCode');
    expect((await put('AI', { action: 'DISABLE', reason: 'short' }).expect(400)).body.error.details[0].field).toBe('reason');
    expect((await put('AI', { action: 'ENABLE', reason: 'Back after the incident', expiresAt: '2026-12-03T00:00:00Z' }).expect(400)).body.error.details[0].issue).toBe('ONLY_FOR_DISABLE');
    expect((await put('AI', { action: 'DISABLE', reason: 'Provider is down again', expiresAt: '2026-12-01T00:00:00Z' }).expect(400)).body.error.details[0].issue).toBe('NOT_IN_FUTURE');
    expect((await put('AI', { action: 'DISABLE', reason: 'Provider is down again', role: 'ADMIN' }).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
    expect(store.data.serviceEvents).toHaveLength(0);
    expect(serviceAudits(store)).toHaveLength(0);
  });

  test('the team that runs a service may switch it, but no other service', async () => {
    // Before the fix only SECURITY_OPS and ADMIN could, so the trading operator who saw a stale
    // feed first could not pause MARKET_DATA or ORDER_SUBMISSION.
    const { app, store } = await buildTestApp();
    const auth = await signIn(app, 'admin');
    const put = (code) => request(app).put(`/api/v1/staff/ops/service-controls/${code}`).set(auth).send({ action: 'DISABLE', reason: 'Incident 9: drill for this test' });
    store.data.roleGrants[0].code = 'TRADING_OPS';
    await request(app).get('/api/v1/staff/ops/service-controls').set(auth).expect(200);
    for (const code of ['ORDER_SUBMISSION', 'SIMULATED_TRANSFERS', 'MARKET_DATA']) await put(code).expect(200);
    for (const code of ['AI', 'COMMUNITY_POSTING', 'UPLOADS']) {
      expect((await put(code).expect(403)).body.error).toMatchObject({ code: 'ROLE_REQUIRED', message: expect.stringContaining('SECURITY_OPS, ADMIN') });
    }
    store.data.roleGrants[0].code = 'AI_OPS';
    await put('AI').expect(200);
    expect((await put('MARKET_DATA').expect(403)).body.error.code).toBe('ROLE_REQUIRED');
    store.data.roleGrants[0].code = 'SECURITY_OPS';
    for (const code of ['COMMUNITY_POSTING', 'UPLOADS', 'ORDER_SUBMISSION']) await put(code).expect(200);
    store.data.roleGrants[0].code = 'MODERATOR';
    expect((await put('COMMUNITY_POSTING').expect(403)).body.error.code).toBe('ROLE_REQUIRED');
    expect(serviceAudits(store)).toHaveLength(7);
  });

  test('customers cannot change a switch', async () => {
    const { app } = await buildTestApp();
    const res = await request(app).put('/api/v1/staff/ops/service-controls/AI').set(await signIn(app, 'budi')).send({ action: 'DISABLE', reason: 'I do not like AI' }).expect(403);
    expect(res.body.error.code).toBe('STAFF_ONLY');
  });

  test('the ops status page shows backlogs and raises attention only when something waits too long', async () => {
    const { app, store } = await buildTestApp(); // now = 2026-12-02T03:00:10Z
    const auth = await signIn(app, 'admin');
    const calm = await request(app).get('/api/v1/staff/ops/status').set(auth).expect(200);
    expect(calm.body).toMatchObject({ environment: 'TEST', attention: [], attentionAfterSeconds: 300, validation: { violations: 0 }, market: { newestQuoteAgeSeconds: 10 } });

    const backlogs = store.data.opsBacklogs;
    backlogs.outbox = { due: 4, oldestDueAt: '2026-12-02T02:50:00.000Z', expiredClaims: 1, dead: 2 }; // 10 min waiting
    backlogs.settlements = { overdue: 1, oldestDueAt: '2026-12-02T02:59:00.000Z' }; // only 70 s late: no alert yet
    backlogs.unknownOrders = { count: 1, oldestSince: '2026-12-02T02:00:00.000Z' };
    backlogs.documents = { pending: 2, oldestPendingAt: '2026-12-02T02:40:00.000Z', failed: 1 };
    backlogs.email = { queued: 3, oldestQueuedAt: '2026-12-02T02:40:00.000Z' }; // 20 min: still inside the retry window
    backlogs.scans = { pending: 1, oldestPendingAt: '2026-12-02T02:00:00.000Z', failed: 0 };
    store.data.validationViolations = 3;
    const busy = await request(app).get('/api/v1/staff/ops/status').set(auth).expect(200);
    expect(busy.body.attention).toEqual([
      'OUTBOX_DEAD', 'OUTBOX_BACKLOG', 'OUTBOX_EXPIRED_CLAIMS', 'UNKNOWN_ORDERS',
      'DOCUMENTS_BACKLOG', 'DOCUMENTS_FAILED', 'SCAN_BACKLOG', 'DATA_VIOLATIONS',
    ]);
    expect(busy.body.documents).toMatchObject({ pending: 2, failed: 1, oldestPendingAgeSeconds: 1210 });
    expect(busy.body.email).toMatchObject({ queued: 3, oldestQueuedAgeSeconds: 1210 });
    expect(busy.body.scans).toMatchObject({ pending: 1, oldestPendingAgeSeconds: 3610 });
    expect(busy.body.outbox.oldestDueAgeSeconds).toBe(610);
    expect(busy.body.settlements.oldestDueAgeSeconds).toBe(70);
  });

  test('customers cannot see the ops status page', async () => {
    const { app } = await buildTestApp();
    const res = await request(app).get('/api/v1/staff/ops/status').set(await signIn(app, 'budi')).expect(403);
    expect(res.body.error.code).toBe('STAFF_ONLY');
  });

  test('a staff session without a finished code step (e.g. from before slice E1) cannot use staff tools', async () => {
    const { app, store } = await buildTestApp();
    const auth = await signIn(app, 'admin');
    for (const session of store.data.sessions) session.mfaVerifiedAt = null;
    const res = await request(app).get('/api/v1/staff/ops/service-controls').set(auth).expect(403);
    expect(res.body.error.code).toBe('MFA_REQUIRED');
  });
});
