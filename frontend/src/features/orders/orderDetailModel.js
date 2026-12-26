/**
 * Pure builders for the order detail: the checked answer (utils/orderContract.js, normalizeOrderDetail) becomes what the cards draw. Nothing is calculated or invented: a fill's value and fee,
 * and the amount held when the order was sent, are not read by this app yet (docs/backend-dependencies.md, ORD-04), so they are left out.
 */

/** The words for the event types of the contract (schema OrderDetail). */
import { translate } from '../../i18n/translate.js';
import { ORDERS_MESSAGES } from './messages.js';

/** The event types that have words of their own (messages.js `event.<TYPE>`). */
const EVENT_TYPES = new Set(['SUBMITTED', 'QUEUED', 'DISPATCHED', 'ACK', 'PARTIAL_FILL', 'FILL', 'CANCEL_REQUESTED', 'CANCEL_CONFIRMED', 'CANCEL_REJECTED', 'REJECTED', 'EXPIRED', 'STATUS_UNCERTAIN', 'STATUS_RECONCILED']);

/**
 * What the order holds NOW: money for a buy, shares for a sell. Only an ACTIVE reservation holds something: the amounts of a RELEASED one are the last recorded ones, so they are not shown as held.
 * No reservation in the answer (`undefined`) is "not available"; `null` is the server saying that nothing is held.
 */
export function buildFunds({ side, reservation }) {
  if (reservation === undefined) return null;
  const active = reservation?.status === 'ACTIVE';
  if (side === 'SELL') return { remainingShares: active ? reservation.reservedQuantity : 0, released: !active };
  return { remaining: active ? reservation.reservedCash : '0.00', released: !active };
}

export function buildFills(fills) {
  if (!fills) return null;
  return fills.map((fill) => ({ id: fill.fillId, executedAt: fill.executedAt, quantity: fill.quantity, price: fill.price }));
}

/** Newest first, by the server's sequence. An event type that is not in the contract is said to be another event, never taken for one that is. */
export function buildEvents(events, language = 'id') {
  if (!events) return null;
  const textOf = (type) => translate(ORDERS_MESSAGES, language, EVENT_TYPES.has(type) ? `event.${type}` : 'event.other');
  return [...events].sort((a, b) => b.sequenceNo - a.sequenceNo).map((event) => ({ id: event.sequenceNo, occurredAt: event.occurredAt, text: textOf(event.eventType) }));
}
