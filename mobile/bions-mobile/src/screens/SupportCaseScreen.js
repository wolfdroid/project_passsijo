import { useEffect, useRef, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import AppText from '../components/atoms/AppText';
import Button from '../components/atoms/Button';
import Skeleton from '../components/atoms/Skeleton';
import StatusPill from '../components/atoms/StatusPill';
import TextArea from '../components/atoms/TextArea';
import AppHeader from '../components/molecules/AppHeader';
import InlineError from '../components/molecules/InlineError';
import MessageBubble from '../components/molecules/MessageBubble';
import Notice from '../components/molecules/Notice';
import Screen from '../components/molecules/Screen';
import StaleNotice from '../components/molecules/StaleNotice';
import { useSupportCase } from '../hooks/useAccountData';
import { useFocusReload } from '../hooks/useFocusReload';
import { texts } from '../i18n/texts';
import { addMessage } from '../services/supportService';
import { space, useTheme } from '../theme';
import { errorMessage, isUncertainSend } from '../utils/errors';
import { isTooLong, MESSAGE_MAX, supportStatus } from '../utils/support';

/**
 * Detail kasus bantuan: subjek, nomor kasus, status, percakapan, lalu kolom balas selama kasus masih berjalan.
 * Draf dipertahankan saat kirim gagal (frame A8). Tanpa kirim ulang otomatis; bila hasilnya tidak pasti,
 * percakapan dimuat ulang dulu sebelum pengguna mengirim lagi. Params: { caseId }.
 *
 * @returns {JSX.Element}
 */
export default function SupportCaseScreen({ navigation, route }) {
  const { colors, styles } = useTheme(makeStyles);
  const { caseId } = route.params;
  const focusTick = useFocusReload();
  const [tick, setTick] = useState(0);
  const query = useSupportCase(caseId, focusTick + tick);
  const [latest, setLatest] = useState(null);
  const [draft, setDraft] = useState('');
  const [isSending, setSending] = useState(false);
  const [failure, setFailure] = useState(null);
  const lock = useRef(false);

  useEffect(() => setLatest(null), [query.data]);
  const item = latest ?? query.data;
  const header = <AppHeader title={texts.supportCaseTitle} onBack={() => navigation.goBack()} />;

  if (!item) {
    return (
      <Screen header={header}>
        {query.error ? (
          <InlineError title={texts.supportErrorTitle} error={query.error} onRetry={query.refetch} />
        ) : (
          <Skeleton width="80%" height={20} />
        )}
      </Screen>
    );
  }

  const status = supportStatus(item);
  const isDraftLong = isTooLong(draft, MESSAGE_MAX);

  async function send() {
    if (lock.current || !draft.trim() || isDraftLong) return;
    lock.current = true;
    setSending(true);
    setFailure(null);
    try {
      setLatest(await addMessage(caseId, draft.trim()));
      setDraft('');
    } catch (error) {
      setFailure(error);
    } finally {
      lock.current = false;
      setSending(false);
    }
  }

  const uncertain = failure && isUncertainSend(failure);
  const footer = status.open ? (
    <View style={styles.composer}>
      {failure ? (
        uncertain ? (
          <Notice
            kind="warning"
            title={texts.composeUncertainTitle}
            body={texts.supportUncertainBody}
            action={{ label: texts.supportReload, onPress: () => setTick((value) => value + 1) }}
          />
        ) : (
          <Notice kind="error" title={texts.postActionFailed} body={errorMessage(failure)} />
        )
      ) : null}
      <TextArea
        label={texts.supportReplyLabel}
        value={draft}
        onChangeText={setDraft}
        placeholder={texts.supportReplyPlaceholder}
        minHeight={48}
        editable={!isSending}
        error={isDraftLong ? texts.composeBodyTooLong(MESSAGE_MAX) : null}
      />
      <Button
        title={texts.supportSend}
        onPress={send}
        disabled={!draft.trim()}
        loading={isSending}
        loadingTitle={texts.composeSending}
      />
    </View>
  ) : (
    <View style={styles.closed}>
      <AppText variant="small" color={colors.ink3}>
        {texts.supportClosedNote}
      </AppText>
    </View>
  );

  return (
    <Screen header={header} scroll={false} footer={footer}>
      <FlatList
        data={item.messages ?? []}
        keyExtractor={(message) => String(message.messageId)}
        renderItem={({ item: message }) => <MessageBubble message={message} />}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.top}>
            {query.error && query.data ? (
              <StaleNotice updatedAt={query.updatedAt} error={query.error} onRetry={query.refetch} />
            ) : null}
            <AppText variant="heading">{item.subject}</AppText>
            <AppText variant="small" color={colors.ink3}>
              {texts.supportCaseMeta(item.caseNumber, texts.supportCategories[item.category] ?? texts.supportCategories.OTHER)}
            </AppText>
            <StatusPill label={status.label} tone={status.tone} icon={status.icon} />
          </View>
        }
      />
    </Screen>
  );
}

const makeStyles = (colors) => StyleSheet.create({
  list: {
    paddingHorizontal: space.s20,
    paddingBottom: space.s24,
    gap: space.s12,
  },
  top: {
    paddingTop: space.s16,
    paddingBottom: space.s8,
    gap: space.s8,
  },
  composer: {
    paddingTop: space.s12,
    paddingBottom: space.s8,
    paddingHorizontal: space.s20,
    gap: space.s8,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    backgroundColor: colors.panel,
  },
  closed: {
    padding: space.s20,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
});
