/**
 * ILLUSTRATIVE states of the cancellation dialog and result panel for the development preview (Batch 15b; development, mock mode only: StockDetailRoute). Not data of any API, not an order of anyone: the order number, the quantities and the
 * versions are made up to compare the look with FigCraft s39 and s40 and to measure it in a browser. Nothing in the application imports this file except the preview. It holds no money figure at all (the contract has none for a cancellation: CAN-05).
 */
export const CANCEL_PREVIEW_VARIANTS = Object.freeze([
  'confirm', 'confirm-unfilled', 'confirming-busy',
  'canceled', 'canceled-unfilled', 'canceled-recovered',
  'uncertain', 'uncertain-notfound', 'uncertain-observed', 'recovering',
  'rejected-final', 'rejected-stale', 'rejected-unavailable', 'auth', 'unavailable',
]);

const LOT = 100;
const order = (extra = {}) => ({
  orderId: 1042, accountId: 1, paperRunId: 2, instrumentId: 3, symbol: 'BNSA', side: 'BUY', orderType: 'LIMIT', timeInForce: 'DAY', quantity: 5 * LOT, filledQuantity: 2 * LOT, limitPrice: '5500.00', status: 'PARTIALLY_FILLED', version: 4,
  sessionDate: '2026-12-17', expiresAt: '2026-12-17T09:00:00Z', submittedAt: '2026-12-17T04:00:00Z', queuedAt: null, placedAt: '2026-12-17T04:00:00Z', cancelRequestedAt: null, terminalReasonCode: null, ...extra,
});
const request = { orderId: 1042, accountId: 1, paperRunId: 2, expectedVersion: 4, observedFilledQuantity: 2 * LOT };
const attempt = { key: '22222222-2222-4222-8222-222222222222', request, fingerprint: 'illustrative', contextKey: '1:1:2:1042', authGeneration: 1, accountId: 1, runId: 2, orderId: 1042 };
const state = (status, outcome, recoveries = 0) => ({ status, draft: null, attempt, outcome, recoveries });
const canceled = (orderExtra = {}, extra = {}) => state('CANCELED', { kind: 'CANCELED', order: order({ status: 'CANCELED', version: 6, ...orderExtra }), replayed: false, ...extra });
const uncertain = (reason, extra = {}, recoveries = 0) => state('OUTCOME_UNCERTAIN', { kind: 'OUTCOME_UNCERTAIN', reason, code: null, status: null, requestId: null, retryAfterSeconds: null, ...extra }, recoveries);
const rejected = (category, code, status) => state('REJECTED', { kind: 'REJECTED', category, code, status, requestId: null, retryAfterSeconds: null });
const draft = (orderExtra = {}, remaining = 3 * LOT) => ({ order: order(orderExtra), request, assessment: { verdict: 'ELIGIBLE', reason: 'OPEN_WITH_REMAINDER', advisory: true, status: 'PARTIALLY_FILLED', expectedVersion: 4, remaining } });

const VARIANTS = {
  confirm: { dialog: { draft: draft() } },
  'confirm-unfilled': { dialog: { draft: draft({ status: 'WORKING', filledQuantity: 0 }, 5 * LOT) } },
  'confirming-busy': { dialog: { draft: draft(), busy: true } },
  canceled: { cancellation: canceled() },
  'canceled-unfilled': { cancellation: canceled({ filledQuantity: 0 }) },
  'canceled-recovered': { cancellation: canceled({}, { recovered: true, source: 'RECEIPT_AND_ORDER', lookup: 'CONFIRMED' }) },
  uncertain: { cancellation: uncertain('NETWORK') },
  'uncertain-notfound': { cancellation: uncertain('RECEIPT_NOT_FOUND', { recoveryAttempts: 2 }, 2) },
  'uncertain-observed': { cancellation: uncertain('RECEIPT_NOT_FOUND', { recoveryAttempts: 1, observation: { orderId: 1042, status: 'CANCELED', version: 6, filledQuantity: 2 * LOT, quantity: 5 * LOT } }, 1) },
  recovering: { cancellation: state('RECOVERING', { kind: 'RECOVERING', previous: null }, 1) },
  'rejected-final': { cancellation: rejected('ALREADY_FINAL', 'ORDER_NOT_CANCELABLE', 409) },
  'rejected-stale': { cancellation: rejected('STALE_VERSION', 'VERSION_CONFLICT', 409) },
  'rejected-unavailable': { cancellation: rejected('UNAVAILABLE_NOW', 'ORDER_STATUS_UNCERTAIN', 409), canRetry: true },
  auth: { cancellation: state('AUTH_REQUIRED', { kind: 'AUTH_REQUIRED', code: 'TOKEN_EXPIRED', status: 401, requestId: null, retryAfterSeconds: null }), canRetry: true },
  unavailable: { cancellation: null, unavailable: true },
};

/** @returns {{ dialog?: object, cancellation?: object | null, unavailable?: boolean, canRetry?: boolean, label: string, lotSize: number } | null} the props for a variant, or null for an unknown one */
export function cancelPreviewOf(variant) {
  return Object.hasOwn(VARIANTS, variant) ? { label: 'BNSA', lotSize: LOT, ...VARIANTS[variant] } : null;
}
