import { useId } from 'react';
import { Button, ChangeMark, MoneyText, PendingDots, StatusBadge, Timestamp } from '../../components/index.js';
import { describeOrderStatus } from '../orders/orderStatus.js';
import { TicketRow } from './TicketRow.jsx';
import { useLanguage, useT } from '../../i18n/index.js';
import { TICKET_MESSAGES } from './messages.js';


const UNCERTAIN = Object.freeze(['NETWORK', 'TIMEOUT', 'ABORTED', 'UNREADABLE_RESPONSE', 'OUTCOME_UNCONFIRMED', 'IN_PROGRESS', 'UNRECOGNIZED', 'PAGE_RELOADED', 'RESEND_NOT_SENT', 'RECEIPT_NOT_FOUND', 'RECEIPT_UNREADABLE', 'RECEIPT_ORDER_MISSING', 'RECEIPT_ORDER_MISMATCH', 'RECOVERY_AUTH_REQUIRED', 'SERVER_UNAVAILABLE']);
const REJECTED = Object.freeze(['INPUT', 'CONTEXT', 'FUNDS', 'KEY_CONFLICT', 'TRADING', 'UNAVAILABLE_NOW', 'NOT_SENT']);
const sideWord = (t, side) => t(side === 'SELL' ? 'side.SELL' : 'side.BUY');

/** What the attempt asked for, as the request states it (shares, not lots: no lot size is divided here) and nothing computed. */
function RequestRows({ request, label }) {
  const t = useT(TICKET_MESSAGES);
  if (!request) return null;
  return (
    <>
      <TicketRow label={t('result.order')}>{sideWord(t, request.side)} {label}</TicketRow>
      <TicketRow label={t('row.quantity')}>{t('result.quantityAt', { count: request.quantity })} <MoneyText value={request.limitPrice} /></TicketRow>
    </>
  );
}

/** The figures of an accepted order exactly as the server gave them; a figure it did not give is not shown. */
function AcceptedRows({ order, label }) {
  const t = useT(TICKET_MESSAGES);
  const status = describeOrderStatus(order.status, useLanguage());
  return (
    <>
      <TicketRow label={t('result.number')}>{order.orderId}</TicketRow>
      <TicketRow label={t('result.order')}>{sideWord(t, order.side)} {label}</TicketRow>
      <TicketRow label={t('row.quantity')}>{t('result.quantityAt', { count: order.quantity })} <MoneyText value={order.limitPrice} /></TicketRow>
      <TicketRow label={t('result.status')}><StatusBadge tone={status.tone} className="text-label">{status.label}</StatusBadge></TicketRow>
      {order.side === 'BUY' && order.reservedCash !== null && order.reservedCash !== undefined ? <TicketRow label={t('result.cashHeld')}><MoneyText value={order.reservedCash} /></TicketRow> : null}
      {order.side === 'SELL' && order.reservedQuantity !== null && order.reservedQuantity !== undefined ? <TicketRow label={t('result.sharesHeld')}>{t('shares', { count: order.reservedQuantity })}</TicketRow> : null}
      {order.estimatedFees !== null && order.estimatedFees !== undefined ? <TicketRow label={t('result.fees')}><MoneyText value={order.estimatedFees} /></TicketRow> : null}
      {order.expiresAt ? <TicketRow label={t('result.validUntil')}><Timestamp value={order.expiresAt} /></TicketRow> : null}
    </>
  );
}

/**
 * What became of an order submission (organism; FigCraft s19 "Order diterima", s37 "Order jual diterima", s38 "Hasil order belum pasti"), Batch 14c. It draws the state it is given (submissionController.getState()) and calls the callbacks it is
 * given; it has no request, no store, no router, no clock, no key and no arithmetic. OrderDialogs.jsx shows it in the dialog frame.
 *
 * Words it keeps to:
 *  - SUBMITTING says the order is on its way; leaving does not stop it.
 *  - ACCEPTED says "Order diterima untuk diproses" and that this is not yet filled: received, not executed and not settled. It shows the reservation figures only as "menurut server" and only when the server gave them.
 *  - OUTCOME_UNCERTAIN says the status "belum dapat dipastikan", never "gagal", and tells the user not to send the same order again; its first action is "Periksa status" (a check of the receipt, never a new order).
 *    When a check found no receipt, the SAME order may be sent again ("Kirim ulang order ini": same key, so at most one order). After a check the customer may also let go of it ("Lepaskan catatan").
 *  - REJECTED says no order was made, only for a rejection the contract establishes. AUTH_REQUIRED says the sign-in ended before anything was made.
 *  - `unavailable` (the attempt is gone, for example after the session changed) says the status can not be checked from here and sends the user to the order list: no key is made, no order is re-sent.
 *
 * Movement (motion guide M14, §4): three dots beside "Mengirim…" and "Memeriksa…" that stop by themselves, and one mark that fades when the server's receipt arrives while the panel is open. An unsure result moves nothing.
 *
 * Accessibility (Batch 14d): ONE live region (`role=status`, atomic) holds the message and what changes when a check ends (the reason, the wait the server asked for, the number of checks), so each new result is announced once and nothing else repeats. While
 * RECOVERING the check button is `aria-disabled` and `aria-busy`, NOT `disabled`: a disabled button drops keyboard focus, and the user would lose their place when the check starts. Its click does nothing then.
 *
 * @param {object} props
 * @param {{ status: string, attempt: object | null, outcome: object | null, recoveries?: number } | null} props.submission
 * @param {boolean} [props.unavailable] the attempt of this context is gone (see submissionController `lostOnSessionChange`)
 * @param {boolean} [props.canRetry] whether the SAME intent may be sent again (the model says: a request that never left, a 503 that made nothing, a 401)
 * @param {string} [props.label] the symbol the order is for ("BNSA")
 * @param {string} [props.backTo] the symbol of the page behind, for "Kembali ke ..." (default: `label`)
 * @param {string} [props.titleId] id for the heading, when something outside is named by it (the dialog)
 * @param {() => void} [props.onAbandon] "Lepaskan catatan"; without it the panel does not offer it
 * @param {() => void} [props.onRecover] "Periksa status"
 * @param {() => void} [props.onRetry] "Coba lagi" (same intent)
 * @param {() => void} [props.onClose] "Kembali ke ..."
 * @param {(orderId: number) => void} [props.onOpenOrder] "Lihat detail order"
 * @param {() => void} [props.onOpenOrders] "Buka Daftar order"
 */
export function SubmissionResultPanel({ submission, unavailable = false, canRetry = false, label = '', backTo = label, titleId, onRecover, onRetry, onAbandon, onClose, onOpenOrder, onOpenOrders }) {
  const t = useT(TICKET_MESSAGES);
  const id = useId();
  const headingId = titleId ?? `${id}-title`;
  const status = unavailable ? 'UNAVAILABLE' : submission?.status ?? 'IDLE';
  const outcome = submission?.outcome ?? null;
  const request = submission?.attempt?.request ?? null;
  const unprotected = submission?.attempt?.reloadProtected === false; // Batch 17b-PM: the note that lets a reload find this order again could not be kept in this tab
  const back = <Button variant="secondary" onClick={onClose}>{backTo ? t('result.backTo', { to: backTo }) : t('result.back')}</Button>;

  let title;
  let message;
  let detail = null; // inside the live region: what changes when a check ends, so a screen reader hears each new result
  let body = null;
  let actions;
  let warning = null;
  let release = null;

  if (status === 'SUBMITTING') {
    title = t('result.sending');
    message = unprotected ? `${t('result.sendingText')} ${t('unprotected')}` : t('result.sendingText');
    body = <dl className="flex flex-col gap-3 rounded-md bg-bg px-4 py-3 text-body"><RequestRows request={request} label={label} /></dl>;
    actions = back;
  } else if (status === 'ACCEPTED' && outcome?.order) {
    title = t('result.accepted');
    message = t('result.acceptedText') + (outcome.recovered ? t('result.recovered') : '');
    body = <dl className="flex flex-col gap-3 rounded-md bg-bg px-4 py-3 text-body"><AcceptedRows order={outcome.order} label={label} /></dl>;
    actions = (
      <>
        {back}
        <Button onClick={() => onOpenOrder?.(outcome.order.orderId)}>{t('result.openOrder')}</Button>
      </>
    );
  } else if (status === 'OUTCOME_UNCERTAIN') {
    title = t('result.unsure');
    message = t('result.unsureText');
    detail = (
      <>
        <span className="block">{t(`uncertain.${UNCERTAIN.includes(outcome?.reason) ? outcome.reason : 'UNRECOGNIZED'}`)}</span>
        {outcome?.retryAfterSeconds ? <span className="block">{t('result.wait', { count: outcome.retryAfterSeconds })}</span> : null}
        {outcome?.recoveryAttempts ? <span className="block">{t('result.checked', { count: outcome.recoveryAttempts })}</span> : null}
        {unprotected ? <span className="block">{t('unprotected')}</span> : null}
      </>
    );
    body = <dl className="flex flex-col gap-3 rounded-md bg-bg px-4 py-3 text-body"><RequestRows request={request} label={label} /></dl>;
    warning = canRetry
      ? t('result.warnRetry')
      : t('result.warnCheck');
    release = onAbandon ? (
      <div className="flex flex-col gap-3 border-t border-line pt-4 text-label text-ink-2">
        <p>{t('result.release')}</p>
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={onOpenOrders}>{t('result.openOrders')}</Button>
          <Button variant="secondary" onClick={onAbandon}>{t('result.letGo')}</Button>
        </div>
      </div>
    ) : null;
    actions = (
      <>
        {back}
        <Button variant={canRetry ? 'secondary' : 'primary'} onClick={onRecover} aria-describedby={`${id}-warning`}>{t('result.check')}</Button>
        {canRetry ? <Button onClick={onRetry} aria-describedby={`${id}-warning`}>{t('result.resend')}</Button> : null}
      </>
    );
  } else if (status === 'RECOVERING') {
    title = t('result.checking');
    message = t('result.checkingText');
    body = <dl className="flex flex-col gap-3 rounded-md bg-bg px-4 py-3 text-body"><RequestRows request={request} label={label} /></dl>;
    actions = (
      <>
        {back}
        <Button aria-disabled="true" aria-busy="true" className="!bg-action-disabled !text-ink-2 cursor-progress hover:!bg-action-disabled">{t('result.checkingButton')}</Button>
      </>
    );
  } else if (status === 'REJECTED') {
    title = t('result.notMade');
    message = t(REJECTED.includes(outcome?.category) ? `rejected.${outcome.category}` : 'rejected.other') + (outcome?.recovered ? t('result.recheck') : '');
    body = <dl className="flex flex-col gap-3 rounded-md bg-bg px-4 py-3 text-body"><RequestRows request={request} label={label} /></dl>;
    actions = (
      <>
        {back}
        {canRetry ? <Button onClick={onRetry}>{t('retry')}</Button> : null}
      </>
    );
  } else if (status === 'AUTH_REQUIRED') {
    title = t('result.signIn');
    message = t('result.signInText');
    actions = (
      <>
        {back}
        {canRetry ? <Button onClick={onRetry}>{t('retry')}</Button> : null}
      </>
    );
  } else if (status === 'UNAVAILABLE') {
    title = t('result.lost');
    message = t('result.lostText');
    warning = t('result.lostWarn');
    actions = (
      <>
        {back}
        <Button onClick={onOpenOrders}>{t('result.openOrders')}</Button>
      </>
    );
  } else {
    return null; // IDLE, or an ACCEPTED state without an order: nothing to say
  }

  const busy = status === 'SUBMITTING' || status === 'RECOVERING';
  return (
    <section aria-labelledby={headingId} aria-busy={busy ? 'true' : undefined} className="flex w-full min-w-0 flex-col gap-4">
      <h2 id={headingId} tabIndex={-1} className="relative flex flex-wrap items-center gap-x-3 text-section text-ink outline-none">
        {title}
        {busy ? <PendingDots key={status} /> : null}
        <ChangeMark value={status === 'ACCEPTED' ? 'accepted' : 'waiting'} className="inset-y-1 -left-3" />
      </h2>
      <div role="status" aria-atomic="true" className="flex flex-col gap-1 text-body text-ink-2">
        <span className="block">{message}</span>
        {detail}
      </div>
      {body}
      {warning ? <p id={`${id}-warning`} className="rounded-md bg-warning-soft px-4 py-3 text-label text-warning">{warning}</p> : null}
      <div className="flex flex-wrap justify-end gap-3">{actions}</div>
      {release}
    </section>
  );
}
