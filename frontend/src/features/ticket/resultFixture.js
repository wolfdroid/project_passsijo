/**
 * ILLUSTRATIVE states of the order result panel for the development preview (Batch 14c; development, mock mode only: StockDetailRoute). Not data of any API, not an order of anyone: the order number, the amounts and the
 * times are made up to compare the look with FigCraft s19, s37 and s38 and to measure it in a browser. Nothing in the application imports this file except the preview.
 */
export const RESULT_PREVIEW_VARIANTS = Object.freeze(['accepted', 'accepted-sell', 'accepted-recovered', 'uncertain', 'uncertain-notfound', 'recovering', 'rejected', 'rejected-retry', 'auth', 'unavailable']);

const request = (side) => ({ accountId: 1, paperRunId: 2, instrumentId: 3, side, orderType: 'LIMIT', quantity: 500, limitPrice: '5500.00', timeInForce: 'DAY' });
const order = (side) => ({
  orderId: 1042, accountId: 1, paperRunId: 2, instrumentId: 3, symbol: 'BNSA', side, orderType: 'LIMIT', timeInForce: 'DAY', quantity: 500, filledQuantity: 0, limitPrice: '5500.00', status: 'PENDING_ACK', version: 1,
  sessionDate: '2026-12-17', expiresAt: '2026-12-17T09:00:00Z', submittedAt: '2026-12-17T04:00:00Z', queuedAt: null, placedAt: '2026-12-17T04:00:00Z', cancelRequestedAt: null, terminalReasonCode: null,
  reservedCash: side === 'BUY' ? '2754125.00' : '0.00', reservedQuantity: side === 'SELL' ? 500 : 0, estimatedFees: side === 'BUY' ? '4125.00' : null, createdAt: '2026-12-17T04:00:00Z',
});
const attempt = (side) => ({ key: '11111111-1111-4111-8111-111111111111', request: request(side), fingerprint: 'illustrative', contextKey: '1:1:2', authGeneration: 1, accountId: 1, runId: 2 });
const state = (status, side, outcome, recoveries = 0) => ({ status, attempt: attempt(side), outcome, recoveries });
const accepted = (side, extra = {}) => state('ACCEPTED', side, { kind: 'ACCEPTED', order: order(side), replayed: false, executed: false, ...extra });
const uncertain = (reason, recoveryAttempts) => state('OUTCOME_UNCERTAIN', 'BUY', { kind: 'OUTCOME_UNCERTAIN', reason, code: null, status: null, requestId: null, retryAfterSeconds: null, ...(recoveryAttempts ? { recoveryAttempts } : {}) }, recoveryAttempts ?? 0);

const VARIANTS = {
  accepted: { submission: accepted('BUY') },
  'accepted-sell': { submission: accepted('SELL') },
  'accepted-recovered': { submission: accepted('BUY', { recovered: true, source: 'RECEIPT', lookup: 'UNAVAILABLE' }) },
  uncertain: { submission: uncertain('NETWORK') },
  'uncertain-notfound': { submission: uncertain('RECEIPT_NOT_FOUND', 2) },
  recovering: { submission: state('RECOVERING', 'BUY', { kind: 'RECOVERING', previous: null }, 1) },
  rejected: { submission: state('REJECTED', 'BUY', { kind: 'REJECTED', category: 'FUNDS', code: 'INSUFFICIENT_BUYING_POWER', status: 409, requestId: null, retryAfterSeconds: null }), canRetry: false },
  'rejected-retry': { submission: state('REJECTED', 'BUY', { kind: 'REJECTED', category: 'UNAVAILABLE_NOW', code: 'SERVICE_PAUSED', status: 503, requestId: null, retryAfterSeconds: 10 }), canRetry: true },
  auth: { submission: state('AUTH_REQUIRED', 'BUY', { kind: 'AUTH_REQUIRED', code: 'TOKEN_EXPIRED', status: 401, requestId: null, retryAfterSeconds: null }), canRetry: true },
  unavailable: { submission: null, unavailable: true },
};

/** @returns {{ submission: object | null, unavailable?: boolean, canRetry?: boolean, label: string } | null} the props of the panel for a variant, or null for an unknown one */
export function resultPreviewOf(variant) {
  return Object.hasOwn(VARIANTS, variant) ? { label: 'BNSA', ...VARIANTS[variant] } : null;
}
