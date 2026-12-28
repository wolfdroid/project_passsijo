import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Button from '../components/atoms/Button';
import AgreeRow from '../components/molecules/AgreeRow';
import AppHeader from '../components/molecules/AppHeader';
import BottomActionBar from '../components/molecules/BottomActionBar';
import DetailCard, { DetailRow } from '../components/molecules/DetailCard';
import Notice from '../components/molecules/Notice';
import Screen from '../components/molecules/Screen';
import TransferHero from '../components/molecules/TransferHero';
import { useBalanceVisibility } from '../hooks/useBalanceVisibility';
import { useFocusReload } from '../hooks/useFocusReload';
import { useGuardedSubmit } from '../hooks/useGuardedSubmit';
import { useCash } from '../hooks/useOrderData';
import { texts } from '../i18n/texts';
import { submitTransfer } from '../services/transferSubmission';
import { useAccountStore } from '../store/useAccountStore';
import { useAuthStore } from '../store/useAuthStore';
import { cardMargin, space, useLanguage } from '../theme';
import { plainError, transferErrorMessage } from '../utils/errors';
import { formatRupiah } from '../utils/money';
import { cashAfter } from '../utils/transferValidation';

/**
 * Tinjau tambah/tarik dana virtual (frame I17b). Kirim lewat services/transferSubmission: satu Idempotency-Key
 * per niat, disimpan sebelum kirim, tanpa retry otomatis. Selama mengirim, tombol dan navigasi terkunci.
 *
 * Params: { direction: 'TOP_UP'|'WITHDRAW', amount: string uang server }.
 *
 * @returns {JSX.Element}
 */
export default function FundsReviewScreen({ navigation, route }) {
  useLanguage();
  const { amount } = route.params;
  const direction = route.params.direction === 'WITHDRAW' ? 'WITHDRAW' : 'TOP_UP';
  const accountId = useAccountStore((s) => s.activeAccountId);
  const paperRunId = useAccountStore((s) => s.activePaperRunId);
  const runNumber = useAccountStore((s) => s.activeRunNumber);
  const accountLabel = useAccountStore((s) => s.accountLabel);
  const reloadAccount = useAccountStore((s) => s.load);
  const userId = useAuthStore((s) => s.user?.userId ?? null);
  const reloadKey = useFocusReload();
  const cash = useCash(accountId, reloadKey);
  const { hidden, eye } = useBalanceVisibility();
  /** Run yang disetujui: bila run berganti, persetujuannya gugur dan harus dicentang lagi. */
  const [agreedRunId, setAgreedRunId] = useState(null);

  const canSend = accountId != null && paperRunId != null && userId != null;
  const isAgreed = canSend && agreedRunId === paperRunId;
  const transfer = { accountId, paperRunId, direction, amount };
  const { confirm, isSubmitting, error: sendError } = useGuardedSubmit({
    navigation,
    isReady: isAgreed,
    owner: { userId, accountId, paperRunId },
    change: 'transfer',
    submit: () => submitTransfer({ transfer, userId }),
    onOutcome: (outcome) => {
      if (outcome.kind === 'rejected' && outcome.error.code === 'PAPER_RUN_CLOSED') reloadAccount();
      navigation.replace('FundsResult', {
        result: outcome.kind,
        pending: outcome.pending ?? { userId, transfer, sentAt: new Date().toISOString() },
        transfer: outcome.transfer ?? null,
        error: outcome.error ? plainError(outcome.error) : null,
      });
    },
  });

  const after = cashAfter(cash.data?.settledCash, amount, direction);
  const accountLine = accountLabel && paperRunId != null ? texts.accountLine(accountLabel, runNumber) : null;

  return (
    <Screen
      header={<AppHeader title={texts.reviewTransfer(direction)} onBack={() => navigation.goBack()} rightAction={eye} />}
      fullWidth
      noBottomInset
      footer={
        <BottomActionBar
          stacked
          reason={isSubmitting ? texts.transferSendingNote : canSend && !isAgreed ? texts.agreeReason : null}
        >
          <Button
            title={texts.transferSend(direction)}
            loading={isSubmitting}
            loadingTitle={texts.sending}
            disabled={!isAgreed}
            onPress={confirm}
          />
          <Button
            variant="secondary"
            title={texts.editAmount}
            disabled={isSubmitting}
            onPress={() => navigation.goBack()}
          />
        </BottomActionBar>
      }
    >
      <View style={styles.hero}>
        <TransferHero direction={direction} amount={amount} runNumber={runNumber} />
      </View>
      {sendError ? (
        <View style={styles.padded}>
          <Notice kind="error" title={texts.transferSendFailedTitle} body={transferErrorMessage(sendError, hidden)} />
        </View>
      ) : null}
      <View style={styles.details}>
        <DetailCard title={texts.transferDetailSection}>
          <DetailRow label={direction === 'TOP_UP' ? texts.toLabel : texts.fromLabel} value={accountLine} />
          <DetailRow
            label={texts.cashNow}
            value={formatRupiah(cash.data?.settledCash ?? null)}
            hidden={hidden}
            pending={!cash.data && cash.isLoading}
          />
          <DetailRow
            label={texts.cashAfterRow}
            value={formatRupiah(after)}
            hidden={hidden}
            strong
            divided
            pending={!cash.data && cash.isLoading}
          />
        </DetailCard>
        <AgreeRow
          label={texts.agreeTransfer(direction, formatRupiah(amount))}
          checked={isAgreed}
          onChange={(next) => setAgreedRunId(next ? paperRunId : null)}
          disabled={!canSend || isSubmitting}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: {
    paddingTop: space.s12,
    paddingHorizontal: cardMargin,
  },
  padded: {
    paddingTop: space.s16,
    paddingHorizontal: cardMargin,
  },
  details: {
    paddingTop: space.s20,
    paddingBottom: space.s24,
    paddingHorizontal: cardMargin,
    gap: space.s12,
  },
});
