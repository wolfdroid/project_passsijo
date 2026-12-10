/**
 * Generated documents (developer guide 15.2, DOC-01): periods, exact totals, and PDFs that say
 * SIMULATED on every page, number their pages, repeat table headers, and come out byte-identical
 * from the same data.
 */
import { createHash } from 'node:crypto';
import { pdfText, renderConfirmation, renderStatement } from '../../src/modules/documents/documents.render.js';
import {
  confirmationTotals,
  downloadFileName,
  jakartaDateTime,
  needsConfirmation,
  retryDelaySeconds,
  statementPeriod,
  statementTotals,
} from '../../src/modules/documents/documents.rules.js';
import { pageTexts } from '../helpers/pdfText.js';

const sen = (rupiah) => BigInt(Math.round(rupiah * 100));

describe('rules', () => {
  test('a statement month runs from 00:00 WIB on the 1st to 00:00 WIB on the 1st of the next month', () => {
    expect(statementPeriod('2026-11')).toEqual({
      month: '2026-11',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      startsAt: new Date('2026-10-31T17:00:00.000Z'),
      cutoffAt: new Date('2026-11-30T17:00:00.000Z'),
    });
    expect(statementPeriod('2028-02').periodEnd).toBe('2028-02-29'); // leap year
    expect(statementPeriod('2026-12').cutoffAt).toEqual(new Date('2026-12-31T17:00:00.000Z'));
    expect(() => statementPeriod('2026-13')).toThrow();
    expect(() => statementPeriod('26-11')).toThrow();
  });

  test('the period dates always have a four-digit year, so comparing them as text stays right', () => {
    // Before the fix, "0050-01" gave periodEnd "50-01-31", which sorts AFTER "2026-12-01" and let a
    // month in the year 50 pass the "was the run active?" check.
    expect(statementPeriod('0050-01')).toMatchObject({ periodStart: '0050-01-01', periodEnd: '0050-01-31' });
    expect(statementPeriod('0999-12').periodEnd < '2026-12-01').toBe(true);
  });

  test('only an order that ended with fills needs a confirmation', () => {
    expect(needsConfirmation({ status: 'FILLED', filledQuantity: 100 })).toBe(true);
    expect(needsConfirmation({ status: 'EXPIRED', filledQuantity: 400 })).toBe(true);
    expect(needsConfirmation({ status: 'CANCELED', filledQuantity: 0 })).toBe(false);
    expect(needsConfirmation({ status: 'PARTIALLY_FILLED', filledQuantity: 100 })).toBe(false);
    expect(needsConfirmation({ status: 'UNKNOWN', filledQuantity: 100 })).toBe(false);
  });

  test('confirmation totals are exact: buy pays value + fees, sell receives value - fees', () => {
    const fills = [
      { quantity: 300, priceMinor: sen(5300), feeMinor: sen(2385.0) },
      { quantity: 200, priceMinor: sen(5325), feeMinor: sen(1597.5) },
    ];
    const buy = confirmationTotals('BUY', fills);
    expect(buy).toEqual({ quantity: 500, grossMinor: sen(2655000), feeMinor: sen(3982.5), netMinor: sen(2658982.5), averagePriceMinor: sen(5310) });
    expect(confirmationTotals('SELL', fills).netMinor).toBe(sen(2651017.5));
    // 1 share at 0.01 and 2 shares at 0.02 -> average 0.016666… rounds half up to 0.02
    expect(confirmationTotals('BUY', [{ quantity: 1, priceMinor: 1n, feeMinor: 0n }, { quantity: 2, priceMinor: 2n, feeMinor: 0n }]).averagePriceMinor).toBe(2n);
  });

  test('statement fees are the sum of the saved fee lines (DOC-01); starting cash is its own line', () => {
    const totals = statementTotals({
      transfers: [
        { direction: 'SEED', amountMinor: sen(100_000_000) },
        { direction: 'TOP_UP', amountMinor: sen(5_000_000) },
        { direction: 'WITHDRAW', amountMinor: sen(2_000_000) },
      ],
      fills: [
        { side: 'BUY', quantity: 500, priceMinor: sen(5300), feeMinor: sen(3975.01) },
        { side: 'SELL', quantity: 100, priceMinor: sen(5400), feeMinor: sen(1350.99) },
      ],
    });
    expect(totals).toEqual({
      startingCashMinor: sen(100_000_000),
      topUpsMinor: sen(5_000_000),
      withdrawalsMinor: sen(2_000_000),
      buyValueMinor: sen(2_650_000),
      sellValueMinor: sen(540_000),
      feeMinor: sen(5326),
      tradeCount: 2,
    });
    expect(() => statementTotals({ transfers: [{ direction: 'GIFT', amountMinor: 1n }], fills: [] })).toThrow();
  });

  test('retry waits double up to one hour', () => {
    expect([1, 2, 3, 4, 7, 8].map(retryDelaySeconds)).toEqual([60, 120, 240, 480, 3600, 3600]);
  });

  test('times are shown in WIB, and file names say what the document is', () => {
    expect(jakartaDateTime('2026-11-30T17:00:00.000Z')).toBe('2026-12-01 00:00');
    expect(downloadFileName({ documentType: 'MONTHLY_STATEMENT', periodStart: '2026-11-01', paperRunId: 12, versionNo: 1 })).toBe('BIONS-SIM-statement-2026-11-run12-v1.pdf');
    expect(downloadFileName({ documentType: 'TRADE_CONFIRMATION', orderId: 7, versionNo: 2 })).toBe('BIONS-SIM-confirmation-order7-v2.pdf');
  });

  test('text outside the built-in fonts is mapped or replaced, never dropped', () => {
    expect(pdfText('Akun — “latihan” … ✓\nbaru')).toBe('Akun - "latihan" ... ? baru');
    expect(pdfText('Bambang Sutejo Ã©')).toBe('Bambang Sutejo Ã©');
  });
});

describe('PDF', () => {
  const longName = 'Bank Rakyat Indonesia (Persero) Tbk. dengan nama yang sangat panjang untuk menguji baris yang dibungkus';

  function statementData(fillCount, language = 'id') {
    return {
      language,
      holder: 'it.customer.dengan.nama.pengguna.yang.panjang',
      accountId: 1001,
      accountLabel: 'Akun latihan — Budi',
      paperRunId: 1002,
      versionNo: 1,
      templateVersion: 'SIM-DOC-1',
      cutoffAt: '2026-11-30T17:00:00.000Z',
      period: statementPeriod('2026-11'),
      opening: { SETTLED_CASH: 0n, RECEIVABLE: 0n, PAYABLE: 0n },
      closing: { SETTLED_CASH: sen(97_345_678.9), RECEIVABLE: sen(540_000), PAYABLE: sen(1_234.5) },
      transfers: [
        { completedAt: '2026-11-02T01:00:00.000Z', direction: 'SEED', amountMinor: sen(100_000_000) },
        { completedAt: '2026-11-05T03:00:00.000Z', direction: 'TOP_UP', amountMinor: sen(5_000_000) },
      ],
      fills: Array.from({ length: fillCount }, (_, i) => ({
        executedAt: `2026-11-${String(2 + (i % 27)).padStart(2, '0')}T02:15:00.000Z`,
        symbol: 'BBRI',
        side: i % 3 === 0 ? 'SELL' : 'BUY',
        quantity: 100,
        priceMinor: sen(5300),
        feeMinor: sen(79.5),
      })),
      holdings: [{ symbol: 'BBRI', name: longName, quantity: 1200 }],
    };
  }

  test('a long statement: SIMULATED and "page X of Y" on every page, headers repeated, same bytes twice', async () => {
    const data = statementData(150);
    const pdf = await renderStatement(data);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');

    const pages = pageTexts(pdf);
    expect(pages.length).toBeGreaterThanOrEqual(3);
    pages.forEach((text, i) => {
      expect(text).toContain('SIMULASI - BUKAN DOKUMEN EFEK RESMI');
      expect(text).toContain(`Halaman ${i + 1} dari ${pages.length}`);
      expect(text).toContain('Akun simulasi #1001');
    });
    // The trades table goes on over the next page, which starts with its header row again.
    expect(pages[1]).toMatch(/^Waktu \(WIB\)\nSaham/);

    const all = pages.join('\n');
    expect(all).toContain('Akun latihan - Budi'); // the dash was mapped, not dropped
    expect(all).toContain('97.345.678,90'); // Indonesian number format, exact sen
    expect(all).toContain('Modal awal simulasi');
    // 150 fills × 79,50 = 11.925,00
    expect(all).toContain('11.925,00');

    const again = await renderStatement(statementData(150));
    expect(createHash('sha256').update(again).digest('hex')).toBe(createHash('sha256').update(pdf).digest('hex'));
  });

  test('an English confirmation with its fee lines and totals', async () => {
    const pdf = await renderConfirmation({
      language: 'en',
      holder: 'sim.budi',
      accountId: 1,
      accountLabel: null,
      paperRunId: 1,
      versionNo: 1,
      templateVersion: 'SIM-DOC-1',
      cutoffAt: '2026-12-03T09:00:00.000Z',
      order: { orderId: 42, side: 'BUY', orderType: 'LIMIT', timeInForce: 'DAY', quantity: 500, limitPrice: '5325.00', status: 'FILLED', submittedAt: '2026-12-03T02:00:00.000Z' },
      instrument: { symbol: 'BBRI', name: longName },
      fills: [
        { executedAt: '2026-12-03T02:05:00.000Z', quantity: 300, priceMinor: sen(5300), feeMinor: sen(2385) },
        { executedAt: '2026-12-03T02:10:00.000Z', quantity: 200, priceMinor: sen(5325), feeMinor: sen(1597.5) },
      ],
      charges: { BROKER: sen(3982.5) },
    });
    const pages = pageTexts(pdf);
    expect(pages).toHaveLength(1);
    const text = pages[0];
    expect(text).toContain('SIMULATED - NOT A REAL SECURITIES DOCUMENT');
    expect(text).toContain('Page 1 of 1');
    expect(text).toContain('Trade Confirmation (Simulated)');
    expect(text).toContain('2,655,000.00'); // trade value
    expect(text).toContain('3,982.50'); // fees
    expect(text).toContain('2,658,982.50'); // total paid
    expect(text).toContain('5,310.00'); // average price
    expect(text).toContain('2026-12-03 09:05'); // WIB
  });
});
