/**
 * Job: T+2 settlement (developer guide 9.6).
 *
 * Picks every PENDING settlement whose `due_at` has passed (08:00 WIB on the due trading day under
 * SIM-RULES-1.2), including old ones the worker missed while it was down. Each one is ONE
 * transaction, after locking run -> cash -> position -> settlement:
 *   BUY:  Dr PAYABLE / Cr SETTLED_CASH, and the bought shares that are still owned become settled.
 *   SELL: Dr SETTLED_CASH / Cr RECEIVABLE: the sale money becomes spendable.
 * The journal key "settlement:<id>:cash" is unique, so a settlement can never be posted twice.
 * The amount is taken from the fill's own trade journal, so settlement always matches the trade.
 */
import { toDbTimestamp } from '../../shared/time.js';
import { settlementLines } from './simulator.rules.js';

export function createSettlementJob({ db, executionRepository, positionsRepository, accountsRepository, ledgerRepository, outboxRepository, clock, logger, batchSize, onlyAccountId = null }) {
  return {
    name: 'settlement',

    async run() {
      const now = clock.now();
      const nowText = toDbTimestamp(now);
      const due = await db.withConnection((connection) => executionRepository.listDueSettlements(connection, { now: nowText, limit: batchSize, onlyAccountId }));

      let settled = 0;
      let failed = 0;
      for (const item of due) {
        try {
          const done = await db.withTransaction(async (connection) => {
            await accountsRepository.lockRunContext(connection, { userId: item.userId, accountId: item.accountId, paperRunId: item.paperRunId });
            const position = await positionsRepository.lockPosition(connection, { paperRunId: item.paperRunId, instrumentId: item.instrumentId });
            if ((await executionRepository.lockSettlement(connection, item.settlementId)) !== 'PENDING') return false;

            const amountMinor = await ledgerRepository.journalLineAmount(connection, {
              journalId: item.tradeJournalId,
              code: item.side === 'BUY' ? 'PAYABLE' : 'RECEIVABLE',
            });
            if (amountMinor === null) throw new Error('TRADE_JOURNAL_LINE_MISSING');

            const journalId = await ledgerRepository.postJournal(connection, {
              paperRunId: item.paperRunId,
              eventKey: `settlement:${item.settlementId}:cash`,
              eventType: 'SETTLEMENT',
              effectiveAt: nowText,
              lines: settlementLines({ side: item.side, amountMinor }),
            });
            if (item.side === 'BUY') {
              // Counted from what still waits, not added: some of these shares may have been sold before today (decision 0014).
              const waiting = await executionRepository.sumWaitingBuys(connection, { paperRunId: item.paperRunId, instrumentId: item.instrumentId, exceptSettlementId: item.settlementId });
              await positionsRepository.updatePosition(connection, {
                positionId: position.positionId,
                totalQuantity: position.totalQuantity,
                settledQuantity: Math.max(position.totalQuantity - waiting, 0),
                costBasisMinor: position.costBasisMinor,
                realizedPnlMinor: position.realizedPnlMinor,
                now: nowText,
              });
            }
            await executionRepository.markSettled(connection, { settlementId: item.settlementId, journalId, now: nowText });
            await outboxRepository.addEvent(connection, {
              aggregateType: 'trade_settlement',
              aggregateKey: item.settlementId,
              eventType: 'settlement.completed',
              dedupeKey: `settlement.completed:${item.settlementId}`,
              payload: { settlementId: item.settlementId, orderId: item.orderId, accountId: item.accountId, paperRunId: item.paperRunId, side: item.side },
              availableAt: nowText,
            });
            return true;
          });
          if (done) settled += 1;
        } catch (error) {
          failed += 1;
          logger.error({ event: 'settlement_failed', settlementId: item.settlementId, code: error.code ?? error.message });
        }
      }
      return { settled, failed };
    },
  };
}
