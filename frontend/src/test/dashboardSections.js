import { vi } from 'vitest';
import { buildCommunity, buildEquity, buildHero, buildIndex, buildOrders, buildPositions, buildResearch } from '../features/dashboard/dashboardModel.js';

/**
 * Sections for the Beranda as useDashboardData() would give them, built from small checked answers (the shapes of
 * utils/dashboardContract.js). Fictional data. Tests only.
 */
export const performance = {
  asOf: '2026-12-10T07:06:00Z', valuationComplete: true, valuationStale: false, settledCash: '4992500.00', unsettledSellReceivables: '0.00', unsettledBuyPayables: '0.00', marketValue: '5500000.00', totalEquity: '10492500.00',
  netContributions: '10000000.00', netProfitLoss: '492500.00', realizedProfitLoss: '0.00', unrealizedProfitLoss: '492500.00',
  holdings: [{ instrumentId: 1, symbol: 'AAA-1', totalQuantity: 1000, price: '5500.00', priceAsOf: '2026-12-10T07:05:00Z', isStale: false, marketValue: '5500000.00', unrealizedProfitLoss: '492500.00' }],
};
export const account = { accountId: 1, label: 'Akun simulasi utama', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', activeRun: { paperRunId: 2, runNumber: 2, startedAt: '2026-12-01T02:00:00Z' } };
export const instruments = [{ instrumentId: 1, symbol: 'AAA-1', lotSize: 100 }, { instrumentId: 3, symbol: 'CCC-3', lotSize: 100 }];
const positions = [{ positionId: 5, instrumentId: 1, symbol: 'AAA-1', totalQuantity: 1000, averageCost: '5007.50', asOf: '2026-12-10T07:06:00Z' }];
const orders = [
  { orderId: 3, instrumentId: 1, symbol: 'AAA-1', side: 'BUY', quantity: 500, filledQuantity: 200, limitPrice: '5500.00', status: 'PARTIALLY_FILLED', placedAt: '2026-12-10T07:06:00Z' },
  { orderId: 2, instrumentId: 3, symbol: 'CCC-3', side: 'SELL', quantity: 200, filledQuantity: 0, limitPrice: '900.00', status: 'REJECTED', placedAt: '2026-12-04T06:40:00Z' },
  { orderId: 1, instrumentId: 3, symbol: 'CCC-3', side: 'BUY', quantity: 100, filledQuantity: 0, limitPrice: '1200.00', status: 'EXPIRED', placedAt: null },
];
const indices = { asOf: '2026-12-10T07:06:00Z', newestMarketSessionDate: '2026-12-10', indices: [{ indexId: 1, code: 'SIMCOMP', name: 'Indeks komposit simulasi', sessionDate: '2026-03-02', close: '1248.3700', previousClose: '1228.5200', isStale: true }] };
const research = [
  { documentId: 101, title: 'Membaca order limit', publisher: 'Tim Riset BIONS', versionNo: 2, publishedAt: '2026-12-08T03:00:00Z' },
  { documentId: 102, title: 'Settlement T+2', publisher: 'Tim Riset BIONS', versionNo: 1, publishedAt: '2026-12-02T03:00:00Z' },
];
const feed = [
  { postId: 201, authorName: 'Nadia P.', publishedAt: '2026-12-10T05:06:00Z', title: null, body: 'Order beli saya kedaluwarsa. Kalian pasang limit berapa?', replyCount: 8 },
  { postId: 202, authorName: 'Arif S.', publishedAt: '2026-12-09T03:00:00Z', title: null, body: 'Coba bagi dana jadi tiga order kecil.', replyCount: 3 },
];

export const ready = (data, over = {}) => ({ status: 'ready', data, stale: false, error: null, retry: vi.fn(), ...over });
export const loading = () => ({ status: 'loading', data: null, stale: false, error: null, retry: vi.fn() });
export const failed = (error = { status: 503, code: 'SERVICE_UNAVAILABLE', message: 'raw server text that must not be shown' }) => ({ status: 'error', data: null, stale: false, error, retry: vi.fn() });
export const empty = (over = {}) => ({ status: 'empty', data: null, stale: false, error: null, retry: vi.fn(), ...over });

/** Every card ready. Override a card with another section. */
export function sections(over = {}) {
  return {
    hero: ready(buildHero(account)),
    equity: ready(buildEquity({ performance, cash: { buyingPower: "4992500.00" }, run: account.activeRun })),
    index: ready(buildIndex({ indices })),
    positions: ready(buildPositions({ positions, performance, instruments })),
    orders: ready(buildOrders({ orders, instruments })),
    research: ready(buildResearch(research)),
    community: ready(buildCommunity(feed)),
    ...over,
  };
}
