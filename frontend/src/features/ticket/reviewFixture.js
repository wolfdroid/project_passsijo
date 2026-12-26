import { buildReview } from './reviewModel.js';

/**
 * ILLUSTRATIVE data for the development preview of the review dialog (REVIEW_PREVIEW; dev server in mock mode only, see StockDetailRoute). Not customer data, not a quote and not an estimate of anyone: the amounts exist
 * only to compare the layout with FigCraft s18/s36. Nothing in the application imports this file except the preview.
 */
const INSTRUMENT = Object.freeze({ symbol: 'BNSA', name: 'PT Bank Nusa Sentosa Tbk (SIM)' });
const requestOf = (side) => ({ accountId: 1, paperRunId: 2, instrumentId: 1, side, orderType: 'LIMIT', quantity: 500, limitPrice: '5500.00', timeInForce: 'DAY' });
const estimateOf = (side, extra = {}) => ({ status: 'ready', data: { grossValue: '2750000.00', estimatedFees: '4125.00', estimatedTotal: side === 'BUY' ? '2754125.00' : '2745875.00', firstStatus: 'PENDING_ACK', sessionDate: '2026-12-10', expiresAt: '2026-12-10T09:00:00Z', ...extra } });
const reviewOf = (side, estimate) => buildReview({ instrument: INSTRUMENT, request: requestOf(side), lots: '5', funds: side === 'BUY' ? { kind: 'money', value: '4992500.00' } : { kind: 'text', value: '1.000 lembar' }, lastPrice: '5500.00', estimate });

const VARIANTS = {
  buy: () => reviewOf('BUY', estimateOf('BUY')),
  sell: () => reviewOf('SELL', estimateOf('SELL')),
  queued: () => reviewOf('BUY', estimateOf('BUY', { firstStatus: 'QUEUED', sessionDate: '2026-12-11' })),
  loading: () => reviewOf('BUY', { status: 'loading' }),
  refused: () => reviewOf('BUY', { status: 'refused', field: 'price', message: 'Harga di luar batas harian. Isi antara Rp5.075,00 dan Rp5.625,00.' }),
  failed: () => reviewOf('BUY', { status: 'failed', message: 'Perkiraan biaya belum dapat dimuat. Tidak ada order yang dikirim.' }),
};
export const REVIEW_PREVIEW_VARIANTS = Object.freeze(Object.keys(VARIANTS));

export function reviewPreviewOf(variant) {
  return Object.hasOwn(VARIANTS, variant) ? VARIANTS[variant]() : null;
}
