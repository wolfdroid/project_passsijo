import { useCallback, useEffect, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import AppText from '../components/atoms/AppText';
import Loading from '../components/atoms/Loading';
import Skeleton from '../components/atoms/Skeleton';
import BalanceToggle from '../components/molecules/BalanceToggle';
import ChipGroup from '../components/molecules/ChipGroup';
import EmptyState from '../components/molecules/EmptyState';
import InfoNote from '../components/molecules/InfoNote';
import InlineError from '../components/molecules/InlineError';
import OrderRow from '../components/molecules/OrderRow';
import PageHero from '../components/molecules/PageHero';
import Pager from '../components/molecules/Pager';
import StaleNotice from '../components/molecules/StaleNotice';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { useBalanceVisibility } from '../hooks/useBalanceVisibility';
import { ORDER_PAGE_SIZE, useOrderList } from '../hooks/useInvestData';
import { texts } from '../i18n/texts';
import { useAccountStore } from '../store/useAccountStore';
import { useScrollToTop } from '../hooks/useScrollToTop';
import { useShownAccount } from '../hooks/useShownAccount';
import { assistantClearance, cardMargin, space, useTheme } from '../theme';
import { formatDayHeading } from '../utils/datetime';
import { canStillChange, groupOrdersByDay, orderCounts } from '../utils/orders';

/**
 * Bagian Order di tab Investasi (frame I14 Daftar order, S9 Order kosong).
 * Data: GET /orders?accountId&paperRunId&group (run aktif, terbaru dulu, berpaginasi). Saringan Terbuka/Selesai
 * dan jumlahnya dari server, jadi berlaku untuk seluruh run, bukan hanya halaman yang dimuat.
 * Tanggal settle per order tidak ada di daftar; tampil di Detail order. Tampilan: chip saring dengan jumlah, lalu
 * kartu order dikelompokkan per tanggal WIB. Selama ada order terbuka, daftar dimuat ulang otomatis.
 * Nilai order ikut tertutup bersama saldo Beranda dan Portofolio; tombol matanya di sebelah chip saring.
 *
 * @param {object} props
 * @param {any} props.navigation
 * @param {'all'|'open'|'done'} props.filter
 * @param {number} props.page
 * @param {(params: object) => void} props.onChangeParams
 * @param {number} props.reloadKey
 * @param {number} props.reselectTick Naik saat tab yang sedang terbuka ditekan lagi.
 * @returns {JSX.Element}
 */
export default function OrdersTab({ navigation, filter, page, onChangeParams, reloadKey, reselectTick }) {
  const { colors, styles } = useTheme(makeStyles);
  const listRef = useScrollToTop(navigation, reselectTick);
  const accountStatus = useAccountStore((s) => s.status);
  const accountId = useAccountStore((s) => s.activeAccountId);
  const paperRunId = useAccountStore((s) => s.activePaperRunId);
  const accountError = useAccountStore((s) => s.error);
  const loadAccount = useAccountStore((s) => s.load);

  const [pullTick, setPullTick] = useState(0);
  const orders = useOrderList(accountId, paperRunId, filter, page, reloadKey + pullTick);
  const shownAccount = useShownAccount();
  const { hidden, toggle } = useBalanceVisibility();
  const filters = [
    { key: 'all', label: texts.filterAll },
    { key: 'open', label: texts.filterOpen },
    { key: 'done', label: texts.filterDone },
  ];

  // Data run lain tidak ditampilkan. Data saringan lain hanya dipakai untuk jumlah di chip.
  const loaded = orders.data?.paperRunId === paperRunId ? orders.data : null;
  const data = loaded?.filter === filter ? loaded : null;
  const hasOpenOrders = loaded?.counts?.open > 0 || Boolean(data?.data.some(canStillChange));
  useAutoRefresh(orders, hasOpenOrders);

  // Halaman ini sudah tidak ada (mis. order terbuka berkurang): kembali ke halaman 1.
  const isPastEnd = data != null && page > 1 && data.page === page && data.data.length === 0 && data.total > 0;
  useEffect(() => {
    if (isPastEnd) onChangeParams({ orderPage: 1 });
  }, [isPastEnd, onChangeParams]);

  const openOrder = useCallback((order) => navigation.navigate('OrderDetail', { orderId: order.orderId }), [navigation]);

  if (accountStatus === 'error') {
    return (
      <View style={styles.padded}>
        <InlineError title={texts.accountErrorTitle} error={accountError} onRetry={loadAccount} />
      </View>
    );
  }
  if (accountStatus === 'empty') {
    return <EmptyState icon="receipt" title={texts.tabOrders} body={texts.accountEmpty} />;
  }

  const rows = groupOrdersByDay(data?.data);
  const counts = orderCounts(loaded?.counts);
  const chips = filters.map((item) => ({
    ...item,
    label: counts ? texts.filterWithCount(item.label, counts[item.key]) : item.label,
  }));
  const filterLabel = filters.find((item) => item.key === filter)?.label ?? texts.filterAll;

  const controls = (
    <View style={styles.header}>
      <View style={styles.controls}>
        <View style={styles.flex}>
          <ChipGroup
            label={texts.orderFilterLabel}
            items={chips}
            value={filter}
            onChange={(key) => onChangeParams({ filter: key, orderPage: 1 })}
          />
        </View>
        <BalanceToggle hidden={hidden} onToggle={toggle} />
      </View>
      {data && orders.error ? (
        <StaleNotice updatedAt={orders.updatedAt} error={orders.error} onRetry={orders.refetch} />
      ) : null}
    </View>
  );

  const header = (
    <View>
      <PageHero title={texts.tabOrders} intro={texts.heroOrders} surface="surfacePeach" account={shownAccount} />
      {controls}
    </View>
  );

  let empty;
  if (!data && orders.error) {
    empty = (
      <View style={styles.padded}>
        <InlineError title={texts.ordersErrorTitle} error={orders.error} onRetry={orders.refetch} />
      </View>
    );
  } else if (!data) {
    empty = (
      <Loading>
        {[0, 1, 2].map((index) => (
          <View key={index} style={[styles.inset, styles.skeletonCard]}>
            <Skeleton width={110} height={18} />
            <Skeleton width={200} height={14} />
            <Skeleton width={120} height={12} />
          </View>
        ))}
      </Loading>
    );
  } else if (filter === 'all' || counts?.all === 0) {
    empty = (
      <EmptyState
        icon="receipt"
        title={texts.ordersEmptyTitle}
        body={texts.ordersEmptyBody}
        actionLabel={texts.exploreMarket}
        onAction={() => onChangeParams({ tab: 'market' })}
      />
    );
  } else {
    empty = (
      <EmptyState
        icon="receipt"
        title={texts.ordersFilterEmptyTitle(filterLabel)}
        body={texts.ordersFilterEmpty(filterLabel)}
      />
    );
  }

  const footer = data ? (
    <View>
      <Pager
        page={data.page}
        pageSize={data.pageSize ?? ORDER_PAGE_SIZE}
        total={data.total}
        onChange={(next) => onChangeParams({ orderPage: next })}
      />
      {hasOpenOrders ? (
        <View style={styles.note}>
          <InfoNote text={texts.ordersAutoRefresh} />
        </View>
      ) : null}
    </View>
  ) : null;

  return (
    <FlatList
      ref={listRef}
      data={data ? rows : []}
      extraData={hidden}
      keyExtractor={(item) => item.key}
      style={styles.list}
      contentContainerStyle={styles.content}
      renderItem={({ item }) =>
        item.type === 'day' ? (
          <View style={styles.day} accessibilityRole="header">
            <AppText variant="label" color={colors.ink2}>
              {formatDayHeading(item.day, texts.ordersToday) || texts.notAvailable}
            </AppText>
          </View>
        ) : (
          <View style={[styles.inset, styles.cardGap]}>
            <OrderRow order={item.order} onPress={openOrder} hidden={hidden} />
          </View>
        )
      }
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      ListFooterComponent={footer}
      refreshControl={
        <RefreshControl
          refreshing={pullTick > 0 && orders.isLoading}
          onRefresh={() => {
            loadAccount(); // run baru bisa dimulai dari web
            setPullTick((tick) => tick + 1);
          }}
          tintColor={colors.primaryInk}
        />
      }
    />
  );
}

const makeStyles = (colors) => StyleSheet.create({
  list: {
    backgroundColor: colors.bg,
  },
  content: {
    paddingBottom: assistantClearance,
  },
  header: {
    gap: space.s12,
    paddingTop: space.s12,
    paddingBottom: space.s4,
    paddingHorizontal: cardMargin,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s12,
    paddingRight: space.s12,
  },
  flex: {
    flex: 1,
  },
  padded: {
    padding: cardMargin,
  },
  inset: {
    paddingHorizontal: cardMargin,
  },
  cardGap: {
    paddingBottom: space.s12,
  },
  day: {
    paddingTop: space.s12,
    paddingBottom: space.s8,
    paddingHorizontal: space.s20,
  },
  skeletonCard: {
    gap: space.s8,
    paddingVertical: space.s16,
    paddingHorizontal: space.s20,
  },
  note: {
    paddingTop: space.s8,
    paddingHorizontal: cardMargin,
  },
});
