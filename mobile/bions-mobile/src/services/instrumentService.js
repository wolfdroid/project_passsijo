/** Endpoint saham dan pasar sesuai backend/docs/openapi.yaml (0.11.0). */
import { request } from './apiClient';

/**
 * @typedef {{ instrumentId: number, symbol: string, name: string, status: string, assetType: string,
 *   lotSize: number, priceStepRules?: { bands: Array<{ below?: number, tick: number }> }, latestDay?: LatestDay|null }} Instrument
 * @typedef {{ sessionDate: string, lastPrice: string|null, previousClose: string|null }} LatestDay Hari bursa terakhir
 *   saham itu; hanya di daftar (GET /instruments).
 * @typedef {{ lastPrice: string|null, bidPrice: string|null, askPrice: string|null, observedAt: string|null,
 *   tradingStatus: 'TRADING'|'HALTED'|'SUSPENDED'|'CLOSED', isStale: boolean, maxQuoteAgeSeconds: number }} Quote
 * @typedef {{ sessionDate: string, open: string|null, high: string|null, low: string|null, close: string|null,
 *   previousClose: string|null, lowerLimit: string|null, upperLimit: string|null, volume: number, isFinal: boolean }} Bar
 * @typedef {{ startsAt: string, open: string, high: string, low: string, close: string, isFinal: boolean }} MinuteBar
 * @typedef {{ phaseCode: 'PRE_OPENING'|'SESSION_1'|'BREAK'|'SESSION_2'|'PRE_CLOSING'|'POST_TRADING', startsAt: string,
 *   endsAt: string, acceptsOrders: boolean, allowsMatching: boolean }} MarketPhase
 * @typedef {{ sessionDate: string, isTradingDay: boolean, opensAt: string|null, closesAt: string|null,
 *   phases: MarketPhase[] }} MarketSession
 */

/**
 * Daftar saham sintetis per halaman (GET /instruments), dengan `latestDay` per saham. Umur harga dan status
 * perdagangan hanya ada di /quote.
 *
 * @param {{ page?: number, pageSize?: number, q?: string }} params `q`: kode berawalan, atau nama memuat kata ini.
 * @param {AbortSignal} [signal]
 * @returns {Promise<{ data: Instrument[], page: number, pageSize: number, total: number }>}
 */
export async function listInstruments({ page = 1, pageSize = 20, q = '' } = {}, signal) {
  const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (q) query.set('q', q);
  const body = await request(`/instruments?${query.toString()}`, { signal });
  return { data: body?.data ?? [], page: body?.page ?? page, pageSize: body?.pageSize ?? pageSize, total: body?.total ?? 0 };
}

/** @returns {Promise<Instrument>} Saham beserta aturan perdagangan yang berlaku. */
export function getInstrument(instrumentId, signal) {
  return request(`/instruments/${instrumentId}`, { signal });
}

/** @returns {Promise<Quote>} Quote sintetis terbaru. 404 QUOTE_NOT_FOUND bila belum ada. */
export function getQuote(instrumentId, signal) {
  return request(`/instruments/${instrumentId}/quote`, { signal });
}

/**
 * Bar harian, tanggal kalender Jakarta (inklusif), maksimal 366 hari.
 * @returns {Promise<Bar[]>}
 */
export async function getBars(instrumentId, { from, to }, signal) {
  const query = new URLSearchParams({ from, to });
  const body = await request(`/instruments/${instrumentId}/bars?${query.toString()}`, { signal });
  return body?.data ?? [];
}

/** @returns {Promise<MinuteBar[]>} Bar per menit dari hari bursa terakhir yang punya harga, terlama dulu; tanpa volume. */
export async function getMinuteBars(instrumentId, signal) {
  const body = await request(`/instruments/${instrumentId}/minute-bars`, { signal });
  return body?.data ?? [];
}

/** @returns {Promise<MarketSession>} Jam bursa hari ini (jangan di-hardcode, guide §13.5). */
export function getTodaySession(signal) {
  return request('/market/sessions/today', { signal });
}
