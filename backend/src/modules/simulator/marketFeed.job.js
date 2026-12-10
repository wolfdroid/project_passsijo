/**
 * Job: the synthetic price feed.
 *
 * For every active, not suspended instrument of the venue:
 * 1. From the first phase of the day (pre-opening), make sure today's daily bar exists. It holds
 *    the reference price (yesterday's last price) and today's price limits, which orders are
 *    checked against.
 * 2. During phases that allow matching (session 1 and session 2), write a new quote every
 *    `quote_interval_seconds` of the active simulator rules: a small random walk inside the limits,
 *    with ask = last price and bid = one price step lower. The random draws come from stable ids
 *    (dataset, instrument, date, sequence), so the same day can be replayed.
 *
 * 3. After a session closes, its bars are marked final (also for older sessions it missed).
 *
 * Stops writing quotes while operations has switched MARKET_DATA off.
 * All users see the same prices: there is one market, not one per user.
 */
import { minorToMoney } from '../../shared/money.js';
import { toDbTimestamp } from '../../shared/time.js';
import { priceLimits } from '../trading/trading.rules.js';
import { dayHasStarted, loadMarketDay } from './marketDay.js';
import { bidAsk, draw, nextPrice } from './simulator.rules.js';

export function createMarketFeedJob({ db, marketDataRepository, marketRepository, serviceControls, clock, logger, marketConfig }) {
  const { venueId, datasetId } = marketConfig;

  /** Creates today's bar for one instrument when it is missing. Returns the bar. */
  async function ensureDailyBar(connection, { instrument, day, nowText }) {
    const existing = await marketDataRepository.findDailyBar(connection, { instrumentId: instrument.instrumentId, datasetId, sessionId: day.session.sessionId });
    if (existing) return existing;
    const last = await marketDataRepository.findLatestQuote(connection, { instrumentId: instrument.instrumentId, datasetId, now: nowText });
    if (!last) return null; // no starting price at all: nothing to open the day with
    const limits = priceLimits({
      referenceMinor: last.lastMinor,
      method: instrument.limitMethod,
      parameters: instrument.limitParameters,
      stepRules: instrument.stepRules,
    });
    await marketDataRepository.insertDailyBar(connection, {
      instrumentId: instrument.instrumentId,
      datasetId,
      sessionId: day.session.sessionId,
      instrumentRuleId: instrument.instrumentRuleId,
      referenceMinor: last.lastMinor,
      upperMinor: limits.upperMinor,
      lowerMinor: limits.lowerMinor,
      now: nowText,
    });
    logger.info({ event: 'daily_bar_opened', symbol: instrument.symbol, sessionDate: day.sessionDate, reference: minorToMoney(last.lastMinor) });
    return marketDataRepository.findDailyBar(connection, { instrumentId: instrument.instrumentId, datasetId, sessionId: day.session.sessionId });
  }

  return {
    name: 'market_feed',

    /** One pass over all instruments. Returns how many quotes were written. */
    async run() {
      const now = clock.now();
      const nowText = toDbTimestamp(now);
      // Bars of closed sessions become final, even on days without trading.
      const finalizedBars = await db.withTransaction((connection) => marketDataRepository.finalizeClosedBars(connection, { datasetId, now: nowText }));
      if (finalizedBars > 0) logger.info({ event: 'daily_bars_finalized', count: finalizedBars });
      const setup = await db.withConnection(async (connection) => {
        const day = await loadMarketDay(connection, { marketRepository, venueId, now });
        if (!day || !dayHasStarted(day, now)) return null;
        return {
          day,
          policy: await marketDataRepository.findActivePolicy(connection),
          instruments: await marketDataRepository.listTradableInstruments(connection, { venueId, now: nowText }),
          feedOn: await serviceControls.isEnabled(connection, 'MARKET_DATA'),
        };
      });
      if (!setup?.policy) return { quotes: 0, finalizedBars };
      const { day, policy, instruments, feedOn } = setup;
      const writeQuotes = feedOn && Boolean(day.phase?.allowsMatching);

      let quotes = 0;
      for (const instrument of instruments) {
        try {
          const wrote = await db.withTransaction(async (connection) => {
            const bar = await ensureDailyBar(connection, { instrument, day, nowText });
            if (!bar || !writeQuotes) return false;
            await marketDataRepository.lockDailyBar(connection, bar.dailyBarId); // one writer per instrument at a time

            const last = await marketDataRepository.findLatestQuote(connection, { instrumentId: instrument.instrumentId, datasetId, now: nowText });
            const ageSeconds = (now.getTime() - new Date(last.observedAt).getTime()) / 1000;
            if (last.datasetId === datasetId && ageSeconds < policy.quoteIntervalSeconds) return false; // too soon

            const sequence = (last.datasetId === datasetId ? last.sourceSequence : 0) + 1;
            const random = (label) => draw('price', datasetId, instrument.instrumentId, day.sessionDate, sequence, label);
            const limits = { lowerMinor: bar.lowerMinor, upperMinor: bar.upperMinor };
            const priceMinor = nextPrice({ lastMinor: last.lastMinor, stepRules: instrument.stepRules, limits, model: policy.priceModel, random });
            const { bidMinor, askMinor } = bidAsk({
              priceMinor,
              stepRules: instrument.stepRules,
              lowerMinor: bar.lowerMinor,
              bidOffsetSteps: policy.priceModel.bid_offset_steps ?? 1,
            });
            await marketDataRepository.insertQuote(connection, {
              datasetId,
              instrumentId: instrument.instrumentId,
              sourceEventKey: `gen:${instrument.instrumentId}:${day.sessionDate}:${sequence}:${now.getTime()}`,
              observedAt: nowText,
              lastMinor: priceMinor,
              bidMinor,
              askMinor,
              sessionPhaseId: null,
              sourceSequence: sequence,
            });
            await marketDataRepository.updateDailyBarPrice(connection, { dailyBarId: bar.dailyBarId, priceMinor });
            return true;
          });
          if (wrote) quotes += 1;
        } catch (error) {
          logger.error({ event: 'market_feed_failed', symbol: instrument.symbol, code: error.code ?? error.message });
        }
      }
      return { quotes, finalizedBars };
    },
  };
}
