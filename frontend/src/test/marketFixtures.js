/**
 * FIXTURES FOR TESTS ONLY (Batch 10b): fictional figures in the shapes the market PRESENTATION components draw (the rows and indices of the FigCraft
 * "Pasar", the bars of BNSA copied once from src/mocks/data/bars.js). No screen reads this file: at runtime every figure comes from the market data layer
 * (useMarketPage, useStockDetail) and so from the mock API (MSW) or, later, the backend. It is not imported by anything outside tests.
 */
const BARS_DEMO_A = [
    { date: '2026-11-09', open: '4700.00', high: '4700.00', low: '4675.00', close: '4700.00', previousClose: '4700.00', volume: 900000 },
    { date: '2026-11-10', open: '4700.00', high: '4750.00', low: '4650.00', close: '4725.00', previousClose: '4700.00', volume: 950000 },
    { date: '2026-11-11', open: '4725.00', high: '4775.00', low: '4700.00', close: '4700.00', previousClose: '4725.00', volume: 1000000 },
    { date: '2026-11-12', open: '4700.00', high: '4750.00', low: '4675.00', close: '4750.00', previousClose: '4700.00', volume: 912500 },
    { date: '2026-11-13', open: '4750.00', high: '4800.00', low: '4700.00', close: '4775.00', previousClose: '4750.00', volume: 962500 },
    { date: '2026-11-16', open: '4775.00', high: '4850.00', low: '4775.00', close: '4800.00', previousClose: '4775.00', volume: 1012500 },
    { date: '2026-11-17', open: '4800.00', high: '4800.00', low: '4750.00', close: '4775.00', previousClose: '4800.00', volume: 925000 },
    { date: '2026-11-18', open: '4775.00', high: '4850.00', low: '4725.00', close: '4825.00', previousClose: '4775.00', volume: 975000 },
    { date: '2026-11-19', open: '4825.00', high: '4900.00', low: '4825.00', close: '4850.00', previousClose: '4825.00', volume: 1025000 },
    { date: '2026-11-20', open: '4850.00', high: '4875.00', low: '4825.00', close: '4875.00', previousClose: '4850.00', volume: 937500 },
    { date: '2026-11-23', open: '4875.00', high: '4900.00', low: '4800.00', close: '4850.00', previousClose: '4875.00', volume: 987500 },
    { date: '2026-11-24', open: '4850.00', high: '4950.00', low: '4850.00', close: '4900.00', previousClose: '4850.00', volume: 900000 },
    { date: '2026-11-25', open: '4900.00', high: '4925.00', low: '4875.00', close: '4925.00', previousClose: '4900.00', volume: 950000 },
    { date: '2026-11-26', open: '4925.00', high: '4950.00', low: '4850.00', close: '4900.00', previousClose: '4925.00', volume: 1000000 },
    { date: '2026-11-27', open: '4900.00', high: '5000.00', low: '4900.00', close: '4950.00', previousClose: '4900.00', volume: 912500 },
    { date: '2026-11-30', open: '4950.00', high: '4975.00', low: '4925.00', close: '4975.00', previousClose: '4950.00', volume: 962500 },
    { date: '2026-12-01', open: '4975.00', high: '5025.00', low: '4925.00', close: '5000.00', previousClose: '4975.00', volume: 1012500 },
    { date: '2026-12-02', open: '5000.00', high: '5050.00', low: '5000.00', close: '5000.00', previousClose: '5000.00', volume: 925000 },
    { date: '2026-12-03', open: '5000.00', high: '5075.00', low: '4975.00', close: '5075.00', previousClose: '5000.00', volume: 975000 },
    { date: '2026-12-04', open: '5075.00', high: '5175.00', low: '5025.00', close: '5150.00', previousClose: '5075.00', volume: 1025000 },
    { date: '2026-12-07', open: '5150.00', high: '5275.00', low: '5150.00', close: '5225.00', previousClose: '5150.00', volume: 937500 },
    { date: '2026-12-08', open: '5225.00', high: '5300.00', low: '5200.00', close: '5300.00', previousClose: '5225.00', volume: 987500 },
    { date: '2026-12-09', open: '5300.00', high: '5375.00', low: '5250.00', close: '5350.00', previousClose: '5300.00', volume: 900000 },
    { date: '2026-12-10', open: '5350.00', high: '5525.00', low: '5300.00', close: '5500.00', previousClose: '5350.00', volume: 1248000 },
];

const row = (id, symbol, name, last, previous, high, low, volumeLots, watched, extra = {}) => Object.freeze({ id, symbol, name, last, previous, high, low, volumeLots, watched, ...extra });

export const MARKET_PREVIEW = Object.freeze({
  isMock: true,
  account: Object.freeze({ name: 'Akun simulasi utama', detail: 'Run 2, aktif sejak 1 Des 2026' }),
  priceAsOf: '2026-12-10T07:05:00Z',
  indices: Object.freeze([
    Object.freeze({ code: 'SIMCOMP', name: 'Indeks komposit simulasi', close: '1248.3700', previousClose: '1228.5200', sessionDate: '2026-03-02', isStale: true }),
    Object.freeze({ code: 'SIMBANK', name: 'Indeks sektor bank simulasi', close: '842.1000', previousClose: '845.0600', sessionDate: '2026-03-02', isStale: true }),
    Object.freeze({ code: 'SIM30', name: 'Indeks 30 saham simulasi', close: '1105.6400', previousClose: '1095.9900', sessionDate: '2026-03-02', isStale: true }),
  ]),
  total: 25,
  page: Object.freeze({ from: 1, to: 7 }),
  rows: Object.freeze([
    row(1, 'BNSA', 'PT Bank Nusa Sentosa Tbk (SIM)', '5500.00', '5350.00', '5525.00', '5300.00', 12480, true),
    row(2, 'BMDK', 'PT Bank Mandala Kencana Tbk (SIM)', '1250.00', '1265.00', '1270.00', '1240.00', 8315, true),
    row(3, 'TLNK', 'PT Telenusa Indonesia Tbk (SIM)', '900.00', '900.00', '910.00', '895.00', 3020, true),
    row(4, 'PNGN', 'PT Pangan Nusantara Tbk (SIM)', '3120.00', '3100.00', '3140.00', '3080.00', 5602, true),
    row(5, 'DEMO-E', 'Saham sintetis E', '2480.00', '2490.00', '2500.00', '2465.00', 4118, false),
    row(6, 'DEMO-F', 'Saham sintetis F', '760.00', '750.00', '765.00', '748.00', 9877, false),
    row(7, 'DEMO-G', 'Saham sintetis G', '1840.00', '1840.00', '1840.00', '1840.00', 0, false, { suspended: 'Dihentikan sementara' }),
  ]),
});

/** Detail of the instruments that have one in the preview (only BNSA, as the prototype shows). */
export const STOCK_PREVIEW = Object.freeze({
  1: Object.freeze({
    id: 1,
    symbol: 'BNSA',
    name: 'PT Bank Nusa Sentosa Tbk (SIM)',
    last: '5500.00',
    previous: '5350.00',
    observedAt: '2026-12-10T07:05:00Z',
    sessionOpen: true,
    watched: true,
    lotSize: 100,
    bars: Object.freeze(BARS_DEMO_A.map((bar) => Object.freeze(bar))),
    today: Object.freeze({ open: '5350.00', high: '5525.00', low: '5300.00', previousClose: '5350.00', volumeLots: 12480 }),
    rules: Object.freeze({ lotSize: '100 lembar', tick: '25', range: '5075–5625', orderType: 'Limit, harian', settlement: 'T+2, pukul 08.00 WIB' }),
    position: Object.freeze({ lots: 10, shares: 1000, sellableLots: 10, averagePrice: '5007.50', unrealizedProfitLoss: '492500.00' }),
    learn: Object.freeze([
      Object.freeze({ pillar: 'learn', label: 'LEARN', title: 'Membaca order limit: kapan order Anda terisi', to: '/app/research/101' }),
      Object.freeze({ pillar: 'connect', label: 'CONNECT', title: 'Bima S.: order limit BNSA terisi sebagian', to: '/app/community/posts/203' }),
    ]),
  }),
});

/** The bars of BNSA in the shape the service gives (utils/marketContract.js normalizeBars): the last one is today's, still running. */
export const BARS_A = Object.freeze(BARS_DEMO_A.map((bar, index) => Object.freeze({
  sessionDate: bar.date, open: bar.open, high: bar.high, low: bar.low, close: bar.close, previousClose: bar.previousClose, volume: bar.volume, isFinal: index < BARS_DEMO_A.length - 1,
})));
