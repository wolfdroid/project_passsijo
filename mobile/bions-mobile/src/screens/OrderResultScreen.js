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
import { confirmOutcome, submitOrder } from '../services/orderSubmission';
import { useAccountStore } from '../store/useAccountStore';
import { colors, space } from '../theme';
import { formatShortDate, formatTimeWib } from '../utils/datetime';
import { orderErrorMessage, plainError } from '../utils/errors';
import { formatInteger, formatRupiah } from '../utils/money';
import { texts } from '../utils/texts';

/** Pemeriksaan otomatis GET /requests/{key}: tiap 5 detik, paling lama 2 menit, lalu manual. */
const POLL_MS = 5000;
const POLL_LIMIT = 24;
/** Tombol kirim ulang (key sama) baru muncul setelah beberapa kali server belum punya hasil. */
const RESEND_AFTER = 3;

/**
 * Hasil order (frame I9/I12c diterima, S7 ditolak, S8b memastikan hasil; guide §12.3).
 * Jual (I12c): isi "Saham ditahan" dan aksi "Lihat semua order" / "Kembali ke portofolio".
 * Params: { result: 'accepted'|'rejected'|'uncertain'|'blocked', intent, order?, error? }.
 * `intent` = niat yang dikirim { order, symbol, name, lotSize, idempotencyKey?, sentAt?, userId? }.
 *
 * @returns {JSX.Element}
 */
export default function OrderResultScreen({ navigation, route }) {
  const { intent } = route.params;
  const [state, setState] = useState({
    result: route.params.result,
    order: route.params.order ?? null,
    error: route.params.error ?? null,
  });
  const [misses, setMisses] = useState(0);
  const [isBusy, setBusy] = useState(false);
  const isChecking = useRef(false);
  const reloadAccount = useAccountStore((s) => s.load);

  const isUncertain = state.result === 'uncertain' || state.result === 'blocked';

  const check = useCallback(async () => {
    if (isChecking.current) return;
    isChecking.current = true;
    setBusy(true);
    try {
      const outcome = await confirmOutcome(intent);
      if (outcome.kind === 'accepted') setState({ result: 'accepted', order: outcome.order, error: null });
      else if (outcome.kind === 'rejected')
        setState({ result: 'rejected', order: null, error: plainError(outcome.error) });
      else setMisses((count) => count + 1);
    } finally {
      isChecking.current = false;
      setBusy(false);
    }
  }, [intent]);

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
  const resend = async () => {
    setBusy(true);
    try {
      const outcome = await submitOrder(intent);
      if (outcome.kind === 'accepted') setState({ result: 'accepted', order: outcome.order, error: null });
      else if (outcome.kind === 'rejected')
        setState({ result: 'rejected', order: null, error: plainError(outcome.error) });
      else if (outcome.kind === 'retryable') Alert.alert(texts.sendFailedTitle, orderErrorMessage(outcome.error));
      else setMisses(0);
    } finally {
      setBusy(false);
    }
  };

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
  const backToStock = () => navigation.popTo('StockDetail', { instrumentId: intent.order.instrumentId, symbol });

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
    const body = state.error?.code === 'PAPER_RUN_CLOSED' ? texts.runClosedNote : orderErrorMessage(state.error);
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
      />
    );
  }

  let actions;
  if (state.result === 'accepted' && isSell) {
    actions = (
      <>
        <Button
          variant="buy"
          title={texts.allOrdersButton}
          onPress={() => navigation.popTo('Main', { screen: 'Invest', params: { tab: 'orders', filter: 'all' } })}
        />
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
            variant="buy"
            title={texts.viewOrder}
            onPress={() => navigation.replace('OrderDetail', { orderId: state.order.orderId })}
          />
        ) : null}
        <Button variant="secondary" title={texts.backToStock(symbol)} onPress={backToStock} />
      </>
    );
  } else if (state.result === 'rejected') {
    actions = (
      <>
        <Button variant="buy" title={texts.editOrder} onPress={() => navigation.goBack()} />
        <Button variant="secondary" title={texts.backToStock(symbol)} onPress={backToStock} />
      </>
    );
  } else {
    actions = (
      <>
        <Button variant="secondary" title={texts.checkNow} onPress={check} loading={isBusy} />
        {misses >= RESEND_AFTER ? (
          <Button variant="link" title={texts.resendSame} onPress={resend} disabled={isBusy} />
        ) : null}
      </>
    );
  }

  return (
    <Screen
      header={<AppHeader title={texts.resultTitle} onBack={backToStock} backIcon="x" backLabel={texts.close} />}
      fullWidth
      noBottomInset
      background={colors.canvas}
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
        sentAt={sentIso ? formatTimeWib(sentIso) : null}
        checking={isUncertain ? (misses >= POLL_LIMIT ? texts.checkingManual : texts.checkingAuto) : null}
      />
      {state.error?.requestId ? (
        <View style={styles.reference}>
          <AppText variant="caption" color={colors.textSubtle}>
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
    paddingHorizontal: space.s20,
  },
});
