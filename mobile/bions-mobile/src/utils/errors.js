import { sentences } from '../i18n/sentences';
import { texts } from '../i18n/texts';
import { formatPrice, formatRupiah } from './money';
import { LOT_SIZE } from './orders';

/** Kode yang membuat percobaan kode verifikasi tidak bisa dilanjutkan. */
export const CHALLENGE_OVER_CODES = [
  'CODE_EXPIRED',
  'TOO_MANY_ATTEMPTS',
  'CODE_CHALLENGE_ENDED',
  'CODE_CHALLENGE_INVALID',
  'DEVICE_REVOKED',
];

/**
 * Pesan untuk sebuah error dalam bahasa yang dipakai. Tidak menampilkan kode HTTP atau stack trace.
 *
 * @param {{ code?: string, status?: number, retryAfter?: number, requestId?: string, details?: any }} error
 * @param {{ includeReference?: boolean }} [options] false bila kode rujukan ditampilkan terpisah.
 * @returns {string}
 */
export function errorMessage(error, { includeReference = true } = {}) {
  if (error?.status === 429 && error.code !== 'TOO_MANY_CODES') {
    return texts.errorTooMany(error.retryAfter);
  }
  if (error?.code === 'CODE_INVALID' && error.details?.attemptsLeft != null) {
    return sentences(texts.errors.CODE_INVALID, texts.errorAttemptsLeft(error.details.attemptsLeft));
  }
  const known = texts.errors[error?.code];
  if (known) return known;
  if (error?.status === 503) {
    // DATABASE_BUSY, SERVICE_UNAVAILABLE, dst. (guide §8.2): hormati Retry-After.
    return texts.errorBusy(error.retryAfter);
  }
  const fallback = texts.errorFallback;
  return includeReference && error?.requestId ? `${fallback}\n${texts.requestId(error.requestId)}` : fallback;
}

/** Harga tanpa sen untuk pesan, mis. "5500.00" → "5.500". */
const price = (value) => formatPrice(value, { cents: false }) ?? value;

/**
 * Pesan untuk isu validasi form order (guide §13.3). Kode isu klien memakai nama yang sama
 * dengan `details[].issue` dari server; isu dari server tanpa detail jatuh ke pesan umum di `texts.errors`.
 *
 * @param {{ code: string, tick?: string, below?: string, above?: string, lower?: string, upper?: string,
 *   value?: string, buyingPower?: string, max?: string, priceStep?: string, lowerLimit?: string, upperLimit?: string } | null} issue
 * @param {boolean} [hidden=false] Saldo disembunyikan: pesannya tanpa angka daya beli, seperti di web.
 * @returns {string|null}
 */
export function orderIssueMessage(issue, hidden = false) {
  if (!issue) return null;
  if (hidden && issue.code === 'INSUFFICIENT_BUYING_POWER') return texts.errors.INSUFFICIENT_BUYING_POWER;
  switch (issue.code) {
    case 'PRICE_REQUIRED':
      return texts.issuePriceRequired;
    case 'PRICE_ZERO':
      return texts.issuePriceZero;
    case 'LOTS_REQUIRED':
      return texts.issueLotsRequired;
    case 'LOTS_ZERO':
      return texts.issueLotsZero;
    case 'INVALID_PRICE_STEP': {
      const tick = issue.tick ?? issue.priceStep;
      if (!tick) return texts.errors.INVALID_PRICE_STEP;
      const { below, above } = issue;
      return texts.issuePriceStep(price(tick), below ? price(below) : null, above ? price(above) : null);
    }
    case 'PRICE_OUTSIDE_LIMIT': {
      const lower = issue.lower ?? issue.lowerLimit;
      const upper = issue.upper ?? issue.upperLimit;
      if (!lower || !upper) return texts.errors.PRICE_OUTSIDE_LIMIT;
      return texts.issuePriceRange(price(lower), price(upper));
    }
    case 'ORDER_VALUE_TOO_LARGE':
      if (issue.value && issue.max) {
        return texts.issueValueOverMax(formatRupiah(issue.value), formatRupiah(issue.max));
      }
      // Dari server (GET /orders/estimate, POST /orders): `maxOrderValue`.
      return issue.maxOrderValue
        ? texts.issueOverMax(formatRupiah(issue.maxOrderValue))
        : texts.errors.ORDER_VALUE_TOO_LARGE;
    case 'INSUFFICIENT_BUYING_POWER':
      return issue.value && issue.buyingPower
        ? texts.issueValueOverPower(formatRupiah(issue.value), formatRupiah(issue.buyingPower))
        : texts.errors.INSUFFICIENT_BUYING_POWER;
    case 'INSUFFICIENT_SHARES':
      if (issue.sellableLots === '0') return texts.issueNothingToSell;
      return issue.sellableLots ? texts.issueSellableLots(issue.sellableLots) : texts.errors.INSUFFICIENT_SHARES;
    default:
      return texts.errors[issue.code] ?? texts.errorFallback;
  }
}

/**
 * Pesan untuk penolakan order dari server: isu per isian (`details[].issue`, array atau objek, GAP-C05),
 * rincian 409 (INSUFFICIENT_BUYING_POWER: required/available rupiah; INSUFFICIENT_SHARES: available lembar),
 * atau pesan umum.
 *
 * @param {{ code?: string, status?: number, details?: any, requestId?: string }} error
 * @param {boolean} [hidden=false] Saldo disembunyikan.
 * @returns {string}
 */
export function orderErrorMessage(error, hidden = false) {
  const details = Array.isArray(error?.details) ? error.details : error?.details ? [error.details] : [];
  const issues = details.filter((item) => item?.issue).map((item) => orderIssueMessage({ ...item, code: item.issue }, hidden));
  if (issues.length > 0) return issues.join('\n');
  if (!hidden && error?.code === 'INSUFFICIENT_BUYING_POWER' && details[0]?.required && details[0]?.available) {
    return texts.issueHoldOverPower(formatRupiah(details[0].required), formatRupiah(details[0].available));
  }
  if (error?.code === 'INSUFFICIENT_SHARES' && Number.isInteger(details[0]?.available)) {
    const sellableLots = String(Math.floor(details[0].available / LOT_SIZE));
    return orderIssueMessage({ code: 'INSUFFICIENT_SHARES', sellableLots });
  }
  return errorMessage(error);
}

/**
 * Untuk GET /orders/estimate (pola web): apakah server menolak order ini apa adanya (400 isian, 404, 409),
 * sehingga pengguna perlu mengubah order. Selain itu (503, jaringan, waktu habis) estimasinya gagal dan
 * boleh dicoba lagi; itu tidak berkata apa pun tentang ordernya.
 *
 * @param {{ status?: number } | null} error
 * @returns {boolean}
 */
export function isOrderRefusal(error) {
  return error?.status === 400 || error?.status === 404 || error?.status === 409;
}

/**
 * Pesan untuk isian jumlah dana virtual (utils/transferValidation).
 * @param {{ code: string, available?: string } | null} issue
 * @param {boolean} [hidden=false] Saldo disembunyikan.
 * @returns {string|null}
 */
export function transferIssueMessage(issue, hidden = false) {
  if (!issue) return null;
  switch (issue.code) {
    case 'AMOUNT_REQUIRED':
      return texts.issueAmountRequired;
    case 'AMOUNT_ZERO':
      return texts.issueAmountZero;
    case 'INSUFFICIENT_FUNDS':
      return issue.available && !hidden
        ? texts.issueWithdrawable(formatRupiah(issue.available))
        : texts.errors.INSUFFICIENT_FUNDS;
    default:
      return texts.errors[issue.code] ?? texts.errorFallback;
  }
}

/**
 * Pesan untuk penolakan tambah/tarik dana dari server. Rincian 409 berupa objek
 * (TOP_UP_LIMIT_REACHED: dailyLimit, usedToday; INSUFFICIENT_FUNDS: available).
 *
 * @param {{ code?: string, status?: number, details?: any, requestId?: string }} error
 * @param {boolean} [hidden=false] Saldo disembunyikan.
 * @returns {string}
 */
export function transferErrorMessage(error, hidden = false) {
  const details = (Array.isArray(error?.details) ? error.details[0] : error?.details) ?? {};
  if (error?.code === 'TOP_UP_LIMIT_REACHED' && details.dailyLimit) {
    const used = formatRupiah(details.usedToday ?? '0.00');
    return texts.issueTopUpLimit(formatRupiah(details.dailyLimit), used);
  }
  if (error?.code === 'INSUFFICIENT_FUNDS')
    return transferIssueMessage({ code: 'INSUFFICIENT_FUNDS', available: details.available }, hidden);
  if (error?.code === 'SERVICE_PAUSED') return texts.issueFundsPaused;
  return errorMessage(error);
}

/** ApiError → objek biasa, supaya aman dibawa sebagai params navigasi. */
export const plainError = (error) => ({
  status: error?.status ?? 0,
  code: error?.code ?? 'UNKNOWN_ERROR',
  details: error?.details,
  requestId: error?.requestId,
  retryAfter: error?.retryAfter,
});

/**
 * Untuk POST tanpa Idempotency-Key (postingan, balasan, pesan bantuan, kasus baru): apakah server mungkin
 * sudah menyimpan kiriman walau app tidak menerima jawaban. Bila ya, app tidak boleh menyarankan kirim ulang
 * begitu saja; pengguna diminta memeriksa daftar dulu (guide §8.1: tanpa kirim ulang otomatis).
 *
 * @param {any} error ApiError
 * @returns {boolean}
 */
export function isUncertainSend(error) {
  if (['TIMEOUT', 'NETWORK_ERROR', 'INVALID_RESPONSE', 'OUTCOME_UNCONFIRMED'].includes(error?.code)) return true;
  return error?.status >= 500 && error?.status !== 503;
}
