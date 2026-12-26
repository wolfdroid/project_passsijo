import { translate } from '../../i18n/translate.js';
import { formatInstant } from '../../utils/dates.js';
import { PORTFOLIO_MESSAGES } from './messages.js';
import { moneyToMinor } from '../../utils/money.js';
import { runName } from '../../utils/runs.js';
import { buildSplit } from '../dashboard/dashboardModel.js';

/**
 * What the Portofolio shows, made from what the contract gives (Batch 12b). Pure functions: no request, no store, no React. This is the DATA layer: the cards (presentation) receive its result and
 * draw it, and calculate nothing.
 *
 * The rule of every figure: it is COPIED from the field the contract names for it (docs/batches/batch-12-portfolio.md lists which), as the canonical money string. It is never computed here, never
 * made up, and `null` is never turned into zero. The one thing that is computed is a CHECK: the contract's own identities (openapi.yaml, performance) are tested with exact integer arithmetic, and if
 * they do not hold the screen says so instead of presenting the numbers as sound.
 */

const sayIn = (language) => (key, values) => translate(PORTFOLIO_MESSAGES, language, key, values);

const minorOf = (value) => moneyToMinor(value);

/**
 * The contract's own identities, from the description of `GET /accounts/{id}/performance` (openapi.yaml, read only), checked with exact integer arithmetic (every amount is a whole number of sen, so
 * there is no division and no rounding: equality is the expected result, and one sen of difference is a real difference):
 *
 *   (1) totalEquity = settledCash + unsettledSellReceivables - unsettledBuyPayables + marketValue
 *   (2) netProfitLoss = totalEquity - netContributions
 *   (3) netProfitLoss = realizedProfitLoss + unrealizedProfitLoss
 *   (4) a valuation that is NOT complete has no market value, equity, profit/loss or unrealized figure ("the value fields null, never zero"): a figure given with `valuationComplete` false contradicts it
 *
 * Each is checked only when every amount it needs is given (a null is "not known", never zero). Nothing outside these three is checked: in particular "marketValue is the sum of the valuations of the
 * holdings" is stated by the guide and the code but not by the contract text, so it is NOT enforced (a holding's own figures are shown as given). The result validates the data; it never replaces a figure.
 * @returns {boolean} true when they hold or cannot be checked, false when the numbers contradict the contract
 */
export function isPerformanceConsistent(performance) {
  if (!performance.valuationComplete && (performance.marketValue !== null || performance.totalEquity !== null || performance.netProfitLoss !== null || performance.unrealizedProfitLoss !== null)) return false;
  if (performance.totalEquity !== null && performance.marketValue !== null) {
    const expected = minorOf(performance.settledCash) + minorOf(performance.unsettledSellReceivables) - minorOf(performance.unsettledBuyPayables) + minorOf(performance.marketValue);
    if (expected !== minorOf(performance.totalEquity)) return false;
  }
  if (performance.totalEquity !== null && performance.netProfitLoss !== null) {
    if (minorOf(performance.totalEquity) - minorOf(performance.netContributions) !== minorOf(performance.netProfitLoss)) return false;
  }
  if (performance.netProfitLoss !== null && performance.unrealizedProfitLoss !== null) {
    if (minorOf(performance.realizedProfitLoss) + minorOf(performance.unrealizedProfitLoss) !== minorOf(performance.netProfitLoss)) return false;
  }
  return true;
}

/**
 * Whether two reads of the same ledger give the same balances. The cash read and the performance read both give `settledCash`, `unsettledBuyPayables` and `unsettledSellReceivables` (the contract says
 * each endpoint reads ONE snapshot, and nothing says the two share one). When they differ, something changed between the two reads: that is the only evidence of non-atomic reads the documented fields
 * can give, and it is used only to say so. (`asOf` of both reads is the time of the REQUEST, not of the data, so it cannot tell.)
 */
export function ledgerReadsDiffer(performance, cash) {
  if (performance === null || cash === null) return false;
  return performance.settledCash !== cash.settledCash || performance.unsettledBuyPayables !== cash.unsettledBuyPayables || performance.unsettledSellReceivables !== cash.unsettledSellReceivables;
}

/**
 * "Total ekuitas": the figures of the performance read and of the cash read, each COPIED from its field. They are two reads at two moments, not one snapshot, and a figure whose read is missing is
 * `null` ("Belum tersedia"). `returnPercent` is always null in the contract until a method is approved, so the return is never given.
 *
 * `readsDiffer` is true when the two reads disagree about the ledger balances they share (they are two reads at two moments, not one snapshot): the card then offers a reload and states nothing else.
 *
 * @param {{ performance: object | null, cash: object | null }} sources the normalized answers (null = not available)
 */
export function buildEquity({ performance, cash, language = 'id' }) {
  const say = sayIn(language);
  const consistent = performance === null ? true : isPerformanceConsistent(performance);
  const notes = [];
  if (performance !== null && !consistent) notes.push(say('note.inconsistent'));
  if (performance !== null && !performance.valuationComplete) notes.push(say('note.incomplete'));
  if (performance !== null && performance.valuationStale) notes.push(say('note.stale'));
  return {
    totalEquity: performance ? performance.totalEquity : null,
    formulaNote: performance !== null && consistent && performance.totalEquity !== null ? say('formula') : null,
    notes,
    cash: { settled: cash ? cash.settledCash : null, buyingPower: cash ? cash.buyingPower : null, withdrawable: cash ? cash.withdrawableCash : null },
    stocks: {
      marketValue: performance ? performance.marketValue : null,
      payableUnsettled: performance ? performance.unsettledBuyPayables : null,
      receivableUnsettled: performance ? performance.unsettledSellReceivables : null,
    },
    profitLoss: { unrealized: performance ? performance.unrealizedProfitLoss : null, realized: performance ? performance.realizedProfitLoss : null, returnPercent: null },
    partial: { performanceMissing: performance === null, cashMissing: cash === null },
    readsDiffer: ledgerReadsDiffer(performance, cash),
  };
}

/** "Komposisi aset": cash and shares, by the same rule as the split on the Beranda (buildSplit). Null when the split is not known or the figures contradict each other: the card then says so. */
export function buildAllocation(performance, language = 'id') {
  const { cashShare, stockShare } = isPerformanceConsistent(performance) ? buildSplit(performance.settledCash, performance.marketValue) : { cashShare: null, stockShare: null };
  if (cashShare === null || stockShare === null) return null;
  const say = sayIn(language);
  const shareOf = (text) => Number.parseFloat(text.replace(',', '.'));
  return {
    slices: [
      { id: 'cash', label: say('equity.cash'), share: shareOf(cashShare), amount: performance.settledCash },
      { id: 'stocks', label: say('equity.stocks'), share: shareOf(stockShare), amount: performance.marketValue },
    ],
  };
}

/**
 * "Posisi saham": one row per POSITION of the positions read, with the valuation of the performance read joined by instrument (price, value, profit or loss) and the lot size of the instruments read. A
 * figure a source does not give is `null`. Nothing is multiplied or summed; the price is the one the performance gives (with the time it was observed), not a quote.
 *
 * Two reads, two moments: the valuation is joined to a position ONLY when both say the same number of shares for it. If they do not (or an owned position has no valuation, or a valued holding has no
 * position), something changed between the reads: the figures of that row are not combined (the valuation is `null`), and `readsDiffer` says so, so the card can offer a reload. Only documented fields are
 * compared (`totalQuantity` of both reads).
 *
 * A position of zero shares is a row like any other (the contract does not say positions are filtered, and does not say what a zero one means): it is shown as given, with `zero: true`, and has no
 * valuation (the performance values owned shares only, by the code). Nothing is inferred about it.
 *
 * @param {{ positions: object[], performance: object | null, lotSizes: Map<number, number | null> }} sources
 */
export function buildHoldings({ positions, performance, lotSizes, language = 'id' }) {
  const say = sayIn(language);
  const valuation = new Map((performance ? performance.holdings : []).map((holding) => [holding.instrumentId, holding]));
  let readsDiffer = false;
  const rows = positions.map((position) => {
    const valued = valuation.get(position.instrumentId) ?? null;
    const agrees = valued !== null && valued.totalQuantity === position.totalQuantity;
    if (performance !== null && ((valued !== null && !agrees) || (valued === null && position.totalQuantity > 0))) readsDiffer = true;
    const joined = agrees ? valued : null;
    return {
      id: position.positionId,
      instrumentId: position.instrumentId,
      symbol: position.symbol,
      name: position.name,
      ownedShares: position.totalQuantity,
      sellableShares: position.sellableQuantity,
      zero: position.totalQuantity === 0,
      lotSize: lotSizes.get(position.instrumentId) ?? null,
      averagePrice: position.averageCost,
      lastPrice: joined ? joined.price : null,
      priceAsOf: joined ? joined.priceAsOf : null,
      priceStale: joined ? joined.isStale : false,
      marketValue: joined ? joined.marketValue : null,
      unrealizedProfitLoss: joined ? joined.unrealizedProfitLoss : null,
    };
  });
  if (performance !== null) {
    const known = new Set(positions.map((position) => position.instrumentId));
    if (performance.holdings.some((holding) => holding.totalQuantity > 0 && !known.has(holding.instrumentId))) readsDiffer = true;
  }
  const when = performance ? formatInstant(performance.asOf, { language }) : null;
  return {
    rows,
    valuationUnavailable: performance === null,
    readsDiffer,
    priceNote: when ? say('priceNote', { when }) : null,
    note: say('sellableNote'),
  };
}

const dateOf = (instant, language) => {
  const text = instant ? formatInstant(instant, { language }) : null;
  return text === null ? null : text.split(',')[0];
};

/**
 * "Run simulasi": the run on screen (from the workspace the account read filled), its net contributions (the performance's `netContributions`: starting cash + top-ups - withdrawals, NOT the starting cash
 * alone, which no read gives), and the run before it, from the account detail (the only place the contract lists runs). `previous` is `undefined` while the runs are not known and `null` when there is none.
 *
 * @param {{ run: object | null, runs: object[] | null, performance: object | null }} sources
 */
export function buildRun({ run, runs, performance, language = 'id' }) {
  const say = sayIn(language);
  const archived = run?.status === 'ARCHIVED';
  const since = run ? dateOf(run.startedAt, language) : null;
  const active = run ? `${runName(run)}${archived ? say('run.archived') : ''}${since ? say(archived ? 'run.started' : 'run.since', { date: since }) : ''}` : null;
  let previous;
  if (runs !== null && run) {
    const earlier = runs.filter((item) => item.paperRunId !== run.paperRunId && item.status === 'ARCHIVED' && item.endedAt !== null);
    earlier.sort((a, b) => Date.parse(b.endedAt) - Date.parse(a.endedAt));
    const last = earlier[0] ?? null;
    previous = last ? say('run.closed', { name: runName(last), date: dateOf(last.endedAt, language) }) : null;
  }
  return { active, capitalLabel: say('capital'), netContributions: performance ? performance.netContributions : null, previous };
}
