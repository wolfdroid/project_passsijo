import { useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import Button from '../components/atoms/Button';
import AppHeader from '../components/molecules/AppHeader';
import BottomActionBar from '../components/molecules/BottomActionBar';
import EmptyState from '../components/molecules/EmptyState';
import InfoNote from '../components/molecules/InfoNote';
import InlineError from '../components/molecules/InlineError';
import LinkRow from '../components/molecules/LinkRow';
import PositionSummary from '../components/molecules/PositionSummary';
import RulesSheet from '../components/molecules/RulesSheet';
import Screen from '../components/molecules/Screen';
import StockChartCard from '../components/molecules/StockChartCard';
import StockNotices from '../components/molecules/StockNotices';
import StockSummary from '../components/molecules/StockSummary';
import TodayStats from '../components/molecules/TodayStats';
import Toast from '../components/molecules/Toast';
import { useFocusReload } from '../hooks/useFocusReload';
import { useWatchlist } from '../hooks/useHomeData';
import { useStockDetail } from '../hooks/useStockDetail';
import { useWatchlistToggle } from '../hooks/useWatchlistToggle';
import { colors, space } from '../theme';
import { CHART_PERIODS } from '../utils/market';
import { texts } from '../utils/texts';

/**
 * Detail saham (frame I3/I3b, I3c, S4, S5). Data lewat useStockDetail: GET /instruments/{id}, /quote,
 * /bars, /market/sessions/today, posisi dari /positions + /performance; ditambah pantauan.
 * Tampilan: kepala harga putih (StockSummary), lalu kartu di atas latar canvas: grafik, posisi,
 * statistik hari bursa terakhir, aturan perdagangan, dan catatan harga sintetis. Jual hanya bila punya posisi;
 * tombolnya nonaktif bila belum ada saham yang bisa dijual. Perubahan harga memakai hari bursa terakhir.
 *
 * @returns {JSX.Element}
 */
export default function StockDetailScreen({ navigation, route }) {
  const { instrumentId, symbol } = route.params;
  const focusTick = useFocusReload();
  const [pullTick, setPullTick] = useState(0);
  const reloadKey = focusTick + pullTick;
  const [period, setPeriod] = useState(CHART_PERIODS[0].key);
  const [isRulesOpen, setRulesOpen] = useState(false);

  const detail = useStockDetail(instrumentId, period, reloadKey);
  const { instrument, quote, bars, holding, stock, lastQuote } = detail;
  const watchlist = useWatchlist(reloadKey);
  const toggle = useWatchlistToggle(watchlist, instrumentId);

  const code = stock?.symbol ?? symbol;
  const periodLabel = CHART_PERIODS.find((item) => item.key === period)?.label ?? '';
  const openOrder = (side) => navigation.navigate('OrderForm', { side, instrumentId, symbol: code });

  // Order saat status bukan TRADING masih terbuka (MB-D13, guide §13.5): app tidak memblokir,
  // hanya memberi tahu lewat StockNotices; server yang menolak bila perlu.

  const header = (
    <AppHeader
      variant="stack"
      title={code}
      onBack={() => navigation.goBack()}
      rightAction={
        !(watchlist.error && !watchlist.data)
          ? {
              icon: toggle.isSaved ? 'star-fill' : 'star',
              label: toggle.isSaved ? texts.removeFromWatchlist : texts.addToWatchlist,
              onPress: toggle.toggle,
              disabled: toggle.isBusy || watchlist.isLoading,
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

  return (
    <>
      <Screen
        noBottomInset
        fullWidth
        background={colors.canvas}
        header={header}
        refreshControl={
          <RefreshControl
            refreshing={pullTick > 0 && (quote.isLoading || bars.isLoading)}
            onRefresh={() => setPullTick((tick) => tick + 1)}
            tintColor={colors.tealDark}
          />
        }
        footer={
          <BottomActionBar reason={!stock ? texts.loadingRulesReason : detail.canSell ? null : texts.nothingToSell}>
            {/* Frame I3: Jual (kiri) hanya bila punya posisi; Beli (kanan) selalu ada. */}
            {holding.data ? (
              <Button
                flex
                variant="sell"
                title={texts.sell}
                disabled={!stock || !detail.canSell}
                onPress={() => openOrder('SELL')}
              />
            ) : null}
            <Button flex variant="buy" title={texts.buy} disabled={!stock} onPress={() => openOrder('BUY')} />
          </BottomActionBar>
        }
      >
        {!lastQuote && quote.error && quote.error.code !== 'QUOTE_NOT_FOUND' ? (
          <View style={styles.errorBox}>
            <InlineError title={texts.stockErrorTitle} error={quote.error} onRetry={quote.refetch} />
          </View>
        ) : (
          <StockSummary
            name={stock?.name ?? ''}
            lastPrice={lastQuote?.lastPrice ?? null}
            change={detail.change}
            changeDay={detail.dayLabel ?? texts.today}
            observedAt={lastQuote?.observedAt ?? null}
            isOld={detail.isQuoteOld}
            session={detail.marketSession}
          />
        )}

        <View style={styles.body}>
          {toggle.message ? (
            <View style={styles.padded}>
              <Toast message={toggle.message} onHide={toggle.clearMessage} />
            </View>
          ) : null}
          <StockNotices isSuspended={detail.isSuspended} isHalted={detail.isHalted} isOffline={detail.isOffline} />

          <StockChartCard
            bars={bars}
            symbol={code}
            period={period}
            periodLabel={periodLabel}
            onChangePeriod={setPeriod}
          />

          {holding.data ? <PositionSummary position={holding.data.position} holding={holding.data.holding} /> : null}

          <TodayStats
            dayBar={detail.dayBar}
            dayLabel={detail.dayLabel}
            bars={bars.data}
            periodLabel={periodLabel}
            tradingStatus={lastQuote?.tradingStatus}
            lastPrice={lastQuote?.lastPrice ?? null}
          />

          <LinkRow
            icon="book-open-text"
            title={texts.rulesTitle}
            subtitle={texts.rulesSubtitle}
            onPress={() => setRulesOpen(true)}
          />

          <View style={styles.padded}>
            <InfoNote text={texts.syntheticNote} />
          </View>
        </View>
      </Screen>

      <RulesSheet
        visible={isRulesOpen}
        onClose={() => setRulesOpen(false)}
        title={texts.rulesSheetTitle(code)}
        rows={detail.rulesRows}
      />
    </>
  );
}

const styles = StyleSheet.create({
  padded: {
    paddingHorizontal: space.s20,
  },
  errorBox: {
    padding: space.s20,
    backgroundColor: colors.surface,
  },
  body: {
    paddingTop: space.s16,
    gap: space.s16,
  },
});
