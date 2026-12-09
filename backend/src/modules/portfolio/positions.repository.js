/**
 * SQL for holdings (BNS_POSITION) of one run.
 * `reserved_for_sell` is the sum of shares held by open SELL orders on each position.
 */
import { dbToMinor, minorToBind, normalizeDecimal } from '../../shared/money.js';
import { toCount, toId } from '../../shared/ids.js';
import { sqlTimestampParam as tsParam, sqlTimestampText as tsText } from '../../shared/time.js';

export const positionsRepository = {
  async listPositions(connection, paperRunId) {
    const result = await connection.execute(
      `SELECT p.position_id, p.instrument_id, i.symbol, i.name, p.total_quantity, p.settled_quantity, p.cost_basis,
              p.realized_pnl, ${tsText('p.as_of')} AS as_of,
              (SELECT NVL(SUM(r.reserved_quantity), 0) FROM bns_order_reservation r
                WHERE r.position_id = p.position_id AND r.status = 'ACTIVE') AS reserved_for_sell
         FROM bns_position p
         JOIN bns_instrument i ON i.instrument_id = p.instrument_id
        WHERE p.paper_run_id = :paperRunId
        ORDER BY i.symbol, p.instrument_id`,
      { paperRunId },
    );
    return result.rows.map((row) => ({
      positionId: toId(row.POSITION_ID),
      instrumentId: toId(row.INSTRUMENT_ID),
      symbol: row.SYMBOL,
      name: row.NAME,
      totalQuantity: toCount(row.TOTAL_QUANTITY),
      settledQuantity: toCount(row.SETTLED_QUANTITY),
      reservedForSell: toCount(row.RESERVED_FOR_SELL),
      costBasis: normalizeDecimal(row.COST_BASIS),
      realizedPnl: normalizeDecimal(row.REALIZED_PNL),
      asOf: row.AS_OF,
    }));
  },

  // Writes by the worker when an order fills or settles (the portfolio module owns BNS_POSITION).
  /** Locks a position with its cost figures (lock order step 3). Returns null if none. */
  async lockPosition(connection, { paperRunId, instrumentId }) {
    const result = await connection.execute(
      `SELECT position_id, total_quantity, settled_quantity, cost_basis, realized_pnl
         FROM bns_position WHERE paper_run_id = :paperRunId AND instrument_id = :instrumentId FOR UPDATE`,
      { paperRunId, instrumentId },
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      positionId: toId(row.POSITION_ID),
      totalQuantity: toCount(row.TOTAL_QUANTITY),
      settledQuantity: toCount(row.SETTLED_QUANTITY),
      costBasisMinor: dbToMinor(row.COST_BASIS),
      realizedPnlMinor: dbToMinor(row.REALIZED_PNL),
    };
  },

  async insertPosition(connection, { paperRunId, instrumentId, totalQuantity, settledQuantity, costBasisMinor, now }) {
    await connection.execute(
      `INSERT INTO bns_position (paper_run_id, instrument_id, total_quantity, settled_quantity, cost_basis, realized_pnl, as_of)
       VALUES (:paperRunId, :instrumentId, :totalQuantity, :settledQuantity, :costSen / 100, 0, ${tsParam('now')})`,
      { paperRunId, instrumentId, totalQuantity, settledQuantity, costSen: minorToBind(costBasisMinor), now },
    );
  },

  async updatePosition(connection, { positionId, totalQuantity, settledQuantity, costBasisMinor, realizedPnlMinor, now }) {
    await connection.execute(
      `UPDATE bns_position
          SET total_quantity = :totalQuantity, settled_quantity = :settledQuantity, cost_basis = :costSen / 100,
              realized_pnl = :pnlSen / 100, version = version + 1, as_of = ${tsParam('now')}
        WHERE position_id = :positionId`,
      {
        positionId,
        totalQuantity,
        settledQuantity,
        costSen: minorToBind(costBasisMinor),
        pnlSen: minorToBind(realizedPnlMinor),
        now,
      },
    );
  },
};
