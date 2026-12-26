import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import AppText from '../components/atoms/AppText';
import Button from '../components/atoms/Button';
import AppHeader from '../components/molecules/AppHeader';
import BottomActionBar from '../components/molecules/BottomActionBar';
import Disclosure from '../components/molecules/Disclosure';
import Divider from '../components/molecules/Divider';
import InlineError from '../components/molecules/InlineError';
import Notice from '../components/molecules/Notice';
import OrderReviewDetails from '../components/molecules/OrderReviewDetails';
import ReviewHero from '../components/molecules/ReviewHero';
import Screen from '../components/molecules/Screen';
import SlideToConfirm from '../components/molecules/SlideToConfirm';
import WhatNextSheet from '../components/molecules/WhatNextSheet';
import { useFocusReload } from '../hooks/useFocusReload';
import { useGuardedSubmit } from '../hooks/useGuardedSubmit';
import { useCash, useOrderEstimate } from '../hooks/useOrderData';
import { usePosition } from '../hooks/useStockData';
import { texts } from '../i18n/texts';
import { submitOrder } from '../services/orderSubmission';
import { useAccountStore } from '../store/useAccountStore';
import { useAuthStore } from '../store/useAuthStore';
import { cardMargin, space, useTheme } from '../theme';
import { formatDateTimeWib, formatShortDate, formatTimeWib } from '../utils/datetime';
import { isOrderRefusal, orderErrorMessage, plainError } from '../utils/errors';
import { formatInteger, formatRupiah } from '../utils/money';
import { LOT_SIZE, remainingAfterOrder } from '../utils/orders';

/**
 * Tinjau order beli dan jual (frame I7, I12b, guide §12.4), mengikuti review web. Semua angka dari
 * GET /orders/estimate: tidak ada tarif di app. Order hanya bisa dikirim bila estimasi ada; penolakan server
 * (400/404/409) tampil sebagai alasan yang bisa diperbaiki, gangguan lain (503, jaringan) bisa dicoba lagi.
 * Konfirmasi dengan geser atau tombol; keduanya lewat hooks/useGuardedSubmit, lalu services/orderSubmission
 * (Idempotency-Key per niat, disimpan sebelum kirim, tanpa retry otomatis). Selama mengirim, tombol dan navigasi
 * terkunci (frame I8).
 *
 * Params: { side ('BUY'|'SELL'), instrumentId, symbol, name, quantity (lembar), limitPrice (string uang), lotSize }.
 *
 * @returns {JSX.Element}
 */
export default function ReviewOrderScreen({ navigation, route }) {
  const { colors } = useTheme();
  const { instrumentId, symbol, name, quantity, limitPrice, lotSize = LOT_SIZE } = route.params;
  const side = route.params.side === 'SELL' ? 'SELL' : 'BUY';
  const isSell = side === 'SELL';
  const accountId = useAccountStore((s) => s.activeAccountId);
  const paperRunId = useAccountStore((s) => s.activePaperRunId);
  const runNumber = useAccountStore((s) => s.activeRunNumber);
  const accountLabel = useAccountStore((s) => s.accountLabel);
  const reloadAccount = useAccountStore((s) => s.load);
  const reloadKey = useFocusReload();
  const userId = useAuthStore((s) => s.user?.userId ?? null);
  const [isWhatNextOpen, setWhatNextOpen] = useState(false);

  const order = useMemo(
    () =>
      accountId != null && paperRunId != null
        ? { accountId, paperRunId, instrumentId, side, orderType: 'LIMIT', quantity, limitPrice, timeInForce: 'DAY' }
        : null,
    [accountId, paperRunId, instrumentId, side, quantity, limitPrice],
  );
  const estimate = useOrderEstimate(order, reloadKey);
  // Jawaban terbaru yang menentukan: estimasi lama tidak dipakai bila pengecekan terakhir menolak order.
  const data = estimate.error ? null : estimate.data;
  const isRunClosed = estimate.error?.code === 'PAPER_RUN_CLOSED';
  const isRefused = isOrderRefusal(estimate.error) && !isRunClosed;
  const canSend = data != null && userId != null;

  // Dana yang tersedia sekarang (seperti web): daya beli untuk Beli, saham yang bisa dijual untuk Jual.
  const cash = useCash(isSell ? null : accountId, reloadKey);
  const holding = usePosition(isSell ? accountId : null, instrumentId, reloadKey);
  const buyingPower = cash.data?.buyingPower ?? null;
  const sellableQuantity = holding.updatedAt != null ? (holding.data?.position.sellableQuantity ?? 0) : null;
  let funds = null;
  if (!isSell) funds = formatRupiah(buyingPower);
  else if (sellableQuantity != null) funds = texts.sellableValue(formatInteger(Math.floor(sellableQuantity / lotSize)));

  const rest = data
    ? remainingAfterOrder({ side, buyingPower, reserved: data.estimatedTotal, sellableQuantity, quantity, lotSize })
    : null;
  let remaining = null;
  if (rest) remaining = isSell ? texts.lotsValue(formatInteger(rest.lots)) : formatRupiah(rest.money);

  const intent = { order, userId, symbol, name: name ?? null, lotSize };
  const { confirm, isSubmitting, error: sendError } = useGuardedSubmit({
    navigation,
    isReady: canSend,
    owner: { userId, accountId, paperRunId },
    reviewedAt: estimate.updatedAt,
    change: 'order',
    submit: () => submitOrder(intent),
    onStale: estimate.refetch,
    onOutcome: (outcome) => {
      if (outcome.kind === 'rejected' && outcome.error.code === 'PAPER_RUN_CLOSED') reloadAccount();
      navigation.replace('OrderResult', {
        result: outcome.kind,
        intent: outcome.pending ?? { ...intent, sentAt: new Date().toISOString() },
        order: outcome.order ?? null,
        error: outcome.error ? plainError(outcome.error) : null,
      });
    },
  });

  let blockedReason = null;
  if (isSubmitting) blockedReason = texts.sendingNote;
  else if (isRefused) blockedReason = texts.issuesReason;
  else if (!data) blockedReason = estimate.error ? null : texts.previewLoading;

  const sendTitle = isSell ? texts.sendSell : texts.sendBuy;
  const lots = Math.floor(quantity / lotSize);
  const accountLine = accountLabel && paperRunId != null ? texts.accountLine(accountLabel, runNumber) : null;
  const expires = data?.expiresAt ? formatDateTimeWib(data.expiresAt) : '';

  const header = (
    <AppHeader
      variant="stack"
      title={texts.orderTitle(side, symbol)}
      onBack={() => navigation.goBack()}
      rightAction={{
        text: texts.edit,
        label: texts.editOrder,
        onPress: () => navigation.goBack(),
        disabled: isSubmitting,
      }}
    />
  );

  return (
    <Screen
      header={header}
      fullWidth
      noBottomInset
      footer={
        <BottomActionBar stacked reason={blockedReason}>
          {isSubmitting ? (
            <Button title={sendTitle} loading loadingTitle={texts.sending} onPress={confirm} />
          ) : (
            <>
              <SlideToConfirm title={texts.slideTo(sendTitle)} onConfirm={confirm} disabled={!canSend} />
              <Button
                variant="link"
                title={texts.confirmWithoutSlide}
                accessibilityLabel={texts.confirmLabel(sendTitle)}
                disabled={!canSend}
                onPress={confirm}
              />
            </>
          )}
        </BottomActionBar>
      }
    >
      <View style={styles.hero}>
        <ReviewHero
          side={side}
          symbol={symbol}
          name={name ?? null}
          lots={lots}
          limitPrice={limitPrice}
          total={data?.estimatedTotal ?? null}
          isLoading={estimate.isLoading}
        />
      </View>

      {estimate.error && !isRefused ? (
        <View style={styles.padded}>
          <InlineError
            title={texts.previewErrorTitle}
            error={estimate.error}
            onRetry={isRunClosed ? reloadAccount : estimate.refetch}
          />
        </View>
      ) : null}

      {sendError ? (
        <View style={styles.padded}>
          <Notice kind="error" title={texts.sendFailedTitle} body={orderErrorMessage(sendError)} />
        </View>
      ) : null}

      {isRefused ? (
        <View style={styles.padded}>
          <Notice kind="error" title={texts.issuesTitle} body={orderErrorMessage(estimate.error)} />
        </View>
      ) : null}

      <OrderReviewDetails
        side={side}
        limitPrice={limitPrice}
        quantity={quantity}
        lotSize={lotSize}
        accountLine={accountLine}
        estimate={data}
        isLoading={estimate.isLoading}
        funds={funds}
        remaining={remaining}
      />

      <Divider kind="section" />
      <View style={styles.notices}>
        {data?.firstStatus === 'QUEUED' ? (
          <Notice kind="info" title={texts.queuedTitle} body={texts.queuedBody(formatShortDate(data.sessionDate))} />
        ) : null}
        <Notice kind="info" title={texts.simOrderTitle} body={texts.simOrderBody} />
        {data?.asOf ? (
          <View style={styles.asOf}>
            <AppText variant="caption" color={colors.ink3}>
              {texts.previewAsOf(formatTimeWib(data.asOf))}
            </AppText>
          </View>
        ) : null}
      </View>

      {data ? (
        <>
          <Divider />
          <Disclosure title={texts.whatNextTitle} onPress={() => setWhatNextOpen(true)} />
          <WhatNextSheet
            visible={isWhatNextOpen}
            onClose={() => setWhatNextOpen(false)}
            steps={isSell ? texts.whatNextSellSteps(expires) : texts.whatNextSteps(expires)}
          />
        </>
      ) : null}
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
  /** Pemberitahuan dipisah dari rincian angka oleh jeda bagian, lalu diberi ruang 20. */
  notices: {
    paddingTop: space.s20,
    paddingBottom: space.s20,
    paddingHorizontal: cardMargin,
    gap: space.s12,
  },
  asOf: {
    paddingHorizontal: space.s8,
  },
});
