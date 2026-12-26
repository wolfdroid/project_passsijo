/**
 * FIXTURES FOR TESTS ONLY (Batch 11b): fictional figures in the shapes the order PRESENTATION components draw (the rows of the FigCraft "Daftar order" and the detail of "Detail order 1042").
 * No screen reads this file: at runtime every figure comes from the order data layer (useOrdersPage, useOrderDetail) and so from the mock API (MSW) or, later, the backend. It is not imported by
 * anything outside tests.
 */
const row = (fields) => Object.freeze({ lotSize: 100, note: null, ...fields });

export const ORDERS_PREVIEW = Object.freeze({
  isMock: true,
  account: Object.freeze({ name: 'Akun simulasi utama', detail: 'Run 2, aktif sejak 1 Des 2026' }),
  runLabel: 2,
  rows: Object.freeze([
    row({ id: 1042, placedAt: '2026-12-10T07:06:00Z', side: 'BUY', symbol: 'BNSA', name: 'PT Bank Nusa Sentosa Tbk (SIM)', quantity: 500, limitPrice: '5500.00', filledQuantity: 200, status: 'PARTIALLY_FILLED' }),
    row({ id: 1031, placedAt: '2026-12-04T06:40:00Z', side: 'SELL', symbol: 'TLNK', name: 'PT Telenusa Indonesia Tbk (SIM)', quantity: 200, limitPrice: '900.00', filledQuantity: 0, status: 'REJECTED', note: 'Tidak ada TLNK yang bisa dijual' }),
    row({ id: 1019, placedAt: '2026-12-03T03:02:00Z', side: 'BUY', symbol: 'BMDK', name: 'PT Bank Mandala Kencana Tbk (SIM)', quantity: 500, limitPrice: '1200.00', filledQuantity: 0, status: 'EXPIRED', note: 'Harga tidak tercapai sampai tutup' }),
    row({ id: 987, placedAt: '2026-12-01T02:15:00Z', side: 'BUY', symbol: 'BNSA', name: 'PT Bank Nusa Sentosa Tbk (SIM)', quantity: 1000, limitPrice: '5000.00', filledQuantity: 1000, status: 'FILLED' }),
  ]),
});

/** The detail of the orders that have one in the preview (only 1042, as the prototype shows). */
export const ORDER_DETAIL_PREVIEW = Object.freeze({
  1042: Object.freeze({
    order: Object.freeze({
      id: 1042, side: 'BUY', symbol: 'BNSA', name: 'PT Bank Nusa Sentosa Tbk (SIM)', status: 'PARTIALLY_FILLED', quantity: 500, lotSize: 100, limitPrice: '5500.00', filledQuantity: 200, version: 4,
      orderType: 'LIMIT', timeInForce: 'DAY', submittedAt: '2026-12-10T07:06:00Z', expiresAt: '2026-12-10T08:50:00Z',
    }),
    summary: Object.freeze({ averageFillPrice: '5500.00', feesPaid: '1650.00' }),
    funds: Object.freeze({ held: '2754125.00', used: '1101650.00', remaining: '1652475.00', usedLabel: 'Terpakai untuk 2 lot terisi', remainingLabel: 'Masih ditahan untuk 3 lot' }),
    fills: Object.freeze([
      Object.freeze({ id: 1, executedAt: '2026-12-10T07:08:00Z', quantity: 100, price: '5500.00', value: '550000.00', fee: '825.00' }),
      Object.freeze({ id: 2, executedAt: '2026-12-10T07:11:00Z', quantity: 100, price: '5500.00', value: '550000.00', fee: '825.00' }),
    ]),
    events: Object.freeze([
      Object.freeze({ id: 5, occurredAt: '2026-12-10T07:11:00Z', text: 'Terisi 1 lot di 5.500,00' }),
      Object.freeze({ id: 4, occurredAt: '2026-12-10T07:08:00Z', text: 'Terisi 1 lot di 5.500,00' }),
      Object.freeze({ id: 3, occurredAt: '2026-12-10T07:06:00Z', text: 'Aktif di pasar' }),
      Object.freeze({ id: 2, occurredAt: '2026-12-10T07:06:00Z', text: 'Order diterima, dana ditahan' }),
      Object.freeze({ id: 1, occurredAt: '2026-12-10T07:06:00Z', text: 'Dikirim' }),
    ]),
  }),
});
