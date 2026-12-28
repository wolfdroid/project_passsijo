import { useEffect, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import AppText from '../components/atoms/AppText';
import Button from '../components/atoms/Button';
import Loading from '../components/atoms/Loading';
import Skeleton from '../components/atoms/Skeleton';
import AppHeader from '../components/molecules/AppHeader';
import BottomActionBar from '../components/molecules/BottomActionBar';
import BottomSheet from '../components/molecules/BottomSheet';
import EmptyState from '../components/molecules/EmptyState';
import InlineError from '../components/molecules/InlineError';
import Notice from '../components/molecules/Notice';
import OrderDetailCards from '../components/molecules/OrderDetailCards';
import OrderDetailHero from '../components/molecules/OrderDetailHero';
import Screen from '../components/molecules/Screen';
import StaleNotice from '../components/molecules/StaleNotice';
import Toast from '../components/molecules/Toast';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { useBalanceVisibility } from '../hooks/useBalanceVisibility';
import { useFocusReload } from '../hooks/useFocusReload';
import { useOrderDetail } from '../hooks/useInvestData';
import { texts } from '../i18n/texts';
import { refreshAfter } from '../query/queryClient';
import { confirmCancel, submitCancel } from '../services/orderCancel';
import { cardMargin, space, useTheme } from '../theme';
import { formatDateTimeWib, formatWhenWib } from '../utils/datetime';
import { parseId } from '../utils/ids';
import { errorMessage, orderErrorMessage, plainError } from '../utils/errors';
import { formatPrice, formatRupiah } from '../utils/money';
import {
  canCancel,
  canStillChange,
  fillProgress,
  fillTotals,
  formatLots,
  LOT_SIZE,
  orderHold,
  orderTimeline,
} from '../utils/orders';

/** Pemeriksaan ulang setelah batal dikirim: tiap 5 detik, paling lama 2 menit. */
const POLL_MS = 5000;
const POLL_LIMIT = 24;

const IDLE = { phase: 'idle', pending: null, error: null, attempts: 0 };

/**
 * Detail order (frame I13) dengan batal sisa (I13b) dan pembatalan diproses (I13c).
 * Data: GET /orders/{orderId}, dimuat ulang otomatis selama order belum selesai.
 * Batal: POST /orders/{orderId}/cancel + Idempotency-Key (guide §12.3).
 * Tidak menulis "dibatalkan" dan tidak melepas dana di layar sebelum server mengonfirmasi.
 * Params: { orderId }.
 *
 * @returns {JSX.Element}
 */
export default function OrderDetailScreen({ navigation, route }) {
  const { colors } = useTheme();
  const orderId = parseId(route.params?.orderId);
  const focusTick = useFocusReload();
  const { hidden, eye } = useBalanceVisibility();
  const [checkTick, setCheckTick] = useState(0);
  const detail = useOrderDetail(orderId, focusTick + checkTick);
  const order = detail.data;

  const [isSheetOpen, setSheetOpen] = useState(false);
  const [cancel, setCancel] = useState(IDLE);
  const [toast, setToast] = useState(null);
  const isSubmitting = useRef(false);
  const { mutateAsync: sendCancel } = useMutation({ mutationFn: submitCancel });

  const reload = () => setCheckTick((tick) => tick + 1);

  // Pembatalan yang belum pasti punya pemeriksaan sendiri di bawah; setelah batasnya habis, yang ini melanjutkan.
  const isCheckingCancel = cancel.phase === 'processing' && cancel.attempts < POLL_LIMIT;
  useAutoRefresh(detail, canStillChange(order) && cancel.phase !== 'sending' && !isCheckingCancel);

  // Setelah server memproses batal, order tidak lagi terbuka: hentikan pemeriksaan.
  useEffect(() => {
    if (cancel.phase !== 'processing' || !order || canCancel(order)) return;
    setCancel(IDLE);
    if (order.status === 'CANCELED') setToast(texts.cancelDone);
  }, [cancel.phase, order]);

  // Pemeriksaan otomatis selama batal belum pasti (frame I13c "Status diperiksa ulang otomatis").
  useEffect(() => {
    if (cancel.phase !== 'processing' || cancel.attempts >= POLL_LIMIT) return undefined;
    let isActive = true;
    const timer = setTimeout(async () => {
      if (cancel.pending) {
        const outcome = await confirmCancel(cancel.pending);
        if (!isActive) return;
        if (outcome.kind === 'rejected') {
          setCancel({ ...IDLE, error: plainError(outcome.error) });
          reload();
          return;
        }
        if (outcome.kind === 'accepted') setCancel((current) => ({ ...current, pending: null }));
      }
      setCancel((current) => ({ ...current, attempts: current.attempts + 1 }));
      reload();
    }, POLL_MS);
    return () => {
      isActive = false;
      clearTimeout(timer);
    };
  }, [cancel]);

  async function handleConfirmCancel() {
    if (isSubmitting.current || !order) return;
    isSubmitting.current = true;
    const target = { orderId: order.orderId, version: order.version ?? null };
    setCancel({ ...IDLE, phase: 'sending' });
    try {
      const outcome = await sendCancel(target);
      setSheetOpen(false);
      if (outcome.kind === 'accepted') {
        setCancel({ ...IDLE, phase: 'processing' });
        refreshAfter('order');
      } else if (outcome.kind === 'uncertain') {
        setCancel({ ...IDLE, phase: 'processing', pending: { ...target, idempotencyKey: outcome.idempotencyKey } });
      } else {
        setCancel({ ...IDLE, error: plainError(outcome.error) });
        if (outcome.kind === 'rejected') reload();
      }
    } catch (failure) {
      setSheetOpen(false);
      setCancel({ ...IDLE, error: plainError(failure) });
    } finally {
      isSubmitting.current = false;
    }
  }

  const header = <AppHeader title={texts.orderDetailTitle} onBack={() => navigation.goBack()} rightAction={eye} />;

  if (!order) {
    let body;
    if (orderId == null || detail.error?.code === 'ORDER_NOT_FOUND') {
      body = <EmptyState icon="receipt" title={texts.orderNotFoundTitle} body={texts.orderNotFoundBody} />;
    } else if (detail.error) {
      body = (
        <View style={styles.padded}>
          <InlineError title={texts.orderErrorTitle} error={detail.error} onRetry={detail.refetch} />
        </View>
      );
    } else {
      body = (
        <Loading style={styles.skeleton}>
          <Skeleton width={120} height={24} />
          <Skeleton width={180} height={26} />
          <Skeleton width={260} height={18} />
          <Skeleton width="100%" height={8} />
        </Loading>
      );
    }
    return (
      <Screen header={header} fullWidth>
        {body}
      </Screen>
    );
  }

  const lotSize = LOT_SIZE;
  const progress = fillProgress(order.quantity, order.filledQuantity, lotSize);
  const isOpen = canCancel(order);
  const isProcessing = isOpen && (cancel.phase === 'processing' || order.cancelRequestedAt != null);
  const sentIso = order.submittedAt ?? order.queuedAt ?? null;
  const { average, fees } = fillTotals(order);

  let note = null;
  if (order.status === 'UNKNOWN') note = texts.unknownOrderBody;
  else if (isOpen)
    note = texts.remainingOpen(progress.remainingLots, order.expiresAt ? formatDateTimeWib(order.expiresAt) : null);
  else if (order.status === 'CANCELED' && progress.remainingLots > 0)
    note = texts.remainingCanceled(progress.remainingLots);
  else if (order.status === 'EXPIRED' && progress.remainingLots > 0)
    note = texts.remainingExpired(progress.remainingLots);
  else if (order.status === 'REJECTED' && order.terminalReasonCode)
    note = errorMessage({ code: order.terminalReasonCode }, { includeReference: false });

  const hold = orderHold(order);
  let held = null;
  if (hold) {
    const amount = hold.kind === 'shares' ? formatLots(hold.quantity) : formatRupiah(hold.cash);
    const [heldLabel, stillLabel] =
      hold.kind === 'shares' ? [texts.sharesHeld, texts.sharesStillHeld] : [texts.heldShort, texts.stillHeld];
    held = {
      label: hold.isReleased ? heldLabel : stillLabel,
      value: hold.isReleased ? texts.holdReleased : amount || null,
      isReleased: hold.isReleased,
      isMoney: hold.kind !== 'shares' && !hold.isReleased,
    };
  }

  const timeline = orderTimeline(order).map((item) => ({
    key: item.key,
    icon: item.icon,
    text:
      item.kind === 'fill'
        ? texts.event.fill(formatLots(item.quantity), formatPrice(item.price) ?? texts.notAvailable)
        : (texts.event[item.kind] ?? texts.event.other),
    time: formatWhenWib(item.at, texts.todayAt),
  }));

  let footer = null;
  if (isOpen) {
    footer = (
      <BottomActionBar reason={isProcessing ? texts.cancelAutoCheck : texts.cancelNote}>
        {isProcessing ? (
          <Button flex variant="secondary" title={texts.cancelProcessing} disabled onPress={() => {}} />
        ) : (
          <Button
            flex
            variant="danger"
            title={texts.cancelRemaining(progress.remainingLots)}
            onPress={() => setSheetOpen(true)}
          />
        )}
      </BottomActionBar>
    );
  } else {
    footer = (
      <BottomActionBar>
        <Button
          flex
          variant="secondary"
          title={texts.viewStock}
          onPress={() => navigation.navigate('StockDetail', { instrumentId: order.instrumentId, symbol: order.symbol })}
        />
      </BottomActionBar>
    );
  }

  return (
    <Screen
      header={header}
      fullWidth
      noBottomInset
      footer={footer}
      refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor={colors.primaryInk} />}
    >
      <View style={styles.hero}>
        <OrderDetailHero
          side={order.side}
          symbol={order.symbol}
          status={order.status}
          meta={texts.orderMeta(order.orderId, sentIso ? formatDateTimeWib(sentIso) : null)}
          progress={progress}
          note={note}
        />
      </View>

      {toast || isProcessing || cancel.error || (detail.error && order) ? (
        <View style={styles.notices}>
          {toast ? <Toast message={toast} onHide={() => setToast(null)} /> : null}
          {isProcessing ? (
            <Notice
              kind="warning"
              title={texts.cancelProcessingTitle}
              body={texts.cancelProcessingBody(progress.remainingLots)}
            />
          ) : null}
          {cancel.error ? (
            <Notice kind="error" title={texts.cancelFailedTitle} body={orderErrorMessage(cancel.error)} />
          ) : null}
          {detail.error ? (
            <StaleNotice updatedAt={detail.updatedAt} error={detail.error} onRetry={detail.refetch} />
          ) : null}
        </View>
      ) : null}

      <OrderDetailCards
        order={order}
        lotSize={lotSize}
        average={average}
        fees={fees}
        held={held}
        timeline={timeline}
        hidden={hidden}
      />

      <BottomSheet
        visible={isSheetOpen && isOpen}
        onClose={() => (cancel.phase === 'sending' ? undefined : setSheetOpen(false))}
        title={texts.cancelConfirmTitle(progress.remainingLots)}
        closeLabel={texts.cancelKeep}
      >
        <AppText color={colors.ink2}>{texts.cancelConfirmBody(progress.filledLots)}</AppText>
        <Button
          variant="danger"
          title={texts.cancelConfirmYes(progress.remainingLots)}
          loading={cancel.phase === 'sending'}
          loadingTitle={texts.sending}
          onPress={handleConfirmCancel}
        />
      </BottomSheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  padded: {
    padding: space.s20,
  },
  skeleton: {
    gap: space.s12,
    padding: space.s20,
  },
  hero: {
    paddingTop: space.s16,
    paddingHorizontal: cardMargin,
  },
  notices: {
    gap: space.s8,
    paddingTop: space.s12,
    paddingHorizontal: cardMargin,
  },
});
