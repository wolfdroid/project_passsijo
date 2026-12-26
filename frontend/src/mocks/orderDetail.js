import { parseUtcInstant } from '../utils/dates.js';
import { minorToMoney, moneyToMinor } from '../utils/money.js';
import { ILLUSTRATIVE_FILLS } from './data/orders.js';

/**
 * What GET /orders/{orderId} says beside the Order (schema OrderDetail): what the order holds, its fills and its history, made from the order as it reads at this moment, so they always agree with its status.
 * The ledger at the top of data/orders.js is the source of the amounts.
 * shortcut: only the fields this app reads (no marketCheck, fillSummary, or value, fees and settlement of a fill), add them when a screen shows them.
 */
const FEE_PER_TEN_THOUSAND = 15n;
const HOLDING = ['QUEUED', 'PENDING_ACK', 'WORKING', 'PARTIALLY_FILLED', 'UNKNOWN'];
const NOT_ACCEPTED = ['QUEUED', 'PENDING_ACK', 'REJECTED'];

const later = (instant, seconds) => new Date(parseUtcInstant(instant).getTime() + seconds * 1000).toISOString();

function reservationOf(order) {
  const open = order.quantity - order.filledQuantity;
  const gross = moneyToMinor(order.limitPrice) * BigInt(open);
  const buy = order.side === 'BUY';
  return {
    status: HOLDING.includes(order.status) ? 'ACTIVE' : 'RELEASED',
    reservedCash: buy ? minorToMoney(gross + (gross * FEE_PER_TEN_THOUSAND + 5_000n) / 10_000n) : '0.00',
    reservedQuantity: buy ? 0 : open,
  };
}

function fillsOf(order) {
  let left = order.filledQuantity;
  return (ILLUSTRATIVE_FILLS[order.orderId] ?? []).filter((fill) => {
    left -= fill.quantity;
    return left >= 0;
  });
}

function eventsOf(order, fills) {
  const events = [];
  const add = (eventType, occurredAt) => events.push({ sequenceNo: events.length + 1, eventType, occurredAt });
  if (order.queuedAt) add('QUEUED', order.queuedAt);
  if (order.submittedAt) add('SUBMITTED', order.submittedAt);
  if (order.submittedAt && !NOT_ACCEPTED.includes(order.status)) add('ACK', later(order.submittedAt, 2));
  let filled = 0;
  for (const fill of fills) {
    filled += fill.quantity;
    add(filled === order.quantity ? 'FILL' : 'PARTIAL_FILL', fill.executedAt);
  }
  if (order.cancelRequestedAt) add('CANCEL_REQUESTED', order.cancelRequestedAt);
  if (order.status === 'CANCELED') add('CANCEL_CONFIRMED', later(order.cancelRequestedAt, 1));
  if (order.status === 'REJECTED') add('REJECTED', later(order.submittedAt, 2));
  if (order.status === 'EXPIRED') add('EXPIRED', order.expiresAt);
  if (order.status === 'UNKNOWN') add('STATUS_UNCERTAIN', later(order.submittedAt, 60));
  return events;
}

export function withDetail(order) {
  const fills = fillsOf(order);
  return { ...order, reservation: reservationOf(order), fills, events: eventsOf(order, fills) };
}
