import { useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import Skeleton from '../components/atoms/Skeleton';
import ChipGroup from '../components/molecules/ChipGroup';
import EmptyState from '../components/molecules/EmptyState';
import InfoNote from '../components/molecules/InfoNote';
import InlineError from '../components/molecules/InlineError';
import { ListBoxBottom, ListBoxLine, ListBoxRow, ListBoxTop } from '../components/molecules/ListBox';
import PageHeader from '../components/molecules/PageHeader';
import Pager from '../components/molecules/Pager';
import ResearchRow, { ResearchFeature } from '../components/molecules/ResearchRow';
import Screen from '../components/molecules/Screen';
import StaleNotice from '../components/molecules/StaleNotice';
import { useFocusReload } from '../hooks/useFocusReload';
import { useUnreadCount } from '../hooks/useHomeData';
import { RESEARCH_PAGE_SIZE, useResearchList } from '../hooks/useResearchData';
import { colors, space } from '../theme';
import { RESEARCH_TYPES, researchTypeLabel } from '../utils/research';
import { texts } from '../utils/texts';

/**
 * Tab Riset (frame L1): riset terbit terbaru dulu, berpaginasi, bisa disaring per jenis (server,
 * ?documentType=). Di halaman 1, riset pertama tampil sebagai kartu besar dan sisanya di kotak
 * "Riset lainnya". Urutan state: memuat → error → kosong → isi (+ basi).
 *
 * Params tab: { page?: number, type?: string } (type = documentType atau 'all').
 *
 * @returns {JSX.Element}
 */
export default function ResearchScreen({ navigation, route }) {
  const page = route.params?.page ?? 1;
  const type = route.params?.type ?? 'all';
  const reloadKey = useFocusReload();
  const [pullTick, setPullTick] = useState(0);
  const unread = useUnreadCount(reloadKey);
  const list = useResearchList(page, reloadKey + pullTick, type === 'all' ? null : type);
  const data = list.data;

  const open = (item) => navigation.navigate('ResearchDetail', { documentId: item.documentId, title: item.title });
  const featured = page === 1 && data?.data.length ? data.data[0] : null;
  const rows = data ? data.data.slice(featured ? 1 : 0) : [];
  const chips = [{ key: 'all', label: texts.researchAllTypes }].concat(
    RESEARCH_TYPES.map((key) => ({ key, label: researchTypeLabel(key) })),
  );

  const header = (
    <View style={styles.header}>
      <ChipGroup
        scroll
        inset={space.s20}
        label={texts.researchTypeFilter}
        items={chips}
        value={type}
        onChange={(next) => navigation.setParams({ type: next, page: 1 })}
      />
      {data && list.error ? (
        <View style={styles.padded}>
          <StaleNotice updatedAt={list.updatedAt} error={list.error} onRetry={list.refetch} />
        </View>
      ) : null}
      {featured ? <ResearchFeature item={featured} onPress={open} /> : null}
      {rows.length ? <ListBoxTop title={featured ? texts.researchOthers : null} /> : null}
    </View>
  );

  let empty = null;
  if (!data && list.isLoading) {
    empty = (
      <View style={styles.padded}>
        {[0, 1, 2].map((row) => (
          <View key={row} style={styles.skeleton}>
            <Skeleton width="80%" height={20} />
            <Skeleton width="60%" height={14} />
          </View>
        ))}
      </View>
    );
  } else if (!data && list.error) {
    empty = (
      <View style={styles.padded}>
        <InlineError title={texts.researchErrorTitle} error={list.error} onRetry={list.refetch} />
      </View>
    );
  } else if (data && !featured && !rows.length) {
    empty = (
      <EmptyState
        icon="book-open-text"
        title={type === 'all' ? texts.researchEmptyTitle : texts.researchFilterEmptyTitle}
        body={type === 'all' ? texts.researchEmptyBody : texts.researchFilterEmptyBody}
      />
    );
  }

  const footer = data ? (
    <View style={styles.footer}>
      {rows.length ? <ListBoxBottom /> : null}
      <Pager
        page={data.page}
        pageSize={data.pageSize ?? RESEARCH_PAGE_SIZE}
        total={data.total}
        onChange={(next) => navigation.setParams({ page: next })}
      />
      <View style={styles.padded}>
        <InfoNote text={texts.researchListNote} />
      </View>
    </View>
  ) : null;

  return (
    <Screen
      header={
        <PageHeader
          title={texts.researchTitle}
          unreadCount={unread.data ?? 0}
          onPressNotifications={() => navigation.navigate('Notifications')}
        />
      }
      noBottomInset
      scroll={false}
    >
      <FlatList
        style={styles.list}
        data={rows}
        keyExtractor={(item) => String(item.documentId)}
        renderItem={({ item }) => (
          <ListBoxRow>
            <ResearchRow item={item} onPress={open} />
          </ListBoxRow>
        )}
        ItemSeparatorComponent={ListBoxLine}
        ListHeaderComponent={header}
        ListEmptyComponent={featured ? null : empty}
        ListFooterComponent={footer}
        refreshControl={
          <RefreshControl
            refreshing={pullTick > 0 && list.isLoading}
            onRefresh={() => setPullTick((tick) => tick + 1)}
            tintColor={colors.tealDark}
          />
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: {
    backgroundColor: colors.canvas,
  },
  header: {
    paddingTop: space.s16,
    gap: space.s16,
  },
  padded: {
    paddingHorizontal: space.s20,
  },
  skeleton: {
    gap: space.s8,
    paddingVertical: space.s16,
  },
  footer: {
    paddingBottom: space.s32,
    gap: space.s8,
  },
});
