/**
 * Slice C2 against real Oracle: trade confirmations and monthly statements, end to end.
 *
 *   buy -> fill -> outbox event -> confirmation requested (once, however often it is delivered)
 *       -> worker renders the PDF -> GENERATED with its SHA-256 -> DOCUMENT_READY notification
 *       -> the owner downloads it; another customer gets 404 for everything
 *   month over -> the owner asks for the statement (202, then 200 for the same month) -> PDF
 *
 * Acceptance cases: DOC-01 (fees in a document are the sum of the saved fee lines, and a repeated
 * request makes no second document), AUTH-03 (another user's account or document is "not found").
 *
 * Time and data: like worker.test.js, the test moves a shared test clock through a trading day of
 * market dataset 2 and runs the order jobs only for its own account. It uses a day from 20 to 28
 * December 2027, which no other test file uses; later days have no T+2 settlement day in the
 * calendar (it ends in 2027), so a buy there is refused with SETTLEMENT_CALENDAR_MISSING. Files go to a temporary folder that is removed at the end.
 */
import { mkdtemp, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { documentsRepository } from '../../src/modules/documents/documents.repository.js';
import { CLAIM_SECONDS } from '../../src/modules/documents/documents.rules.js';
import { filesRepository } from '../../src/modules/files/files.repository.js';
import { createOrphanFileService } from '../../src/modules/files/orphanFiles.service.js';
import { formatDecimal } from '../../src/modules/notification/notification.rules.js';
import { auditRepository } from '../../src/modules/ops/audit.repository.js';
import { marketDataRepository } from '../../src/modules/market/marketData.repository.js';
import { createFixedClock } from '../../src/shared/clock.js';
import { createFileStorage } from '../../src/shared/fileStorage.js';
import { addSeconds } from '../../src/shared/time.js';
import { createOutboxHandlers, createWorkerJobs, runJobsOnce } from '../../src/workerJobs.js';
import { apiClient, createOracleTestApp, describeOracle, newCustomer, openPaperAccount } from '../helpers/oracleTestApp.js';
import { signIn as signInWithCode } from '../helpers/signIn.js';
import { pageTexts } from '../helpers/pdfText.js';

const BNSA = 1;
const DATASET = '2';

/** Reads a download stream into one Buffer (tests only). */
const readAll = async (stream) => Buffer.concat(await stream.toArray());

describeOracle('Slice C2 documents on Oracle', () => {
  const clock = createFixedClock('2026-12-02T00:00:00.000Z');
  let app;
  let db;
  let close;
  let config;
  let logger;
  let services;
  let storageDir;
  let owner; // { username, password, accessToken }
  let api;
  let stranger; // a second customer with an account of their own
  let accountId;
  let runId;
  let day;
  let jobs;
  let handlers;
  let orderId;
  let confirmationId;
  let statementId;

  const signIn = async (who) => {
    const login = await signInWithCode(app, { username: who.username, password: who.password });
    return apiClient(app, login.body.accessToken);
  };
  /** Moves the test clock, then signs in again (access tokens only live 15 minutes). */
  const at = async (iso) => {
    clock.advance(new Date(iso).getTime() - clock.now().getTime());
    if (owner) api = await signIn(owner);
  };
  const phaseStart = (code) => day.phases.find((p) => p.phaseCode === code).startsAt;
  const money = (minor) => `${minor / 100n}.${String(minor % 100n).padStart(2, '0')}`;

  /** Runs the outbox handlers for this account's events (what the dispatcher does, without its lease). */
  async function deliverEvents(eventTypes) {
    const events = await db.withConnection((c) =>
      c.execute(
        `SELECT event_type, dedupe_key, payload FROM bns_outbox_event
          WHERE JSON_VALUE(payload, '$.accountId') = :accountId ORDER BY outbox_event_id`,
        { accountId: String(accountId) },
      ),
    );
    const results = [];
    for (const row of events.rows.filter((r) => eventTypes.includes(r.EVENT_TYPE))) {
      results.push(await handlers[row.EVENT_TYPE]({ eventType: row.EVENT_TYPE, dedupeKey: row.DEDUPE_KEY, payload: JSON.parse(row.PAYLOAD) }));
    }
    return results;
  }

  /** Lets the document job work until the given document has left PENDING (other old rows may come first). */
  async function generateUntilDone(documentId) {
    for (let i = 0; i < 25; i += 1) {
      const document = await services.documents.getDocument({ userId: owner.userId, documentId });
      if (document.status !== 'PENDING') return document;
      if ((await services.documents.generateNext()) === null) break;
    }
    return services.documents.getDocument({ userId: owner.userId, documentId });
  }

  beforeAll(async () => {
    storageDir = await mkdtemp(join(tmpdir(), 'bions-docs-'));
    ({ app, db, close, config, logger, services } = await createOracleTestApp({ envOverrides: { MARKET_DATASET_ID: DATASET, FILE_STORAGE_DIR: storageDir }, clock }));
    day = await db.withConnection(async (connection) => {
      const days = await connection.execute(
        `SELECT session_id, TO_CHAR(session_date, 'YYYY-MM-DD') AS d FROM bns_trading_session
          WHERE venue_id = 1 AND opens_at IS NOT NULL AND session_date BETWEEN DATE '2027-12-20' AND DATE '2027-12-28'
          ORDER BY session_date`,
      );
      const chosen = days.rows[Math.floor(Math.random() * days.rows.length)];
      const phases = await connection.execute(
        `SELECT phase_code, TO_CHAR(starts_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS starts_at FROM bns_session_phase WHERE session_id = :sessionId ORDER BY sequence_no`,
        { sessionId: chosen.SESSION_ID },
      );
      return { sessionId: Number(chosen.SESSION_ID), sessionDate: chosen.D, phases: phases.rows.map((r) => ({ phaseCode: r.PHASE_CODE, startsAt: r.STARTS_AT })) };
    });

    await at(phaseStart('PRE_OPENING'));
    owner = await newCustomer(app);
    api = apiClient(app, owner.accessToken);
    const opened = await openPaperAccount(api);
    accountId = opened.accountId;
    runId = opened.activeRun.paperRunId;

    const other = await newCustomer(app);
    stranger = { ...other, api: apiClient(app, other.accessToken) };
    await openPaperAccount(stranger.api);

    // The same handlers and generation service the worker uses, on this test's clock and storage.
    jobs = createWorkerJobs({ config, db, clock, logger, onlyAccountId: accountId }).filter((job) => !['outbox_dispatcher', 'document_generation', 'data_check'].includes(job.name));
    handlers = createOutboxHandlers({ db, clock, documents: services.documents });
  });

  afterAll(async () => {
    await close?.();
    if (storageDir) await rm(storageDir, { recursive: true, force: true });
  });

  test('a filled buy gets one trade confirmation, however often its event is delivered (DOC-01)', async () => {
    await runJobsOnce(jobs, logger); // pre-opening: the day's reference price and limits
    const bar = await db.withConnection((c) => marketDataRepository.findDailyBar(c, { instrumentId: BNSA, datasetId: Number(DATASET), sessionId: day.sessionId }));
    const placed = await api
      .post('/api/v1/orders', { accountId, paperRunId: runId, instrumentId: BNSA, side: 'BUY', orderType: 'LIMIT', timeInForce: 'DAY', quantity: 200, limitPrice: money(bar.upperMinor) })
      .expect(201);
    orderId = placed.body.orderId;

    await at(addSeconds(new Date(phaseStart('SESSION_1')), 1).toISOString());
    await runJobsOnce(jobs, logger);
    expect((await api.get(`/api/v1/orders/${orderId}`).expect(200)).body.status).toBe('FILLED');

    const first = await deliverEvents(['order.filled']);
    expect(first.map((r) => r.confirmation.requested)).toContain(true);
    // At-least-once delivery: the same events again make no second document.
    const again = await deliverEvents(['order.filled']);
    expect(again.every((r) => r.confirmation.requested === false && r.confirmation.reason === 'DUPLICATE')).toBe(true);

    const list = await api.get(`/api/v1/accounts/${accountId}/documents?documentType=TRADE_CONFIRMATION`).expect(200);
    expect(list.body.total).toBe(1);
    expect(list.body.data[0]).toMatchObject({ orderId, status: 'PENDING', versionNo: 1, isSimulated: true, downloadPath: null, sha256: null });
    confirmationId = list.body.data[0].documentId;

    const notReady = await api.get(`/api/v1/documents/${confirmationId}/download`).expect(409);
    expect(notReady.body.error.code).toBe('DOCUMENT_NOT_READY');
  });

  test('the worker renders it; the download is the PDF with the saved fee total and SHA-256', async () => {
    const document = await generateUntilDone(confirmationId);
    expect(document).toMatchObject({ status: 'GENERATED', downloadPath: `/api/v1/documents/${confirmationId}/download` });
    expect(document.sha256).toMatch(/^[0-9a-f]{64}$/);

    const res = await api.get(`/api/v1/documents/${confirmationId}/download`).buffer(true).parse((r, done) => {
      const parts = [];
      r.on('data', (chunk) => parts.push(chunk));
      r.on('end', () => done(null, Buffer.concat(parts)));
    }).expect(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toBe(`attachment; filename="BIONS-SIM-confirmation-order${orderId}-v1.pdf"`);
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-document-sha256']).toBe(document.sha256);
    // Streamed with a known size: the header matches the bytes that arrived.
    expect(Number(res.headers['content-length'])).toBe(res.body.length);

    // DOC-01: the fee total printed is exactly the sum of the saved fee lines of the order's fills.
    const fees = await db.withConnection((c) =>
      c.execute(
        `SELECT TO_CHAR(NVL(SUM(c.amount), 0), 'FM999999999999990.00') AS total
           FROM bns_fill_charge c JOIN bns_execution_fill f ON f.fill_id = c.fill_id
          WHERE f.order_id = :orderId`,
        { orderId },
      ),
    );
    const text = pageTexts(res.body).join('\n');
    expect(text).toContain('SIMULASI - BUKAN DOKUMEN EFEK RESMI');
    expect(text).toContain(formatDecimal(fees.rows[0].TOTAL, 'id'));
    expect(Number(fees.rows[0].TOTAL)).toBeGreaterThan(0);
  });

  test('a finished document becomes a DOCUMENT_READY notification, once', async () => {
    await deliverEvents(['document.ready']);
    await deliverEvents(['document.ready']);
    const inbox = await api.get('/api/v1/notifications').expect(200);
    const ready = inbox.body.data.filter((n) => n.type === 'DOCUMENT_READY');
    expect(ready).toHaveLength(1);
    expect(ready[0].deepLink).toBe(`/documents/${confirmationId}`);
  });

  test('another customer cannot see, download or ask for my documents (AUTH-03)', async () => {
    stranger.api = await signIn(stranger);
    for (const path of [`/api/v1/documents/${confirmationId}`, `/api/v1/documents/${confirmationId}/download`]) {
      const res = await stranger.api.get(path).expect(404);
      expect(res.body.error.code).toBe('DOCUMENT_NOT_FOUND');
    }
    expect((await stranger.api.get(`/api/v1/accounts/${accountId}/documents`).expect(404)).body.error.code).toBe('ACCOUNT_NOT_FOUND');
    expect((await stranger.api.post(`/api/v1/accounts/${accountId}/statements`, { month: '2027-11' }).expect(404)).body.error.code).toBe('ACCOUNT_NOT_FOUND');
  });

  test('a statement waits for the end of the month, then is made once', async () => {
    const month = day.sessionDate.slice(0, 7);
    const early = await api.post(`/api/v1/accounts/${accountId}/statements`, { month }).expect(409);
    expect(early.body.error).toMatchObject({ code: 'PERIOD_NOT_FINISHED', details: { availableFrom: '2027-12-31T17:00:00.000Z' } });
    await api.post(`/api/v1/accounts/${accountId}/statements`, { month: '2027-13' }).expect(400);
    // Before the fix "0050-01" passed the "was the run active?" check (its end date "50-01-31"
    // sorted after the run's start), so thousands of empty statements could be queued.
    for (const ancient of ['0050-01', '0999-12', '1999-12']) {
      await api.post(`/api/v1/accounts/${accountId}/statements`, { month: ancient }).expect(400);
    }

    await at('2027-12-31T17:00:00.000Z'); // 00:00 WIB on 1 January 2028
    const before = await api.post(`/api/v1/accounts/${accountId}/statements`, { month: '2027-11' }).expect(409);
    expect(before.body.error.code).toBe('PERIOD_OUTSIDE_RUN');

    const created = await api.post(`/api/v1/accounts/${accountId}/statements`, { month }).expect(202);
    statementId = created.body.documentId;
    expect(created.headers.location).toBe(`/api/v1/documents/${statementId}`);
    expect(created.body).toMatchObject({ documentType: 'MONTHLY_STATEMENT', paperRunId: runId, status: 'PENDING', period: { month, start: `${month}-01`, end: `${month}-31` } });
    const repeated = await api.post(`/api/v1/accounts/${accountId}/statements`, { month, paperRunId: runId }).expect(200);
    expect(repeated.body.documentId).toBe(statementId);

    // Another worker claimed it a moment ago (STARTED, no outcome yet): it is left alone, so it is
    // never made twice at the same time and no lock is held while that worker renders.
    const claimedAt = clock.now().toISOString();
    await db.withTransaction((c) => documentsRepository.addEvent(c, { documentId: statementId, attemptNo: 1, eventType: 'STARTED', occurredAt: claimedAt }));
    for (let i = 0; i < 10 && (await services.documents.generateNext()) !== null; i += 1);
    expect((await services.documents.getDocument({ userId: owner.userId, documentId: statementId })).status).toBe('PENDING');
    // That claim runs out: the next worker takes it as attempt 2, and the first worker, if it
    // comes back late, can no longer mark it as made (the finish is fenced by the attempt).
    await at(addSeconds(clock.now(), CLAIM_SECONDS + 1).toISOString());
    const document = await generateUntilDone(statementId);
    expect(document.status).toBe('GENERATED');
    const late = await db.withTransaction((c) =>
      documentsRepository.markGenerated(c, { documentId: statementId, storageKey: 'documents/late.pdf', sha256: '0'.repeat(64), attemptNo: 1 }),
    );
    expect(late).toBe(false);
    const attempts = await db.withConnection((c) =>
      c.execute('SELECT attempt_no, event_type FROM bns_document_generation_event WHERE generated_document_id = :id AND event_type <> \'REQUESTED\' ORDER BY attempt_no, event_type', { id: statementId }),
    );
    expect(attempts.rows.map((r) => `${r.ATTEMPT_NO}:${r.EVENT_TYPE}`)).toEqual(['1:STARTED', '2:STARTED', '2:SUCCEEDED']);
    const file = await services.documents.download({ userId: owner.userId, documentId: statementId });
    expect(file.fileName).toBe(`BIONS-SIM-statement-${month}-run${runId}-v1.pdf`);
    const text = pageTexts(await readAll(file.stream)).join('\n');
    expect(text).toContain('Modal awal simulasi');
    expect(text).toContain('BNSA');

    const list = await api.get(`/api/v1/accounts/${accountId}/documents`).expect(200);
    expect(list.body.data.map((d) => d.documentId)).toEqual([statementId, confirmationId]); // newest first
  });

  test('a PDF left by a crash (no row) is removed after the grace time; files with a row stay', async () => {
    const storage = createFileStorage({ root: storageDir });
    const pathOf = (key) => join(storageDir, ...key.split('/'));
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 3600 * 1000);
    // What a crash between storage.put and COMMIT leaves behind: a file without a row.
    const orphan = storage.newKey('documents', 'pdf');
    await storage.put(orphan, Buffer.from('%PDF-1.7 left by a crash'));
    await utimes(pathOf(orphan), twoDaysAgo, twoDaysAgo);
    const fresh = storage.newKey('documents', 'pdf'); // its transaction could still be running
    await storage.put(fresh, Buffer.from('%PDF-1.7 in progress'));
    // The confirmation made earlier in this suite has a row; make its file old as well.
    const kept = await db.withConnection(async (c) =>
      (await c.execute('SELECT storage_key FROM bns_generated_document WHERE generated_document_id = :id', { id: confirmationId })).rows[0].STORAGE_KEY,
    );
    await utimes(pathOf(kept), twoDaysAgo, twoDaysAgo);

    const orphans = createOrphanFileService({ db, storage, repository: filesRepository, auditRepository, clock, logger, graceHours: 24 });
    const result = await orphans.sweep();
    expect(result.removed).toEqual([orphan]);
    expect(await storage.head(orphan)).toBeNull();
    expect(await storage.head(kept)).not.toBeNull();
    expect(await storage.head(fresh)).not.toBeNull();
    expect((await readAll((await services.documents.download({ userId: owner.userId, documentId: confirmationId })).stream)).length).toBeGreaterThan(0);

    const audit = await db.withConnection(async (c) =>
      (
        await c.execute(
          `SELECT actor_user_id, resource_type, metadata_redacted FROM bns_audit_event
            WHERE action = 'ORPHAN_FILES_REMOVED' AND correlation_id = :id AND metadata_redacted LIKE :key`,
          // The test clock gives the same time on every run, and TEST keeps old rows: match this run's key.
          { id: `orphan-sweep:${clock.now().toISOString()}`, key: `%${orphan}%` },
        )
      ).rows,
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ ACTOR_USER_ID: null, RESOURCE_TYPE: 'file_storage' });
    expect(JSON.parse(audit[0].METADATA_REDACTED)).toEqual({ removed: 1, graceHours: 24, keys: [orphan], moreKeys: 0 });
  });
});
