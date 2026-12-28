import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import AppText from '../components/atoms/AppText';
import Button from '../components/atoms/Button';
import AmountField from '../components/molecules/AmountField';
import AppHeader from '../components/molecules/AppHeader';
import BottomActionBar from '../components/molecules/BottomActionBar';
import CashChange from '../components/molecules/CashChange';
import PageIntro from '../components/molecules/PageIntro';
import Card from '../components/atoms/Card';
import InlineError from '../components/molecules/InlineError';
import Notice from '../components/molecules/Notice';
import Screen from '../components/molecules/Screen';
import SegmentedControl from '../components/molecules/SegmentedControl';
import StaleNotice from '../components/molecules/StaleNotice';
import TransferHistory from '../components/molecules/TransferHistory';
import { useBalanceVisibility } from '../hooks/useBalanceVisibility';
import { useFocusReload } from '../hooks/useFocusReload';
import { usePendingTransfer, useTransfers } from '../hooks/useFundsData';
import { useCash } from '../hooks/useOrderData';
import { texts } from '../i18n/texts';
import { useAccountStore } from '../store/useAccountStore';
import { useAuthStore } from '../store/useAuthStore';
import { cardMargin, space, useLanguage } from '../theme';
import { transferIssueMessage } from '../utils/errors';
import { formatRupiah, HIDDEN_MONEY, toCents } from '../utils/money';
import { onlyDigits } from '../utils/orderValidation';
import { AMOUNT_MAX_DIGITS, cashAfter, checkTransfer, QUICK_AMOUNTS } from '../utils/transferValidation';

/**
 * Dana virtual (frame I17): tambah atau tarik uang virtual di run aktif. Jumlah disimpan sebagai string angka;
 * kas sesudahnya dihitung BigInt dari kas server. Form ini tidak mengirim apa pun: Tinjau (I17b) yang mengirim.
 *
 * Params: { direction?: 'TOP_UP'|'WITHDRAW' }. Segmen mengganti `direction` lewat setParams; jumlah tetap.
 *
 * @returns {JSX.Element}
 */
export default function FundsScreen({ navigation, route }) {
  useLanguage();
  const direction = route.params?.direction === 'WITHDRAW' ? 'WITHDRAW' : 'TOP_UP';
  const isTopUp = direction === 'TOP_UP';
  const accountId = useAccountStore((s) => s.activeAccountId);
  const accountStatus = useAccountStore((s) => s.status);
  const accountError = useAccountStore((s) => s.error);
  const loadAccount = useAccountStore((s) => s.load);
  const userId = useAuthStore((s) => s.user?.userId ?? null);

  const reloadKey = useFocusReload();
  const cash = useCash(accountId, reloadKey);
  const history = useTransfers(accountId, reloadKey);
  const pending = usePendingTransfer(userId, reloadKey);
  const { hidden, eye } = useBalanceVisibility();

  const [amountDigits, setAmountDigits] = useState('');
  const [touched, setTouched] = useState(false);

  const withdrawable = cash.data?.withdrawableCash ?? null;
  const check = checkTransfer({ direction, amountDigits, withdrawableCash: withdrawable });
  const showIssue = check.issue && (check.issue.code !== 'AMOUNT_REQUIRED' || touched);
  const after = check.amount ? cashAfter(cash.data?.settledCash, check.amount, direction) : null;

  const changeAmount = (text) => {
    setTouched(true);
    setAmountDigits(onlyDigits(text, AMOUNT_MAX_DIGITS));
  };

  // Pilihan cepat Rp1/5/10 juta; tarik dana menambah "Semua" (kas yang bisa ditarik, dibulatkan ke bawah).
  const withdrawableCents = toCents(withdrawable);
  const allDigits =
    !isTopUp && withdrawableCents !== null && withdrawableCents >= 100n ? String(withdrawableCents / 100n) : null;
  const quick = QUICK_AMOUNTS.map((digits) => ({ key: digits, label: texts.quickAmount(digits), digits }));
  if (allDigits) quick.push({ key: 'all', label: texts.withdrawAllChip, digits: allDigits });
  const presets = quick.map((item) => ({
    key: item.key,
    label: item.label,
    isActive: amountDigits === item.digits,
    onPress: () => changeAmount(item.digits),
  }));

  let blockedReason = null;
  if (accountStatus !== 'ready') blockedReason = texts.accountNotReadyReason;
  else if (pending.data) blockedReason = texts.transferPendingReason;
  else if (showIssue) blockedReason = texts.fixAmountReason;
  else if (!check.isValid) blockedReason = texts.fillAmountReason;

  const header = <AppHeader title={texts.fundsTitle} onBack={() => navigation.goBack()} rightAction={eye} />;
  const footer = (
    <BottomActionBar reason={blockedReason}>
      <Button
        flex
        title={texts.reviewTransfer(direction)}
        disabled={Boolean(blockedReason)}
        onPress={() => navigation.navigate('FundsReview', { direction, amount: check.amount })}
      />
    </BottomActionBar>
  );

  return (
    <Screen header={header} fullWidth noBottomInset footer={footer}>
      <PageIntro text={texts.heroFunds} />
      <View style={styles.group}>
        {pending.data ? (
          <Notice
            kind="warning"
            title={texts.transferPendingTitle}
            body={texts.transferPendingBody}
            action={{
              label: texts.pendingBannerAction,
              onPress: () => navigation.navigate('FundsResult', { result: 'uncertain', pending: pending.data }),
            }}
          />
        ) : null}
        {accountStatus === 'error' ? (
          <InlineError title={texts.accountErrorTitle} error={accountError} onRetry={loadAccount} />
        ) : null}
        {accountStatus === 'empty' ? <Notice kind="info" title={texts.accountEmpty} /> : null}

        <Card>
          <View accessibilityRole="header">
            <AppText variant="section">{texts.fundsMoveTitle}</AppText>
          </View>
          <SegmentedControl
            label={texts.fundsDirectionLabel}
            items={[
              { key: 'TOP_UP', label: texts.topUpLabel },
              { key: 'WITHDRAW', label: texts.withdrawLabel },
            ]}
            value={direction}
            onChange={(next) => navigation.setParams({ direction: next })}
          />
          <AmountField
            label={texts.amountLabel}
            aside={!isTopUp && withdrawable ? texts.withdrawableAside(hidden ? HIDDEN_MONEY : formatRupiah(withdrawable)) : null}
            value={amountDigits}
            onChangeText={changeAmount}
            presets={presets}
            presetsLabel={texts.quickAmountsLabel}
            error={showIssue ? transferIssueMessage(check.issue, hidden) : null}
          />
        </Card>

        {cash.error && !cash.data ? (
          <InlineError title={texts.fundsCashErrorTitle} error={cash.error} onRetry={cash.refetch} />
        ) : (
          <CashChange
            beforeLabel={texts.cashNow}
            before={cash.data?.settledCash ?? null}
            afterLabel={texts.cashAfterLabel(direction)}
            after={after}
            isLoading={!cash.data}
            hidden={hidden}
          />
        )}
        {cash.data && cash.error ? (
          <StaleNotice updatedAt={cash.updatedAt} error={cash.error} onRetry={cash.refetch} />
        ) : null}
        <TransferHistory query={history} hidden={hidden} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  group: {
    gap: space.s12,
    paddingTop: space.s16,
    paddingBottom: space.s20,
    paddingHorizontal: cardMargin,
  },
});
