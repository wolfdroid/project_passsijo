/**
 * Rules for generated documents (developer guide 15.2), as pure functions so they are easy to test.
 *
 * Two document types exist (bns_generated_document.document_type):
 * - TRADE_CONFIRMATION: one per order that ended (FILLED, CANCELED or EXPIRED) with at least one fill.
 * - MONTHLY_STATEMENT: one per paper run and calendar month (Asia/Jakarta), on the customer's request,
 *   once the month is over.
 *
 * Every number in a document comes from saved rows: fills, their fee lines (bns_fill_charge) and
 * posted journals. Fees are never recalculated from today's fee schedule. All money maths uses
 * whole sen (BigInt), never floating point.
 */

export const DOCUMENT_TEMPLATE_VERSION = 'SIM-DOC-1';
export const DOCUMENT_TYPES = Object.freeze(['TRADE_CONFIRMATION', 'MONTHLY_STATEMENT']);

/** An order in one of these states will not get new fills, so its confirmation can be made. */
export const FINAL_ORDER_STATUSES = Object.freeze(['FILLED', 'CANCELED', 'EXPIRED']);

/** After this many failed attempts a document is marked FAILED and the worker stops trying. */
export const MAX_GENERATION_ATTEMPTS = 5;
/** How long a worker's claim on a document lasts; after that another worker may try it again. */
export const CLAIM_SECONDS = 300;

const JAKARTA_OFFSET_HOURS = 7; // Asia/Jakarta has no daylight saving time

/** Does this order need a trade confirmation? */
export const needsConfirmation = (order) => FINAL_ORDER_STATUSES.includes(order.status) && order.filledQuantity > 0;

/**
 * Seconds to wait before trying a failed document again: 1, 2, 4, 8 minutes … at most 1 hour.
 * @param {number} failedAttempts how many attempts failed so far (1 or more)
 */
export const retryDelaySeconds = (failedAttempts) => Math.min(60 * 2 ** Math.max(failedAttempts - 1, 0), 3600);

/**
 * The calendar month of a statement.
 * @param {string} month "YYYY-MM"
 * @returns {{ month, periodStart, periodEnd, startsAt: Date, cutoffAt: Date }}
 *   `periodStart`/`periodEnd` are dates (first and last day). `startsAt` and `cutoffAt` are the
 *   UTC moments of 00:00 WIB on the first day and on the day after the last day: the statement
 *   covers everything at or after `startsAt` and before `cutoffAt`.
 */
export function statementPeriod(month) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!match) throw new Error(`Not a month: ${month}`);
  const [, yearText, monthText] = match;
  const year = Number(yearText);
  const monthIndex = Number(monthText) - 1;
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const pad = (n) => String(n).padStart(2, '0');
  return {
    month,
    // Always four digits for the year: the service compares these dates as text, and "50-01-31"
    // would sort after "2026-..." (a month in the year 50 would then pass the run check).
    periodStart: `${yearText}-${monthText}-01`,
    periodEnd: `${yearText}-${monthText}-${pad(lastDay)}`,
    startsAt: new Date(Date.UTC(year, monthIndex, 1, -JAKARTA_OFFSET_HOURS)),
    cutoffAt: new Date(Date.UTC(year, monthIndex + 1, 1, -JAKARTA_OFFSET_HOURS)),
  };
}

/** "2026-11-01" -> "2026-11" (the month of a statement row). */
export const monthOf = (periodStart) => periodStart.slice(0, 7);

/**
 * Totals of one order's fills for its confirmation.
 * @param {'BUY'|'SELL'} side
 * @param {{ quantity: number, priceMinor: bigint, feeMinor: bigint }[]} fills
 * @returns {{ quantity, grossMinor, feeMinor, netMinor, averagePriceMinor }}
 *   BUY: net = gross + fees (what the buyer pays). SELL: net = gross − fees (what the seller gets).
 *   The average price is gross ÷ quantity, rounded half up to whole sen.
 */
export function confirmationTotals(side, fills) {
  let quantity = 0n;
  let grossMinor = 0n;
  let feeMinor = 0n;
  for (const fill of fills) {
    quantity += BigInt(fill.quantity);
    grossMinor += BigInt(fill.quantity) * fill.priceMinor;
    feeMinor += fill.feeMinor;
  }
  const averagePriceMinor = quantity === 0n ? 0n : (grossMinor * 2n + quantity) / (quantity * 2n);
  return {
    quantity: Number(quantity),
    grossMinor,
    feeMinor,
    netMinor: side === 'BUY' ? grossMinor + feeMinor : grossMinor - feeMinor,
    averagePriceMinor,
  };
}

/**
 * Totals of a monthly statement.
 * @param {{ transfers: { direction, amountMinor }[], fills: { side, quantity, priceMinor, feeMinor }[] }} data
 *   `direction` is TOP_UP, WITHDRAW or SEED (the starting cash of a run).
 * @returns {{ startingCashMinor, topUpsMinor, withdrawalsMinor, buyValueMinor, sellValueMinor, feeMinor, tradeCount }}
 *   `feeMinor` is the sum of the saved fee lines of the period's fills (DOC-01).
 */
export function statementTotals({ transfers, fills }) {
  const totals = { startingCashMinor: 0n, topUpsMinor: 0n, withdrawalsMinor: 0n, buyValueMinor: 0n, sellValueMinor: 0n, feeMinor: 0n, tradeCount: fills.length };
  const field = { SEED: 'startingCashMinor', TOP_UP: 'topUpsMinor', WITHDRAW: 'withdrawalsMinor' };
  for (const transfer of transfers) {
    if (!field[transfer.direction]) throw new Error(`Unknown cash movement: ${transfer.direction}`);
    totals[field[transfer.direction]] += transfer.amountMinor;
  }
  for (const fill of fills) {
    const value = BigInt(fill.quantity) * fill.priceMinor;
    if (fill.side === 'BUY') totals.buyValueMinor += value;
    else totals.sellValueMinor += value;
    totals.feeMinor += fill.feeMinor;
  }
  return totals;
}

/** "2026-12-03T02:15:00.000Z" -> "2026-12-03 09:15" (Jakarta time, for documents). */
export function jakartaDateTime(isoText) {
  const shifted = new Date(new Date(isoText).getTime() + JAKARTA_OFFSET_HOURS * 3600_000);
  return shifted.toISOString().slice(0, 16).replace('T', ' ');
}

/** File name offered on download, e.g. "BIONS-SIM-statement-2026-11-run12-v1.pdf". */
export function downloadFileName(document) {
  if (document.documentType === 'MONTHLY_STATEMENT') {
    return `BIONS-SIM-statement-${monthOf(document.periodStart)}-run${document.paperRunId}-v${document.versionNo}.pdf`;
  }
  return `BIONS-SIM-confirmation-order${document.orderId}-v${document.versionNo}.pdf`;
}
