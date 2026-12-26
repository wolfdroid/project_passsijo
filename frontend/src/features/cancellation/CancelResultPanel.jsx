import { useEffect, useId, useRef } from 'react';
import { Button, DetailRow, StatusBadge } from '../../components/index.js';
import { formatFilledOf, formatOrderNumber, formatQuantity, remainingQuantity } from '../orders/orderFormat.js';
import { describeOrderStatus } from '../orders/orderStatus.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { CANCEL_MESSAGES } from './messages.js';


const sideOf = (t, side) => (side === 'BUY' || side === 'SELL' ? t(`side.${side}`) : side);

/** The reasons a result is not certain; the words are messages.js `uncertain.<REASON>`. */
const UNCERTAIN = Object.freeze(['NETWORK', 'TIMEOUT', 'ABORTED', 'UNREADABLE_RESPONSE', 'OUTCOME_UNCONFIRMED', 'IN_PROGRESS', 'UNRECOGNIZED', 'RECEIPT_NOT_FOUND', 'RECEIPT_UNREADABLE', 'RECEIPT_ORDER_MISSING', 'RECEIPT_ORDER_MISMATCH', 'RECEIPT_ORDER_CONTRADICTS', 'RECOVERY_AUTH_REQUIRED', 'SERVER_UNAVAILABLE']);

/** The reasons a cancellation was refused; the words are messages.js `rejected.<CATEGORY>`. */
const REJECTED = Object.freeze(['ALREADY_FINAL', 'STALE_VERSION', 'KEY_CONFLICT', 'NOT_FOUND', 'INPUT', 'UNAVAILABLE_NOW', 'NOT_SENT']);

/** What the order itself said when it was read without a receipt: shown as a fact about the order, never as the result of this request. */
function observationText(observation, t, language) {
  const status = describeOrderStatus(observation.status, language).label;
  return t('observation', { status, version: Number.isSafeInteger(observation.version) ? t('observationVersion', { version: observation.version }) : '' });
}

/** The figures of a cancelled order exactly as the server gave them (the answer of the cancel, or the order read again); a figure it did not give is not shown. Nothing about money. */
function CanceledRows({ order, lotSize }) {
  const t = useT(CANCEL_MESSAGES);
  const language = useLanguage();
  const status = describeOrderStatus(order.status, language);
  const filledOf = order.filledQuantity === null ? null : formatFilledOf(order.filledQuantity, order.quantity, lotSize, language);
  return (
    <>
      <DetailRow label={t('row.number')}>{formatOrderNumber(order.orderId)}</DetailRow>
      <DetailRow label={t('row.order')}>{sideOf(t, order.side)} {order.symbol}</DetailRow>
      <DetailRow label={t('status')}><StatusBadge tone={status.tone} className="text-label">{status.label}</StatusBadge></DetailRow>
      {filledOf !== null ? <DetailRow label={t('row.filled')}>{filledOf}</DetailRow> : null}
      {order.version !== null ? <DetailRow label={t('row.version')}>{order.version}</DetailRow> : null}
    </>
  );
}

/** What was asked, as the cancel request states it (the order number only: the quantity and price of the order are not part of the request). */
function AskedRows({ request, label }) {
  const t = useT(CANCEL_MESSAGES);
  if (!request) return null;
  return <DetailRow label={t('row.asked')}>{formatOrderNumber(request.orderId)}{label ? `, ${label}` : ''}</DetailRow>;
}

/** The sentence of a cancelled order: what was cancelled and that the fills stay, from the order the server answered with. No money, no settlement, no claim about fees. */
function canceledSentence(order, lotSize, t, language) {
  const left = remainingQuantity(order.filledQuantity, order.quantity);
  if (order.filledQuantity === null || left === null) return t('canceled.plain');
  if (order.filledQuantity > 0 && left > 0) return t('canceled.partly', { left: formatQuantity(left, lotSize, language), filled: formatQuantity(order.filledQuantity, lotSize, language) });
  if (order.filledQuantity === 0) return t('canceled.none');
  return t('canceled.plain');
}

/**
 * What became of a cancellation (organism; FigCraft s40 "Detail order 1042 · Sisa dibatalkan", and the states the design does not have), Batch 15b. It draws the state it is given (cancelController.getState()) and calls the callbacks it is given;
 * it has no request, no store, no router, no clock, no key and no arithmetic on money. It is NOT shown anywhere in the customer application: there is no customer result route. It exists for tests and for the development preview.
 *
 * Words it keeps to:
 *  - CANCELED says the order (or its remainder) was cancelled, from the order the server answered with, and that what was already filled stays. It says nothing about money released, settlement or fees (the contract has no such figure: CAN-05).
 *  - REJECTED says the cancellation was not processed, only for a refusal the contract establishes, and for STALE_VERSION offers "Periksa order lagi" (a read, then a new confirmation: never an automatic second cancel).
 *  - OUTCOME_UNCERTAIN says the result "belum dapat dipastikan": not cancelled, not still active. What the order itself says, when it was read without a receipt, is shown as a fact about the order and not as the result. Its one action is "Periksa status".
 *  - AUTH_REQUIRED says the sign-in ended before the cancellation was processed. `unavailable` (the attempt is gone, for example after the session changed) says the status can not be checked from here and points to the order list: no key is made.
 *
 * Accessibility: the heading takes keyboard focus when the panel appears or its state changes (the control the user pressed is gone, so focus would otherwise fall back to the page); the one exception is the step between OUTCOME_UNCERTAIN and RECOVERING,
 * where the check button stays and keeps the focus. ONE live region (`role=status`, atomic) holds the message and what changes when a check ends. While RECOVERING the check button is `aria-disabled` and `aria-busy`, NOT `disabled`, and its click does nothing.
 * Every state is told in words: no meaning rests on colour alone.
 *
 * @param {object} props
 * @param {{ status: string, attempt: object | null, outcome: object | null, recoveries?: number } | null} props.cancellation
 * @param {boolean} [props.unavailable] the attempt of this context is gone (see cancelController `lostOnSessionChange`)
 * @param {boolean} [props.canRetry] whether the SAME intent may be sent again (the model says: a request that never left, a 503 or a temporary refusal that made nothing, a 401)
 * @param {string} [props.label] the symbol the order is for ("BNSA")
 * @param {number | null} [props.lotSize]
 * @param {() => void} [props.onRecover] "Periksa status"
 * @param {() => void} [props.onRetry] "Coba lagi" (same intent)
 * @param {() => void} [props.onReview] "Periksa order lagi" (reads the order again, then asks for a new confirmation)
 * @param {() => void} [props.onClose] "Kembali"
 * @param {() => void} [props.onOpenOrders] "Buka Daftar order"
 * @param {string} [props.titleId] the id of the heading, for a dialog that is named by it (ModalFrame)
 */
export function CancelResultPanel({ cancellation, unavailable = false, canRetry = false, label = '', lotSize = null, onRecover, onRetry, onReview, onClose, onOpenOrders, titleId }) {
  const t = useT(CANCEL_MESSAGES);
  const language = useLanguage();
  const id = useId();
  const heading = useRef(null);
  const previous = useRef(null);
  const status = unavailable ? 'UNAVAILABLE' : cancellation?.status ?? 'IDLE';
  const outcome = cancellation?.outcome ?? null;
  const request = cancellation?.attempt?.request ?? null;

  useEffect(() => {
    const before = previous.current;
    previous.current = status;
    const staysOnButton = (before === 'OUTCOME_UNCERTAIN' && status === 'RECOVERING') || (before === 'RECOVERING' && status === 'OUTCOME_UNCERTAIN');
    if (!staysOnButton) heading.current?.focus();
  }, [status]);

  const back = <Button variant="secondary" onClick={onClose}>{label ? t('backTo', { to: label }) : t('back')}</Button>;

  let title;
  let message;
  let detail = null; // inside the live region: what changes when a check ends, so a screen reader hears each new result
  let body = null;
  let actions;
  let warning = null;
  let note = null; // a neutral pointer, not a warning

  if (status === 'CANCELED' && outcome?.order) {
    title = t('done.title');
    message = canceledSentence(outcome.order, lotSize, t, language);
    detail = (
      <>
        {outcome.recovered ? <span className="block">{t('recovered')}</span> : null}
        {outcome.replayed ? <span className="block">{t('done.replayed')}</span> : null}
      </>
    );
    body = <dl className="flex flex-col gap-3 rounded-md bg-bg px-4 py-3 text-body"><CanceledRows order={outcome.order} lotSize={lotSize} /></dl>;
    note = t('done.note');
    actions = back;
  } else if (status === 'OUTCOME_UNCERTAIN') {
    title = t('unsure.title');
    message = t('unsure.text');
    detail = (
      <>
        <span className="block">{t(`uncertain.${UNCERTAIN.includes(outcome?.reason) ? outcome.reason : 'UNRECOGNIZED'}`)}</span>
        {outcome?.observation ? <span className="block">{observationText(outcome.observation, t, language)}</span> : null}
        {outcome?.retryAfterSeconds ? <span className="block">{t('wait', { count: outcome.retryAfterSeconds })}</span> : null}
        {outcome?.recoveryAttempts ? <span className="block">{t('checked', { count: outcome.recoveryAttempts })}</span> : null}
      </>
    );
    body = <dl className="flex flex-col gap-3 rounded-md bg-bg px-4 py-3 text-body"><AskedRows request={request} label={label} /></dl>;
    warning = t('unsure.warning');
    actions = (
      <>
        {back}
        <Button onClick={onRecover} aria-describedby={`${id}-warning`}>{t('check')}</Button>
      </>
    );
  } else if (status === 'RECOVERING') {
    title = t('checking.title');
    message = t('checking.text');
    body = <dl className="flex flex-col gap-3 rounded-md bg-bg px-4 py-3 text-body"><AskedRows request={request} label={label} /></dl>;
    actions = (
      <>
        {back}
        <Button aria-disabled="true" aria-busy="true" className="!bg-action-disabled !text-ink-2 cursor-progress hover:!bg-action-disabled">{t('checkingButton')}</Button>
      </>
    );
  } else if (status === 'CANCELLING') {
    title = t('sending.title');
    message = t('sending.text');
    body = <dl className="flex flex-col gap-3 rounded-md bg-bg px-4 py-3 text-body"><AskedRows request={request} label={label} /></dl>;
    actions = <Button aria-disabled="true" aria-busy="true" className="!bg-action-disabled !text-ink-2 cursor-progress hover:!bg-action-disabled">{t('cancelling')}</Button>;
  } else if (status === 'REJECTED') {
    title = t('rejected.title');
    message = t(REJECTED.includes(outcome?.category) ? `rejected.${outcome.category}` : 'rejected.other') + (outcome?.recovered ? t('recheck') : '');
    body = <dl className="flex flex-col gap-3 rounded-md bg-bg px-4 py-3 text-body"><AskedRows request={request} label={label} /></dl>;
    actions = (
      <>
        {back}
        {outcome?.category === 'STALE_VERSION' ? <Button onClick={onReview}>{t('review')}</Button> : null}
        {canRetry ? <Button onClick={onRetry}>{t('retry')}</Button> : null}
      </>
    );
  } else if (status === 'AUTH_REQUIRED') {
    title = t('login');
    message = t('login.text');
    actions = (
      <>
        {back}
        {canRetry ? <Button onClick={onRetry}>{t('retry')}</Button> : null}
      </>
    );
  } else if (status === 'UNAVAILABLE') {
    title = t('lost.title');
    message = t('lost.text');
    warning = t('lost.warning');
    actions = (
      <>
        {back}
        <Button onClick={onOpenOrders}>{t('openOrders')}</Button>
      </>
    );
  } else {
    return null; // IDLE, CONFIRMING (the dialog draws that), or a CANCELED state without an order: nothing to say
  }

  return (
    <section aria-labelledby={titleId ?? `${id}-title`} aria-busy={status === 'RECOVERING' || status === 'CANCELLING' ? 'true' : undefined} className="flex w-full min-w-0 flex-col gap-4">
      <h2 ref={heading} id={titleId ?? `${id}-title`} tabIndex={-1} className="text-section text-ink outline-none">{title}</h2>
      <div role="status" aria-atomic="true" className="flex flex-col gap-1 text-body text-ink-2">
        <span className="block">{message}</span>
        {detail}
      </div>
      {body}
      {note ? <p className="text-label text-ink-2">{note}</p> : null}
      {warning ? <p id={`${id}-warning`} className="rounded-md bg-warning-soft px-4 py-3 text-label text-warning">{warning}</p> : null}
      <div className="flex flex-wrap justify-end gap-3">{actions}</div>
    </section>
  );
}
