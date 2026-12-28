import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import AppText from '../components/atoms/AppText';
import Button from '../components/atoms/Button';
import OrderStatusBadge from '../components/atoms/OrderStatusBadge';
import AppHeader from '../components/molecules/AppHeader';
import BottomActionBar from '../components/molecules/BottomActionBar';
import OrderResultDetails from '../components/molecules/OrderResultDetails';
import ResultHero, { ToneBadge } from '../components/molecules/ResultHero';
import Screen from '../components/molecules/Screen';
import { useBalanceVisibility } from '../hooks/useBalanceVisibility';
import { useHardwareBack } from '../hooks/useHardwareBack';
import { texts } from '../i18n/texts';
import { leaveFlow } from '../navigation/leaveFlow';
import { refreshAfter } from '../query/queryClient';
import { classifySendError, confirmOutcome, letGoOrder, submitOrder } from '../services/orderSubmission';
import { useAccountStore } from '../store/useAccountStore';
import { cardMargin, space, useTheme } from '../theme';
import { formatShortDate, formatTimeWib } from '../utils/datetime';
import { orderErrorMessage, plainError } from '../utils/errors';
import { formatInteger, formatRupiah } from '../utils/money';

/** Pemeriksaan otomatis GET /requests/{key}: tiap 5 detik, paling lama 2 menit, lalu manual. */
const POLL_MS = 5000;
const POLL_LIMIT = 24;
/** Kirim ulang (key sama), Daftar order, dan lepaskan catatan baru muncul setelah beberapa kali server belum punya hasil. */
const RESEND_AFTER = 3;
const ORDER_FLOW = ['OrderForm', 'ReviewOrder', 'OrderResult'];

/**
 * Hasil order (frame I9/I12c diterima, S7 ditolak, S8b memastikan hasil; guide §12.3).
 * Jual (I12c): isi "Saham ditahan" dan aksi "Lihat semua order" / "Kembali ke portofolio".
 * Params: { result: 'accepted'|'rejected'|'uncertain'|'blocked', intent, order?, error? }.
 * `intent` = niat yang dikirim { order, symbol, name, lotSize, idempotencyKey?, sentAt?, userId? }.
 *
 * @returns {JSX.Element}
 */
export default function OrderResultScreen({ navigation, route }) {
  const { colors } = useTheme();
  const { intent } = route.params;
  const [state, setState] = useState({
    result: route.params.result,
    order: route.params.order ?? null,
    error: route.params.error ?? null,
  });
  const [misses, setMisses] = useState(0);
  const [isBusy, setBusy] = useState(false);
  const running = useRef(null);
  const reloadAccount = useAccountStore((s) => s.load);
  const { hidden, eye } = useBalanceVisibility();

  const isUncertain = state.result === 'uncertain' || state.result === 'blocked';

  /** Tampilkan hasil yang sudah pasti. @returns {boolean} false bila belum pasti. */
  const apply = useCallback((outcome) => {
    if (outcome.kind === 'accepted') {
      setState({ result: 'accepted', order: outcome.order, error: null });
      refreshAfter('order');
    } else if (outcome.kind === 'rejected')
      setState({ result: 'rejected', order: null, error: plainError(outcome.error) });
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
        if (!apply(await confirmOutcome(intent))) setMisses((count) => count + 1);
      }),
    [intent, apply, oneAtATime],
  );

  // Pemeriksaan otomatis dan berulang selama hasil belum pasti (S8b "Otomatis, berulang").
  useEffect(() => {
    if (!isUncertain || misses >= POLL_LIMIT) return undefined;
    const timer = setTimeout(check, misses === 0 ? 0 : POLL_MS);
    return () => clearTimeout(timer);
  }, [isUncertain, misses, check]);

  useEffect(() => {
    if (state.result === 'rejected' && state.error?.code === 'PAPER_RUN_CLOSED') reloadAccount();
  }, [state.result, state.error, reloadAccount]);

  /** Kirim ulang niat yang SAMA: submitOrder memakai key yang tersimpan, jadi tidak ada order ganda. */
  const resend = () =>
    oneAtATime(async () => {
      const outcome = await submitOrder(intent);
      if (apply(outcome)) return;
      if (classifySendError(outcome.error) === 'retryable') showStillUnsure(outcome.error);
      else setMisses(0);
    });

  /** Kiriman ulang atau pemeriksaan ini gagal; order yang pertama tetap belum pasti dan tetap diperiksa. */
  const showStillUnsure = (error) => {
    Alert.alert(texts.confirmingBadge, orderErrorMessage(error, hidden));
    setMisses((count) => count + 1);
  };

  const toOrders = () => navigation.popTo('Main', { screen: 'Invest', params: { tab: 'orders', filter: 'all' } });
  const letGo = async () => {
    await running.current; // pemeriksaan otomatis tetap berjalan selama dialog terbuka; jawaban pengguna tidak boleh hilang
    oneAtATime(async () => {
      const outcome = await letGoOrder(intent);
      if (outcome.kind === 'released') toOrders();
      else if (!apply(outcome)) showStillUnsure(outcome.error);
    });
  };
  const askLetGo = () =>
    Alert.alert(texts.letGoOrderTitle, texts.letGoOrderBody, [
      { text: texts.cancel, style: 'cancel' },
      { text: texts.letGo, style: 'destructive', onPress: letGo },
    ]);

  const symbol = intent.symbol;
  const lotSize = intent.lotSize;
  const quantity = state.order?.quantity ?? intent.order.quantity;
  const limitPrice = state.order?.limitPrice ?? intent.order.limitPrice;
  const lots = formatInteger(Math.floor(quantity / lotSize));
  const side = intent.order.side === 'SELL' ? 'SELL' : 'BUY';
  const isSell = side === 'SELL';
  const sentIso = state.order?.submittedAt ?? state.order?.queuedAt ?? state.order?.createdAt ?? intent.sentAt ?? null;
  const headline = `${texts.orderSide(side)} ${symbol}`;
  // Yang ditahan: saham untuk Jual yang diterima, dana dari server untuk Beli.
  let held = formatRupiah(state.order?.reservedCash ?? null);
  if (isSell) held = state.result === 'accepted' ? texts.lotsValue(lots) : null;
  const { instrumentId } = intent.order;
  const backToStock = () => leaveFlow(navigation, ORDER_FLOW, { name: 'StockDetail', params: { instrumentId, symbol } });
  useHardwareBack(backToStock);
  // 'blocked' membahas order SEBELUMNYA; formulir di bawahnya milik order lain, jadi dibuka formulir baru.
  const editOrder = () => {
    const form = { name: 'OrderForm', params: { side, instrumentId, symbol } };
    if (route.params.result === 'blocked') leaveFlow(navigation, ORDER_FLOW, form);
    else navigation.popTo(form.name, form.params);
  };

  let hero;
  if (state.result === 'accepted' && state.order?.status === 'UNKNOWN') {
    hero = (
      <ResultHero
        tone="confirming"
        centered
        figure={headline}
        title={texts.unknownOrderTitle}
        body={texts.unknownOrderBody}
        badge={<OrderStatusBadge status="UNKNOWN" />}
      />
    );
  } else if (state.result === 'accepted') {
    const body =
      state.order?.status === 'QUEUED' && state.order?.sessionDate
        ? texts.acceptedQueuedBody(formatShortDate(state.order.sessionDate))
        : isSell
          ? texts.acceptedSellBody
          : texts.acceptedBody;
    hero = (
      <ResultHero
        tone="success"
        centered
        figure={headline}
        title={texts.acceptedTitle}
        body={body}
        badge={<OrderStatusBadge status={state.order?.status} />}
      />
    );
  } else if (state.result === 'rejected') {
    const body = state.error?.code === 'PAPER_RUN_CLOSED' ? texts.runClosedNote : orderErrorMessage(state.error, hidden);
    hero = (
      <ResultHero
        tone="failed"
        centered
        title={texts.rejectedTitle}
        body={body}
        badge={<ToneBadge tone="failed" label={texts.rejectedBadge} />}
      />
    );
  } else {
    hero = (
      <ResultHero
        tone="confirming"
        centered
        title={state.result === 'blocked' ? texts.blockedTitle : texts.confirmingTitle}
        body={state.result === 'blocked' ? texts.blockedBody : texts.confirmingBody}
        badge={<ToneBadge tone="confirming" label={texts.confirmingBadge} />}
        isWaiting={misses < POLL_LIMIT}
      />
    );
  }

  let actions;
  if (state.result === 'accepted' && isSell) {
    actions = (
      <>
        <Button title={texts.allOrdersButton} onPress={toOrders} />
        <Button
          variant="secondary"
          title={texts.backToPortfolio}
          onPress={() => navigation.popTo('Main', { screen: 'Invest', params: { tab: 'portfolio' } })}
        />
      </>
    );
  } else if (state.result === 'accepted') {
    actions = (
      <>
        {state.order?.orderId ? (
          <Button
            title={texts.viewOrder}
            onPress={() =>
              leaveFlow(navigation, ORDER_FLOW, { name: 'OrderDetail', params: { orderId: state.order.orderId } })
            }
          />
        ) : null}
        <Button variant="secondary" title={texts.backToStock(symbol)} onPress={backToStock} />
      </>
    );
  } else if (state.result === 'rejected') {
    actions = (
      <>
        <Button title={texts.editOrder} onPress={editOrder} />
        <Button variant="secondary" title={texts.backToStock(symbol)} onPress={backToStock} />
      </>
    );
  } else {
    actions = (
      <>
        <Button variant="secondary" title={texts.checkNow} onPress={check} loading={isBusy} />
        {misses >= RESEND_AFTER ? (
          <>
            <Button variant="link" title={texts.resendSame} onPress={resend} disabled={isBusy} />
            <Button variant="link" title={texts.allOrdersButton} onPress={toOrders} />
            <Button variant="link" title={texts.letGo} onPress={askLetGo} disabled={isBusy} />
          </>
        ) : null}
      </>
    );
  }

  return (
    <Screen
      header={
        <AppHeader title={texts.resultTitle} onBack={backToStock} backIcon="x" backLabel={texts.close} rightAction={held && !isSell ? eye : undefined} />
      }
      fullWidth
      noBottomInset
      footer={
        <BottomActionBar stacked reason={isUncertain && misses >= RESEND_AFTER ? texts.resendNote : null}>
          {actions}
        </BottomActionBar>
      }
    >
      {hero}
      <OrderResultDetails
        side={side}
        symbol={symbol}
        name={intent.name ?? null}
        orderId={state.order?.orderId ?? null}
        limitPrice={limitPrice}
        quantity={quantity}
        lotSize={lotSize}
        held={held}
        hidden={hidden}
        sentAt={sentIso ? formatTimeWib(sentIso) : null}
        checking={isUncertain ? (misses >= POLL_LIMIT ? texts.checkingManual : texts.checkingAuto) : null}
      />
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
  reference: {
    paddingBottom: space.s24,
    paddingHorizontal: cardMargin,
  },
});
