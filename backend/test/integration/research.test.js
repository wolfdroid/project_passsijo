/**
 * Slice D2 on Oracle: controlled uploads (FILE-01) and published research.
 *
 *   - an upload is stored in quarantine (PENDING) and scanned by the real ClamAV (CLAMAV_HOST);
 *     only CLEAN files can be published or downloaded
 *   - a threat is BLOCKED and deleted; a wrong type, an oversized file and a customer uploading
 *     research are refused before anything is stored
 *   - the research workflow with four eyes, scheduled publishing, superseding and withdrawing
 *   - who can read: ENTITLED needs an active grant, INTERNAL is staff only
 *   - lessons for the assistant: an official source, a second person, and used only while published
 *
 * Needs PASSSIJO_TEST (see oracleTestApp.js) and ClamAV (README: "ClamAV"). Without CLAMAV_HOST
 * the tests that need a scanner are skipped.
 */
import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { filesRepository } from '../../src/modules/files/files.repository.js';
import { createReadiness } from '../../src/modules/health/health.routes.js';
import { createStaffProvisioning } from '../../src/modules/identity/staffProvisioning.js';
import { auditRepository } from '../../src/modules/ops/audit.repository.js';
import { createServices } from '../../src/services.js';
import { systemClock } from '../../src/shared/clock.js';
import { createFileStorage } from '../../src/shared/fileStorage.js';
import { createSilentLogger } from '../../src/shared/logger.js';
import { toDbTimestamp } from '../../src/shared/time.js';
import { apiClient, createOracleTestApp, describeOracle, newCustomer, scannerTest } from '../helpers/oracleTestApp.js';
import { signIn } from '../helpers/signIn.js';

const provisionStaffUser = createStaffProvisioning({ auditRepository });

/** A tiny but real PDF header; `marker` makes every file different. */
const pdf = (marker) => Buffer.from(`%PDF-1.4\n% BIONS test ${marker}\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n`, 'latin1');
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
// The EICAR test string (harmless; every scanner reports it). Built here so no file in the repo holds it.
const EICAR = Buffer.from(`X5O!P%@AP[4${String.fromCharCode(92)}PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*`, 'latin1');
const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describeOracle('Slice D2 uploads and research on Oracle', () => {
  let app;
  let db;
  let close;
  let services;
  let config;
  let analyst; // research publisher A (writes and submits)
  let editor; // research publisher B (the second pair of eyes)
  let authorId;

  async function publisher(label, role = 'RESEARCH_PUBLISHER') {
    const username = `it.${label}.${Date.now().toString(36)}`;
    const password = `publisher-${randomUUID()}`;
    const passwordHash = await services.passwords.hash(password);
    await db.withTransaction((c) =>
      provisionStaffUser(c, {
        username,
        email: `${username}@it.bions.test`,
        passwordHash,
        roleCodes: [role],
        reason: `Integration test ${role}`,
        now: toDbTimestamp(new Date()),
        correlationId: `it-${username}`,
        operator: 'jest',
      }),
    );
    const login = await signIn(app, { username, password });
    return { userId: login.body.user.userId, token: login.body.accessToken, api: apiClient(app, login.body.accessToken) };
  }

  /** Raw-body upload, as the mobile app sends it. */
  const upload = (token, path, contentType, body) =>
    request(app).post(path).set('Authorization', `Bearer ${token}`).set('Content-Type', contentType).send(body);

  /** Runs the scan job until this file has a result (other PENDING files may be scanned first). */
  async function scanUntilDone(fileId) {
    for (let i = 0; i < 30; i += 1) {
      const file = await db.withConnection((c) => filesRepository.findFile(c, fileId));
      if (file.status !== 'PENDING' || file.scanAttempts > 0) return file;
      if (!(await services.files.scanNext())) await sleep(200);
    }
    throw new Error(`file ${fileId} was not scanned`);
  }

  /** Uploads a PDF as research publisher, waits for the scan, returns the file id. */
  async function cleanResearchPdf(who, marker) {
    const res = await upload(who.token, '/api/v1/staff/research/uploads', 'application/pdf', pdf(marker)).expect(202);
    expect(res.body).toMatchObject({ status: 'PENDING', purpose: 'RESEARCH_VERSION' });
    expect((await scanUntilDone(res.body.fileId)).status).toBe('CLEAN');
    return res.body.fileId;
  }

  const workflow = (who, documentId, versionNo, body) =>
    who.api.post(`/api/v1/staff/research/documents/${documentId}/versions/${versionNo}/workflow`, body);


  beforeAll(async () => {
    ({ app, db, close, services, config } = await createOracleTestApp({ envOverrides: { LOGIN_RATE_LIMIT_PER_15_MIN: '1000', UPLOADS_PER_HOUR: '1000' } }));
    analyst = await publisher('analyst');
    editor = await publisher('editor');
    const created = await analyst.api
      .post('/api/v1/staff/research/authors', { displayName: 'Analis Uji', organization: 'BIONS Riset (uji)', authorType: 'INTERNAL_ANALYST' })
      .expect(201);
    authorId = created.body.authorId;
  });

  afterAll(async () => {
    await close?.();
  });

  scannerTest('FILE-01: quarantine, scan with ClamAV, then only a CLEAN file is usable', async () => {
    const content = pdf('file-01');
    const res = await upload(analyst.token, '/api/v1/staff/research/uploads', 'application/pdf', content).expect(202);
    expect(res.headers.location).toBe(`/api/v1/uploads/${res.body.fileId}`);
    expect(res.body).toMatchObject({ status: 'PENDING', sizeBytes: content.length, sha256: sha256(content) });

    const scanned = await scanUntilDone(res.body.fileId);
    expect(scanned).toMatchObject({ status: 'CLEAN', scanResult: null });
    expect(scanned.scanner).toMatch(/^ClamAV /);
    expect((await analyst.api.get(`/api/v1/uploads/${res.body.fileId}`).expect(200)).body.status).toBe('CLEAN');
    // Another user cannot even see that the file exists.
    expect((await editor.api.get(`/api/v1/uploads/${res.body.fileId}`).expect(404)).body.error.code).toBe('FILE_NOT_FOUND');
  });

  scannerTest('FILE-01: a threat is BLOCKED, deleted from storage and cannot be used', async () => {
    // A real upload of EICAR is refused earlier (its bytes are no PDF, see the next test), so the
    // file is put into quarantine directly, as if it had passed the type check.
    const storage = createFileStorage({ root: config.storage.root });
    const storageKey = storage.newKey('uploads', 'pdf');
    await storage.put(storageKey, EICAR);
    const fileId = await db.withTransaction((c) =>
      filesRepository.insertFile(c, {
        purpose: 'RESEARCH_VERSION',
        userId: analyst.userId,
        storageKey,
        declaredType: 'application/pdf',
        detectedType: 'application/pdf',
        sizeBytes: EICAR.length,
        sha256: sha256(EICAR),
        createdAt: toDbTimestamp(new Date()),
      }),
    );

    const scanned = await scanUntilDone(fileId);
    expect(scanned).toMatchObject({ status: 'BLOCKED', scanResult: 'Eicar-Test-Signature', purgeReason: 'BLOCKED' });
    expect(scanned.purgedAt).not.toBeNull();
    await expect(storage.read(storageKey)).rejects.toMatchObject({ code: 'ENOENT' });

    const doc = await analyst.api
      .post('/api/v1/staff/research/documents', {
        title: 'Uji file terblokir',
        publisher: 'BIONS Riset',
        accessClass: 'PUBLIC',
        licenseReference: 'SIM-LIC-TEST',
        documentType: 'MARKET_BRIEF',
      })
      .expect(201);
    const refused = await analyst.api
      .post(`/api/v1/staff/research/documents/${doc.body.documentId}/versions`, {
        fileId,
        authors: [{ authorId, role: 'LEAD', conflictDisclosure: 'Tidak ada.' }],
      })
      .expect(409);
    expect(refused.body.error.code).toBe('FILE_NOT_USABLE');
  });

  test('uploads are refused before storing: wrong type, mismatching bytes, too large, wrong user', async () => {
    const smallConfig = loadConfig({ ...process.env, UPLOAD_PDF_MAX_BYTES: '2048' });
    const logger = createSilentLogger();
    const readiness = createReadiness();
    readiness.setReady(true);
    const customer = await newCustomer(app, { acceptTerms: false });
    // A customer cannot upload research; a publisher cannot upload post attachments.
    expect((await upload(customer.accessToken, '/api/v1/staff/research/uploads', 'application/pdf', pdf('x')).expect(403)).body.error.code).toBe(
      'STAFF_ONLY',
    );
    expect((await upload(analyst.token, '/api/v1/uploads', 'image/png', png).expect(403)).body.error.code).toBe('CUSTOMERS_ONLY');
    // Type not allowed for research, and bytes that do not match the declared type (EICAR included).
    expect((await upload(analyst.token, '/api/v1/staff/research/uploads', 'image/png', png).expect(415)).body.error.code).toBe('UNSUPPORTED_FILE_TYPE');
    expect((await upload(analyst.token, '/api/v1/staff/research/uploads', 'application/pdf', png).expect(415)).body.error.code).toBe('FILE_TYPE_MISMATCH');
    expect((await upload(analyst.token, '/api/v1/staff/research/uploads', 'application/pdf', EICAR).expect(415)).body.error.code).toBe(
      'FILE_TYPE_MISMATCH',
    );
    // Too large: refused from the Content-Length before reading the body. A small limit keeps the
    // body inside the socket buffer, so the client reads the 413 instead of a reset connection.
    const small = createApp({ config: smallConfig, logger, db, readiness, services: createServices({ config: smallConfig, db, clock: systemClock, logger }) });
    const big = Buffer.concat([pdf('big'), Buffer.alloc(2048)]);
    const tooLarge = await request(small)
      .post('/api/v1/staff/research/uploads')
      .set('Authorization', `Bearer ${analyst.token}`)
      .set('Content-Type', 'application/pdf')
      .send(big)
      .expect(413);
    expect(tooLarge.body.error).toMatchObject({ code: 'FILE_TOO_LARGE', details: { maxBytes: 2048 } });
  });

  scannerTest('research workflow: four eyes, publish, grants, schedule, supersede, withdraw', async () => {
    const customer = await newCustomer(app, { acceptTerms: false });
    const reader = apiClient(app, customer.accessToken);

    // 1. An ENTITLED document with a first version.
    const doc = await analyst.api
      .post('/api/v1/staff/research/documents', {
        title: `Riset BNSA ${Date.now()}`,
        publisher: 'BIONS Riset',
        accessClass: 'ENTITLED',
        licenseReference: 'SIM-LIC-TEST',
        documentType: 'TRADING_IDEA',
        symbols: ['BNSA'],
      })
      .expect(201);
    const documentId = doc.body.documentId;
    expect(doc.body).toMatchObject({ status: 'DRAFT', symbols: ['BNSA'], versions: [] });

    const v1Content = pdf(`v1-${documentId}`);
    const v1Upload = await upload(analyst.token, '/api/v1/staff/research/uploads', 'application/pdf', v1Content).expect(202);
    const idea = {
      symbol: 'BNSA',
      direction: 'BUY',
      entryLow: '4500.00',
      entryHigh: '4600.00',
      targetPrice: '5200.00',
      stopPrice: '4300.00',
      validFrom: '2026-12-01T00:00:00Z',
      validUntil: '2027-03-01T00:00:00Z',
      investmentHorizon: '3 bulan',
      riskStatement: 'Simulasi; harga bisa turun.',
    };
    const authors = [{ authorId, role: 'LEAD', conflictDisclosure: 'Tidak memiliki saham BNSA.' }];
    // Ideas are checked like the database does: for BUY the stop must be below the entry.
    const badIdea = await analyst.api
      .post(`/api/v1/staff/research/documents/${documentId}/versions`, { fileId: v1Upload.body.fileId, authors, tradingIdeas: [{ ...idea, stopPrice: '4700.00' }] })
      .expect(400);
    expect(badIdea.body.error.code).toBe('INVALID_IDEAS');
    const v1 = await analyst.api
      .post(`/api/v1/staff/research/documents/${documentId}/versions`, { fileId: v1Upload.body.fileId, authors, tradingIdeas: [idea], reportingPeriod: 'Q4 2026' })
      .expect(201);
    expect(v1.body.versions[0]).toMatchObject({ versionNo: 1, status: 'DRAFT', file: { status: 'PENDING' } });

    // 2. Not before the scan: the file must be CLEAN.
    expect((await workflow(analyst, documentId, 1, { action: 'submit' }).expect(409)).body.error.code).toBe('FILE_NOT_CLEAN');
    await scanUntilDone(v1Upload.body.fileId);
    await workflow(analyst, documentId, 1, { action: 'submit' }).expect(200);

    // 3. Four eyes: the submitter cannot approve or ask for changes.
    expect((await workflow(analyst, documentId, 1, { action: 'approve' }).expect(403)).body.error.code).toBe('SECOND_PERSON_REQUIRED');
    expect((await workflow(analyst, documentId, 1, { action: 'requestChanges', reason: 'Tolong cek lagi angkanya' }).expect(403)).body.error.code).toBe(
      'SECOND_PERSON_REQUIRED',
    );
    await workflow(editor, documentId, 1, { action: 'approve' }).expect(200);
    const published = await workflow(analyst, documentId, 1, { action: 'publish' }).expect(200);
    expect(published.body).toMatchObject({ status: 'APPROVED', versions: [{ versionNo: 1, status: 'PUBLISHED', approvedByUserId: editor.userId }] });
    expect(published.body.versions[0].events.map((e) => e.eventType)).toEqual(['DRAFT_CREATED', 'SUBMITTED', 'APPROVED', 'PUBLISHED']);

    // 4. ENTITLED: invisible without a grant, readable with one.
    expect((await reader.get(`/api/v1/research?pageSize=100`).expect(200)).body.data.map((d) => d.documentId)).not.toContain(documentId);
    expect((await reader.get(`/api/v1/research/${documentId}`).expect(404)).body.error.code).toBe('RESEARCH_NOT_FOUND');
    const grant = await editor.api.post(`/api/v1/staff/research/documents/${documentId}/grants`, { userId: customer.userId }).expect(201);
    expect(grant.body).toMatchObject({ userId: customer.userId, active: true, revokedAt: null });
    expect((await editor.api.post(`/api/v1/staff/research/documents/${documentId}/grants`, { userId: customer.userId }).expect(409)).body.error.code).toBe(
      'GRANT_EXISTS',
    );
    const list = await reader.get('/api/v1/research?symbol=BNSA&documentType=TRADING_IDEA&pageSize=100').expect(200);
    expect(list.body.data.find((d) => d.documentId === documentId)).toMatchObject({
      accessClass: 'ENTITLED',
      currentVersion: { versionNo: 1, status: 'PUBLISHED', file: { available: true, sizeBytes: v1Content.length } },
    });
    const detail = await reader.get(`/api/v1/research/${documentId}`).expect(200);
    expect(detail.body.currentVersion).toMatchObject({
      versionNo: 1,
      reportingPeriod: 'Q4 2026',
      authors: [{ authorId, displayName: 'Analis Uji', role: 'LEAD' }],
      tradingIdeas: [{ symbol: 'BNSA', direction: 'BUY', entryLow: '4500.00', targetPrice: '5200.00', stopPrice: '4300.00' }],
    });
    const download = await reader.get(`/api/v1/research/${documentId}/versions/1/download`).buffer(true).parse(binaryParser).expect(200);
    expect(download.headers['content-type']).toBe('application/pdf');
    expect(download.headers['content-disposition']).toBe(`attachment; filename="research-${documentId}-v1.pdf"`);
    expect(download.headers['x-document-sha256']).toBe(sha256(v1Content));
    expect(Buffer.compare(download.body, v1Content)).toBe(0);

    // 5. Version 2: changes requested, fixed, approved for later and published by the job.
    const v2File = await cleanResearchPdf(analyst, `v2-${documentId}`);
    await analyst.api.post(`/api/v1/staff/research/documents/${documentId}/versions`, { fileId: v2File, authors }).expect(201);
    // Only one version in preparation at a time.
    const otherFile = await cleanResearchPdf(analyst, `v3-${documentId}`);
    expect((await analyst.api.post(`/api/v1/staff/research/documents/${documentId}/versions`, { fileId: otherFile, authors }).expect(409)).body.error.code).toBe(
      'VERSION_IN_PROGRESS',
    );
    await workflow(analyst, documentId, 2, { action: 'submit' }).expect(200);
    expect((await workflow(editor, documentId, 2, { action: 'requestChanges' }).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
    await workflow(editor, documentId, 2, { action: 'requestChanges', reason: 'Periode laporan belum diisi.' }).expect(200);
    await analyst.api.patch(`/api/v1/staff/research/documents/${documentId}/versions/2`, { reportingPeriod: 'Desember 2026' }).expect(200);
    await workflow(analyst, documentId, 2, { action: 'submit' }).expect(200);
    const dueAt = new Date(Date.now() + 1500).toISOString();
    await workflow(editor, documentId, 2, { action: 'approve', scheduledPublishAt: dueAt }).expect(200);
    expect((await workflow(analyst, documentId, 2, { action: 'publish' }).expect(409)).body.error.code).toBe('NOT_YET_DUE');
    await sleep(1700);
    expect((await services.research.publishDue()).published).toBeGreaterThanOrEqual(1);

    const afterSchedule = await reader.get(`/api/v1/research/${documentId}`).expect(200);
    expect(afterSchedule.body.currentVersion).toMatchObject({ versionNo: 2, reportingPeriod: 'Desember 2026' });
    expect(afterSchedule.body.versions.map((v) => [v.versionNo, v.status])).toEqual([
      [2, 'PUBLISHED'],
      [1, 'SUPERSEDED'],
    ]);
    const staffView = await editor.api.get(`/api/v1/staff/research/documents/${documentId}`).expect(200);
    const v2Events = staffView.body.versions.find((v) => v.versionNo === 2).events;
    // The job publishes in the approver's name and records which version it replaced.
    expect(v2Events.at(-1)).toMatchObject({ eventType: 'PUBLISHED', actorUserId: editor.userId, supersedesVersionId: expect.any(Number) });

    // 6. Revoking the grant takes the access away at once.
    await editor.api.post(`/api/v1/staff/research/documents/${documentId}/grants/${grant.body.grantId}/revoke`, { reason: 'Langganan berakhir' }).expect(200);
    await reader.get(`/api/v1/research/${documentId}`).expect(404);
    await editor.api.post(`/api/v1/staff/research/documents/${documentId}/grants`, { userId: customer.userId }).expect(201);

    // 7. Withdrawing the only published version withdraws the document.
    expect((await workflow(analyst, documentId, 2, { action: 'withdraw' }).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
    const withdrawn = await workflow(analyst, documentId, 2, { action: 'withdraw', reason: 'Data sumber dikoreksi emiten.' }).expect(200);
    expect(withdrawn.body.status).toBe('WITHDRAWN');
    await reader.get(`/api/v1/research/${documentId}`).expect(404);

    // 8. Every step is audited.
    const audit = await db.withConnection((c) =>
      c.execute(
        `SELECT action FROM bns_audit_event WHERE resource_type = 'document_version'
            AND resource_key IN (SELECT TO_CHAR(document_version_id) FROM bns_document_version WHERE document_id = :documentId)
          ORDER BY audit_event_id`,
        { documentId },
      ),
    );
    expect(audit.rows.map((r) => r.ACTION)).toEqual(
      expect.arrayContaining([
        'RESEARCH_VERSION_CREATED',
        'RESEARCH_VERSION_SUBMITTED',
        'RESEARCH_VERSION_APPROVED',
        'RESEARCH_VERSION_PUBLISHED',
        'RESEARCH_VERSION_CHANGES_REQUESTED',
        'RESEARCH_VERSION_WITHDRAWN',
      ]),
    );
  });

  scannerTest('lessons for the assistant: official source, locked after submission, used only while published', async () => {
    const authors = [{ authorId, role: 'LEAD', conflictDisclosure: 'Tidak ada.' }];
    const title = `Pelajaran uji ${Date.now()}`;
    const newDocument = (documentType) =>
      analyst.api
        .post('/api/v1/staff/research/documents', { title, publisher: 'OJK', accessClass: 'PUBLIC', licenseReference: 'SIM-LIC-TEST', documentType })
        .expect(201);
    const lessons = [{ title: 'Reksa dana syariah', body: 'Dikelola menurut prinsip syariah.\nDiawasi.' }, { title: 'Kedua', body: 'Isi kedua.' }];

    const company = (await newDocument('COMPANY')).body.documentId;
    const fileId = await cleanResearchPdf(analyst, `lessons-${title}`);
    const refused = await analyst.api.post(`/api/v1/staff/research/documents/${company}/versions`, { fileId, authors, lessons }).expect(400);
    expect(refused.body.error.code).toBe('LESSONS_NOT_ALLOWED');

    const documentId = (await newDocument('EDUCATION')).body.documentId;
    const path = `/api/v1/staff/research/documents/${documentId}`;
    const created = await analyst.api.post(`${path}/versions`, { fileId, authors, lessons }).expect(201);
    expect(created.body.versions[0].lessons).toEqual(lessons);
    const changed = await analyst.api.patch(`${path}/versions/1`, { lessons: lessons.slice(0, 1) }).expect(200);
    expect(changed.body.versions[0].lessons).toEqual(lessons.slice(0, 1));

    expect((await workflow(analyst, documentId, 1, { action: 'submit' }).expect(409)).body.error.code).toBe('SOURCE_NOT_TRUSTED');
    await analyst.api.patch(path, { canonicalUrl: 'https://www.ojk.go.id/id/syariah' }).expect(200);
    await workflow(analyst, documentId, 1, { action: 'submit' }).expect(200);
    expect((await analyst.api.patch(path, { publisher: 'Blog' }).expect(409)).body.error.code).toBe('SOURCE_LOCKED');
    await analyst.api.patch(path, { symbols: ['BNSA'] }).expect(200);
    await workflow(editor, documentId, 1, { action: 'approve' }).expect(200);

    const known = async () => (await editor.api.get('/api/v1/staff/ai/knowledge').expect(200)).body.lessons.filter((lesson) => lesson.documentId === documentId);
    expect(await known()).toEqual([]);
    await workflow(editor, documentId, 1, { action: 'publish' }).expect(200);
    expect(await known()).toEqual([
      expect.objectContaining({ sectionTitle: 'Reksa dana syariah', documentTitle: title, publisher: 'OJK', sourceUrl: 'https://www.ojk.go.id/id/syariah', versionNo: 1, withheld: null }),
    ]);
    await workflow(editor, documentId, 1, { action: 'withdraw', reason: 'Sumber diperbarui oleh OJK.' }).expect(200);
    expect(await known()).toEqual([]);
  });

  /** A published version of a new document, written by analyst and approved by editor. */
  async function publishedResearch(accessClass) {
    const doc = await analyst.api
      .post('/api/v1/staff/research/documents', {
        title: `Riset ${accessClass} ${Date.now()}`,
        publisher: 'BIONS Riset',
        accessClass,
        licenseReference: 'SIM-LIC-TEST',
        documentType: 'MARKET_BRIEF',
      })
      .expect(201);
    const documentId = doc.body.documentId;
    const fileId = await cleanResearchPdf(analyst, `${accessClass}-${documentId}`);
    await analyst.api
      .post(`/api/v1/staff/research/documents/${documentId}/versions`, { fileId, authors: [{ authorId, role: 'LEAD', conflictDisclosure: 'Tidak ada.' }] })
      .expect(201);
    await workflow(analyst, documentId, 1, { action: 'submit' }).expect(200);
    await workflow(editor, documentId, 1, { action: 'approve' }).expect(200);
    await workflow(editor, documentId, 1, { action: 'publish' }).expect(200);
    return documentId;
  }

  /** A customer with a public profile. */
  async function member() {
    const user = await newCustomer(app, { acceptTerms: false });
    const api = apiClient(app, user.accessToken);
    const handle = `it_${Date.now()}${Math.floor(Math.random() * 1e6)}`.slice(0, 30);
    await api.put('/api/v1/me/profile', { handle, displayName: `Tester ${handle.slice(-4)}` }).expect(201);
    return { ...user, api };
  }

  scannerTest('post attachments and research links: CLEAN only for others, kept on edit, safe headers', async () => {
    const author = await member();
    const other = await member();
    const moderator = await publisher('moderator', 'MODERATOR');
    const publicDoc = await publishedResearch('PUBLIC');
    const entitledDoc = await publishedResearch('ENTITLED');

    const image = Buffer.concat([png, Buffer.from(`attachment-${Date.now()}`)]);
    const uploaded = await upload(author.accessToken, '/api/v1/uploads', 'image/png', image).expect(202);
    const fileId = uploaded.body.fileId;
    expect(uploaded.body).toMatchObject({ purpose: 'POST_ATTACHMENT', status: 'PENDING', type: 'image/png' });

    const content = {
      title: 'Lampiran uji',
      body: 'Grafik BNSA terlampir (simulasi).',
      conflictDisclosure: 'Tidak memiliki saham BNSA',
    };
    // Only public research can be cited by a public post.
    const notCitable = await author.api
      .post('/api/v1/posts', { ...content, researchLinks: [{ documentId: entitledDoc, versionNo: 1, relationship: 'SUPPORTS' }] })
      .expect(400);
    expect(notCitable.body.error.code).toBe('RESEARCH_NOT_CITABLE');
    // Someone else's file cannot be attached (it does not exist for them).
    expect((await other.api.post('/api/v1/posts', { ...content, attachments: [fileId] }).expect(404)).body.error.code).toBe('FILE_NOT_FOUND');

    const created = await author.api
      .post('/api/v1/posts', { ...content, attachments: [fileId], researchLinks: [{ documentId: publicDoc, versionNo: 1, relationship: 'DISCUSSES' }] })
      .expect(201);
    const postId = created.body.postId;
    expect(created.body.attachments).toEqual([expect.objectContaining({ fileId, status: 'PENDING', type: 'image/png' })]);
    expect(created.body.researchLinks).toEqual([{ relationship: 'DISCUSSES', available: true, documentId: publicDoc, versionNo: 1, title: expect.any(String) }]);
    // A file belongs to one post.
    expect((await author.api.post('/api/v1/posts', { ...content, attachments: [fileId] }).expect(409)).body.error.code).toBe('FILE_ALREADY_USED');

    // Before the scan, others do not see the attachment and cannot fetch it.
    const attachmentId = created.body.attachments[0].attachmentId;
    expect((await other.api.get(`/api/v1/posts/${postId}`).expect(200)).body.attachments).toEqual([]);
    await other.api.get(`/api/v1/posts/${postId}/attachments/${attachmentId}`).expect(404);

    // After a CLEAN scan everyone sees it; the image is served inline but locked down.
    await scanUntilDone(fileId);
    const seen = (await other.api.get(`/api/v1/posts/${postId}`).expect(200)).body;
    expect(seen.attachments).toEqual([{ attachmentId, type: 'image/png', sizeBytes: image.length, url: `/api/v1/posts/${postId}/attachments/${attachmentId}` }]);
    const download = await other.api.get(`/api/v1/posts/${postId}/attachments/${attachmentId}`).buffer(true).parse(binaryParser).expect(200);
    expect(download.headers).toMatchObject({
      'content-type': 'image/png',
      'content-disposition': 'inline',
      'content-security-policy': "default-src 'none'; sandbox",
      'x-content-type-options': 'nosniff',
      'x-document-sha256': sha256(image),
    });
    expect(Buffer.compare(download.body, image)).toBe(0);

    // An edit without the lists keeps them; an empty list removes the attachment.
    const kept = await author.api.put(`/api/v1/posts/${postId}`, { ...content, body: 'Isi diperbarui (simulasi).', expectedRevisionNo: 1 }).expect(200);
    expect(kept.body.attachments.map((a) => a.fileId)).toEqual([fileId]);
    expect(kept.body.researchLinks).toHaveLength(1);
    const removed = await author.api.put(`/api/v1/posts/${postId}`, { ...content, attachments: [], expectedRevisionNo: 2 }).expect(200);
    expect(removed.body.attachments).toEqual([]);
    expect(removed.body.researchLinks).toHaveLength(1);

    // Moderators see what revision 1 carried and can download the CLEAN file (always as a download).
    const revisions = await db.withConnection((c) =>
      c.execute('SELECT post_revision_id FROM bns_post_revision WHERE post_id = :postId AND revision_no = 1', { postId }),
    );
    const revisionId = Number(revisions.rows[0].POST_REVISION_ID);
    const detail = await moderator.api.get(`/api/v1/staff/moderation/revisions/${revisionId}`).expect(200);
    expect(detail.body.attachments).toEqual([expect.objectContaining({ attachmentId, fileId, status: 'CLEAN' })]);
    expect(detail.body.researchLinks).toEqual([expect.objectContaining({ documentId: publicDoc, relationship: 'DISCUSSES' })]);
    const staffCopy = await moderator.api.get(detail.body.attachments[0].url).buffer(true).parse(binaryParser).expect(200);
    expect(staffCopy.headers['content-disposition']).toBe('attachment');

    // Withdrawn research shows as unavailable, without its title.
    await workflow(analyst, publicDoc, 1, { action: 'withdraw', reason: 'Ditarik untuk pengujian.' }).expect(200);
    expect((await other.api.get(`/api/v1/posts/${postId}`).expect(200)).body.researchLinks).toEqual([{ relationship: 'DISCUSSES', available: false }]);
  });

  test('INTERNAL is for staff only; seeded versions without a file cannot be downloaded', async () => {
    const customer = await newCustomer(app, { acceptTerms: false });
    const reader = apiClient(app, customer.accessToken);
    const internal = await db.withConnection((c) =>
      c.execute(
        `SELECT d.document_id FROM bns_research_document d
          WHERE d.access_class = 'INTERNAL' AND d.status = 'APPROVED'
            AND EXISTS (SELECT 1 FROM bns_document_version v WHERE v.document_id = d.document_id AND v.workflow_status = 'PUBLISHED')
            AND ROWNUM = 1`,
      ),
    );
    if (internal.rows[0]) {
      const id = Number(internal.rows[0].DOCUMENT_ID);
      await reader.get(`/api/v1/research/${id}`).expect(404);
      await editor.api.get(`/api/v1/research/${id}`).expect(200);
    }
    const seeded = (await reader.get('/api/v1/research?pageSize=100').expect(200)).body.data.find((d) => !d.currentVersion.file.available);
    expect(seeded).toBeDefined();
    const refused = await reader.get(`/api/v1/research/${seeded.documentId}/versions/${seeded.currentVersion.versionNo}/download`).expect(409);
    expect(refused.body.error.code).toBe('FILE_NOT_AVAILABLE');
  });
});

/** Collects a binary response body into a Buffer (supertest only does that for known types). */
function binaryParser(res, callback) {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
}
