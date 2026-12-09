/**
 * SQL for simulation runs and their ledgers.
 *
 * - `createRunWithLedger` builds a new run: the run row, its cash account and its six ledger
 *   accounts. The caller posts the starting cash afterwards with `postJournal`.
 * - `postJournal` writes one balanced journal: first as DRAFT, then its lines, then POSTED.
 * - `reverseJournal` undoes a posted journal with a new, linked REVERSAL journal.
 * - `readCashParts` reads the numbers behind the cash view (see ledger.rules.js).
 *
 * The database protects posted journals (database_template/db/08-trigger.sql): a POSTED journal
 * or its lines can never be changed or deleted (ORA-20101 / ORA-20103), and a journal can only
 * become POSTED when it has two or more lines and debits equal credits (ORA-20102).
 *
 * Money is written as whole sen (`:amountSen / 100`) and read as exact strings.
 */
import { returningId } from '../../db/oracle.js';
import { dbToMinor, minorToBind } from '../../shared/money.js';
import { toId } from '../../shared/ids.js';
import { sqlTimestampParam as tsParam } from '../../shared/time.js';
import { RUN_LEDGER_ACCOUNTS, assertBalanced, reversalLines } from './ledger.rules.js';

export const ledgerRepository = {
  /**
   * Creates an ACTIVE run with its cash account and ledger accounts.
   * The database allows only one ACTIVE run per account (unique index UX_BNS_PAPER_RUN_ACTIVE).
   * @returns {Promise<{ paperRunId: number, cashAccountId: number }>}
   */
  async createRunWithLedger(connection, { accountId, datasetId, engineVersion, policy, seed, startedAt }) {
    const run = await connection.execute(
      `INSERT INTO bns_paper_run (account_id, dataset_id, engine_version, rules_version, seed, status, started_at,
                                  cash_availability_policy, simulation_policy_id)
       VALUES (:accountId, :datasetId, :engineVersion, :rulesVersion, :seed, 'ACTIVE', ${tsParam('startedAt')},
               'SETTLED_ONLY', :policyId)
       RETURNING paper_run_id INTO :id`,
      {
        accountId,
        datasetId,
        engineVersion,
        rulesVersion: policy.versionCode,
        seed,
        startedAt,
        policyId: policy.simulationPolicyId,
        id: returningId(),
      },
    );
    const paperRunId = toId(run.outBinds.id[0]);

    const cash = await connection.execute(
      `INSERT INTO bns_paper_cash_account (paper_run_id, currency) VALUES (:paperRunId, 'IDR')
       RETURNING cash_account_id INTO :id`,
      { paperRunId, id: returningId() },
    );
    const cashAccountId = toId(cash.outBinds.id[0]);

    for (const { code, normalSide } of RUN_LEDGER_ACCOUNTS) {
      await connection.execute(
        `INSERT INTO bns_ledger_account (paper_run_id, paper_cash_account_id, code, currency, normal_side)
         VALUES (:paperRunId, :cashAccountId, :code, 'IDR', :normalSide)`,
        // Only the SETTLED_CASH ledger account points at the cash account.
        { paperRunId, cashAccountId: code === 'SETTLED_CASH' ? cashAccountId : null, code, normalSide },
      );
    }
    return { paperRunId, cashAccountId };
  },

  /** Closes a run. Its orders, journals and positions stay as history. */
  async archiveRun(connection, { paperRunId, endedAt }) {
    await connection.execute(
      `UPDATE bns_paper_run SET status = 'ARCHIVED', ended_at = ${tsParam('endedAt')}
        WHERE paper_run_id = :paperRunId AND status = 'ACTIVE'`,
      { paperRunId, endedAt },
    );
  },

  /**
   * Writes one balanced journal and its lines, and posts it. Returns the journal id.
   * Throws before writing if the lines do not balance.
   * `eventKey` must be unique within the run (for example "transfer:<key>"); writing the same
   * business event twice fails on the unique constraint instead of doubling the money.
   *
   * Order of writes (needed by the database triggers): journal as DRAFT -> its lines -> POSTED.
   * All three happen in the caller's transaction, so nobody ever sees a half-written journal.
   * @param {number} [reversalOfId] only for REVERSAL journals: the journal being undone
   */
  async postJournal(connection, { paperRunId, eventKey, eventType, effectiveAt, lines, reversalOfId = null }) {
    assertBalanced(lines);
    const journal = await connection.execute(
      `INSERT INTO bns_ledger_journal (paper_run_id, event_key, event_type, status, effective_at, reversal_of_id)
       VALUES (:paperRunId, :eventKey, :eventType, 'DRAFT', ${tsParam('effectiveAt')}, :reversalOfId)
       RETURNING journal_id INTO :id`,
      { paperRunId, eventKey, eventType, effectiveAt, reversalOfId, id: returningId() },
    );
    const journalId = toId(journal.outBinds.id[0]);

    for (const [index, line] of lines.entries()) {
      // The ledger account is looked up inside the INSERT, so a line can only use an account of this run.
      const result = await connection.execute(
        `INSERT INTO bns_ledger_entry (journal_id, ledger_account_id, line_no, side, amount)
         SELECT :journalId, la.ledger_account_id, :lineNo, :side, :amountSen / 100
           FROM bns_ledger_account la
          WHERE la.paper_run_id = :paperRunId AND la.code = :code AND la.currency = 'IDR'`,
        { journalId, lineNo: index + 1, side: line.side, amountSen: minorToBind(line.amountMinor), paperRunId, code: line.code },
      );
      if (result.rowsAffected !== 1) throw new Error(`LEDGER_ACCOUNT_MISSING:${line.code}`);
    }
    // The trigger checks the lines again here (two or more, debits = credits) before it allows POSTED.
    await connection.execute(
      `UPDATE bns_ledger_journal SET status = 'POSTED', posted_at = ${tsParam('effectiveAt')}
        WHERE journal_id = :journalId AND status = 'DRAFT'`,
      { journalId, effectiveAt },
    );
    return journalId;
  },

  /**
   * Undoes a posted journal: writes a new REVERSAL journal with the same lines, sides swapped,
   * linked to the original by `reversal_of_id`. The original stays exactly as it was.
   * Its event key is "reversal:<journalId>", so the same journal can be reversed only once.
   * A reversal itself is never reversed (that would hide the history); post a new, correct
   * journal instead. A wrong amount is fixed the same way.
   * @returns {Promise<number>} the id of the reversal journal
   */
  async reverseJournal(connection, { journalId, effectiveAt }) {
    const original = await connection.execute(
      `SELECT j.paper_run_id, j.status, j.event_type, la.code, e.side, e.amount
         FROM bns_ledger_journal j
         JOIN bns_ledger_entry e ON e.journal_id = j.journal_id
         JOIN bns_ledger_account la ON la.ledger_account_id = e.ledger_account_id
        WHERE j.journal_id = :journalId
        ORDER BY e.line_no`,
      { journalId },
    );
    if (!original.rows.length) throw new Error(`JOURNAL_NOT_FOUND:${journalId}`);
    if (original.rows[0].STATUS !== 'POSTED') throw new Error(`JOURNAL_NOT_POSTED:${journalId}`);
    if (original.rows[0].EVENT_TYPE === 'REVERSAL') throw new Error(`JOURNAL_IS_REVERSAL:${journalId}`);
    const lines = original.rows.map((row) => ({ code: row.CODE, side: row.SIDE, amountMinor: dbToMinor(row.AMOUNT) }));
    return this.postJournal(connection, {
      paperRunId: toId(original.rows[0].PAPER_RUN_ID),
      eventKey: `reversal:${journalId}`,
      eventType: 'REVERSAL',
      effectiveAt,
      lines: reversalLines(lines),
      reversalOfId: journalId,
    });
  },

  /**
   * Net balance (posted debits minus posted credits, in sen) of every ledger account of a run,
   * keyed by code. Accounts without posted lines are 0n. Only POSTED journals count.
   */
  async readRunBalances(connection, paperRunId) {
    const balances = await connection.execute(
      `SELECT la.code, SUM(CASE WHEN e.side = 'DEBIT' THEN e.amount ELSE -e.amount END) AS net
         FROM bns_ledger_entry e
         JOIN bns_ledger_journal j ON j.journal_id = e.journal_id AND j.status = 'POSTED'
         JOIN bns_ledger_account la ON la.ledger_account_id = e.ledger_account_id
        WHERE la.paper_run_id = :paperRunId
        GROUP BY la.code`,
      { paperRunId },
    );
    const net = Object.fromEntries(RUN_LEDGER_ACCOUNTS.map(({ code }) => [code, 0n]));
    for (const row of balances.rows) net[row.CODE] = dbToMinor(row.NET);
    return net;
  },

  /**
   * The numbers behind the cash view of a run, in sen.
   * Call inside `withReadOnlySnapshot` (or under the run lock) so all parts match one moment.
   */
  async readCashParts(connection, { paperRunId, cashAccountId }) {
    const net = await this.readRunBalances(connection, paperRunId);

    const reserved = await connection.execute(
      `SELECT NVL(SUM(r.reserved_cash), 0) AS total
         FROM bns_order_reservation r
         JOIN bns_trade_order o ON o.order_id = r.order_id
        WHERE o.paper_run_id = :paperRunId AND r.status = 'ACTIVE' AND r.cash_account_id IS NOT NULL`,
      { paperRunId },
    );
    const withdrawals = await connection.execute(
      `SELECT NVL(SUM(amount), 0) AS total
         FROM bns_paper_transfer
        WHERE cash_account_id = :cashAccountId AND direction = 'WITHDRAW' AND status = 'REQUESTED'`,
      { cashAccountId },
    );
    return {
      settledCashNet: net.SETTLED_CASH ?? 0n,
      payableNet: net.PAYABLE ?? 0n,
      receivableNet: net.RECEIVABLE ?? 0n,
      reservedForBuys: dbToMinor(reserved.rows[0].TOTAL),
      pendingWithdrawals: dbToMinor(withdrawals.rows[0].TOTAL),
    };
  },

  /** The amount of one line of a posted journal (for example the PAYABLE line of a buy fill). */
  async journalLineAmount(connection, { journalId, code }) {
    const result = await connection.execute(
      `SELECT e.amount FROM bns_ledger_entry e JOIN bns_ledger_account la ON la.ledger_account_id = e.ledger_account_id
        WHERE e.journal_id = :journalId AND la.code = :code`,
      { journalId, code },
    );
    return result.rows[0] ? dbToMinor(result.rows[0].AMOUNT) : null;
  },
};
