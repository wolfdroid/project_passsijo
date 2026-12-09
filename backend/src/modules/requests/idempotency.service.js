/**
 * Safe retries for requests that move money or create records ("idempotency").
 *
 * The client sends a UUID in the `Idempotency-Key` header and reuses it only when retrying the
 * same intent (for example after a network timeout). This service makes sure the action happens
 * at most once (guide 9.7, "atomic receipt pattern"):
 *
 * 1. A receipt for (user, operation, key) already exists?
 *    - same request fingerprint  -> replay the first response (no new action);
 *    - different fingerprint     -> 409 IDEMPOTENCY_KEY_REUSED.
 *    The same key already used by this user for ANOTHER operation (for example a top-up, then a
 *    withdrawal) is also 409 IDEMPOTENCY_KEY_REUSED: one key means one intent.
 * 2. Otherwise, in ONE transaction: insert the receipt first, set a savepoint, run the action,
 *    then write the final response into the receipt and commit. If the process crashes, the
 *    action and its receipt are saved together or not at all (there is never a PENDING row).
 * 3. A known business rejection (HTTP 409/422, for example INSUFFICIENT_BUYING_POWER) rolls the
 *    action back to the savepoint and commits a REJECTED receipt in the same transaction, so
 *    retrying the same key gives the same answer. Bad input (400), unexpected errors and
 *    temporary conflicts ("not right now", see temporaryConflict) are never stored, so the
 *    client can retry them.
 * 4. Two copies of the same request at the same moment: the second waits on the receipt's unique
 *    key until the first one commits, then reads its receipt and replays it.
 */
import { AppError, conflict, temporaryConflict } from '../../shared/errors.js';
import { isUniqueViolation, violatedConstraint } from '../../db/oracleErrors.js';
import { toDbTimestamp } from '../../shared/time.js';
import { hashRequest } from './requestHash.js';

// Unique constraints that fire when the same key is processed twice: the receipt's own key, and
// the business keys built from the Idempotency-Key (another operation may have used the key).
const DUPLICATE_REQUEST_CONSTRAINTS = new Set([
  'UQ_BNS_API_IDEMPOTENCY_USER_ID_OPERATION_CODE_IDEMPOTENCY_KEY',
  'UQ_BNS_TRADE_ORDER_CLIENT_ORDER_KEY_ACCOUNT_ID',
  'UQ_BNS_PAPER_TRANSFER_CASH_ACCOUNT_ID_IDEMPOTENCY_KEY',
  'UQ_BNS_LEDGER_JOURNAL_PAPER_RUN_ID_EVENT_KEY',
]);

const STORED_REJECTION_STATUSES = new Set([409, 422]);

const isDuplicateRequest = (error) => isUniqueViolation(error) && DUPLICATE_REQUEST_CONSTRAINTS.has(violatedConstraint(error));

/** A final business answer worth keeping for this key (not a temporary "try again"). */
export const isStoredRejection = (error) =>
  error instanceof AppError && STORED_REJECTION_STATUSES.has(error.status) && !error.temporary;

/** The safe error body stored in a REJECTED receipt (no request id; that is added per response). */
const rejectionBody = (error) => ({
  error: { code: error.code, message: error.message, ...(error.details !== undefined ? { details: error.details } : {}) },
});

const keyReused = () => conflict('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used for a different request. Use a new key.');

export function createIdempotencyService({ db, repository, clock, logger }) {
  /** Turns a stored receipt into a replayed response, or refuses a changed request. */
  function replay(receipt, requestHash) {
    if (receipt.requestHash !== requestHash) throw keyReused();
    return { httpStatus: receipt.httpStatus, body: receipt.responseBody, replayed: true };
  }

  async function findReceipt(key) {
    return db.withConnection((connection) => repository.findReceipt(connection, key));
  }

  /** The answer for a key that already has a committed receipt (this operation or another one), or null. */
  async function answerFromReceipts(key, requestHash) {
    const own = await findReceipt(key);
    if (own) return replay(own, requestHash);
    const operations = await db.withConnection((connection) => repository.listOperationsForKey(connection, key));
    if (operations.some((operation) => operation !== key.operation)) throw keyReused();
    return null;
  }

  return {
    /**
     * Runs `work` at most once per (user, operation, key).
     *
     * @param {object} options
     * @param {number} options.userId
     * @param {string} options.operation       PLACE_ORDER, CANCEL_ORDER, TOP_UP, WITHDRAW, RESET_RUN, OPEN_ACCOUNT
     * @param {string} options.idempotencyKey  from the Idempotency-Key header
     * @param {object} options.request         what identifies the intent (route, ids, body). Its
     *        accountId / paperRunId come from the client: they are saved on the receipt only after
     *        `work` ran, so `work` must check them (lockActiveRun) before it throws a 409/422.
     * @param {(connection) => Promise<{ httpStatus: number, body: object, resourceType?: string, resourceKey?: string, accountId?: number, paperRunId?: number }>} options.work
     *        the action; runs inside the transaction
     * @param {(connection, error: AppError) => Promise<void>} [options.onReject]
     *        optional extra writes for a business rejection (for example a FAILED transfer row);
     *        runs in the same transaction, after the action was rolled back to the savepoint
     * @returns {Promise<{ httpStatus: number, body: object, replayed: boolean }>}
     */
    async run({ userId, operation, idempotencyKey, request, work, onReject }) {
      const requestHash = hashRequest({ operation, ...request });
      const key = { userId, operation, idempotencyKey };

      const earlier = await answerFromReceipts(key, requestHash);
      if (earlier) return earlier;

      const receiptFor = (result, outcome) => ({
        ...key,
        requestHash,
        accountId: result.accountId ?? request.accountId,
        paperRunId: result.paperRunId ?? request.paperRunId,
        outcome,
        httpStatus: result.httpStatus,
        responseBody: result.body,
        resourceType: result.resourceType,
        resourceKey: result.resourceKey,
        completedAt: toDbTimestamp(clock.now()),
      });

      let rejection = null;
      try {
        const answer = await db.withTransaction(async (connection) => {
          // The receipt goes in first: a second copy of this request now waits here, not inside the action.
          // Its outcome is a placeholder that no one else can see; it is replaced before the commit.
          // The account and run ids stay empty until the action has checked them: an id that does not
          // exist would break the receipt's foreign keys and give 500 instead of the action's 404.
          const placeholder = { ...receiptFor({ httpStatus: 200, body: {} }, 'COMPLETED'), accountId: null, paperRunId: null };
          const receiptId = await repository.insertReceipt(connection, placeholder);
          await repository.setSavepoint(connection);
          try {
            const result = await work(connection);
            await repository.completeReceipt(connection, receiptId, receiptFor(result, 'COMPLETED'));
            return { httpStatus: result.httpStatus, body: result.body, replayed: false };
          } catch (error) {
            if (!isStoredRejection(error)) throw error;
            await repository.rollbackToSavepoint(connection);
            if (onReject) await onReject(connection, error);
            await repository.completeReceipt(connection, receiptId, receiptFor({ httpStatus: error.status, body: rejectionBody(error) }, 'REJECTED'));
            rejection = error;
            return null;
          }
        });
        if (rejection) {
          logger.info({ event: 'request_rejected', operation, code: rejection.code });
          throw rejection;
        }
        return answer;
      } catch (error) {
        if (error === rejection || !isDuplicateRequest(error)) throw error;
        // Another request with this key committed first (this operation or another one).
        const winner = await answerFromReceipts(key, requestHash);
        if (winner) return winner;
        throw temporaryConflict('REQUEST_IN_PROGRESS', 'The same request is still being processed. Check its result shortly.');
      }
    },

    /** The current user's receipt for a key, for GET /requests/{key}. */
    findReceipt,
  };
}
