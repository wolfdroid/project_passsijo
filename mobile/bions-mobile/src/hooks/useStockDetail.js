import { useAccountStore } from '../store/useAccountStore';
import { formatShortDate, formatTimeWib } from '../utils/datetime';
import {
  barForDate,
  dayChange,
  isPriceDelayed,
  jakartaDate,
  latestPricedBar,
  sessionState,
  tradingRulesRows,
} from '../utils/market';
import { texts } from '../utils/texts';
import { useSessionLimits } from './useOrderData';
import { useBars, useInstrument, usePosition, useQuote, useTodaySession } from './useStockData';

/**
 * Data dan turunan untuk Detail saham: instrumen, harga, bar, sesi hari ini, posisi, lalu status
 * (offline, terlambat, disuspensi, dihentikan), perubahan harga, batas harga, dan baris aturan.
 *
 * Perubahan harga dan statistik memakai hari bursa terakhir yang punya harga (latestPricedBar), jadi
 * tetap ada saat libur atau sebelum buka. Harga dianggap lama hanya bila terlambat saat order sedang
 * dicocokkan (isPriceDelayed) atau muat ulang gagal.
 *
 * @param {number} instrumentId
 * @param {string} period Kunci CHART_PERIODS.
 * @param {number} reloadKey
 */
export function useStockDetail(instrumentId, period, reloadKey) {
  const accountId = useAccountStore((s) => s.activeAccountId);
  const paperRunId = useAccountStore((s) => s.activePaperRunId);
  const instrument = useInstrument(instrumentId);
  const quote = useQuote(instrumentId, reloadKey);
  const bars = useBars(instrumentId, period, reloadKey);
  const session = useTodaySession();
  const holding = usePosition(accountId, instrumentId, reloadKey);

  const stock = instrument.data;
  const lastQuote = quote.data;
  const today = jakartaDate();
  const dayBar = latestPricedBar(bars.data);
  const isOffline = Boolean(quote.error) && Boolean(lastQuote);
  const limits = useSessionLimits(
    {
      accountId,
      paperRunId,
      instrumentId,
      side: 'BUY',
      lotSize: stock?.lotSize,
      lastPrice: lastQuote?.lastPrice ?? null,
      todayBar: barForDate(bars.data, today),
      bars,
      session,
    },
    reloadKey,
  );

  return {
    instrument,
    quote,
    bars,
    holding,
    stock,
    lastQuote,
    dayBar,
    dayLabel: dayBar && dayBar.sessionDate !== today ? formatShortDate(dayBar.sessionDate) : null,
    isOffline,
    isQuoteOld: isOffline || isPriceDelayed(lastQuote, session.data),
    marketSession: sessionState(session.data),
    change: isOffline ? null : dayChange(lastQuote, dayBar, session.data),
    canSell: holding.data?.position.sellableQuantity !== 0,
    isSuspended: stock?.status === 'SUSPENDED' || lastQuote?.tradingStatus === 'SUSPENDED',
    isHalted: lastQuote?.tradingStatus === 'HALTED',
    rulesRows: tradingRulesRows({
      instrument: stock,
      lastPrice: lastQuote?.lastPrice ?? null,
      limits,
      session: session.data,
      texts,
      formatTime: formatTimeWib,
    }),
  };
}
