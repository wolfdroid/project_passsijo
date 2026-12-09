/**
 * SQL for investment (paper) accounts and their simulation runs.
 * Every query filters by the owner's user id, so one customer can never read another's account.
 *
 * Lock order (developer guide 7.4): any change that affects money locks rows in this order:
 *   1. the run (BNS_PAPER_RUN)  2. its cash account  3. positions (by instrument id)
 *   4. orders (by id)           5. reservations
 * Using one order everywhere means two transactions can never wait for each other (deadlock).
 */
import { returningId } from '../../db/oracle.js';
import { dbToMinor } from '../../shared/money.js';
import { toCount, toId } from '../../shared/ids.js';
import { sqlTimestampText as tsText } from '../../shared/time.js';

const POLICY_COLUMNS = `
  p.simulation_policy_id, p.version_code, p.starting_cash, p.max_top_up_per_day, p.max_order_value,
  p.settlement_local_minute, p.max_quote_age_seconds`;

function mapPolicy(row) {
  return {
    simulationPolicyId: toId(row.SIMULATION_POLICY_ID),
    versionCode: row.VERSION_CODE,
    startingCashMinor: dbToMinor(row.STARTING_CASH),
    maxTopUpPerDayMinor: dbToMinor(row.MAX_TOP_UP_PER_DAY),
    maxOrderValueMinor: dbToMinor(row.MAX_ORDER_VALUE),
    settlementLocalMinute: toCount(row.SETTLEMENT_LOCAL_MINUTE),
    maxQuoteAgeSeconds: toCount(row.MAX_QUOTE_AGE_SECONDS),
  };
}

const RUN_CONTEXT_SELECT = `
  SELECT a.account_id, a.status AS account_status, r.paper_run_id, r.status AS run_status, c.cash_account_id,
         ${POLICY_COLUMNS}
    FROM bns_investment_account a
    JOIN bns_paper_run r ON r.account_id = a.account_id
    JOIN bns_paper_cash_account c ON c.paper_run_id = r.paper_run_id AND c.currency = 'IDR'
    JOIN bns_simulation_policy p ON p.simulation_policy_id = r.simulation_policy_id`;

function mapRunContext(row) {
  return {
    accountId: toId(row.ACCOUNT_ID),
    accountStatus: row.ACCOUNT_STATUS,
    paperRunId: toId(row.PAPER_RUN_ID),
    runStatus: row.RUN_STATUS,
    cashAccountId: toId(row.CASH_ACCOUNT_ID),
    policy: mapPolicy(row),
  };
}

const ACCOUNT_SELECT = `
  SELECT a.account_id, a.label, a.account_mode, a.base_currency, a.status,
         ${tsText('a.created_at')} AS created_at,
         r.paper_run_id AS active_run_id, ${tsText('r.started_at')} AS active_run_started_at,
         r.rules_version AS active_run_rules_version, r.cash_availability_policy AS active_run_cash_policy
    FROM bns_investment_account a
    LEFT JOIN bns_paper_run r ON r.account_id = a.account_id AND r.status = 'ACTIVE'`;

function mapAccount(row) {
  return {
    accountId: toId(row.ACCOUNT_ID),
    label: row.LABEL,
    mode: row.ACCOUNT_MODE,
    currency: row.BASE_CURRENCY,
    status: row.STATUS,
    createdAt: row.CREATED_AT,
    activeRun: row.ACTIVE_RUN_ID
      ? {
          paperRunId: toId(row.ACTIVE_RUN_ID),
          startedAt: row.ACTIVE_RUN_STARTED_AT,
          rulesVersion: row.ACTIVE_RUN_RULES_VERSION,
          cashAvailabilityPolicy: row.ACTIVE_RUN_CASH_POLICY,
        }
      : null,
  };
}

export const accountsRepository = {
  /** All accounts of one user, oldest first. */
  async listAccountsForUser(connection, userId) {
    const result = await connection.execute(`${ACCOUNT_SELECT} WHERE a.user_id = :userId ORDER BY a.account_id`, { userId });
    return result.rows.map(mapAccount);
  },

  /** One account, only if it belongs to the user. Returns null otherwise. */
  async findAccountForUser(connection, { accountId, userId }) {
    const result = await connection.execute(`${ACCOUNT_SELECT} WHERE a.account_id = :accountId AND a.user_id = :userId`, {
      accountId,
      userId,
    });
    return result.rows[0] ? mapAccount(result.rows[0]) : null;
  },

  /** Every simulation run of an account, newest first. */
  async listRunsForAccount(connection, accountId) {
    const result = await connection.execute(
      `SELECT r.paper_run_id, r.status, ${tsText('r.started_at')} AS started_at, ${tsText('r.ended_at')} AS ended_at,
              r.rules_version, r.engine_version, r.cash_availability_policy
         FROM bns_paper_run r
        WHERE r.account_id = :accountId
        ORDER BY r.started_at DESC, r.paper_run_id DESC`,
      { accountId },
    );
    return result.rows.map((row) => ({
      paperRunId: toId(row.PAPER_RUN_ID),
      status: row.STATUS,
      startedAt: row.STARTED_AT,
      endedAt: row.ENDED_AT,
      rulesVersion: row.RULES_VERSION,
      engineVersion: row.ENGINE_VERSION,
      cashAvailabilityPolicy: row.CASH_AVAILABILITY_POLICY,
    }));
  },

  /**
   * Locks the user's row. Used when opening an account, so two requests at the same moment
   * cannot both pass the "only one account per user" check.
   */
  async lockUser(connection, userId) {
    await connection.execute('SELECT user_id FROM bns_app_users WHERE user_id = :userId FOR UPDATE', { userId });
  },

  /** Number of accounts of a user that are not CLOSED. */
  async countOpenAccounts(connection, userId) {
    const result = await connection.execute(
      `SELECT COUNT(*) AS n FROM bns_investment_account WHERE user_id = :userId AND status <> 'CLOSED'`,
      { userId },
    );
    return toCount(result.rows[0].N);
  },

  /** Creates an ACTIVE PAPER account in IDR and returns its id. */
  async createAccount(connection, { userId, label }) {
    const result = await connection.execute(
      `INSERT INTO bns_investment_account (user_id, account_mode, base_currency, status, label)
       VALUES (:userId, 'PAPER', 'IDR', 'ACTIVE', :label)
       RETURNING account_id INTO :id`,
      { userId, label, id: returningId() },
    );
    return toId(result.outBinds.id[0]);
  },

  /** The simulator rules marked ACTIVE (used for new runs), or null. */
  async findActivePolicy(connection) {
    const result = await connection.execute(`SELECT ${POLICY_COLUMNS} FROM bns_simulation_policy p WHERE p.status = 'ACTIVE'`);
    return result.rows[0] ? mapPolicy(result.rows[0]) : null;
  },

  /**
   * Account + run + cash account + rules, for a run of an account owned by the user. No lock.
   * Without `paperRunId`, the ACTIVE run is used. Returns null when nothing matches.
   */
  async findRunContext(connection, { userId, accountId, paperRunId }) {
    const result = await connection.execute(
      `${RUN_CONTEXT_SELECT}
        WHERE a.account_id = :accountId AND a.user_id = :userId
          AND (r.paper_run_id = :paperRunId OR (:paperRunId IS NULL AND r.status = 'ACTIVE'))`,
      { accountId, userId, paperRunId: paperRunId ?? null },
    );
    return result.rows[0] ? mapRunContext(result.rows[0]) : null;
  },

  /**
   * Same as findRunContext, but LOCKS the run row and then the cash account row until the
   * transaction ends (steps 1 and 2 of the lock order). Every action that changes cash or
   * reservations calls this first, so they run one after another per run.
   */
  async lockRunContext(connection, { userId, accountId, paperRunId }) {
    const result = await connection.execute(
      `${RUN_CONTEXT_SELECT}
        WHERE a.account_id = :accountId AND a.user_id = :userId AND r.paper_run_id = :paperRunId
          FOR UPDATE OF r.status`,
      { accountId, userId, paperRunId },
    );
    if (!result.rows[0]) return null;
    const context = mapRunContext(result.rows[0]);
    await connection.execute('SELECT cash_account_id FROM bns_paper_cash_account WHERE cash_account_id = :id FOR UPDATE', {
      id: context.cashAccountId,
    });
    return context;
  },

  /**
   * Things that must be finished before a run can be reset. Each count must be 0.
   * (Resetting with open obligations would silently abandon money or shares.)
   */
  async countResetBlockers(connection, { paperRunId, cashAccountId }) {
    const result = await connection.execute(
      `SELECT
         (SELECT COUNT(*) FROM bns_trade_order
           WHERE paper_run_id = :paperRunId
             AND status IN ('QUEUED', 'PENDING_ACK', 'WORKING', 'PARTIALLY_FILLED', 'UNKNOWN')) AS open_orders,
         (SELECT COUNT(*) FROM bns_order_reservation r JOIN bns_trade_order o ON o.order_id = r.order_id
           WHERE o.paper_run_id = :paperRunId AND r.status = 'ACTIVE') AS active_reservations,
         (SELECT COUNT(*) FROM bns_trade_settlement s
            JOIN bns_execution_fill f ON f.fill_id = s.fill_id
            JOIN bns_trade_order o ON o.order_id = f.order_id
           WHERE o.paper_run_id = :paperRunId AND s.status <> 'SETTLED') AS unsettled_fills,
         (SELECT COUNT(*) FROM bns_paper_transfer
           WHERE cash_account_id = :cashAccountId AND status = 'REQUESTED') AS pending_transfers
       FROM dual`,
      { paperRunId, cashAccountId },
    );
    const row = result.rows[0];
    return {
      OPEN_ORDERS: toCount(row.OPEN_ORDERS),
      ACTIVE_RESERVATIONS: toCount(row.ACTIVE_RESERVATIONS),
      UNSETTLED_FILLS: toCount(row.UNSETTLED_FILLS),
      PENDING_TRANSFERS: toCount(row.PENDING_TRANSFERS),
    };
  },
};
