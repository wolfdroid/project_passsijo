/**
 * SQL for research: documents, versions, authors, trading ideas, workflow events and access grants.
 *
 * Timestamps are passed as UTC ISO text (see shared/time.js); NUMBER values come back as strings
 * and are converted with toId / toCount / normalizeDecimal. Every method takes the caller's
 * connection, so it joins the caller's transaction.
 */
import { returningId } from '../../db/oracle.js';
import { toCount, toId } from '../../shared/ids.js';
import { normalizeDecimal } from '../../shared/money.js';
import { sqlTimestampParam as tsParam, sqlTimestampText as tsText } from '../../shared/time.js';

/** ":p0, :p1, ..." and its binds, for an IN (...) list. */
function inList(prefix, values) {
  const binds = Object.fromEntries(values.map((value, i) => [`${prefix}${i}`, value]));
  return { sql: values.map((_, i) => `:${prefix}${i}`).join(', '), binds };
}

const idOrNull = (value) => (value === null || value === undefined ? null : toId(value));

const DOCUMENT_COLUMNS = `d.document_id, d.title, d.publisher, d.canonical_url, d.access_class, d.license_reference, d.status,
  d.document_type, ${tsText('d.created_at')} AS created_at`;

function mapDocument(row) {
  return {
    documentId: toId(row.DOCUMENT_ID),
    title: row.TITLE,
    publisher: row.PUBLISHER,
    canonicalUrl: row.CANONICAL_URL,
    accessClass: row.ACCESS_CLASS,
    licenseReference: row.LICENSE_REFERENCE,
    status: row.STATUS,
    documentType: row.DOCUMENT_TYPE,
    createdAt: row.CREATED_AT,
  };
}

// A version with the scan state of its file (null for seed versions made before slice D2).
// Its aliases differ from DOCUMENT_COLUMNS, so both can be selected in one query.
const VERSION_COLUMNS = `v.document_version_id, v.document_id AS version_document_id, v.version_no, ${tsText('v.published_at')} AS published_at, v.reporting_period,
  v.storage_key, v.sha256, v.approved_by_user_id, v.workflow_status, ${tsText('v.scheduled_publish_at')} AS scheduled_publish_at,
  ${tsText('v.archived_at')} AS archived_at, v.stored_file_id, f.status AS file_status, f.size_bytes AS file_size,
  CASE WHEN f.purged_at IS NULL THEN 0 ELSE 1 END AS file_purged, ${tsText('v.created_at')} AS version_created_at`;
const VERSION_FROM = 'FROM bns_document_version v LEFT JOIN bns_stored_file f ON f.stored_file_id = v.stored_file_id';

function mapVersion(row) {
  return {
    versionId: toId(row.DOCUMENT_VERSION_ID),
    documentId: toId(row.VERSION_DOCUMENT_ID),
    versionNo: toCount(row.VERSION_NO),
    publishedAt: row.PUBLISHED_AT,
    reportingPeriod: row.REPORTING_PERIOD,
    storageKey: row.STORAGE_KEY,
    sha256: row.SHA256,
    approvedByUserId: idOrNull(row.APPROVED_BY_USER_ID),
    status: row.WORKFLOW_STATUS,
    scheduledPublishAt: row.SCHEDULED_PUBLISH_AT,
    archivedAt: row.ARCHIVED_AT,
    fileId: idOrNull(row.STORED_FILE_ID),
    // A file is only usable when it is CLEAN and still stored.
    fileStatus: row.STORED_FILE_ID === null ? null : toCount(row.FILE_PURGED) ? 'DELETED' : row.FILE_STATUS,
    fileSizeBytes: row.FILE_SIZE === null ? null : toCount(row.FILE_SIZE),
    createdAt: row.VERSION_CREATED_AT,
  };
}

const GRANT_COLUMNS = `g.research_access_grant_id, g.user_id, u.username, g.document_id, ${tsText('g.valid_from')} AS valid_from,
  ${tsText('g.valid_until')} AS valid_until, ${tsText('g.revoked_at')} AS revoked_at, ${tsText('g.created_at')} AS created_at`;

function mapGrant(row) {
  return {
    grantId: toId(row.RESEARCH_ACCESS_GRANT_ID),
    userId: toId(row.USER_ID),
    username: row.USERNAME,
    documentId: toId(row.DOCUMENT_ID),
    validFrom: row.VALID_FROM,
    validUntil: row.VALID_UNTIL,
    revokedAt: row.REVOKED_AT,
    createdAt: row.CREATED_AT,
  };
}

/** SQL condition: an active grant of :userId for document d at :now. */
const ACTIVE_GRANT = `EXISTS (SELECT 1 FROM bns_research_access_grant g
   WHERE g.document_id = d.document_id AND g.user_id = :userId AND g.valid_from <= ${tsParam('now')}
     AND (g.valid_until IS NULL OR g.valid_until > ${tsParam('now')}) AND (g.revoked_at IS NULL OR g.revoked_at > ${tsParam('now')}))`;

/** The reader filter of the customer list (see research.rules.js mayRead). */
function readerFilter({ userId, isStaff, now, documentType, symbol }) {
  const parts = [
    `d.status = 'APPROVED'`,
    `(d.access_class = 'PUBLIC' OR (d.access_class = 'INTERNAL' AND :isStaff = 1) OR (d.access_class = 'ENTITLED' AND ${ACTIVE_GRANT}))`,
  ];
  const binds = { userId, isStaff: isStaff ? 1 : 0, now };
  if (documentType) {
    parts.push('d.document_type = :documentType');
    binds.documentType = documentType;
  }
  if (symbol) {
    parts.push(`EXISTS (SELECT 1 FROM bns_document_instrument di JOIN bns_instrument i ON i.instrument_id = di.instrument_id
                         WHERE di.document_id = d.document_id AND i.symbol = :symbol)`);
    binds.symbol = symbol;
  }
  return { where: parts.join(' AND '), binds };
}

export const researchRepository = {
  // ───────────── documents ─────────────

  async insertDocument(connection, { title, publisher, canonicalUrl, accessClass, licenseReference, documentType, createdAt }) {
    const result = await connection.execute(
      `INSERT INTO bns_research_document (title, publisher, canonical_url, access_class, license_reference, status, document_type, created_at)
       VALUES (:title, :publisher, :canonicalUrl, :accessClass, :licenseReference, 'DRAFT', :documentType, ${tsParam('createdAt')})
       RETURNING document_id INTO :id`,
      { title, publisher, canonicalUrl, accessClass, licenseReference, documentType, createdAt, id: returningId() },
    );
    return toId(result.outBinds.id[0]);
  },

  async findDocument(connection, documentId) {
    const result = await connection.execute(`SELECT ${DOCUMENT_COLUMNS} FROM bns_research_document d WHERE d.document_id = :documentId`, { documentId });
    return result.rows[0] ? mapDocument(result.rows[0]) : null;
  },

  /** Locks the document row; every workflow step of its versions runs under this lock. */
  async lockDocument(connection, documentId) {
    const result = await connection.execute(
      `SELECT ${DOCUMENT_COLUMNS} FROM bns_research_document d WHERE d.document_id = :documentId FOR UPDATE`,
      { documentId },
    );
    return result.rows[0] ? mapDocument(result.rows[0]) : null;
  },

  async updateDocument(connection, { documentId, title, publisher, canonicalUrl, accessClass, licenseReference, documentType }) {
    await connection.execute(
      `UPDATE bns_research_document SET title = :title, publisher = :publisher, canonical_url = :canonicalUrl, access_class = :accessClass,
              license_reference = :licenseReference, document_type = :documentType
        WHERE document_id = :documentId`,
      { documentId, title, publisher, canonicalUrl, accessClass, licenseReference, documentType },
    );
  },

  async setDocumentStatus(connection, { documentId, status }) {
    await connection.execute('UPDATE bns_research_document SET status = :status WHERE document_id = :documentId', { documentId, status });
  },

  async countReadable(connection, filter) {
    const { where, binds } = readerFilter(filter);
    const result = await connection.execute(
      `SELECT COUNT(*) AS n FROM bns_research_document d
         JOIN bns_document_version v ON v.document_id = d.document_id AND v.workflow_status = 'PUBLISHED'
        WHERE ${where}`,
      binds,
    );
    return toCount(result.rows[0].N);
  },

  /** Documents a reader may see, each with its current PUBLISHED version, newest first. */
  async listReadable(connection, { offset, limit, ...filter }) {
    const { where, binds } = readerFilter(filter);
    const result = await connection.execute(
      `SELECT ${DOCUMENT_COLUMNS}, ${VERSION_COLUMNS}
         FROM bns_research_document d
         JOIN bns_document_version v ON v.document_id = d.document_id AND v.workflow_status = 'PUBLISHED'
         LEFT JOIN bns_stored_file f ON f.stored_file_id = v.stored_file_id
        WHERE ${where}
        ORDER BY v.published_at DESC, d.document_id DESC
        OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
      { ...binds, offset, limit },
    );
    return result.rows.map((row) => ({ document: mapDocument(row), version: mapVersion(row) }));
  },

  /**
   * The research most cited by the community: readable documents (same filter as the list), ranked
   * by how many PUBLISHED posts link to any of their versions in their current
   * revision, counting posts published since `since`. Each with its current PUBLISHED version.
   */
  async listMostCited(connection, { since, limit, ...filter }) {
    const { where, binds } = readerFilter(filter);
    const result = await connection.execute(
      `SELECT ${DOCUMENT_COLUMNS}, ${VERSION_COLUMNS}, c.citations
         FROM (SELECT dv.document_id, COUNT(DISTINCT p.post_id) AS citations
                 FROM bns_post_research_link l
                 JOIN bns_post_revision r ON r.post_revision_id = l.post_revision_id
                 JOIN bns_community_post p ON p.post_id = r.post_id AND p.current_revision_no = r.revision_no
                 JOIN bns_document_version dv ON dv.document_version_id = l.document_version_id
                WHERE p.status = 'PUBLISHED' AND p.published_at >= ${tsParam('since')}
                GROUP BY dv.document_id) c
         JOIN bns_research_document d ON d.document_id = c.document_id
         JOIN bns_document_version v ON v.document_id = d.document_id AND v.workflow_status = 'PUBLISHED'
         LEFT JOIN bns_stored_file f ON f.stored_file_id = v.stored_file_id
        WHERE ${where}
        ORDER BY c.citations DESC, v.published_at DESC, d.document_id DESC
        FETCH FIRST :limit ROWS ONLY`,
      { ...binds, since, limit },
    );
    return result.rows.map((row) => ({ document: mapDocument(row), version: mapVersion(row), citations: toCount(row.CITATIONS) }));
  },

  async countAll(connection, { status }) {
    const result = await connection.execute(
      `SELECT COUNT(*) AS n FROM bns_research_document d WHERE (:status IS NULL OR d.status = :status)`,
      { status: status ?? null },
    );
    return toCount(result.rows[0].N);
  },

  /** Staff list: every document with its newest version number and state. */
  async listAll(connection, { status, offset, limit }) {
    const result = await connection.execute(
      `SELECT ${DOCUMENT_COLUMNS}, lv.version_no AS latest_version_no, lv.workflow_status AS latest_status
         FROM bns_research_document d
         LEFT JOIN bns_document_version lv ON lv.document_id = d.document_id
              AND lv.version_no = (SELECT MAX(x.version_no) FROM bns_document_version x WHERE x.document_id = d.document_id)
        WHERE (:status IS NULL OR d.status = :status)
        ORDER BY d.document_id DESC
        OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
      { status: status ?? null, offset, limit },
    );
    return result.rows.map((row) => ({
      ...mapDocument(row),
      latestVersion: row.LATEST_VERSION_NO === null ? null : { versionNo: toCount(row.LATEST_VERSION_NO), status: row.LATEST_STATUS },
    }));
  },

  /** Stocks of documents: Map documentId -> ["BNSA", ...]. */
  async symbolsOf(connection, documentIds) {
    const map = new Map(documentIds.map((id) => [id, []]));
    if (documentIds.length === 0) return map;
    const list = inList('d', documentIds);
    const result = await connection.execute(
      `SELECT di.document_id, i.symbol FROM bns_document_instrument di JOIN bns_instrument i ON i.instrument_id = di.instrument_id
        WHERE di.document_id IN (${list.sql}) ORDER BY i.symbol`,
      list.binds,
    );
    for (const row of result.rows) map.get(toId(row.DOCUMENT_ID))?.push(row.SYMBOL);
    return map;
  },

  async replaceInstruments(connection, { documentId, instrumentIds, createdAt }) {
    await connection.execute('DELETE FROM bns_document_instrument WHERE document_id = :documentId', { documentId });
    for (const instrumentId of instrumentIds) {
      await connection.execute(
        `INSERT INTO bns_document_instrument (document_id, instrument_id, created_at) VALUES (:documentId, :instrumentId, ${tsParam('createdAt')})`,
        { documentId, instrumentId, createdAt },
      );
    }
  },

  async findInstruments(connection, symbols) {
    if (symbols.length === 0) return [];
    const list = inList('s', symbols);
    const result = await connection.execute(`SELECT instrument_id, symbol FROM bns_instrument WHERE symbol IN (${list.sql})`, list.binds);
    return result.rows.map((r) => ({ instrumentId: toId(r.INSTRUMENT_ID), symbol: r.SYMBOL }));
  },

  // ───────────── versions ─────────────

  async insertVersion(connection, { documentId, versionNo, reportingPeriod, storageKey, sha256, fileId, createdAt }) {
    const result = await connection.execute(
      `INSERT INTO bns_document_version (document_id, version_no, reporting_period, storage_key, sha256, workflow_status, stored_file_id, created_at)
       VALUES (:documentId, :versionNo, :reportingPeriod, :storageKey, :sha256, 'DRAFT', :fileId, ${tsParam('createdAt')})
       RETURNING document_version_id INTO :id`,
      { documentId, versionNo, reportingPeriod, storageKey, sha256, fileId, createdAt, id: returningId() },
    );
    return toId(result.outBinds.id[0]);
  },

  async findVersion(connection, versionId) {
    const result = await connection.execute(`SELECT ${VERSION_COLUMNS} ${VERSION_FROM} WHERE v.document_version_id = :versionId`, { versionId });
    return result.rows[0] ? mapVersion(result.rows[0]) : null;
  },

  async findVersionByNo(connection, { documentId, versionNo }) {
    const result = await connection.execute(
      `SELECT ${VERSION_COLUMNS} ${VERSION_FROM} WHERE v.document_id = :documentId AND v.version_no = :versionNo`,
      { documentId, versionNo },
    );
    return result.rows[0] ? mapVersion(result.rows[0]) : null;
  },

  async listVersions(connection, { documentId, states = null }) {
    const filter = states ? inList('st', states) : null;
    const result = await connection.execute(
      `SELECT ${VERSION_COLUMNS} ${VERSION_FROM} WHERE v.document_id = :documentId
          ${filter ? `AND v.workflow_status IN (${filter.sql})` : ''}
        ORDER BY v.version_no`,
      { documentId, ...(filter?.binds ?? {}) },
    );
    return result.rows.map(mapVersion);
  },

  async maxVersionNo(connection, documentId) {
    const result = await connection.execute('SELECT NVL(MAX(version_no), 0) AS n FROM bns_document_version WHERE document_id = :documentId', { documentId });
    return toCount(result.rows[0].N);
  },

  async updateVersionContent(connection, { versionId, reportingPeriod, storageKey, sha256, fileId }) {
    await connection.execute(
      `UPDATE bns_document_version SET reporting_period = :reportingPeriod, storage_key = :storageKey, sha256 = :sha256, stored_file_id = :fileId
        WHERE document_version_id = :versionId`,
      { versionId, reportingPeriod, storageKey, sha256, fileId },
    );
  },

  /** Moves a version to a new workflow state; the optional fields are only written when given. */
  async setVersionStatus(connection, { versionId, status, publishedAt, approvedByUserId, scheduledPublishAt }) {
    const sets = ['workflow_status = :status'];
    const binds = { versionId, status };
    if (publishedAt !== undefined) {
      sets.push(`published_at = ${tsParam('publishedAt')}`);
      binds.publishedAt = publishedAt;
    }
    if (approvedByUserId !== undefined) {
      sets.push('approved_by_user_id = :approvedByUserId');
      binds.approvedByUserId = approvedByUserId;
    }
    if (scheduledPublishAt !== undefined) {
      sets.push(`scheduled_publish_at = ${tsParam('scheduledPublishAt')}`);
      binds.scheduledPublishAt = scheduledPublishAt;
    }
    await connection.execute(`UPDATE bns_document_version SET ${sets.join(', ')} WHERE document_version_id = :versionId`, binds);
  },

  /** APPROVED versions whose scheduled publication time has come (worker). */
  async listDueScheduled(connection, { now, limit }) {
    const result = await connection.execute(
      `SELECT document_version_id FROM bns_document_version
        WHERE workflow_status = 'APPROVED' AND scheduled_publish_at IS NOT NULL AND scheduled_publish_at <= ${tsParam('now')}
          AND ROWNUM <= :limit`,
      { now, limit },
    );
    return result.rows.map((row) => toId(row.DOCUMENT_VERSION_ID));
  },

  // ───────────── authors ─────────────

  async listAuthors(connection) {
    const result = await connection.execute(
      `SELECT author_id, user_id, display_name, organization, author_type, credential_reference, ${tsText('credential_verified_at')} AS verified_at, status
         FROM bns_research_author ORDER BY author_id`,
    );
    return result.rows.map((row) => ({
      authorId: toId(row.AUTHOR_ID),
      userId: idOrNull(row.USER_ID),
      displayName: row.DISPLAY_NAME,
      organization: row.ORGANIZATION,
      authorType: row.AUTHOR_TYPE,
      credentialReference: row.CREDENTIAL_REFERENCE,
      credentialVerifiedAt: row.VERIFIED_AT,
      status: row.STATUS,
    }));
  },

  async insertAuthor(connection, { userId, displayName, organization, authorType, credentialReference, createdAt }) {
    const result = await connection.execute(
      `INSERT INTO bns_research_author (user_id, display_name, organization, author_type, credential_reference, status, created_at)
       VALUES (:userId, :displayName, :organization, :authorType, :credentialReference, 'ACTIVE', ${tsParam('createdAt')})
       RETURNING author_id INTO :id`,
      { userId, displayName, organization, authorType, credentialReference, createdAt, id: returningId() },
    );
    return toId(result.outBinds.id[0]);
  },

  async replaceVersionAuthors(connection, { versionId, authors, createdAt }) {
    await connection.execute('DELETE FROM bns_document_author WHERE document_version_id = :versionId', { versionId });
    for (const [index, author] of authors.entries()) {
      await connection.execute(
        `INSERT INTO bns_document_author (document_version_id, author_id, author_order, contribution_role, conflict_disclosure, created_at)
         VALUES (:versionId, :authorId, :authorOrder, :role, :conflictDisclosure, ${tsParam('createdAt')})`,
        { versionId, authorId: author.authorId, authorOrder: index + 1, role: author.role, conflictDisclosure: author.conflictDisclosure, createdAt },
      );
    }
  },

  /** Authors of versions: Map versionId -> [{ authorId, displayName, organization, authorType, role, conflictDisclosure }]. */
  async authorsOf(connection, versionIds) {
    const map = new Map(versionIds.map((id) => [id, []]));
    if (versionIds.length === 0) return map;
    const list = inList('v', versionIds);
    const result = await connection.execute(
      `SELECT da.document_version_id, a.author_id, a.display_name, a.organization, a.author_type, da.contribution_role, da.conflict_disclosure
         FROM bns_document_author da JOIN bns_research_author a ON a.author_id = da.author_id
        WHERE da.document_version_id IN (${list.sql}) ORDER BY da.document_version_id, da.author_order`,
      list.binds,
    );
    for (const row of result.rows) {
      map.get(toId(row.DOCUMENT_VERSION_ID))?.push({
        authorId: toId(row.AUTHOR_ID),
        displayName: row.DISPLAY_NAME,
        organization: row.ORGANIZATION,
        authorType: row.AUTHOR_TYPE,
        role: row.CONTRIBUTION_ROLE,
        conflictDisclosure: row.CONFLICT_DISCLOSURE,
      });
    }
    return map;
  },

  // ───────────── lessons for the AI assistant ─────────────

  async replaceLessons(connection, { versionId, lessons, createdAt }) {
    await connection.execute('DELETE FROM bns_document_chunk WHERE document_version_id = :versionId', { versionId });
    for (const [index, lesson] of lessons.entries()) {
      await connection.execute(
        `INSERT INTO bns_document_chunk (document_version_id, chunk_no, page_or_section, text_content, created_at)
         VALUES (:versionId, :chunkNo, :title, :body, ${tsParam('createdAt')})`,
        { versionId, chunkNo: index + 1, title: lesson.title, body: lesson.body, createdAt },
      );
    }
  },

  /** Lessons of versions: Map versionId -> [{ title, body }]. */
  async lessonsOf(connection, versionIds) {
    const map = new Map(versionIds.map((id) => [id, []]));
    if (versionIds.length === 0) return map;
    const list = inList('v', versionIds);
    const result = await connection.execute(
      `SELECT document_version_id, page_or_section, text_content FROM bns_document_chunk
        WHERE document_version_id IN (${list.sql}) ORDER BY document_version_id, chunk_no`,
      list.binds,
    );
    for (const row of result.rows) map.get(toId(row.DOCUMENT_VERSION_ID))?.push({ title: row.PAGE_OR_SECTION, body: row.TEXT_CONTENT });
    return map;
  },

  /** The lessons customers may see now, in the shape of the education module's own lessons. */
  async listPublishedLessons(connection) {
    const result = await connection.execute(
      `SELECT d.document_id, d.title, d.publisher, d.canonical_url, v.version_no, ${tsText('v.published_at')} AS published_at, c.page_or_section, c.text_content
         FROM bns_research_document d
         JOIN bns_document_version v ON v.document_id = d.document_id AND v.workflow_status = 'PUBLISHED'
         JOIN bns_document_chunk c ON c.document_version_id = v.document_version_id
        WHERE d.status = 'APPROVED' AND d.document_type = 'EDUCATION' AND d.access_class = 'PUBLIC'
        ORDER BY d.document_id, c.chunk_no`,
    );
    return result.rows.map((row) => ({
      sourceCode: `RESEARCH_${toId(row.DOCUMENT_ID)}`,
      documentId: toId(row.DOCUMENT_ID),
      documentTitle: row.TITLE,
      publisher: row.PUBLISHER,
      canonicalUrl: row.CANONICAL_URL,
      versionNo: toCount(row.VERSION_NO),
      publishedAt: row.PUBLISHED_AT,
      sectionTitle: row.PAGE_OR_SECTION,
      body: row.TEXT_CONTENT,
    }));
  },

  // ───────────── trading ideas ─────────────

  async replaceIdeas(connection, { versionId, ideas, createdAt }) {
    await connection.execute('DELETE FROM bns_trading_idea WHERE document_version_id = :versionId', { versionId });
    for (const idea of ideas) {
      await connection.execute(
        `INSERT INTO bns_trading_idea (document_version_id, instrument_id, direction, currency, entry_low, entry_high, target_price, stop_price,
                                       valid_from, valid_until, investment_horizon, risk_statement, created_at)
         VALUES (:versionId, :instrumentId, :direction, 'IDR', TO_NUMBER(:entryLow), TO_NUMBER(:entryHigh), TO_NUMBER(:targetPrice), TO_NUMBER(:stopPrice),
                 ${tsParam('validFrom')}, ${tsParam('validUntil')}, :investmentHorizon, :riskStatement, ${tsParam('createdAt')})`,
        {
          versionId,
          instrumentId: idea.instrumentId,
          direction: idea.direction,
          // Money as text with a "." and converted by Oracle with TO_NUMBER: exact, no floating point.
          entryLow: idea.entryLow ?? null,
          entryHigh: idea.entryHigh ?? null,
          targetPrice: idea.targetPrice ?? null,
          stopPrice: idea.stopPrice ?? null,
          validFrom: idea.validFrom,
          validUntil: idea.validUntil,
          investmentHorizon: idea.investmentHorizon,
          riskStatement: idea.riskStatement,
          createdAt,
        },
      );
    }
  },

  /** Ideas of versions: Map versionId -> [...]. Prices are money strings ("8750.00"). */
  async ideasOf(connection, versionIds) {
    const map = new Map(versionIds.map((id) => [id, []]));
    if (versionIds.length === 0) return map;
    const list = inList('v', versionIds);
    const result = await connection.execute(
      `SELECT t.document_version_id, i.symbol, t.direction, t.currency, TO_CHAR(t.entry_low, 'TM9', 'NLS_NUMERIC_CHARACTERS=''.,''') AS entry_low,
              TO_CHAR(t.entry_high, 'TM9', 'NLS_NUMERIC_CHARACTERS=''.,''') AS entry_high,
              TO_CHAR(t.target_price, 'TM9', 'NLS_NUMERIC_CHARACTERS=''.,''') AS target_price,
              TO_CHAR(t.stop_price, 'TM9', 'NLS_NUMERIC_CHARACTERS=''.,''') AS stop_price,
              ${tsText('t.valid_from')} AS valid_from, ${tsText('t.valid_until')} AS valid_until, t.investment_horizon, t.risk_statement
         FROM bns_trading_idea t JOIN bns_instrument i ON i.instrument_id = t.instrument_id
        WHERE t.document_version_id IN (${list.sql}) ORDER BY t.document_version_id, t.trading_idea_id`,
      list.binds,
    );
    for (const row of result.rows) {
      map.get(toId(row.DOCUMENT_VERSION_ID))?.push({
        symbol: row.SYMBOL,
        direction: row.DIRECTION,
        currency: row.CURRENCY,
        entryLow: normalizeDecimal(row.ENTRY_LOW),
        entryHigh: normalizeDecimal(row.ENTRY_HIGH),
        targetPrice: normalizeDecimal(row.TARGET_PRICE),
        stopPrice: normalizeDecimal(row.STOP_PRICE),
        validFrom: row.VALID_FROM,
        validUntil: row.VALID_UNTIL,
        investmentHorizon: row.INVESTMENT_HORIZON,
        riskStatement: row.RISK_STATEMENT,
      });
    }
    return map;
  },

  // ───────────── workflow events ─────────────

  async insertEvent(connection, { versionId, actorUserId, eventType, occurredAt, reason = null, supersedesVersionId = null }) {
    await connection.execute(
      `INSERT INTO bns_research_workflow_event (document_version_id, actor_user_id, event_type, occurred_at, reason, supersedes_version_id, created_at)
       VALUES (:versionId, :actorUserId, :eventType, ${tsParam('occurredAt')}, :reason, :supersedesVersionId, ${tsParam('occurredAt')})`,
      { versionId, actorUserId, eventType, occurredAt, reason, supersedesVersionId },
    );
  },

  async listEvents(connection, versionId) {
    const result = await connection.execute(
      `SELECT e.event_type, e.actor_user_id, u.username, ${tsText('e.occurred_at')} AS occurred_at, e.reason, e.supersedes_version_id
         FROM bns_research_workflow_event e JOIN bns_app_users u ON u.user_id = e.actor_user_id
        WHERE e.document_version_id = :versionId ORDER BY e.occurred_at, e.research_workflow_event_id`,
      { versionId },
    );
    return result.rows.map((row) => ({
      eventType: row.EVENT_TYPE,
      actorUserId: toId(row.ACTOR_USER_ID),
      actorUsername: row.USERNAME,
      occurredAt: row.OCCURRED_AT,
      reason: row.REASON,
      supersedesVersionId: idOrNull(row.SUPERSEDES_VERSION_ID),
    }));
  },

  /** Who submitted the version most recently (the four-eyes check compares against this person). */
  async lastSubmitter(connection, versionId) {
    const result = await connection.execute(
      `SELECT actor_user_id FROM bns_research_workflow_event
        WHERE document_version_id = :versionId AND event_type = 'SUBMITTED'
        ORDER BY occurred_at DESC, research_workflow_event_id DESC FETCH FIRST 1 ROW ONLY`,
      { versionId },
    );
    return result.rows[0] ? toId(result.rows[0].ACTOR_USER_ID) : null;
  },

  // ───────────── access grants ─────────────

  async hasActiveGrant(connection, { userId, documentId, now }) {
    const result = await connection.execute(
      `SELECT COUNT(*) AS n FROM bns_research_access_grant g
        WHERE g.user_id = :userId AND g.document_id = :documentId AND g.valid_from <= ${tsParam('now')}
          AND (g.valid_until IS NULL OR g.valid_until > ${tsParam('now')}) AND (g.revoked_at IS NULL OR g.revoked_at > ${tsParam('now')})`,
      { userId, documentId, now },
    );
    return toCount(result.rows[0].N) > 0;
  },

  async listGrants(connection, documentId) {
    const result = await connection.execute(
      `SELECT ${GRANT_COLUMNS} FROM bns_research_access_grant g JOIN bns_app_users u ON u.user_id = g.user_id
        WHERE g.document_id = :documentId ORDER BY g.research_access_grant_id`,
      { documentId },
    );
    return result.rows.map(mapGrant);
  },

  async findGrant(connection, grantId, { lock = false } = {}) {
    const result = await connection.execute(
      `SELECT ${GRANT_COLUMNS} FROM bns_research_access_grant g JOIN bns_app_users u ON u.user_id = g.user_id
        WHERE g.research_access_grant_id = :grantId ${lock ? 'FOR UPDATE OF g.revoked_at' : ''}`,
      { grantId },
    );
    return result.rows[0] ? mapGrant(result.rows[0]) : null;
  },

  async insertGrant(connection, { userId, documentId, validFrom, validUntil, createdAt }) {
    const result = await connection.execute(
      `INSERT INTO bns_research_access_grant (user_id, document_id, valid_from, valid_until, created_at)
       VALUES (:userId, :documentId, ${tsParam('validFrom')}, ${tsParam('validUntil')}, ${tsParam('createdAt')})
       RETURNING research_access_grant_id INTO :id`,
      { userId, documentId, validFrom, validUntil, createdAt, id: returningId() },
    );
    return toId(result.outBinds.id[0]);
  },

  async revokeGrant(connection, { grantId, revokedAt }) {
    await connection.execute(
      `UPDATE bns_research_access_grant SET revoked_at = ${tsParam('revokedAt')} WHERE research_access_grant_id = :grantId AND revoked_at IS NULL`,
      { grantId, revokedAt },
    );
  },

  /** The user a grant is for: { userId, role, status } or null. */
  async findUser(connection, userId) {
    const result = await connection.execute('SELECT user_id, role, status FROM bns_app_users WHERE user_id = :userId', { userId });
    const row = result.rows[0];
    return row ? { userId: toId(row.USER_ID), role: row.ROLE, status: row.STATUS } : null;
  },

  /** Locks a user row: grants for one user and document are checked and written one at a time. */
  async lockUser(connection, userId) {
    await connection.execute('SELECT user_id FROM bns_app_users WHERE user_id = :userId FOR UPDATE', { userId });
  },
};
