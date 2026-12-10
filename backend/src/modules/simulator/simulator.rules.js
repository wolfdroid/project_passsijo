/**
 * Pure simulator rules (no database, no clock). All money is in sen as BigInt.
 *
 * Random numbers: the simulator never uses Math.random(). Every "random" choice is derived from
 * stable identifiers (dataset, instrument, sequence number, order id, ...) with SHA-256. The same
 * inputs always give the same result, so a run can be replayed and tests are repeatable
 * (developer guide 9.6).
 */
import { createHash } from 'node:crypto';
import { buyReservation, feeBreakdown, sumMinor, tickFor } from '../trading/trading.rules.js';

/** A repeatable number in [0, 1) made from the given parts. Example: draw('move', 1, 'BNSA', 42). */
export function draw(...parts) {
  const hex = createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 13); // 52 bits
  return parseInt(hex, 16) / 2 ** 52;
}

/** Rounds a price down to the price step that applies at that price. */
const toValidStep = (priceMinor, stepRules) => priceMinor - (priceMinor % tickFor(priceMinor, stepRules));

/**
 * The next synthetic last price (a small random walk inside the daily limits).
 *
 * @param {object} options
 * @param {bigint} options.lastMinor   previous last price
 * @param {object} options.stepRules   price step bands of the instrument rule
 * @param {{ lowerMinor: bigint, upperMinor: bigint }} options.limits  today's limits
 * @param {object} options.model       price_model of the simulator rules, e.g.
 *        { max_steps_per_move: 2, move_probability: 0.3 }
 * @param {(label: string) => number} options.random  repeatable random source for this quote
 */
export function nextPrice({ lastMinor, stepRules, limits, model, random }) {
  let price = lastMinor;
  if (random('move') < Number(model.move_probability ?? 0.3)) {
    const steps = 1n + BigInt(Math.floor(random('steps') * Number(model.max_steps_per_move ?? 2)));
    const direction = random('direction') < 0.5 ? -1n : 1n;
    price = toValidStep(lastMinor + direction * steps * tickFor(lastMinor, stepRules), stepRules);
  }
  if (price > limits.upperMinor) price = limits.upperMinor;
  if (price < limits.lowerMinor) price = limits.lowerMinor;
  return price;
}

/**
 * Bid and ask around a last price. Ask = last; bid = `bidOffsetSteps` valid prices below it, but
 * never below the lower limit. Each step down uses the step of the band it lands in: at 5000 the
 * step is 25 above and 10 below, so one step down is 4990 (4975 would be off the grid).
 */
export function bidAsk({ priceMinor, stepRules, lowerMinor, bidOffsetSteps = 1 }) {
  let bid = priceMinor;
  for (let step = 0; step < bidOffsetSteps && bid > 1n; step += 1) bid = toValidStep(bid - 1n, stepRules);
  if (bid < lowerMinor) bid = lowerMinor;
  return { bidMinor: bid, askMinor: priceMinor };
}

/** Shares the simulated market offers to one order on one quote: a whole number of lots. */
export function liquidityShares({ minLots, maxLots, lotSize, random }) {
  const lots = minLots + Math.floor(random * (maxLots - minLots + 1));
  return lots * lotSize;
}

/**
 * Carrying cost taken out of a position when shares are sold (moving-average cost).
 * Rounded half-up to the sen; selling the last shares takes all remaining cost, so rounding
 * leftovers never stay behind (developer guide 9.2).
 */
export function allocateSellCost({ costBasisMinor, totalQuantity, sellQuantity }) {
  if (sellQuantity >= totalQuantity) return costBasisMinor;
  const total = BigInt(totalQuantity);
  return (costBasisMinor * BigInt(sellQuantity) * 2n + total) / (2n * total);
}

/**
 * Everything a fill changes, worked out in one place.
 * BUY:  cost = value + buy fees.             Journal: Dr INVESTMENT_COST / Cr PAYABLE.
 * SELL: net = value - sell fees; profit or loss = net - allocated cost.
 *       Journal: Dr RECEIVABLE (net) / Cr INVESTMENT_COST (allocated) / REALIZED_PNL (difference).
 *
 * A SELL whose fees are at least its value returns `feesExceedValue: true` and no lines.
 *
 * @returns {{ grossMinor, fees, costMinor?, netMinor?, allocatedMinor?, pnlMinor?, feesExceedValue?, lines }}
 */
export function fillAccounting({ side, quantity, priceMinor, feeRules, position }) {
  const grossMinor = BigInt(quantity) * priceMinor;
  if (side === 'BUY') {
    const fees = feeBreakdown(grossMinor, feeRules.buy);
    const costMinor = grossMinor + sumMinor(fees);
    return {
      grossMinor,
      fees,
      costMinor,
      lines: [
        { code: 'INVESTMENT_COST', side: 'DEBIT', amountMinor: costMinor },
        { code: 'PAYABLE', side: 'CREDIT', amountMinor: costMinor },
      ],
    };
  }
  const fees = feeBreakdown(grossMinor, feeRules.sell);
  const netMinor = grossMinor - sumMinor(fees);
  // Fees (with their minimums) as big as the sale: nothing to receive, so no fill is booked.
  if (netMinor <= 0n) return { grossMinor, fees, netMinor, feesExceedValue: true, lines: [] };
  const allocatedMinor = allocateSellCost({ costBasisMinor: position.costBasisMinor, totalQuantity: position.totalQuantity, sellQuantity: quantity });
  const pnlMinor = netMinor - allocatedMinor;
  const lines = [
    { code: 'RECEIVABLE', side: 'DEBIT', amountMinor: netMinor },
    { code: 'INVESTMENT_COST', side: 'CREDIT', amountMinor: allocatedMinor },
  ];
  if (pnlMinor > 0n) lines.push({ code: 'REALIZED_PNL', side: 'CREDIT', amountMinor: pnlMinor });
  if (pnlMinor < 0n) lines.push({ code: 'REALIZED_PNL', side: 'DEBIT', amountMinor: -pnlMinor });
  return { grossMinor, fees, netMinor, allocatedMinor, pnlMinor, lines: lines.filter((line) => line.amountMinor > 0n) };
}

/** The cash still held for the unfilled part of a BUY order, estimated at its limit price. */
export const remainingBuyHold = ({ remainingQuantity, limitPriceMinor, buyRates }) =>
  remainingQuantity > 0 ? buyReservation({ quantity: remainingQuantity, limitPriceMinor, buyRates }).reservedMinor : 0n;

/** Settlement journal: BUY pays the payable from settled cash; SELL collects the receivable. */
export const settlementLines = ({ side, amountMinor }) =>
  side === 'BUY'
    ? [
        { code: 'PAYABLE', side: 'DEBIT', amountMinor },
        { code: 'SETTLED_CASH', side: 'CREDIT', amountMinor },
      ]
    : [
        { code: 'SETTLED_CASH', side: 'DEBIT', amountMinor },
        { code: 'RECEIVABLE', side: 'CREDIT', amountMinor },
      ];

/**
 * When a settlement may be posted: the due trading day at the run's settlement time
 * (minutes after midnight in Jakarta, UTC+7, no daylight saving). 480 = 08:00 WIB = 01:00 UTC.
 */
export const settlementDueAt = ({ sessionDate, settlementLocalMinute }) =>
  new Date(new Date(`${sessionDate}T00:00:00+07:00`).getTime() + settlementLocalMinute * 60 * 1000);

/**
 * The state an UNKNOWN order is reconciled to, from the evidence only (guide 9.5): its fills, whether
 * the market acknowledged it (an ACK event), its last confirmed state and whether its session is
 * still open. Never a state the evidence does not support:
 * - all shares filled -> FILLED; some filled -> PARTIALLY_FILLED, or EXPIRED after the session;
 * - nothing filled and never acknowledged: back to QUEUED / PENDING_ACK while the session is open
 *   (the normal jobs carry on from there); after it, QUEUED -> EXPIRED and PENDING_ACK -> REJECTED
 *   (NOT_ACKNOWLEDGED), the only end states the guide allows from those;
 * - nothing filled but acknowledged -> WORKING, or EXPIRED after the session.
 * @returns {{ status: string, terminalReasonCode: string|null }}
 */
export function reconciledStatus({ filledQuantity, quantity, sessionOpen, lastConfirmedStatus, acknowledged }) {
  if (filledQuantity >= quantity) return { status: 'FILLED', terminalReasonCode: null };
  if (filledQuantity > 0) return sessionOpen ? { status: 'PARTIALLY_FILLED', terminalReasonCode: null } : { status: 'EXPIRED', terminalReasonCode: 'SESSION_END' };
  if (!acknowledged && lastConfirmedStatus === 'QUEUED') {
    return sessionOpen ? { status: 'QUEUED', terminalReasonCode: null } : { status: 'EXPIRED', terminalReasonCode: 'SESSION_END' };
  }
  if (!acknowledged && lastConfirmedStatus === 'PENDING_ACK') {
    return sessionOpen ? { status: 'PENDING_ACK', terminalReasonCode: null } : { status: 'REJECTED', terminalReasonCode: 'NOT_ACKNOWLEDGED' };
  }
  return sessionOpen ? { status: 'WORKING', terminalReasonCode: null } : { status: 'EXPIRED', terminalReasonCode: 'SESSION_END' };
}

/** The intraday phase that contains `now`, or null. */
export function phaseAt(phases, now) {
  const time = now.getTime();
  return phases.find((phase) => new Date(phase.startsAt).getTime() <= time && time < new Date(phase.endsAt).getTime()) ?? null;
}

/**
 * Wait before retrying a failed outbox event: 2, 4, 8, ... seconds, at most 5 minutes, plus up to
 * 20% repeatable jitter so many failed events do not all retry at the same second.
 */
export function retryDelaySeconds(attempt, jitter) {
  const base = Math.min(300, 2 ** Math.max(1, attempt));
  return Math.round(base * (1 + 0.2 * jitter));
}
