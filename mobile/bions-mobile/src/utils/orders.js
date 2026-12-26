/**
 * Aturan tampilan order (guide §13.1–13.2). Fungsi murni, tanpa React.
 */
import { texts } from '../i18n/texts';
import { jakartaDayKey } from './datetime';
import { formatInteger, fromCents, toCents } from './money';

/** 1 lot = 100 saham (guide §13.1). */
export const LOT_SIZE = 100;

/** Status yang masih terbuka. UNKNOWN ikut ditampilkan karena hasilnya belum pasti. */
export const OPEN_STATUSES = ['QUEUED', 'PENDING_ACK', 'WORKING', 'PARTIALLY_FILLED', 'UNKNOWN'];

/**
 * Nada warna dan ikon badge per status (komponen "Nada=*" di file v2). Labelnya di `texts.orderStatus`.
 * @type {Record<string, { tone: 'success'|'process'|'partial'|'failed'|'neutral'|'confirming', icon: string }>}
 */
export const ORDER_STATUS = {
  QUEUED: { tone: 'process', icon: 'clock' },
  PENDING_ACK: { tone: 'process', icon: 'clock' },
  WORKING: { tone: 'process', icon: 'clock' },
  PARTIALLY_FILLED: { tone: 'partial', icon: 'circle-half' },
  FILLED: { tone: 'success', icon: 'check-circle' },
  CANCELED: { tone: 'neutral', icon: 'minus-circle' },
  REJECTED: { tone: 'failed', icon: 'x-circle' },
  EXPIRED: { tone: 'neutral', icon: 'minus-circle' },
  UNKNOWN: { tone: 'confirming', icon: 'hourglass-medium' },
};

/**
 * @param {string} status
 * @returns {{ label: string, tone: string, icon: string }}
 */
export function orderStatusInfo(status) {
  const info = ORDER_STATUS[status] ?? { tone: 'neutral', icon: 'minus-circle' };
  return { ...info, label: texts.orderStatus[status] ?? status };
}

/**
 * Jumlah lot dari jumlah saham. Kuantitas adalah bilangan bulat saham, bukan uang.
 *
 * @param {number} quantity
 * @returns {string} Mis. "8 lot", atau "150 lembar" bila bukan kelipatan lot ("8 lots", "150 shares").
 */
export function formatLots(quantity) {
  if (!Number.isInteger(quantity) || quantity < 0) return '';
  return quantity % LOT_SIZE === 0
    ? texts.lots(formatInteger(quantity / LOT_SIZE))
    : texts.shares(formatInteger(quantity));
}

/** Status yang boleh dibatalkan (guide §13.2). UNKNOWN tidak: hasilnya belum pasti. */
export const CANCELABLE_STATUSES = ['QUEUED', 'PENDING_ACK', 'WORKING', 'PARTIALLY_FILLED'];

/**
 * @param {{ status: string }|null|undefined} order
 * @returns {boolean}
 */
export function canCancel(order) {
  return CANCELABLE_STATUSES.includes(order?.status);
}

/** Status akhir: order tidak akan berubah lagi. Status yang belum dikenal app dianggap masih bisa berubah. */
const FINISHED_STATUSES = ['FILLED', 'CANCELED', 'REJECTED', 'EXPIRED'];

/**
 * @param {{ status: string }|null|undefined} order
 * @returns {boolean} true selama status order masih bisa berubah, jadi layak dimuat ulang otomatis.
 */
export function canStillChange(order) {
  return order != null && !FINISHED_STATUSES.includes(order.status);
}

/**
 * Ringkasan kemajuan satu halaman order; berubah begitu ada order yang masuk, terisi, atau selesai.
 * @param {Array<{ orderId: number, status: string, filledQuantity: number }>|undefined} orders
 * @returns {string|null} Null selama daftar belum dimuat.
 */
export function ordersProgress(orders) {
  return orders?.map((order) => `${order.orderId}:${order.status}:${order.filledQuantity}`).join('|') ?? null;
}

/** Saringan daftar order (frame I14: Semua · Terbuka · Selesai) → `group` di GET /orders. */
export const ORDER_GROUPS = { all: null, open: 'OPEN', done: 'FINISHED' };

/**
 * Progres isian dalam lot (frame I13: "2 dari 8 lot terisi", 25%). Jumlah saham bukan uang.
 *
 * @param {number} quantity Jumlah saham order.
 * @param {number} filledQuantity Jumlah saham terisi.
 * @param {number} [lotSize=LOT_SIZE]
 * @returns {{ filledLots: number, totalLots: number, remainingLots: number, percent: number }}
 */
export function fillProgress(quantity, filledQuantity, lotSize = LOT_SIZE) {
  const total = Math.max(0, quantity ?? 0);
  const filled = Math.min(total, Math.max(0, filledQuantity ?? 0));
  const size = lotSize > 0 ? lotSize : LOT_SIZE;
  return {
    filledLots: Math.floor(filled / size),
    totalLots: Math.floor(total / size),
    remainingLots: Math.floor((total - filled) / size),
    percent: total > 0 ? Math.floor((filled * 100) / total) : 0,
  };
}

/**
 * Rata-rata harga terisi = filledValue ÷ filledQuantity, dibulatkan ke sen terdekat (BigInt).
 *
 * @param {string|null|undefined} filledValue Nilai uang dari server, mis. "1100000.00".
 * @param {number} filledQuantity
 * @returns {string|null} String uang, atau null bila belum ada isian.
 */
export function averageFillPrice(filledValue, filledQuantity) {
  const value = toCents(filledValue);
  if (value === null || !Number.isInteger(filledQuantity) || filledQuantity <= 0) return null;
  const quantity = BigInt(filledQuantity);
  return fromCents((value * 2n + quantity) / (quantity * 2n));
}

/**
 * Rata-rata harga dan biaya isian untuk Detail order, dari `fillSummary` server. Null bila belum ada isian.
 * Rata-rata dihitung dari fill hanya bila server tidak mengirimnya; biaya tidak pernah ditebak.
 *
 * @param {{ filledQuantity: number, fills?: Array<any>,
 *   fillSummary?: { averagePrice: string|null, filledValue: string, fees: string }|null }} order
 * @returns {{ average: string|null, fees: string|null }}
 */
export function fillTotals(order) {
  if (!(order?.filledQuantity > 0)) return { average: null, fees: null };
  const summary = order.fillSummary;
  const value = summary?.filledValue ?? fillsValue(order.fills);
  return {
    average: summary?.averagePrice ?? averageFillPrice(value, order.filledQuantity),
    fees: summary?.fees ?? null,
  };
}

/**
 * Yang ditahan server untuk order ini: dana untuk Beli, saham untuk Jual (`reservedCash` Jual selalu 0.00).
 *
 * @param {{ side: 'BUY'|'SELL', reservation?: { status: 'ACTIVE'|'RELEASED', reservedCash: string,
 *   reservedQuantity: number }|null }} order
 * @returns {{ kind: 'cash'|'shares', isReleased: boolean, cash: string|null, quantity: number|null }|null}
 *   Null bila server tidak mengirim penahanan.
 */
export function orderHold(order) {
  const hold = order?.reservation;
  if (hold?.status !== 'ACTIVE' && hold?.status !== 'RELEASED') return null;
  const isSell = order.side === 'SELL';
  return {
    kind: isSell ? 'shares' : 'cash',
    isReleased: hold.status === 'RELEASED',
    cash: isSell ? null : (hold.reservedCash ?? null),
    quantity: isSell ? (hold.reservedQuantity ?? null) : null,
  };
}

/**
 * Nilai isian dari daftar fill (jumlah lembar x harga per fill), dalam BigInt sen. Cadangan bila server tidak
 * mengirim `fillSummary`. Null bila ada fill rusak.
 *
 * @param {Array<{ quantity: number, price: string }>} fills
 * @returns {string|null}
 */
export function fillsValue(fills) {
  if (!Array.isArray(fills) || fills.length === 0) return null;
  let total = 0n;
  for (const fill of fills) {
    const price = toCents(fill?.price);
    if (price === null || !Number.isInteger(fill?.quantity) || fill.quantity <= 0) return null;
    total += price * BigInt(fill.quantity);
  }
  return fromCents(total);
}

/** Peristiwa isian: diganti baris dari `fills`, yang membawa jumlah dan harga. */
const FILL_EVENTS = ['FILL', 'PARTIAL_FILL'];

/** Ikon dan teks per jenis peristiwa order (OpenAPI Order.events). Jenis lain tampil sebagai "Status diperbarui". */
const EVENT_INFO = {
  SUBMITTED: { icon: 'receipt', key: 'submitted' },
  QUEUED: { icon: 'clock', key: 'queued' },
  DISPATCHED: { icon: 'clock', key: 'dispatched' },
  ACK: { icon: 'clock', key: 'ack' },
  CANCEL_REQUESTED: { icon: 'hourglass-medium', key: 'cancelRequested' },
  CANCEL_CONFIRMED: { icon: 'minus-circle', key: 'canceled' },
  CANCEL_REJECTED: { icon: 'x-circle', key: 'cancelRejected' },
  EXPIRED: { icon: 'minus-circle', key: 'expired' },
  REJECTED: { icon: 'x-circle', key: 'rejected' },
  STATUS_UNCERTAIN: { icon: 'hourglass-medium', key: 'unknown' },
  STATUS_RECONCILED: { icon: 'check-circle', key: 'reconciled' },
};

/**
 * Riwayat order (frame I13 "Riwayat"), terbaru dulu. Peristiwa isian diganti baris dari `fills`,
 * karena hanya fill yang membawa jumlah dan harga.
 *
 * @param {{ events?: Array<{ sequenceNo: number, eventType: string, occurredAt: string, reasonCode: string|null }>,
 *   fills?: Array<{ fillId: number, quantity: number, price: string, executedAt: string }> }} detail
 * @returns {Array<{ key: string, icon: string, kind: string, at: string, quantity?: number, price?: string, reasonCode?: string|null }>}
 */
export function orderTimeline(detail) {
  const items = [];
  for (const fill of detail?.fills ?? []) {
    items.push({
      key: `fill-${fill.fillId}`,
      icon: 'check-circle',
      kind: 'fill',
      at: fill.executedAt,
      quantity: fill.quantity,
      price: fill.price,
    });
  }
  for (const event of detail?.events ?? []) {
    if (FILL_EVENTS.includes(event.eventType)) continue;
    const info = EVENT_INFO[event.eventType] ?? { icon: 'clock', key: 'other' };
    items.push({
      key: `event-${event.sequenceNo}`,
      icon: info.icon,
      kind: info.key,
      at: event.occurredAt,
      reasonCode: event.reasonCode,
    });
  }
  return items.sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
}

/**
 * Keadaan settle satu isian (frame I13 "Settlement").
 *
 * @param {{ settlement?: { status: 'PENDING'|'SETTLED'|'FAILED', dueAt: string, settledAt: string|null }|null }} fill
 * @returns {'settled'|'pending'|'failed'|'unknown'}
 */
export function fillSettlementState(fill) {
  const status = fill?.settlement?.status;
  if (status === 'SETTLED') return 'settled';
  if (status === 'PENDING') return 'pending';
  if (status === 'FAILED') return 'failed';
  return 'unknown';
}

/**
 * Nilai order = harga limit × jumlah saham (BigInt). Null bila harga tidak terbaca.
 *
 * @param {string|null} limitPrice
 * @param {number} quantity
 * @returns {string|null} String uang, mis. "615000.00".
 */
export function orderValue(limitPrice, quantity) {
  const cents = toCents(limitPrice);
  if (cents === null || !Number.isInteger(quantity)) return null;
  return fromCents(cents * BigInt(quantity));
}

/**
 * Sisa setelah order diterima, untuk Tinjau. Beli: daya beli − dana yang ditahan. Jual: lot yang masih bisa dijual.
 * Null bila data belum ada atau hasilnya negatif: server menolak order itu, jadi angka minus tidak berguna.
 *
 * @param {object} input
 * @param {'BUY'|'SELL'} input.side
 * @param {string|null} [input.buyingPower] Beli: daya beli sekarang.
 * @param {string|null} [input.reserved] Beli: `estimatedTotal` dari estimasi.
 * @param {number|null} [input.sellableQuantity] Jual: lembar yang bisa dijual sekarang.
 * @param {number} input.quantity Lembar order ini.
 * @param {number} [input.lotSize=LOT_SIZE]
 * @returns {{ money: string }|{ lots: number }|null}
 */
export function remainingAfterOrder({ side, buyingPower, reserved, sellableQuantity, quantity, lotSize = LOT_SIZE }) {
  if (side === 'SELL') {
    if (sellableQuantity == null || quantity > sellableQuantity) return null;
    return { lots: Math.floor((sellableQuantity - quantity) / lotSize) };
  }
  const power = toCents(buyingPower);
  const held = toCents(reserved);
  if (power === null || held === null || held > power) return null;
  return { money: fromCents(power - held) };
}

/**
 * Jumlah order per saringan (Semua / Terbuka / Selesai) untuk seluruh run, dari `counts` GET /orders.
 *
 * @param {{ all: number, open: number, finished: number }|null|undefined} counts
 * @returns {{ all: number, open: number, done: number }|null} Null bila server tidak mengirimnya (tidak ditebak).
 */
export function orderCounts(counts) {
  return counts ? { all: counts.all, open: counts.open, done: counts.finished } : null;
}

/**
 * Baris daftar order dengan judul tanggal (WIB) di antara kelompok. Urutan order tidak diubah.
 *
 * @template T
 * @param {Array<T & { orderId: number, submittedAt?: string|null, queuedAt?: string|null }>} orders
 * @returns {Array<{ type: 'day', key: string, day: string } | { type: 'order', key: string, order: T }>}
 */
export function groupOrdersByDay(orders) {
  const rows = [];
  let lastDay = null;
  for (const order of orders ?? []) {
    const day = jakartaDayKey(order.submittedAt ?? order.queuedAt ?? '') || '';
    if (day !== lastDay) {
      rows.push({ type: 'day', key: `day:${day || 'unknown'}:${rows.length}`, day });
      lastDay = day;
    }
    rows.push({ type: 'order', key: `order:${order.orderId}`, order });
  }
  return rows;
}
