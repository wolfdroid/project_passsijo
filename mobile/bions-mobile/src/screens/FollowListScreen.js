import { FlatList, StyleSheet, View } from 'react-native';
import Skeleton from '../components/atoms/Skeleton';
import AppHeader from '../components/molecules/AppHeader';
import EmptyState from '../components/molecules/EmptyState';
import InlineError from '../components/molecules/InlineError';
import { ListBoxBottom, ListBoxLine, ListBoxRow, ListBoxTop } from '../components/molecules/ListBox';
import Pager from '../components/molecules/Pager';
import PersonRow from '../components/molecules/PersonRow';
import Screen from '../components/molecules/Screen';
import StaleNotice from '../components/molecules/StaleNotice';
import { useFocusReload } from '../hooks/useFocusReload';
import { useFollowList } from '../hooks/useProfileData';
import { texts } from '../i18n/texts';
import { cardMargin, space, useLanguage } from '../theme';

/**
 * Pengikut sebuah profil, atau orang yang diikutinya; per halaman, terbaru dulu. Orang yang diblokir tidak ikut, jadi
 * jumlahnya bisa lebih kecil dari angka di profil.
 * Params: { handle: string, kind: 'followers'|'following', page?: number }.
 *
 * @returns {JSX.Element}
 */
export default function FollowListScreen({ navigation, route }) {
  useLanguage();
  const { handle, kind, page = 1 } = route.params;
  const list = useFollowList(handle, kind, page, useFocusReload());
  const people = list.data?.data ?? [];

  let empty = <EmptyState icon="users-three" title={texts.followListEmpty[kind]} />;
  if (!list.data) {
    empty = (
      <View style={styles.padded}>
        {list.error ? (
          <InlineError title={texts.followListError} error={list.error} onRetry={list.refetch} />
        ) : (
          [0, 1, 2].map((row) => <Skeleton key={row} width="100%" height={48} />)
        )}
      </View>
    );
  }

  return (
    <Screen
      header={<AppHeader title={texts.profileStats[kind]} onBack={() => navigation.goBack()} />}
      scroll={false}
    >
      <FlatList
        data={people}
        keyExtractor={(item) => item.handle}
        renderItem={({ item }) => (
          <ListBoxRow>
            <PersonRow
              person={item}
              onPress={() => navigation.push('PublicProfile', { handle: item.handle })}
              onNeedProfile={() => navigation.navigate('CommunityProfile')}
            />
          </ListBoxRow>
        )}
        ItemSeparatorComponent={ListBoxLine}
        ListHeaderComponent={
          <View>
            {list.data && list.error ? (
              <View style={styles.padded}>
                <StaleNotice updatedAt={list.updatedAt} error={list.error} onRetry={list.refetch} />
              </View>
            ) : null}
            {people.length ? <ListBoxTop title={`@${handle}`} /> : null}
          </View>
        }
        ListEmptyComponent={empty}
        ListFooterComponent={
          list.data ? (
            <View>
              {people.length ? <ListBoxBottom /> : null}
              <Pager
                page={list.data.page}
                pageSize={list.data.pageSize}
                total={list.data.total}
                onChange={(next) => navigation.setParams({ page: next })}
              />
            </View>
          ) : null
        }
        contentContainerStyle={styles.list}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: {
    paddingVertical: space.s12,
  },
  padded: {
    gap: space.s12,
    paddingBottom: space.s12,
    paddingHorizontal: cardMargin,
  },
});
