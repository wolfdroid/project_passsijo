import { useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import AppText from '../components/atoms/AppText';
import Button from '../components/atoms/Button';
import Card from '../components/atoms/Card';
import AppHeader from '../components/molecules/AppHeader';
import BottomActionBar from '../components/molecules/BottomActionBar';
import Divider from '../components/molecules/Divider';
import EmptyState from '../components/molecules/EmptyState';
import Disclosure from '../components/molecules/Disclosure';
import FactGrid from '../components/molecules/FactGrid';
import InfoRow from '../components/molecules/InfoRow';
import InlineError from '../components/molecules/InlineError';
import LearnTiles from '../components/molecules/LearnTiles';
import Notice from '../components/molecules/Notice';
import PositionSummary from '../components/molecules/PositionSummary';
import PriceChart from '../components/molecules/PriceChart';
import Screen from '../components/molecules/Screen';
import SegmentedControl from '../components/molecules/SegmentedControl';
import StockSummary from '../components/molecules/StockSummary';
import TodayStats from '../components/molecules/TodayStats';
import Toast from '../components/molecules/Toast';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { useBalanceVisibility } from '../hooks/useBalanceVisibility';
import { useFocusReload } from '../hooks/useFocusReload';
import { useWatchlists } from '../hooks/useHomeData';
import { useNow } from '../hooks/useNow';
import { useSessionLimits } from '../hooks/useOrderData';
import { useBars, useInstrument, useMinuteBars, usePosition, useQuote, useTodaySession } from '../hooks/useStockData';
import { useWatchlistToggle } from '../hooks/useWatchlistToggle';
import { texts } from '../i18n/texts';
import { useAccountStore } from '../store/useAccountStore';
import { cardMargin, space, useTheme } from '../theme';
import { formatShortDate } from '../utils/datetime';
import {
  barForDate,
  chartPeriods,
  chartPoints,
  chartSummary,
  dayChange,
  DEFAULT_MINUTE_RANGE,
  DEFAULT_PERIOD,
  formatDuration,
  isPriceDelayed,
  jakartaDate,
  lastMinutes,
  latestPricedBar,
  minuteRanges,
  sessionState,
  tradingRulesRows,
} from '../utils/market';
import { formatInteger, formatPrice } from '../utils/money';

const MINUTE = 60_000;

/**
 * Detail saham (frame I3/I3b, I3c, S4, S5), satu kartu per bagian dengan urutan seperti di web: harga, grafik harga
 * harian atau per menit (lilin atau garis), harga hari ini dengan aturan perdagangan, posisi, lalu jalan ke Riset dan Komunitas. Data: GET /instruments/{id}, /quote, /bars atau /minute-bars,
 * /market/sessions/today, posisi dari /positions + /performance, dan pantauan.
 * Perubahan harga dan statistik memakai hari bursa terakhir, jadi tetap ada saat libur atau sebelum buka.
 *
 * @returns {JSX.Element}
 */
export default function StockDetailScreen({ navigation, route }) {
  const { colors, layoutScale } = useTheme();
  const { instrumentId, symbol } = route.params;
  const accountId = useAccountStore((s) => s.activeAccountId);
  const paperRunId = useAccountStore((s) => s.activePaperRunId);

  const focusTick = useFocusReload();
  const [pullTick, setPullTick] = useState(0);
  const reloadKey = focusTick + pullTick;
  const [period, setPeriod] = useState(DEFAULT_PERIOD);
  const [chartKind, setChartKind] = useState('candle');
  const [candleSize, setCandleSize] = useState('day');
  const [minuteRange, setMinuteRange] = useState(DEFAULT_MINUTE_RANGE);
  const perMinute = candleSize === 'minute';

  const instrument = useInstrument(instrumentId);
  const quote = useQuote(instrumentId, reloadKey);
  const bars = useBars(instrumentId, period, reloadKey);
  const minutes = useMinuteBars(instrumentId, perMinute, reloadKey);
  useAutoRefresh(minutes, perMinute, MINUTE);
  useAutoRefresh(quote, perMinute, MINUTE);
  const session = useTodaySession();
  const holding = usePosition(accountId, instrumentId, reloadKey);
  const balance = useBalanceVisibility();
  const watchlists = useWatchlists(reloadKey);
  const toggle = useWatchlistToggle(watchlists, instrumentId, (watchlistId) =>
    navigation.popTo('Main', { screen: 'Invest', params: { tab: 'market', list: 'watchlist', watchlistId } }),
  );

  const stock = instrument.data;
  const lastQuote = quote.data;
  const today = jakartaDate();
  const dayBar = latestPricedBar(bars.data);
  const dayLabel = dayBar && dayBar.sessionDate !== today ? formatShortDate(dayBar.sessionDate) : null;
  const isOffline = Boolean(quote.error) && Boolean(lastQuote);
  const isQuoteOld = isOffline || isPriceDelayed(lastQuote, session.data);
  const change = isOffline ? null : dayChange(lastQuote, dayBar, session.data);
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
  const canSell = holding.data?.position.sellableQuantity !== 0;
  const isSuspended = stock?.status === 'SUSPENDED' || lastQuote?.tradingStatus === 'SUSPENDED';
  const isHalted = lastQuote?.tradingStatus === 'HALTED';
  const periods = perMinute ? minuteRanges() : chartPeriods();
  const chosenPeriod = perMinute ? minuteRange : period;
  const periodLabel = periods.find((item) => item.key === chosenPeriod)?.label ?? '';
  const chart = perMinute ? minutes : bars;
  const points = chart.data ? chartPoints(perMinute ? lastMinutes(chart.data, minuteRange) : chart.data) : null;
  const summary = chartSummary(points);
  const sessionNow = sessionState(session.data, useNow());
  const isRunning = sessionNow.kind === 'open';
  let sessionBadge = null;
  if (isSuspended) sessionBadge = { tone: 'loss', label: texts.tradingStatus.SUSPENDED };
  else if (isHalted) sessionBadge = { tone: 'warning', label: texts.tradingStatus.HALTED };
  else if (session.data) {
    sessionBadge = isRunning
      ? { tone: 'gain', label: texts.stockSessionOpen(formatDuration(sessionNow.minutesLeft)) }
      : { tone: 'neutral', label: texts.stockSessionClosed };
  }
  const openOrder = (side) => navigation.navigate('OrderForm', { side, instrumentId, symbol: stock?.symbol ?? symbol });

  // Order saat status bukan TRADING masih terbuka (MB-D13, guide §13.5): app tidak memblokir,
  // hanya memberi tahu lewat Notice; server yang menolak bila perlu.

  const header = (
    <AppHeader
      title={stock?.symbol ?? symbol}
      onBack={() => navigation.goBack()}
      rightAction={
        !(watchlists.error && !watchlists.data)
          ? {
              icon: toggle.isSaved ? 'star-fill' : 'star',
              label: toggle.isSaved ? texts.removeFromWatchlist : texts.addToWatchlist,
              onPress: toggle.toggle,
              disabled: toggle.isBusy || watchlists.isLoading,
            }
          : undefined
      }
    />
  );

  if (!stock && instrument.error) {
    const isMissing = instrument.error.status === 404;
    return (
      <Screen header={header} contentTop={16}>
        {isMissing ? (
          <EmptyState
            icon="warning-circle"
            title={texts.stockNotFoundTitle}
            body={texts.stockNotFoundBody}
            actionLabel={texts.back}
            onAction={() => navigation.goBack()}
          />
        ) : (
          <InlineError title={texts.stockErrorTitle} error={instrument.error} onRetry={instrument.refetch} />
        )}
      </Screen>
    );
  }

  const rulesRows = tradingRulesRows({
    instrument: stock,
    lastPrice: lastQuote?.lastPrice ?? null,
    limits,
  });

  return (
    <Screen
      noBottomInset
      fullWidth
      header={header}
      refreshControl={
        <RefreshControl
          refreshing={pullTick > 0 && (quote.isLoading || bars.isLoading)}
          onRefresh={() => setPullTick((tick) => tick + 1)}
          tintColor={colors.primaryInk}
        />
      }
      footer={
        <BottomActionBar reason={!stock ? texts.loadingRulesReason : canSell ? null : texts.nothingToSell}>
          {/* Frame I3: Jual (kiri) hanya bila punya posisi; Beli (kanan) selalu ada. */}
          {holding.data ? (
            <Button
              flex
              variant="secondary"
              title={texts.sell}
              disabled={!stock || !canSell}
              onPress={() => openOrder('SELL')}
            />
          ) : null}
          <Button flex variant="primary" title={texts.buy} disabled={!stock} onPress={() => openOrder('BUY')} />
        </BottomActionBar>
      }
    >
      <View style={styles.sections}>
        {toggle.message ? <Toast message={toggle.message} onHide={toggle.clearMessage} /> : null}

        {isSuspended || isHalted || isOffline ? (
          <View style={styles.notice}>
            {isSuspended ? <Notice kind="warning" title={texts.suspendedTitle} body={texts.suspendedBody} /> : null}
            {!isSuspended && isHalted ? (
              <Notice kind="warning" title={texts.haltedTitle} body={texts.haltedBody} />
            ) : null}
            {isOffline ? <Notice kind="offline" title={texts.offlineTitle} body={texts.offlineBody} /> : null}
          </View>
        ) : null}

        {!lastQuote && quote.error && quote.error.code !== 'QUOTE_NOT_FOUND' ? (
          <InlineError title={texts.stockErrorTitle} error={quote.error} onRetry={quote.refetch} />
        ) : (
          <Card>
            <StockSummary
              session={sessionBadge}
              symbol={stock?.symbol ?? symbol}
              name={stock?.name ?? ''}
              lastPrice={lastQuote?.lastPrice ?? null}
              change={change}
              changeDay={dayLabel ?? texts.today}
              observedAt={lastQuote?.observedAt ?? null}
              isLoading={!lastQuote && quote.isLoading}
              isOld={isQuoteOld}
            />
          </Card>
        )}

        <Card>
          <View accessibilityRole="header">
            <AppText variant="section">{perMinute ? texts.chartTitleMinute : texts.chartTitle}</AppText>
          </View>
          <View style={[styles.switches, layoutScale > 1.1 && styles.stacked]}>
            <View style={layoutScale > 1.1 ? null : styles.switch}>
              <SegmentedControl
                label={texts.chartKindLabel}
                items={[
                  { key: 'candle', label: texts.chartKindCandle },
                  { key: 'line', label: texts.chartKindLine },
                ]}
                value={chartKind}
                onChange={setChartKind}
              />
            </View>
            <View style={layoutScale > 1.1 ? null : styles.switch}>
              <SegmentedControl
                label={texts.chartSizeLabel}
                items={[
                  { key: 'minute', label: texts.chartSizeMinute },
                  { key: 'day', label: texts.chartSizeDay },
                ]}
                value={candleSize}
                onChange={setCandleSize}
              />
            </View>
          </View>
          <PriceChart
            points={points}
            kind={chartKind}
            lastPrice={lastQuote?.lastPrice ?? null}
            perMinute={perMinute}
            isLoading={chart.isLoading}
            error={chart.error}
            onRetry={chart.refetch}
            accessibilityLabel={texts.chartLabel(stock?.symbol ?? symbol, periodLabel)}
          />
          <SegmentedControl
            key={candleSize}
            label={texts.periodLabel}
            items={periods}
            value={chosenPeriod}
            onChange={perMinute ? setMinuteRange : setPeriod}
          />
          {summary ? (
            <FactGrid
              facts={[
                {
                  label: texts.chartChange(periodLabel),
                  value: summary.change?.percent ?? null,
                  color: { 1: colors.gain, [-1]: colors.loss }[summary.change?.sign],
                },
                ...(perMinute ? [] : [{ label: texts.chartAverageVolume, value: formatInteger(summary.averageVolume) }]),
                { label: texts.statHigh, value: formatPrice(summary.high) },
                { label: texts.statLow, value: formatPrice(summary.low) },
              ]}
            />
          ) : null}
        </Card>

        <TodayStats
          dayBar={dayBar}
          dayLabel={dayLabel}
          isRunning={isRunning}
          isLoading={!bars.data && bars.isLoading}
          lastPrice={lastQuote?.lastPrice ?? null}
        >
          <Divider kind="line" />
          <Disclosure title={texts.rulesTitle}>
            <View>
              {rulesRows.map((row) => (
                <InfoRow key={row.label} label={row.label} value={row.value} />
              ))}
            </View>
          </Disclosure>
        </TodayStats>

        {holding.data ? (
          <PositionSummary
            position={holding.data.position}
            holding={holding.data.holding}
            hidden={balance.hidden}
            onToggleHidden={balance.toggle}
          />
        ) : null}

        <LearnTiles
          onResearch={() => navigation.popTo('Main', { screen: 'Research' })}
          onCommunity={() => navigation.popTo('Main', { screen: 'Community' })}
        />

        <View style={styles.note}>
          <AppText variant="caption" color={colors.ink3}>
            {texts.syntheticNote}
          </AppText>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  sections: {
    gap: space.s12,
    paddingTop: space.s12,
    paddingHorizontal: cardMargin,
  },
  notice: {
    gap: space.s8,
  },
  switches: {
    flexDirection: 'row',
    gap: space.s8,
  },
  stacked: {
    flexDirection: 'column',
  },
  switch: {
    flex: 1,
  },
  note: {
    paddingHorizontal: space.s8,
  },
});
