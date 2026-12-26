import { useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import Skeleton from '../components/atoms/Skeleton';
import AssistantCard from '../components/molecules/AssistantCard';
import ChipGroup from '../components/molecules/ChipGroup';
import EmptyState from '../components/molecules/EmptyState';
import InlineError from '../components/molecules/InlineError';
import AppBar from '../components/molecules/AppBar';
import Card from '../components/atoms/Card';
import { ListBoxBottom, ListBoxLine, ListBoxRow, ListBoxTop } from '../components/molecules/ListBox';
import PageHero from '../components/molecules/PageHero';
import Pager from '../components/molecules/Pager';
import ResearchRow, { ResearchFeature } from '../components/molecules/ResearchRow';
import Screen from '../components/molecules/Screen';
import StaleNotice from '../components/molecules/StaleNotice';
import { useFocusReload } from '../hooks/useFocusReload';
import { useAppBar } from '../hooks/useAppBar';
import { RESEARCH_PAGE_SIZE, useResearchList } from '../hooks/useResearchData';
import { texts } from '../i18n/texts';
import { cardMargin, space, useTheme } from '../theme';

/** Kunci chip "Semua jenis"; tidak dikirim ke server. */
const ALL = 'all';

/**
 * Tab Riset, dengan susunan seperti di web: panel judul, saringan jenis, riset terbaru sebagai kartu besar di
 * halaman 1, lalu kartu "Riset lainnya". Terbit terbaru dulu, berpaginasi. Urutan state: memuat → error → kosong → isi (+ basi).
 *
 * Params tab: { page?: number, type?: string } (type = documentType; tanpa type = semua jenis).
 *
 * @returns {JSX.Element}
 */
export default function ResearchScreen({ navigation, route }) {
  const { colors } = useTheme();
  const page = route.params?.page ?? 1;
  const type = route.params?.type ?? null;
  const reloadKey = useFocusReload();
  const [pullTick, setPullTick] = useState(0);
  const appBar = useAppBar(navigation, reloadKey);
  const list = useResearchList(page, type, reloadKey + pullTick);
  const data = list.data;

  const open = (item) => navigation.navigate('ResearchDetail', { documentId: item.documentId, title: item.title });
  const featured = page === 1 && data?.data.length ? data.data[0] : null;
  const rows = data ? data.data.slice(featured ? 1 : 0) : [];

  const header = (
    <View style={styles.header}>
      <PageHero title={texts.researchTitle} intro={texts.heroResearch} surface="surfaceLavender" />
      <View style={styles.padded}>
        <ChipGroup
          scroll
          label={texts.researchTypeFilter}
          items={[
            { key: ALL, label: texts.researchAllTypes },
            ...Object.entries(texts.researchTypes).map(([key, label]) => ({ key, label })),
          ]}
          value={type ?? ALL}
          onChange={(key) => navigation.setParams({ type: key === ALL ? undefined : key, page: 1 })}
        />
      </View>
      {data && list.error ? (
        <View style={styles.padded}>
          <StaleNotice updatedAt={list.updatedAt} error={list.error} onRetry={list.refetch} />
        </View>
      ) : null}
      {featured ? <ResearchFeature item={featured} onPress={open} /> : null}
      {rows.length ? <ListBoxTop title={featured ? texts.researchOthers : texts.researchLatest} /> : null}
    </View>
  );

  let empty = null;
  if (!data && list.isLoading) {
    empty = (
      <View>
        {[0, 1, 2].map((row) => (
          <View key={row} style={styles.skeleton}>
            <Card>
              <Skeleton width="80%" height={20} />
              <Skeleton width="60%" height={14} />
            </Card>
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
  } else if (data && !featured) {
    empty = (
      <View style={styles.emptyState}>
        <EmptyState
          icon="book-open-text"
          title={type ? texts.researchFilterEmptyTitle : texts.researchEmptyTitle}
          body={type ? texts.researchFilterEmptyBody : texts.researchEmptyBody}
        />
      </View>
    );
  }

  const footer = data ? (
    <View>
      {rows.length ? <ListBoxBottom /> : null}
      <Pager
        page={data.page}
        pageSize={data.pageSize ?? RESEARCH_PAGE_SIZE}
        total={data.total}
        onChange={(next) => navigation.setParams({ page: next })}
      />
      <View style={styles.assistant}>
        <AssistantCard onPress={() => navigation.navigate('Assistant')} />
      </View>
    </View>
  ) : null;

  return (
    <Screen
      header={<AppBar {...appBar} />}
      noBottomInset
      scroll={false}
    >
      <FlatList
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
            tintColor={colors.primaryInk}
          />
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: space.s12,
  },
  padded: {
    paddingHorizontal: cardMargin,
  },
  skeleton: {
    paddingTop: space.s12,
    paddingHorizontal: cardMargin,
  },
  emptyState: {
    paddingTop: space.s32,
  },
  assistant: {
    paddingTop: space.s12,
    paddingBottom: space.s32,
  },
});
