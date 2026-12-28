import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import AppText from '../components/atoms/AppText';
import Button from '../components/atoms/Button';
import AppHeader from '../components/molecules/AppHeader';
import BottomActionBar from '../components/molecules/BottomActionBar';
import DetailCard, { DetailRow } from '../components/molecules/DetailCard';
import ResultHero, { ToneBadge } from '../components/molecules/ResultHero';
import Screen from '../components/molecules/Screen';
import { useCash } from '../hooks/useOrderData';
import { useBalanceVisibility } from '../hooks/useBalanceVisibility';
import { useHardwareBack } from '../hooks/useHardwareBack';
import { texts } from '../i18n/texts';
import { leaveFlow } from '../navigation/leaveFlow';
import { refreshAfter } from '../query/queryClient';
import { classifySendError } from '../services/orderSubmission';
import { confirmTransfer, letGoTransfer, submitTransfer } from '../services/transferSubmission';
import { useAccountStore } from '../store/useAccountStore';
import { cardMargin, space, useTheme } from '../theme';
import { formatTimeWib } from '../utils/datetime';
import { plainError, transferErrorMessage } from '../utils/errors';
import { formatRupiah } from '../utils/money';

/** Pemeriksaan otomatis GET /requests/{key}: tiap 5 detik, paling lama 2 menit, lalu manual (sama dengan order). */
const POLL_MS = 5000;
const POLL_LIMIT = 24;
/** Kirim ulang (key sama) dan lepaskan catatan baru muncul setelah beberapa kali server belum punya hasil. */
const RESEND_AFTER = 3;

/**
 * Hasil tambah/tarik dana virtual (frame I17c berhasil; ditolak dan belum pasti mengikuti pola S7/S8b order).
 * Berhasil: kas dimuat ulang dari server (Kas settle, Daya beli).
 *
 * Params: { result: 'accepted'|'rejected'|'uncertain'|'blocked', pending, transfer?, error? }.
 * `pending` = { transfer: { direction, amount, ... }, userId, sentAt, idempotencyKey? }.
 *
 * @returns {JSX.Element}
 */
export default function FundsResultScreen({ navigation, route }) {
  const { colors } = useTheme();
  const { pending } = route.params;
  const [state, setState] = useState({
    result: route.params.result,
    transfer: route.params.transfer ?? null,
    error: route.params.error ?? null,
  });
  const [misses, setMisses] = useState(0);
  const [isBusy, setBusy] = useState(false);
  const running = useRef(null);
  const accountId = useAccountStore((s) => s.activeAccountId);
  const runNumber = useAccountStore((s) => s.activeRunNumber);
  const accountLabel = useAccountStore((s) => s.accountLabel);
  const reloadAccount = useAccountStore((s) => s.load);

  const isAccepted = state.result === 'accepted';
  const isUncertain = state.result === 'uncertain' || state.result === 'blocked';
  const canConfirm = isUncertain && Boolean(pending.idempotencyKey);
  const cash = useCash(isAccepted ? accountId : null, 0);
  const { hidden, eye } = useBalanceVisibility();

  const apply = useCallback((outcome) => {
    if (outcome.kind === 'accepted') {
      setState({ result: 'accepted', transfer: outcome.transfer, error: null });
      refreshAfter('transfer');
    } else if (outcome.kind === 'rejected')
      setState({ result: 'rejected', transfer: null, error: plainError(outcome.error) });
    else return false;
    return true;
  }, []);

  /** Memeriksa, mengirim ulang, dan melepas catatan bergantian: catatan tidak dilepas selama kiriman ulang masih berjalan. */
  const oneAtATime = useCallback((work) => {
    if (running.current) return;
    setBusy(true);
    running.current = work().finally(() => {
      running.current = null;
      setBusy(false);
    });
  }, []);

  const check = useCallback(
    () =>
      oneAtATime(async () => {
        if (!apply(await confirmTransfer(pending))) setMisses((count) => count + 1);
      }),
    [pending, apply, oneAtATime],
  );

  useEffect(() => {
    if (!canConfirm || misses >= POLL_LIMIT) return undefined;
    const timer = setTimeout(check, misses === 0 ? 0 : POLL_MS);
    return () => clearTimeout(timer);
  }, [canConfirm, misses, check]);

  useEffect(() => {
    if (state.result === 'rejected' && state.error?.code === 'PAPER_RUN_CLOSED') reloadAccount();
  }, [state.result, state.error, reloadAccount]);

  /** Kirim ulang niat yang SAMA: key tersimpan dipakai lagi, jadi tidak ada transfer ganda. */
  const resend = () =>
    oneAtATime(async () => {
      const outcome = await submitTransfer(pending);
      if (apply(outcome)) return;
      if (classifySendError(outcome.error) === 'retryable') showStillUnsure(outcome.error);
      else setMisses(0);
    });

  /** Kiriman ulang atau pemeriksaan ini gagal; transfer yang pertama tetap belum pasti dan tetap diperiksa. */
  const showStillUnsure = (error) => {
    Alert.alert(texts.confirmingBadge, transferErrorMessage(error, hidden));
    setMisses((count) => count + 1);
  };

  const direction = pending.transfer.direction === 'WITHDRAW' ? 'WITHDRAW' : 'TOP_UP';
  const amount = state.transfer?.amount ?? pending.transfer.amount;
  const doneAt = state.transfer?.completedAt ?? state.transfer?.createdAt ?? null;
  const isTopUp = direction === 'TOP_UP';
  const amountText = formatRupiah(amount);
  const accountLine = accountLabel ? texts.accountLine(accountLabel, runNumber) : null;
  // Setelah berhasil, Dana virtual dibuka baru: jumlah yang sudah dikirim tidak tertinggal di isiannya.
  const backToFunds = () =>
    isAccepted
      ? leaveFlow(navigation, ['Funds', 'FundsReview', 'FundsResult'], { name: 'Funds', params: { direction } })
      : navigation.popTo('Funds', { direction });
  useHardwareBack(backToFunds);
  const toPortfolio = () => navigation.popTo('Main', { screen: 'Invest', params: { tab: 'portfolio' } });
  const letGo = async () => {
    await running.current; // pemeriksaan otomatis tetap berjalan selama dialog terbuka; jawaban pengguna tidak boleh hilang
    oneAtATime(async () => {
      const outcome = await letGoTransfer(pending);
      if (outcome.kind === 'released') backToFunds();
      else if (!apply(outcome)) showStillUnsure(outcome.error);
    });
  };
  const askLetGo = () =>
    Alert.alert(texts.letGoTransferTitle, texts.letGoTransferBody, [
      { text: texts.cancel, style: 'cancel' },
      { text: texts.letGo, style: 'destructive', onPress: letGo },
    ]);

  let hero;
  let actions;
  if (isAccepted) {
    hero = (
      <ResultHero
        tone="success"
        centered
        figure={amountText ? `${isTopUp ? '+' : '−'}${amountText}` : null}
        title={texts.transferDoneTitle(direction)}
        body={texts.transferDoneBody(runNumber)}
      />
    );
    actions = (
      <>
        <Button title={texts.backToPortfolio} onPress={toPortfolio} />
        <Button variant="secondary" title={texts.backToFunds} onPress={backToFunds} />
      </>
    );
  } else if (state.result === 'rejected') {
    const body = state.error?.code === 'PAPER_RUN_CLOSED' ? texts.runChangedNote : transferErrorMessage(state.error, hidden);
    hero = (
      <ResultHero
        tone="failed"
        centered
        title={texts.transferRejectedTitle}
        body={body}
        badge={<ToneBadge tone="failed" label={texts.rejectedBadge} />}
      />
    );
    actions = (
      <>
        <Button title={texts.editAmount} onPress={backToFunds} />
        <Button variant="secondary" title={texts.backToPortfolio} onPress={toPortfolio} />
      </>
    );
  } else {
    const isBlocked = state.result === 'blocked';
    hero = (
      <ResultHero
        tone="confirming"
        centered
        title={isBlocked ? texts.transferBlockedTitle : texts.transferConfirmingTitle}
        body={isBlocked ? texts.transferBlockedBody : texts.transferConfirmingBody}
        badge={<ToneBadge tone="confirming" label={texts.confirmingBadge} />}
        isWaiting={canConfirm && misses < POLL_LIMIT}
      />
    );
    actions = (
      <>
        <Button variant="secondary" title={texts.checkNow} onPress={check} loading={isBusy} />
        {misses >= RESEND_AFTER ? (
          <>
            <Button variant="link" title={texts.resendSame} onPress={resend} disabled={isBusy} />
            <Button variant="link" title={texts.letGo} onPress={askLetGo} disabled={isBusy} />
          </>
        ) : null}
      </>
    );
  }

  return (
    <Screen
      header={
        <AppHeader title={texts.fundsTitle} onBack={backToFunds} backIcon="x" backLabel={texts.close} rightAction={isAccepted ? eye : undefined} />
      }
      fullWidth
      noBottomInset
      footer={
        <BottomActionBar stacked reason={isUncertain && misses >= RESEND_AFTER ? texts.transferResendNote : null}>
          {actions}
        </BottomActionBar>
      }
    >
      {hero}
      <View style={styles.details}>
        <DetailCard title={texts.transferDetailSection}>
          {isAccepted ? null : (
            <>
              <DetailRow label={texts.transferKind} value={isTopUp ? texts.topUpLabel : texts.withdrawLabel} />
              <DetailRow label={texts.amountRow} value={amountText} strong />
            </>
          )}
          <DetailRow label={isTopUp ? texts.toLabel : texts.fromLabel} value={accountLine} />
          {isAccepted ? (
            <DetailRow label={texts.timeLabel} value={doneAt ? formatTimeWib(doneAt) : null} />
          ) : pending.sentAt ? (
            <DetailRow label={texts.sentAt} value={formatTimeWib(pending.sentAt)} />
          ) : null}
          {canConfirm ? (
            <DetailRow
              label={texts.checking}
              value={misses >= POLL_LIMIT ? texts.checkingManual : texts.checkingAuto}
              divided
            />
          ) : null}
        </DetailCard>
        {isAccepted ? (
          <DetailCard title={texts.latestCashSection}>
            <DetailRow
              label={texts.settledCash}
              value={formatRupiah(cash.data?.settledCash ?? null)}
              hidden={hidden}
              pending={!cash.data && cash.isLoading}
            />
            <DetailRow
              label={texts.buyingPower}
              value={formatRupiah(cash.data?.buyingPower ?? null)}
              hidden={hidden}
              pending={!cash.data && cash.isLoading}
            />
          </DetailCard>
        ) : null}
      </View>
      {state.error?.requestId ? (
        <View style={styles.reference}>
          <AppText variant="caption" color={colors.ink3}>
            {texts.requestId(state.error.requestId)}
          </AppText>
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  details: {
    paddingTop: space.s8,
    paddingBottom: space.s16,
    paddingHorizontal: cardMargin,
    gap: space.s20,
  },
  reference: {
    paddingBottom: space.s24,
    paddingHorizontal: cardMargin,
  },
});
