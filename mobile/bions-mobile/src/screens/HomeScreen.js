import { useEffect, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import AppBar from '../components/molecules/AppBar';
import Disclaimer from '../components/molecules/Disclaimer';
import EquityCard from '../components/molecules/EquityCard';
import HomePositions from '../components/molecules/HomePositions';
import HomeShortcuts from '../components/molecules/HomeShortcuts';
import InlineError from '../components/molecules/InlineError';
import LatestOrders from '../components/molecules/LatestOrders';
import LatestPosts from '../components/molecules/LatestPosts';
import AssistantCard from '../components/molecules/AssistantCard';
import LatestResearch from '../components/molecules/LatestResearch';
import NextSteps from '../components/molecules/NextSteps';
import Notice from '../components/molecules/Notice';
import PageHero from '../components/molecules/PageHero';
import PendingOrderBanner from '../components/molecules/PendingOrderBanner';
import Screen from '../components/molecules/Screen';
import StaleNotice from '../components/molecules/StaleNotice';
import WatchStrip from '../components/molecules/WatchStrip';
import { useAppBar } from '../hooks/useAppBar';
import { useBalanceVisibility } from '../hooks/useBalanceVisibility';
import { useLatestPosts } from '../hooks/useCommunityData';
import { useFocusReload } from '../hooks/useFocusReload';
import { useBalance, useLatestOrders, useWatchlists } from '../hooks/useHomeData';
import { useLatestDays } from '../hooks/useInvestData';
import { usePendingOrder } from '../hooks/useOrderData';
import { useLatestResearch } from '../hooks/useResearchData';
import { useShownAccount } from '../hooks/useShownAccount';
import { useTodaySession } from '../hooks/useStockData';
import { texts } from '../i18n/texts';
import { useAccountStore } from '../store/useAccountStore';
import { useAuthStore } from '../store/useAuthStore';
import { usePreferencesStore } from '../store/usePreferencesStore';
import { cardMargin, space, useTheme } from '../theme';
import { dayChange } from '../utils/market';
import { allWatched } from '../utils/watchlists';

/** Saham di pita Pantauan; daftar lengkap di Investasi → Pasar → Pantauan saya. */
const STRIP_LIMIT = 8;

/**
 * Beranda, dengan susunan seperti Beranda web di lebar HP: pita Pantauan, panel sambutan dengan akun yang ditampilkan,
 * Total ekuitas, Posisi saham, Order terbaru, tiga langkah berikutnya, Riset terbaru, Asisten belajar, Diskusi komunitas, penafian.
 * Kartu indeks web tidak ada di sini (keputusan pemilik, docs/RENCANA-KERJA.md §9 no. 7).
 * Dimuat ulang saat kembali ke layar ini dan dengan tarik-untuk-muat-ulang (guide §10.3–10.4).
 *
 * @returns {JSX.Element}
 */
export default function HomeScreen({ navigation }) {
  const { colors } = useTheme();
  const userId = useAuthStore((s) => s.user?.userId ?? null);
  const accountStatus = useAccountStore((s) => s.status);
  const accountId = useAccountStore((s) => s.activeAccountId);
  const paperRunId = useAccountStore((s) => s.activePaperRunId);
  const accountError = useAccountStore((s) => s.error);
  const loadAccount = useAccountStore((s) => s.load);
  const shownAccount = useShownAccount();

  const focusTick = useFocusReload();
  const [pullTick, setPullTick] = useState(0);
  const reloadKey = focusTick + pullTick;

  const appBar = useAppBar(navigation, reloadKey);
  const balance = useBalance(accountId, reloadKey);
  const watchlists = useWatchlists(reloadKey);
  const orders = useLatestOrders(accountId, paperRunId, reloadKey);
  const pendingOrder = usePendingOrder(userId, reloadKey);
  const research = useLatestResearch(reloadKey);
  const posts = useLatestPosts(reloadKey);
  const session = useTodaySession();
  const watched = allWatched(watchlists.data).slice(0, STRIP_LIMIT);
  const latestDays = useLatestDays(
    watched.filter((item) => item.quote).map((item) => item.instrumentId),
    reloadKey,
  );

  const loadPreferences = usePreferencesStore((s) => s.load);
  const visibility = useBalanceVisibility();

  useEffect(() => {
    if (accountStatus === 'idle') loadAccount();
  }, [accountStatus, loadAccount]);

  useEffect(() => {
    loadPreferences();
  }, [loadPreferences, focusTick]);

  const isRefreshing = pullTick > 0 && (balance.isLoading || watchlists.isLoading || orders.isLoading);

  function handleRefresh() {
    loadAccount(); // run baru bisa dimulai dari web
    setPullTick((tick) => tick + 1);
  }

  const goToInvest = (params) => navigation.navigate('Invest', params);
  const openMarket = () => goToInvest({ tab: 'market', list: 'all' });
  const openPortfolio = () => goToInvest({ tab: 'portfolio' });
  const openStock = ({ instrumentId, symbol }) => navigation.navigate('StockDetail', { instrumentId, symbol });
  const shortcuts = {
    market: openMarket,
    orders: () => goToInvest({ tab: 'orders', filter: 'all' }),
    funds: () => navigation.navigate('Funds'),
    documents: () => navigation.navigate('Documents'),
  };
  const steps = { learn: () => navigation.navigate('Research'), order: openMarket, review: openPortfolio };

  return (
    <Screen
      noBottomInset
      fullWidth
      header={<AppBar {...appBar} />}
      refreshControl={
        <RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} tintColor={colors.primaryInk} />
      }
    >
      <WatchStrip
        query={watchlists}
        items={watched}
        changeOf={(item) => dayChange(item.quote, latestDays.data?.[item.instrumentId], session.data)}
        onSelect={openStock}
        onManage={() => goToInvest({ tab: 'market', list: 'watchlist' })}
      />
      <View style={styles.sections}>
        <PageHero title={texts.homeHeader} intro={texts.heroHome} surface="surfaceLime" account={shownAccount} />

        <View style={styles.inset}>
          {pendingOrder.data ? (
            <PendingOrderBanner
              pending={pendingOrder.data}
              onConfirm={() => navigation.navigate('OrderResult', { result: 'uncertain', intent: pendingOrder.data })}
            />
          ) : null}
          {accountStatus === 'error' ? (
            <InlineError title={texts.accountErrorTitle} error={accountError} onRetry={loadAccount} />
          ) : accountStatus === 'empty' ? (
            <Notice
              kind="info"
              title={texts.onboardingCta}
              body={texts.onboardingCtaBody}
              action={{ label: texts.onboardingCta, onPress: () => navigation.navigate('OnboardingConsent') }}
            />
          ) : (
            <EquityCard
              balance={balance.data}
              error={balance.error}
              isLoading={balance.isLoading || accountStatus !== 'ready'}
              hidden={visibility.hidden}
              onToggleHidden={visibility.toggle}
              onRetry={balance.refetch}
              onAddFunds={() => navigation.navigate('Funds')}
              onExplore={openMarket}
            />
          )}
          {balance.data && balance.error ? (
            <StaleNotice updatedAt={balance.updatedAt} error={balance.error} onRetry={balance.refetch} />
          ) : null}
        </View>

        <HomeShortcuts onOpen={(key) => shortcuts[key]()} />

        {balance.data ? (
          <HomePositions
            holdings={balance.data.performance.holdings ?? []}
            hidden={visibility.hidden}
            onSelect={openStock}
            onSeeAll={openPortfolio}
          />
        ) : null}
        {accountStatus === 'ready' ? (
          <LatestOrders
            query={orders}
            onSeeAll={() => goToInvest({ tab: 'orders', filter: 'all' })}
            onSelect={(order) => navigation.navigate('OrderDetail', { orderId: order.orderId })}
          />
        ) : null}

        <NextSteps onOpen={(step) => steps[step]()} />

        <LatestResearch
          query={research}
          onSeeAll={() => navigation.navigate('Research')}
          onOpen={(item) => navigation.navigate('ResearchDetail', { documentId: item.documentId, title: item.title })}
        />
        <AssistantCard onPress={() => navigation.navigate('Assistant')} />
        <LatestPosts
          query={posts}
          onSeeAll={() => navigation.navigate('Community')}
          onOpen={(post) => navigation.navigate('PostDetail', { postId: post.postId })}
        />
        <Disclaimer />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  sections: {
    gap: space.s12,
    paddingTop: space.s4,
  },
  inset: {
    gap: space.s12,
    paddingHorizontal: cardMargin,
  },
});
