import { useEffect, useMemo, useState } from 'react';
import { readRequestContext, useRequestContext } from '../../hooks/requestContext.js';
import { usePolling } from '../../hooks/usePolling.js';
import { useReadResource } from '../../hooks/useReadResource.js';
import { getDashboardApi, getMarketApi } from '../../services/readTransport.js';
import { useAuthStore } from '../../stores/useAuthStore.js';
import { useLanguage } from '../../i18n/index.js';
import { buildHero } from '../dashboard/dashboardModel.js';
import { CHART_RANGES, DEFAULT_RANGE_ID, isDefaultRange, MINUTE_RANGES, rangeById, rangeFrom } from './chartRanges.js';
import { sessionReference } from './sessionReference.js';
import { useWatchedIds } from './pantauanContext.js';
import { useWorkspaceAccount } from './useWorkspaceAccount.js';
import { isPriceOld } from '../../utils/priceChange.js';

const authContextNow = () => `auth:${useAuthStore.getState().generation}`;
const isMissing = (error) => error?.status === 404;
const MINUTE = 60_000;

/**
 * The state of the chart. The default range is the default read. A longer range needs the server's day from that read: while it loads the chart loads; when it failed or did not
 * name the day the chart is `unavailable` (not an error of the range: nothing was asked), and its retry asks for the default read again.
 */
function chartOf({ longer, base, ranged }) {
  if (!longer) {
    if (base.hasLoaded) return { status: 'ready', data: base.data.bars, stale: base.isStale, retry: base.refresh };
    if (base.error) return { status: 'error', error: base.error, retry: base.refresh, retrying: base.isLoading };
    return { status: 'loading' };
  }
  if (base.hasLoaded && base.data.to === null) return { status: 'unavailable', retry: base.refresh };
  if (!base.hasLoaded) return base.error ? { status: 'unavailable', error: base.error, retry: base.refresh, retrying: base.isLoading } : { status: 'loading' };
  if (ranged.hasLoaded) return { status: 'ready', data: ranged.data.bars, stale: ranged.isStale, retry: ranged.refresh };
  if (ranged.error) return { status: 'error', error: ranged.error, retry: ranged.refresh, retrying: ranged.isLoading };
  return { status: 'loading' };
}

/** The state of the 1-minute chart: the end of the one answer. A failed refresh keeps the candles on screen. */
function minuteChartOf(minutes, { bars }) {
  if (minutes.hasLoaded) return { status: 'ready', data: minutes.data.slice(-bars), stale: minutes.isStale, retry: minutes.refresh };
  if (minutes.error) return { status: 'error', error: minutes.error, retry: minutes.refresh, retrying: minutes.isLoading };
  return { status: 'loading' };
}

/**
 * The data of Detail saham (Batch 10b), one independent read per endpoint of the contract:
 *
 *   who + which instrument            GET /instruments/{id}                  identity, lot size, settlement days
 *                                     GET /instruments/{id}/quote            last price, time, freshness, trading status
 *                                     GET /instruments/{id}/bars           the last 30 days up to the SERVER's today: the 1 bln chart, the latest session, and the server's day
 *                                     GET /instruments/{id}/bars?from&to   the longer ranges, counted back from that server day (Batch 10c)
 *   who, only in the 1-minute view    GET /instruments/{id}/minute-bars    the newest trading day by minute; read again every minute, with the quote
 *   who, only while the price is old  GET /market/sessions/today             do prices move right now
 *   who + account + run (+ id)        GET /accounts/{id}/positions?paperRunId  the position of this instrument
 *                                     GET /accounts/{id}/performance?paperRunId  its unrealised profit or loss
 *
 * Each read is keyed by the instrument (the private ones by the account and run too), so going from instrument A to B aborts A's reads and A's late answer is
 * dropped: a price, a name or a position of A is never shown on B. An unknown instrument (404) is `notFound`, never another instrument. A quote that is not found
 * (QUOTE_NOT_FOUND) leaves the identity and says there is no price; a quote that fails keeps the identity and offers a retry of the quote only. The chart's bars are keyed by instrument AND range: switching
 * range aborts the old read and clears its bars, and a late answer of another range or instrument is dropped. The chart does NOT depend on the quote: the default bars
 * read (no parameters) is answered on the server's clock and names its `to`, the server's day, which the longer ranges count back from; this device's clock is never used.
 * When that day is not known (the default read failed, or did not name it) the longer ranges say so (`unavailable`) and send nothing; 1 bln needs no date. A failed chart
 * is the chart's own: identity, price and position are not affected. No cache, no write; two timers: one marks the price stale when the server's age limit goes by while the page is open, one stops trusting the phase when it ends. Neither reads anything. The 1-minute view is the one that reads again by itself (usePolling: not in a hidden tab).
 *
 * @param {number} instrumentId a valid id (the route has checked it)
 */
export function useStockDetail(instrumentId) {
  const market = getMarketApi();
  const dashboard = getDashboardApi();
  const authContext = useAuthStore((state) => `auth:${state.generation}`);
  const requestContext = useRequestContext();
  const workspace = useWorkspaceAccount();
  const language = useLanguage();
  const watchedIds = useWatchedIds(); // from the layout's one read of the Pantauan; null = not known
  const { accountId, runId, ready } = workspace;

  const who = { context: authContext, getContext: authContextNow };
  const where = { context: requestContext, getContext: readRequestContext, enabled: ready };

  const [rangeId, setRangeId] = useState(DEFAULT_RANGE_ID);
  const range = rangeById(rangeId);

  const [size, setSize] = useState('day');
  const [minuteRange, setMinuteRange] = useState(MINUTE_RANGES[0]);
  const perMinute = size === 'minute';

  const instrument = useReadResource(({ signal }) => market.getInstrument({ instrumentId, signal }), { key: `market:instrument:${instrumentId}`, ...who });
  const quote = useReadResource(({ signal }) => market.getQuote({ instrumentId, signal }), { key: `market:quote:${instrumentId}`, ...who });
  // The default read: the 30 days up to the server's today, with the `to` it used. It is the 1 bln chart, the latest session, and the server's day for the longer ranges.
  const base = useReadResource(({ signal }) => market.getBars({ instrumentId, signal }), { key: `market:bars:${instrumentId}:default`, ...who });
  const serverToday = base.hasLoaded ? base.data.to : null;
  const longer = !isDefaultRange(range);
  const ranged = useReadResource(({ signal }) => market.getBars({ instrumentId, from: rangeFrom(range, serverToday), to: serverToday, signal }), { key: `market:bars:${instrumentId}:${rangeId}`, enabled: longer && serverToday !== null, ...who });
  const minutes = useReadResource(({ signal }) => market.getMinuteBars({ instrumentId, signal }), { key: `market:minutes:${instrumentId}`, enabled: perMinute, ...who });
  usePolling(() => Promise.all([minutes.refresh(), quote.refresh()]), { intervalMs: MINUTE, enabled: perMinute, immediate: false, key: String(instrumentId), context: authContext });
  // shortcut: a computer that sleeps stops this timer; compare with the server's clock if the price must be exact after that (the server checks every order again either way).
  const [expired, setExpired] = useState(null); // the very quote whose time ran out: a new one starts fresh
  useEffect(() => {
    if (!quote.data || quote.data.isStale || quote.data.ageSeconds === null || quote.data.maxQuoteAgeSeconds === null) return undefined;
    const timer = setTimeout(() => setExpired(quote.data), (quote.data.maxQuoteAgeSeconds - quote.data.ageSeconds) * 1000);
    return () => clearTimeout(timer);
  }, [quote.data]);
  // Before the opening, in the break and before the close the market takes orders but its prices stand still: an old price is normal then, and does not hold an order back.
  const isQuoteOld = quote.data !== null && (quote.data.isStale || quote.data === expired);
  const phase = useReadResource(({ signal }) => market.getMarketPhase({ signal }), { key: 'market:phase', enabled: isQuoteOld, ...who });
  const [ended, setEnded] = useState(null); // the very phase whose time ran out
  useEffect(() => {
    if (!phase.data || phase.data.msToNextPhase === null) return undefined;
    const timer = setTimeout(() => setEnded(phase.data), phase.data.msToNextPhase);
    return () => clearTimeout(timer);
  }, [phase.data]);
  const positions = useReadResource(({ signal }) => dashboard.listPositions({ accountId, paperRunId: runId, signal }), { key: 'market:positions', ...where });
  const performance = useReadResource(({ signal }) => dashboard.getPerformance({ accountId, paperRunId: runId, signal }), { key: 'market:performance', ...where });

  return useMemo(() => {
    const retryAll = () => { instrument.refresh(); quote.refresh(); };
    const identity = instrument.hasLoaded
      ? { status: 'ready', data: instrument.data }
      : instrument.error
        ? { status: isMissing(instrument.error) ? 'notFound' : 'error', error: instrument.error, retry: retryAll, retrying: instrument.isLoading }
        : { status: 'loading' };

    const read = quote.hasLoaded ? quote.data : null;
    const standsStill = phase.hasLoaded && !phase.isStale && phase.data !== ended && !phase.data.isMatching; // not known = prices move, so an old price holds the order back
    const isOld = isQuoteOld && !standsStill;
    const quoteData = read && { ...read, isStale: isPriceOld({ ...read, isStale: isOld }), ageSeconds: read === expired ? read.maxQuoteAgeSeconds : read.ageSeconds };
    const retryQuote = () => { quote.refresh(); phase.refresh(); };
    // A quote answers for THIS instrument or not at all (the service refuses an answer about another one).
    const price = quote.hasLoaded
      ? { status: 'ready', data: quoteData, stale: quote.isStale, isOld, retry: retryQuote, retrying: quote.isLoading }
      : quote.error
        ? { status: isMissing(quote.error) ? 'missing' : 'error', error: quote.error, retry: quote.refresh, retrying: quote.isLoading }
        : { status: 'loading' };

    let position;
    if (!ready) {
      position = workspace.accountsStatus === 'loading' ? { status: 'loading' } : { status: 'unavailable', reason: workspace.accountId === null ? 'noAccount' : 'noRun' };
    } else if (positions.error && !positions.hasLoaded) {
      position = { status: 'error', error: positions.error, retry: positions.refresh, retrying: positions.isLoading };
    } else if (!positions.hasLoaded) {
      position = { status: 'loading' };
    } else {
      const held = positions.data.find((item) => item.instrumentId === instrumentId && item.totalQuantity > 0) ?? null;
      if (held === null) {
        position = { status: 'none' };
      } else {
        const holding = performance.hasLoaded ? performance.data.holdings.find((item) => item.instrumentId === instrumentId) ?? null : null;
        position = {
          status: 'ready',
          data: { shares: held.totalQuantity, sellableShares: held.sellableQuantity, averageCost: held.averageCost, unrealizedProfitLoss: holding ? holding.unrealizedProfitLoss : null },
        };
      }
    }
    const chart = perMinute ? minuteChartOf(minutes, minuteRange) : chartOf({ longer, base, ranged });

    // What the quote and the latest session may say together (sessionReference.js). The "today" is the SERVER's (the `to` of the default read), never the quote's day or this device's.
    const reference = base.hasLoaded ? sessionReference(quoteData, base.data.bars, base.data.to) : { change: null, previousClose: null, today: null };

    return {
      account: buildHero(workspace.account, workspace.run, language), // the review of an order names it
      instrument: identity,
      quote: price,
      position,
      chart,
      reference,
      watched: watchedIds ? watchedIds.has(instrumentId) : null,
      range: {
        size,
        onSize: setSize,
        ...(perMinute
          ? { id: minuteRange.id, options: MINUTE_RANGES, onChange: (id) => setMinuteRange(MINUTE_RANGES.find((item) => item.id === id)) }
          : { id: rangeId, long: range.long, options: CHART_RANGES, onChange: setRangeId }),
      },
      refreshHoldings: () => { positions.refresh(); performance.refresh(); }, // after an order was accepted: the shares that can be sold changed
    };
  }, [instrument, quote, isQuoteOld, expired, phase, ended, base, ranged, longer, range, rangeId, size, setSize, perMinute, minutes, minuteRange, setMinuteRange, watchedIds, positions, performance, instrumentId, ready, language, workspace.accountsStatus, workspace.accountId, workspace.account, workspace.run]);
}
