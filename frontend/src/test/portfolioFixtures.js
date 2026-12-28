/**
 * SAMPLE view of the Portofolio for the presentation tests (tests only; nothing in the application imports it). The figures follow the FigCraft frame "Portofolio" (the accounting example of the FE guide). It
 * has the shape the data layer (features/portfolio/usePortfolio.js) hands to the page, including the two cards the contract has no source for (allocation, ledger), which the data layer never fills: the
 * cards can still draw them, and that is tested.
 */
const ready = (data) => ({ status: 'ready', data });

export const SAMPLE_EQUITY = {
  totalEquity: '10492500.00',
  netProfitLoss: '492500.00',
  asOf: '2026-12-10T07:06:00Z',
  formulaNote: 'Kas + nilai saham + piutang jual − utang beli yang belum settle',
  notes: [],
  cash: { settled: '4992500.00', buyingPower: '4992500.00', withdrawable: '4992500.00' },
  stocks: { marketValue: '5500000.00', payableUnsettled: '0.00', receivableUnsettled: '0.00' },
  profitLoss: { unrealized: '492500.00', realized: '0.00', returnPercent: null },
  partial: { performanceMissing: false, cashMissing: false },
};

export const SAMPLE_HOLDING = {
  id: 1, instrumentId: 1, symbol: 'BNSA', name: 'PT Bank Nusa Sentosa Tbk (SIM)', ownedShares: 1000, sellableShares: 1000, zero: false, lotSize: 100, averagePrice: '5007.50', lastPrice: '5500.00', priceAsOf: '2026-12-10T07:05:00Z', priceStale: false,
  marketValue: '5500000.00', unrealizedProfitLoss: '492500.00',
};

export const SAMPLE_VIEW = {
  status: 'ready',
  account: { name: 'Akun simulasi utama', detail: 'Run 2, aktif sejak 1 Des 2026' },
  equity: ready(SAMPLE_EQUITY),
  allocation: ready({ slices: [{ id: 'cash', label: 'Kas', share: 47.6, amount: '4992500.00' }, { id: 'stock', label: 'Saham', share: 52.4, amount: '5500000.00' }] }),
  holdings: ready({ rows: [SAMPLE_HOLDING], valuationUnavailable: false, priceNote: 'Harga terakhir yang tersedia, per 10 Des 2026, 14.05 WIB', note: 'Bisa dijual: jumlah yang dimiliki dikurangi yang ditahan order jual' }),
  run: ready({ active: 'Run 2, sejak 1 Des 2026', capitalLabel: 'Modal bersih run', netContributions: '10000000.00', previous: 'Run 1, ditutup 30 Nov 2026' }),
  ledger: ready({ entries: [
    { id: 1, title: 'Settle beli BNSA, order 0987', occurredAt: '2026-12-03T01:00:00Z', detail: 'Termasuk biaya Rp7.500,00', amount: '-5007500.00' },
    { id: 2, title: 'Modal awal run', occurredAt: '2026-12-01T01:30:00Z', detail: null, amount: '10000000.00' },
  ] }),
};

export const section = ready;
