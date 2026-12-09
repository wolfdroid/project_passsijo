/**
 * SQL for request receipts (BNS_API_IDEMPOTENCY).
 * One receipt per (user, operation, Idempotency-Key), enforced by a unique constraint.
 */
import { returningId } from '../../db/oracle.js';
import { toId } from '../../shared/ids.js';
import { sqlTimestampParam as tsParam, sqlTimestampText as tsText } from '../../shared/time.js';

function mapReceipt(row) {
  return {
    operation: row.OPERATION_CODE,
    idempotencyKey: row.IDEMPOTENCY_KEY,
    requestHash: row.REQUEST_HASH,
    accountId: toId(row.ACCOUNT_ID),
    paperRunId: toId(row.PAPER_RUN_ID),
    outcome: row.OUTCOME,
    httpStatus: Number(row.HTTP_STATUS),
    responseBody: JSON.parse(row.RESPONSE_BODY),
    resourceType: row.RESOURCE_TYPE,
    resourceKey: row.RESOURCE_KEY,
    completedAt: row.COMPLETED_AT,
  };
}

export const idempotencyRepository = {
  async findReceipt(connection, { userId, operation, idempotencyKey }) {
    const result = await connection.execute(
      `SELECT operation_code, idempotency_key, request_hash, account_id, paper_run_id, outcome, http_status,
              response_body, resource_type, resource_key, ${tsText('completed_at')} AS completed_at
         FROM bns_api_idempotency
        WHERE user_id = :userId AND operation_code = :operation AND idempotency_key = :idempotencyKey`,
      { userId, operation, idempotencyKey },
    );
    return result.rows[0] ? mapReceipt(result.rows[0]) : null;
  },

  /** The operations this user already used this key for (normally none or one). */
  async listOperationsForKey(connection, { userId, idempotencyKey }) {
    const result = await connection.execute(
      'SELECT operation_code FROM bns_api_idempotency WHERE user_id = :userId AND idempotency_key = :idempotencyKey',
      { userId, idempotencyKey },
    );
    return result.rows.map((row) => row.OPERATION_CODE);
  },

  /**
   * Inserts the receipt and returns its id. A second insert of the same (user, operation, key)
   * waits until the first transaction ends, then fails with ORA-00001 if that one committed.
   */
  async insertReceipt(connection, receipt) {
    const result = await connection.execute(
      `INSERT INTO bns_api_idempotency (user_id, operation_code, idempotency_key, request_hash, account_id, paper_run_id,
                                        outcome, http_status, response_body, resource_type, resource_key, completed_at)
       VALUES (:userId, :operation, :idempotencyKey, :requestHash, :accountId, :paperRunId,
               :outcome, :httpStatus, :responseBody, :resourceType, :resourceKey, ${tsParam('completedAt')})
       RETURNING api_idempotency_id INTO :id`,
      {
        id: returningId(),
        userId: receipt.userId,
        operation: receipt.operation,
        idempotencyKey: receipt.idempotencyKey,
        requestHash: receipt.requestHash,
        accountId: receipt.accountId ?? null,
        paperRunId: receipt.paperRunId ?? null,
        outcome: receipt.outcome,
        httpStatus: receipt.httpStatus,
        responseBody: JSON.stringify(receipt.responseBody),
        resourceType: receipt.resourceType ?? null,
        resourceKey: receipt.resourceKey ?? null,
        completedAt: receipt.completedAt,
      },
    );
    return toId(result.outBinds.id[0]);
  },

  /** Writes the final outcome into a receipt inserted earlier in the same transaction. */
  async completeReceipt(connection, receiptId, receipt) {
    const result = await connection.execute(
      `UPDATE bns_api_idempotency
          SET outcome = :outcome, http_status = :httpStatus, response_body = :responseBody, account_id = :accountId,
              paper_run_id = :paperRunId, resource_type = :resourceType, resource_key = :resourceKey,
              completed_at = ${tsParam('completedAt')}
        WHERE api_idempotency_id = :receiptId`,
      {
        receiptId,
        outcome: receipt.outcome,
        httpStatus: receipt.httpStatus,
        responseBody: JSON.stringify(receipt.responseBody),
        accountId: receipt.accountId ?? null,
        paperRunId: receipt.paperRunId ?? null,
        resourceType: receipt.resourceType ?? null,
        resourceKey: receipt.resourceKey ?? null,
        completedAt: receipt.completedAt,
      },
    );
    if (result.rowsAffected !== 1) throw new Error(`Receipt ${receiptId} was not found in this transaction.`);
  },

  /** Marks the point the action can be rolled back to while the receipt stays (one fixed name, guide 9.7). */
  async setSavepoint(connection) {
    await connection.execute('SAVEPOINT bns_idempotent_action');
  },

  async rollbackToSavepoint(connection) {
    await connection.execute('ROLLBACK TO SAVEPOINT bns_idempotent_action');
  },
};
