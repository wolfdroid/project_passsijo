import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Button from '../components/atoms/Button';
import AppHeader from '../components/molecules/AppHeader';
import BottomActionBar from '../components/molecules/BottomActionBar';
import InlineError from '../components/molecules/InlineError';
import LastPriceBox from '../components/molecules/LastPriceBox';
import Notice from '../components/molecules/Notice';
import OrderEntryCard from '../components/molecules/OrderEntryCard';
import OrderSummary from '../components/molecules/OrderSummary';
import Screen from '../components/molecules/Screen';
import SideSwitch from '../components/molecules/SideSwitch';
import { useBalanceVisibility } from '../hooks/useBalanceVisibility';
import { useFocusReload } from '../hooks/useFocusReload';
import { useCash, useSessionLimits, useTodayBar } from '../hooks/useOrderData';
import { useInstrument, usePosition, useQuote, useTodaySession } from '../hooks/useStockData';
import { texts } from '../i18n/texts';
import { useAccountStore } from '../store/useAccountStore';
import { space, useLanguage } from '../theme';
import { orderIssueMessage } from '../utils/errors';
import { formatShortDate } from '../utils/datetime';
import { isPriceDelayed, jakartaDate } from '../utils/market';
import { formatInteger, formatPrice, toCents } from '../utils/money';
import { LOT_SIZE } from '../utils/orders';
import {
  checkOrder,
  LOTS_MAX_DIGITS,
  maxLots,
  onlyDigits,
  PRICE_MAX_DIGITS,
  stepLots,
  stepPrice,
} from '../utils/orderValidation';

/** Isu nilai order yang juga mewarnai "Nilai order" di ringkasan (frame S6). */
const VALUE_ISSUES = ['ORDER_VALUE_TOO_LARGE', 'INSUFFICIENT_BUYING_POWER', 'INSUFFICIENT_SHARES'];

/**
 * Form order beli dan jual (frame I5, I5b, I12a, S6; guide §12.2, §13.1). Hanya LIMIT + DAY.
 * Isian disimpan sebagai string; validasi adalah derived state dan hanya UX: server yang menentukan.
 * Tinjau memakai GET /orders/estimate; form ini tidak mengirim apa pun ke server.
 *
 * Params: { instrumentId, symbol, side?: 'BUY'|'SELL' }. Segmen Beli | Jual mengganti `side` lewat
 * setParams; harga dan lot yang sudah diisi tetap. Jual dibatasi `sellableQuantity` (saham yang dimiliki dan tidak ditahan).
 *
 * @returns {JSX.Element}
 */
export default function OrderFormScreen({ navigation, route }) {
  useLanguage();
  const { instrumentId, symbol } = route.params;
  const side = route.params.side === 'SELL' ? 'SELL' : 'BUY';
  const isSell = side === 'SELL';
  const accountId = useAccountStore((s) => s.activeAccountId);
  const paperRunId = useAccountStore((s) => s.activePaperRunId);

  // Kembali dari layar lain (mis. Tinjau) memuat ulang harga, batas, dan daya beli.
  const reloadKey = useFocusReload();
  const instrument = useInstrument(instrumentId);
  const quote = useQuote(instrumentId, reloadKey);
  const todayBar = useTodayBar(instrumentId, reloadKey);
  const session = useTodaySession();
  const cash = useCash(accountId, reloadKey);
  const holding = usePosition(accountId, instrumentId, reloadKey);
  const { hidden, eye } = useBalanceVisibility();

  const [priceDigits, setPriceDigits] = useState('');
  const [lotsDigits, setLotsDigits] = useState('');
  const [touched, setTouched] = useState({ price: false, lots: false });

  const stock = instrument.data;
  const lastQuote = quote.data;
  const lastPrice = lastQuote?.lastPrice ?? null;

  // Isi awal harga limit = harga terakhir, sekali saja dan hanya bila pengguna belum mengubahnya.
  useEffect(() => {
    const cents = toCents(lastPrice);
    if (touched.price || priceDigits || cents === null || cents <= 0n) return;
    setPriceDigits(String(cents / 100n));
  }, [lastPrice, touched.price, priceDigits]);

  const lotSize = stock?.lotSize ?? LOT_SIZE;
  const limits = useSessionLimits(
    {
      accountId,
      paperRunId,
      instrumentId,
      side,
      lotSize: stock?.lotSize,
      lastPrice,
      todayBar: todayBar.data,
      bars: todayBar,
      session,
    },
    reloadKey,
  );
  // Jual: tanpa posisi berarti 0 lembar bisa dijual; selama posisi belum dimuat, batas dicek server.
  const sellableQuantity = holding.updatedAt != null ? (holding.data?.position.sellableQuantity ?? 0) : null;
  const check = checkOrder({
    side,
    sellableQuantity,
    priceDigits,
    lotsDigits,
    lotSize,
    stepRules: stock?.priceStepRules,
    limits,
    buyingPower: cash.data?.buyingPower ?? null,
  });

  const showPriceIssue = check.priceIssue && (check.priceIssue.code !== 'PRICE_REQUIRED' || touched.price);
  const showLotsIssue = check.lotsIssue && (check.lotsIssue.code !== 'LOTS_REQUIRED' || touched.lots);
  const isSuspended = stock?.status === 'SUSPENDED' || lastQuote?.tradingStatus === 'SUSPENDED';
  const isHalted = lastQuote?.tradingStatus === 'HALTED';
  const isQuoteOld = isPriceDelayed(lastQuote, session.data) || (Boolean(quote.error) && Boolean(lastQuote));

  let blockedReason = null;
  if (!stock) blockedReason = texts.loadingRulesReason;
  else if (showPriceIssue || showLotsIssue) blockedReason = texts.fixFieldsReason;
  else if (!check.isValid) blockedReason = texts.fillFieldsReason;

  const range = limits
    ? texts.priceRangeFor(
      limits.sessionDate === jakartaDate() ? null : formatShortDate(limits.sessionDate),
      texts.rulePriceLimitValue(
        formatPrice(limits.lower, { cents: false }),
        formatPrice(limits.upper, { cents: false }),
      ),
    )
    : null;
  const tickText = check.tick ? formatPrice(check.tick, { cents: false }) : null;
  const maxLotsDigits = maxLots({
    side,
    priceDigits,
    lotSize,
    buyingPower: cash.data?.buyingPower ?? null,
    sellableQuantity,
  });

  const changePrice = (text) => {
    setTouched((t) => ({ ...t, price: true }));
    setPriceDigits(onlyDigits(text, PRICE_MAX_DIGITS));
  };
  const changeLots = (text) => {
    setTouched((t) => ({ ...t, lots: true }));
    setLotsDigits(onlyDigits(text, LOTS_MAX_DIGITS));
  };

  const sellableText =
    sellableQuantity === null ? null : texts.sellableValue(formatInteger(Math.floor(sellableQuantity / lotSize)));

  const header = (
    <AppHeader
      title={texts.orderTitle(side, stock?.symbol ?? symbol)}
      onBack={() => navigation.goBack()}
      backIcon="x"
      backLabel={texts.close}
      rightAction={eye}
    />
  );

  if (!stock && instrument.error) {
    return (
      <Screen header={header} contentTop={16}>
        <InlineError title={texts.stockErrorTitle} error={instrument.error} onRetry={instrument.refetch} />
      </Screen>
    );
  }

  return (
    <Screen
      header={header}
      noBottomInset
      contentTop={space.s12}
      footer={
        <BottomActionBar reason={blockedReason}>
          <Button
            flex
            variant="primary"
            title={isSell ? texts.reviewSell : texts.reviewBuy}
            disabled={Boolean(blockedReason)}
            onPress={() =>
              navigation.navigate('ReviewOrder', {
                side,
                instrumentId,
                symbol: stock?.symbol ?? symbol,
                name: stock?.name ?? null,
                quantity: check.quantity,
                limitPrice: check.limitPrice,
                lotSize,
              })
            }
          />
        </BottomActionBar>
      }
    >
      <View style={styles.group}>
        <SideSwitch value={side} onChange={(next) => navigation.setParams({ side: next })} />
        {isSuspended ? <Notice kind="warning" title={texts.suspendedTitle} body={texts.suspendedBody} /> : null}
        {!isSuspended && isHalted ? <Notice kind="warning" title={texts.haltedTitle} body={texts.haltedBody} /> : null}

        <LastPriceBox
          lastPrice={lastPrice}
          observedAt={lastQuote?.observedAt ?? null}
          isLoading={!lastQuote && quote.isLoading}
          isOld={isQuoteOld}
        />

        <OrderEntryCard
          side={side}
          priceDigits={priceDigits}
          lotsDigits={lotsDigits}
          lotSize={lotSize}
          lastPrice={lastPrice}
          maxLots={maxLotsDigits}
          hidden={hidden}
          tickText={tickText}
          range={range}
          priceError={showPriceIssue ? orderIssueMessage(check.priceIssue) : null}
          lotsError={showLotsIssue ? orderIssueMessage(check.lotsIssue, hidden) : null}
          onChangePrice={changePrice}
          onStepPrice={(direction) => changePrice(stepPrice(stock?.priceStepRules, priceDigits, direction))}
          onChangeLots={changeLots}
          onStepLots={(direction) => changeLots(stepLots(lotsDigits, direction))}
        />

        {!isSell && cash.error && !cash.data ? (
          <InlineError title={texts.cashErrorTitle} error={cash.error} onRetry={cash.refetch} />
        ) : null}
        {isSell && holding.error && !holding.data ? (
          <InlineError title={texts.positionErrorTitle} error={holding.error} onRetry={holding.refetch} />
        ) : null}

        <OrderSummary
          side={side}
          sellableText={sellableText}
          buyingPower={cash.data?.buyingPower ?? null}
          isLoading={isSell ? holding.updatedAt == null && holding.isLoading : !cash.data && cash.isLoading}
          value={check.value}
          hidden={hidden}
          isOverLimit={Boolean(check.lotsIssue && VALUE_ISSUES.includes(check.lotsIssue.code))}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  /** Jarak antarbagian form 16 (frame I5 memakai 8; dilonggarkan atas masukan pemilik, 17 Des). */
  group: {
    gap: space.s16,
  },
});
