/**
 * SQL for generated documents: bns_generated_document (one row per document version) and
 * bns_document_generation_event (append-only history of each generation attempt).
 *
 * The data queries read only saved rows (fills, fee lines, posted journals, completed transfers)
 * and always filter on the document's data cutoff, so every part of a document describes the same
 * moment, and making it again from the same rows gives the same numbers.
 *
 * Ownership: rows are matched to the customer through bns_investment_account.user_id. The service
 * decides who may see what; this file only reads and writes.
 */
import { returningId } from '../../db/oracle.js';
import { isUniqueViolation } from '../../db/oracleErrors.js';
import { toCount, toId } from '../../shared/ids.js';
import { dbToMinor, normalizeDecimal } from '../../shared/money.js';
import { sqlTimestampParam as tsParam, sqlTimestampText as tsText } from '../../shared/time.js';

const DOCUMENT_COLUMNS = `
  d.generated_document_id, d.account_id, a.user_id, d.paper_run_id, d.document_type, d.order_id,
  TO_CHAR(d.period_start, 'YYYY-MM-DD') AS period_start, TO_CHAR(d.period_end, 'YYYY-MM-DD') AS period_end,
  d.version_no, d.template_version, ${tsText('d.data_cutoff_at')} AS data_cutoff_at, d.status, d.storage_key, d.sha256,
  d.supersedes_document_id, ${tsText('d.created_at')} AS created_at,
  (SELECT ${tsText('MAX(e.occurred_at)')} FROM bns_document_generation_event e
    WHERE e.generated_document_id = d.generated_document_id AND e.event_type = 'SUCCEEDED') AS generated_at`;

const DOCUMENT_FROM = `
  FROM bns_generated_document d
  JOIN bns_investment_account a ON a.account_id = d.account_id`;

function mapDocument(row) {
  return {
    documentId: toId(row.GENERATED_DOCUMENT_ID),
    accountId: toId(row.ACCOUNT_ID),
    userId: toId(row.USER_ID),
    paperRunId: row.PAPER_RUN_ID === null ? null : toId(row.PAPER_RUN_ID),
    documentType: row.DOCUMENT_TYPE,
    orderId: row.ORDER_ID === null ? null : toId(row.ORDER_ID),
    periodStart: row.PERIOD_START,
    periodEnd: row.PERIOD_END,
    versionNo: toCount(row.VERSION_NO),
    templateVersion: row.TEMPLATE_VERSION,
    dataCutoffAt: row.DATA_CUTOFF_AT,
    status: row.STATUS,
    storageKey: row.STORAGE_KEY,
    sha256: row.SHA256,
    supersedesDocumentId: row.SUPERSEDES_DOCUMENT_ID === null ? null : toId(row.SUPERSEDES_DOCUMENT_ID),
    createdAt: row.CREATED_AT,
    generatedAt: row.GENERATED_AT,
  };
}

/** Optional filters for the documents list. */
function listFilter({ documentType, paperRunId }) {
  let sql = ' WHERE d.account_id = :accountId';
  if (documentType) sql += ' AND d.document_type = :documentType';
  if (paperRunId) sql += ' AND d.paper_run_id = :paperRunId';
  return sql;
}

export const documentsRepository = {
  // ── Requests ────────────────────────────────────────────────────────────

  /** The order a confirmation is for, with its owner and how much of it filled. */
  async findOrderForConfirmation(connection, orderId) {
    const result = await connection.execute(
      `SELECT o.order_id, o.account_id, o.paper_run_id, o.status, a.user_id,
              (SELECT NVL(SUM(f.quantity), 0) FROM bns_execution_fill f WHERE f.order_id = o.order_id) AS filled_quantity
         FROM bns_trade_order o
         JOIN bns_investment_account a ON a.account_id = o.account_id
        WHERE o.order_id = :orderId`,
      { orderId },
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      orderId: toId(row.ORDER_ID),
      accountId: toId(row.ACCOUNT_ID),
      paperRunId: toId(row.PAPER_RUN_ID),
      userId: toId(row.USER_ID),
      status: row.STATUS,
      filledQuantity: toCount(row.FILLED_QUANTITY),
    };
  },

  /** A customer's account with its runs (the active one first), or null when it is not theirs. */
  async findAccountRuns(connection, { accountId, userId }) {
    const result = await connection.execute(
      `SELECT r.paper_run_id, r.status, TO_CHAR(FROM_TZ(r.started_at, 'UTC') AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS started_on,
              TO_CHAR(FROM_TZ(r.ended_at, 'UTC') AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS ended_on
         FROM bns_investment_account a
         LEFT JOIN bns_paper_run r ON r.account_id = a.account_id
        WHERE a.account_id = :accountId AND a.user_id = :userId
        ORDER BY CASE r.status WHEN 'ACTIVE' THEN 0 ELSE 1 END, r.paper_run_id DESC`,
      { accountId, userId },
    );
    if (result.rows.length === 0) return null;
    return result.rows
      .filter((row) => row.PAPER_RUN_ID !== null)
      .map((row) => ({ paperRunId: toId(row.PAPER_RUN_ID), status: row.STATUS, startedOn: row.STARTED_ON, endedOn: row.ENDED_ON }));
  },

  /**
   * Adds a PENDING document. Returns its id, or null when this version already exists
   * (unique keys ux_bns_generated_document_confirmation / _statement).
   */
  async insertDocument(connection, d) {
    try {
      const result = await connection.execute(
        `INSERT INTO bns_generated_document
                (account_id, paper_run_id, document_type, order_id, period_start, period_end, version_no,
                 template_version, data_cutoff_at, status, is_simulated)
         VALUES (:accountId, :paperRunId, :documentType, :orderId,
                 TO_DATE(:periodStart, 'YYYY-MM-DD'), TO_DATE(:periodEnd, 'YYYY-MM-DD'), :versionNo,
                 :templateVersion, ${tsParam('cutoffAt')}, 'PENDING', 1)
         RETURNING generated_document_id INTO :id`,
        {
          accountId: d.accountId,
          paperRunId: d.paperRunId,
          documentType: d.documentType,
          orderId: d.orderId ?? null,
          periodStart: d.periodStart ?? null,
          periodEnd: d.periodEnd ?? null,
          versionNo: d.versionNo,
          templateVersion: d.templateVersion,
          cutoffAt: d.cutoffAt,
          id: returningId(),
        },
      );
      return toId(result.outBinds.id[0]);
    } catch (error) {
      if (isUniqueViolation(error)) return null;
      throw error;
    }
  },

  /** The newest version of an order's confirmation, or null. */
  async findConfirmation(connection, orderId) {
    const result = await connection.execute(
      `SELECT ${DOCUMENT_COLUMNS} ${DOCUMENT_FROM}
        WHERE d.document_type = 'TRADE_CONFIRMATION' AND d.order_id = :orderId
        ORDER BY d.version_no DESC FETCH FIRST 1 ROWS ONLY`,
      { orderId },
    );
    return result.rows[0] ? mapDocument(result.rows[0]) : null;
  },

  /** The newest version of a run's statement for one period, or null. */
  async findStatement(connection, { paperRunId, periodStart, periodEnd }) {
    const result = await connection.execute(
      `SELECT ${DOCUMENT_COLUMNS} ${DOCUMENT_FROM}
        WHERE d.document_type = 'MONTHLY_STATEMENT' AND d.paper_run_id = :paperRunId
          AND d.period_start = TO_DATE(:periodStart, 'YYYY-MM-DD') AND d.period_end = TO_DATE(:periodEnd, 'YYYY-MM-DD')
        ORDER BY d.version_no DESC FETCH FIRST 1 ROWS ONLY`,
      { paperRunId, periodStart, periodEnd },
    );
    return result.rows[0] ? mapDocument(result.rows[0]) : null;
  },

  async addEvent(connection, { documentId, attemptNo, eventType, occurredAt, errorCode = null, errorDetail = null }) {
    await connection.execute(
      `INSERT INTO bns_document_generation_event (generated_document_id, attempt_no, event_type, occurred_at, error_code, error_detail_redacted)
       VALUES (:documentId, :attemptNo, :eventType, ${tsParam('occurredAt')}, :errorCode, :errorDetail)`,
      { documentId, attemptNo, eventType, occurredAt, errorCode, errorDetail },
    );
  },

  // ── Reading ─────────────────────────────────────────────────────────────

  async countDocuments(connection, filter) {
    const result = await connection.execute(`SELECT COUNT(*) AS total FROM bns_generated_document d ${listFilter(filter)}`, {
      accountId: filter.accountId,
      ...(filter.documentType ? { documentType: filter.documentType } : {}),
      ...(filter.paperRunId ? { paperRunId: filter.paperRunId } : {}),
    });
    return toCount(result.rows[0].TOTAL);
  },

  /** Newest first. */
  async listDocuments(connection, filter, { offset, limit }) {
    const result = await connection.execute(
      `SELECT ${DOCUMENT_COLUMNS} ${DOCUMENT_FROM} ${listFilter(filter)}
        ORDER BY d.created_at DESC, d.generated_document_id DESC
        OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
      {
        accountId: filter.accountId,
        ...(filter.documentType ? { documentType: filter.documentType } : {}),
        ...(filter.paperRunId ? { paperRunId: filter.paperRunId } : {}),
        offset,
        limit,
      },
    );
    return result.rows.map(mapDocument);
  },

  async findDocument(connection, documentId) {
    const result = await connection.execute(`SELECT ${DOCUMENT_COLUMNS} ${DOCUMENT_FROM} WHERE d.generated_document_id = :documentId`, { documentId });
    return result.rows[0] ? mapDocument(result.rows[0]) : null;
  },

  // ── Generation (worker) ─────────────────────────────────────────────────

  /**
   * Locks one PENDING document that is due, or returns null. A document whose last attempt failed
   * waits 1, 2, 4 … minutes (at most 1 hour, see retryDelaySeconds). SKIP LOCKED lets two workers
   * run side by side without taking the same document. Keep the transaction open while the
   * document is made, so the lock holds until it is GENERATED or the attempt is recorded.
   */
  async lockNextPending(connection, { now, claimSeconds = 300 }) {
    const result = await connection.execute(
      `SELECT d.generated_document_id
         FROM bns_generated_document d
        WHERE d.status = 'PENDING'
          -- not claimed by a worker that is still making it (STARTED without an outcome, recently)
          AND NOT EXISTS (
                SELECT 1 FROM bns_document_generation_event s
                 WHERE s.generated_document_id = d.generated_document_id AND s.event_type = 'STARTED'
                   AND s.occurred_at > ${tsParam('now')} - NUMTODSINTERVAL(:claimSeconds, 'SECOND')
                   AND NOT EXISTS (
                         SELECT 1 FROM bns_document_generation_event o
                          WHERE o.generated_document_id = s.generated_document_id AND o.attempt_no = s.attempt_no
                            AND o.event_type IN ('SUCCEEDED', 'FAILED')))
          AND NOT EXISTS (
                SELECT 1 FROM bns_document_generation_event e
                 WHERE e.generated_document_id = d.generated_document_id AND e.event_type = 'FAILED'
                   AND e.occurred_at > ${tsParam('now')}
                       - NUMTODSINTERVAL(LEAST(60 * POWER(2, e.attempt_no - 1), 3600), 'SECOND'))
          AND ROWNUM <= 5
          FOR UPDATE SKIP LOCKED`,
      { now, claimSeconds },
    );
    if (result.rows.length === 0) return null;
    return this.findDocument(connection, toId(result.rows[0].GENERATED_DOCUMENT_ID));
  },

  /** The number of the last attempt (0 when none started yet). */
  async lastAttemptNo(connection, documentId) {
    const result = await connection.execute(
      `SELECT NVL(MAX(attempt_no), 0) AS last_attempt FROM bns_document_generation_event
        WHERE generated_document_id = :documentId AND event_type IN ('STARTED', 'FAILED')`,
      { documentId },
    );
    return toCount(result.rows[0].LAST_ATTEMPT);
  },

  /**
   * PENDING -> GENERATED with the stored file. Returns false when the row is not PENDING, or when
   * `attemptNo` is no longer its newest attempt (a slow worker whose claim ran out).
   */
  async markGenerated(connection, { documentId, storageKey, sha256, attemptNo }) {
    const result = await connection.execute(
      `UPDATE bns_generated_document SET status = 'GENERATED', storage_key = :storageKey, sha256 = :sha256
        WHERE generated_document_id = :documentId AND status = 'PENDING'
          AND (SELECT MAX(attempt_no) FROM bns_document_generation_event WHERE generated_document_id = :documentId) = :attemptNo`,
      { documentId, storageKey, sha256, attemptNo },
    );
    return result.rowsAffected === 1;
  },

  async markFailed(connection, documentId) {
    await connection.execute(`UPDATE bns_generated_document SET status = 'FAILED' WHERE generated_document_id = :documentId AND status = 'PENDING'`, {
      documentId,
    });
  },

  /** Who owns the account and in which language they read (for the document text). */
  async findHolder(connection, accountId) {
    const result = await connection.execute(
      `SELECT u.username, a.label, NVL(p.language_code, 'id') AS language_code
         FROM bns_investment_account a
         JOIN bns_app_users u ON u.user_id = a.user_id
         LEFT JOIN bns_user_preference p ON p.user_id = a.user_id
        WHERE a.account_id = :accountId`,
      { accountId },
    );
    const row = result.rows[0];
    return { holder: row.USERNAME, accountLabel: row.LABEL, language: row.LANGUAGE_CODE };
  },

  /**
   * Everything a trade confirmation shows. Fills and fees are read up to and including the cutoff:
   * the confirmation is requested once the order is final, which can be the same moment as its last
   * fill. (A statement's cutoff is the exclusive end of its month instead.)
   */
  async confirmationData(connection, { orderId, cutoffAt }) {
    const order = await connection.execute(
      `SELECT o.order_id, o.account_id, o.paper_run_id, o.side, o.order_type, o.time_in_force, o.quantity, o.limit_price, o.status,
              ${tsText('o.submitted_at')} AS submitted_at, i.symbol, i.name
         FROM bns_trade_order o
         JOIN bns_instrument i ON i.instrument_id = o.instrument_id
        WHERE o.order_id = :orderId`,
      { orderId },
    );
    const o = order.rows[0];
    const fills = await connection.execute(
      `SELECT f.fill_id, ${tsText('f.executed_at')} AS executed_at, f.quantity, f.price,
              (SELECT NVL(SUM(c.amount), 0) FROM bns_fill_charge c WHERE c.fill_id = f.fill_id) AS fee
         FROM bns_execution_fill f
        WHERE f.order_id = :orderId AND f.executed_at <= ${tsParam('cutoffAt')}
        ORDER BY f.executed_at, f.fill_id`,
      { orderId, cutoffAt },
    );
    const charges = await connection.execute(
      `SELECT c.charge_code, SUM(c.amount) AS total
         FROM bns_fill_charge c
         JOIN bns_execution_fill f ON f.fill_id = c.fill_id
        WHERE f.order_id = :orderId AND f.executed_at <= ${tsParam('cutoffAt')}
        GROUP BY c.charge_code
        ORDER BY CASE c.charge_code WHEN 'BROKER' THEN 1 WHEN 'EXCHANGE' THEN 2 WHEN 'TAX' THEN 3 ELSE 4 END`,
      { orderId, cutoffAt },
    );
    return {
      accountId: toId(o.ACCOUNT_ID),
      paperRunId: toId(o.PAPER_RUN_ID),
      order: {
        orderId: toId(o.ORDER_ID),
        side: o.SIDE,
        orderType: o.ORDER_TYPE,
        timeInForce: o.TIME_IN_FORCE,
        quantity: toCount(o.QUANTITY),
        limitPrice: normalizeDecimal(o.LIMIT_PRICE),
        status: o.STATUS,
        submittedAt: o.SUBMITTED_AT,
      },
      instrument: { symbol: o.SYMBOL, name: o.NAME },
      fills: fills.rows.map((row) => ({
        fillId: toId(row.FILL_ID),
        executedAt: row.EXECUTED_AT,
        quantity: toCount(row.QUANTITY),
        priceMinor: dbToMinor(row.PRICE),
        feeMinor: dbToMinor(row.FEE),
      })),
      charges: Object.fromEntries(charges.rows.map((row) => [row.CHARGE_CODE, dbToMinor(row.TOTAL)])),
    };
  },

  /**
   * Everything a monthly statement shows, for the run and the moments [startsAt, cutoffAt).
   * Balances come from posted journals; the starting cash of a run counts as a cash movement.
   */
  async statementData(connection, { paperRunId, startsAt, cutoffAt }) {
    const balancesAt = async (moment) => {
      const result = await connection.execute(
        `SELECT la.code, la.normal_side,
                NVL(SUM(CASE WHEN j.journal_id IS NOT NULL THEN CASE WHEN e.side = 'DEBIT' THEN e.amount ELSE -e.amount END END), 0) AS net
           FROM bns_ledger_account la
           LEFT JOIN bns_ledger_entry e ON e.ledger_account_id = la.ledger_account_id
           LEFT JOIN bns_ledger_journal j ON j.journal_id = e.journal_id AND j.status = 'POSTED' AND j.effective_at < ${tsParam('moment')}
          WHERE la.paper_run_id = :paperRunId AND la.code IN ('SETTLED_CASH', 'RECEIVABLE', 'PAYABLE')
          GROUP BY la.code, la.normal_side`,
        { paperRunId, moment },
      );
      const balances = { SETTLED_CASH: 0n, RECEIVABLE: 0n, PAYABLE: 0n };
      for (const row of result.rows) {
        const net = dbToMinor(row.NET);
        balances[row.CODE] = row.NORMAL_SIDE === 'DEBIT' ? net : -net;
      }
      return balances;
    };

    const movements = await connection.execute(
      `SELECT ${tsText('t.completed_at')} AS moved_at, t.direction, t.amount, t.paper_transfer_id AS sort_id
         FROM bns_paper_transfer t
         JOIN bns_paper_cash_account c ON c.cash_account_id = t.cash_account_id
        WHERE c.paper_run_id = :paperRunId AND t.status = 'COMPLETED'
          AND t.completed_at >= ${tsParam('startsAt')} AND t.completed_at < ${tsParam('cutoffAt')}
       UNION ALL
       SELECT ${tsText('j.effective_at')}, 'SEED', e.amount, j.journal_id
         FROM bns_ledger_journal j
         JOIN bns_ledger_entry e ON e.journal_id = j.journal_id AND e.side = 'DEBIT'
         JOIN bns_ledger_account la ON la.ledger_account_id = e.ledger_account_id AND la.code = 'SETTLED_CASH'
        WHERE j.paper_run_id = :paperRunId AND j.event_type = 'SEED' AND j.status = 'POSTED'
          AND j.effective_at >= ${tsParam('startsAt')} AND j.effective_at < ${tsParam('cutoffAt')}
        ORDER BY 1, 4`,
      { paperRunId, startsAt, cutoffAt },
    );

    const fills = await connection.execute(
      `SELECT f.fill_id, f.order_id, ${tsText('f.executed_at')} AS executed_at, f.quantity, f.price, o.side, i.symbol,
              (SELECT NVL(SUM(c.amount), 0) FROM bns_fill_charge c WHERE c.fill_id = f.fill_id) AS fee
         FROM bns_execution_fill f
         JOIN bns_trade_order o ON o.order_id = f.order_id
         JOIN bns_instrument i ON i.instrument_id = o.instrument_id
        WHERE o.paper_run_id = :paperRunId
          AND f.executed_at >= ${tsParam('startsAt')} AND f.executed_at < ${tsParam('cutoffAt')}
        ORDER BY f.executed_at, f.fill_id`,
      { paperRunId, startsAt, cutoffAt },
    );

    const holdings = await connection.execute(
      `SELECT i.symbol, i.name, SUM(CASE o.side WHEN 'BUY' THEN f.quantity ELSE -f.quantity END) AS quantity
         FROM bns_execution_fill f
         JOIN bns_trade_order o ON o.order_id = f.order_id
         JOIN bns_instrument i ON i.instrument_id = o.instrument_id
        WHERE o.paper_run_id = :paperRunId AND f.executed_at < ${tsParam('cutoffAt')}
        GROUP BY i.symbol, i.name
       HAVING SUM(CASE o.side WHEN 'BUY' THEN f.quantity ELSE -f.quantity END) <> 0
        ORDER BY i.symbol`,
      { paperRunId, cutoffAt },
    );

    return {
      opening: await balancesAt(startsAt),
      closing: await balancesAt(cutoffAt),
      transfers: movements.rows.map((row) => ({ completedAt: row.MOVED_AT, direction: row.DIRECTION, amountMinor: dbToMinor(row.AMOUNT) })),
      fills: fills.rows.map((row) => ({
        fillId: toId(row.FILL_ID),
        orderId: toId(row.ORDER_ID),
        executedAt: row.EXECUTED_AT,
        quantity: toCount(row.QUANTITY),
        priceMinor: dbToMinor(row.PRICE),
        side: row.SIDE,
        symbol: row.SYMBOL,
        feeMinor: dbToMinor(row.FEE),
      })),
      holdings: holdings.rows.map((row) => ({ symbol: row.SYMBOL, name: row.NAME, quantity: toCount(row.QUANTITY) })),
    };
  },
};
