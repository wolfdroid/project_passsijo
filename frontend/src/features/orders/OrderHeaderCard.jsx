import { BalanceToggle, StatusBadge, StockLogo, Timestamp } from '../../components/index.js';
import { formatOrderNumber, formatQuantity, remainingQuantity } from './orderFormat.js';
import { describeOrderStatus } from './orderStatus.js';
import { sentences, useLanguage, useT } from '../../i18n/index.js';
import { ORDERS_MESSAGES } from './messages.js';



/**
 * Identity of the order (FigCraft "Detail order"): "Beli BNSA" with its status, when it was sent and until when it holds, and the place of "Batalkan sisa". Cancelling is Batch 15: the
 * button is drawn, disabled and explained, and nothing is sent. When the server reports another status or more shares filled, the figures change at once and ONE mark beside the status fades (motion guide P05). It only appears for an order that may still be open; a finished order has none (as in the prototype).
 * The eye hides every amount of the order on this page; prices per share stay.
 *
 * @param {{ order: object }} props see OrderDetailPage
 */
export function OrderHeaderCard({ order, cancelAction = null }) {
  const t = useT(ORDERS_MESSAGES);
  const language = useLanguage();
  const status = describeOrderStatus(order.status, language);
  const remaining = remainingQuantity(order.filledQuantity, order.quantity);
  const left = remaining === null ? null : formatQuantity(remaining, order.lotSize, language);
  const filled = order.filledQuantity > 0 ? formatQuantity(order.filledQuantity, order.lotSize, language) : null;
  const number = formatOrderNumber(order.id);
  const canCancel = status.open && remaining !== null && remaining > 0;
  const pending = cancelAction?.pending === true;
  const note = cancelAction ? cancelAction.note ?? '' : t('header.cancelSoon');
  const filledNote = filled ? t('header.filledStays', { filled }) : '';

  return (
    <section aria-labelledby="order-identitas" className="min-w-0 rounded-card bg-panel p-5 sm:px-8 sm:py-7">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 max-sm:w-full">
          <div className="flex items-center gap-3">
            <StockLogo symbol={order.symbol} />
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 max-sm:grow">
            <h2 id="order-identitas" tabIndex={-1} className="text-page font-bold text-ink outline-none">{['BUY', 'SELL'].includes(order.side) ? t(`side.${order.side}`) : order.side} {order.symbol}</h2>
            <StatusBadge key={order.id} tone={status.tone} changeValue={`${order.status}:${order.filledQuantity}`} className="text-label">{status.label}</StatusBadge>
            </div>
            <BalanceToggle />
          </div>
          <p className="mt-2 text-label text-ink-2">
            {t('header.sent', { number })} {order.submittedAt ? <Timestamp value={order.submittedAt} /> : t('notAvailable')}
            {order.expiresAt ? <>. {t('header.validUntil')} <Timestamp value={order.expiresAt} />.</> : null}
          </p>
          {status.unsure && status.known ? <p role="note" className="mt-2 text-label text-warning">{t('header.unsure')}</p> : null}
          {!status.known ? <p role="note" className="mt-2 text-label text-ink-2">{t('header.unknown')}</p> : null}
        </div>
        {canCancel || pending ? (
          <div className="flex flex-col items-start gap-2 sm:items-end">
            {cancelAction ? (
              <button type="button" onClick={pending ? cancelAction.onStatus : cancelAction.onCancel} aria-describedby={note || filledNote ? 'batalkan-catatan' : undefined} className="mo-control mo-tint focus-ring inline-flex min-h-11 items-center rounded-pill border border-loss px-6 text-body font-bold text-loss hover:bg-loss-soft">
                <span className="mo-face">{pending ? t('header.cancelStatus') : t('header.cancelRest', { left })}</span>
              </button>
            ) : (
              <button type="button" disabled aria-describedby="batalkan-catatan" className="focus-ring inline-flex min-h-11 cursor-not-allowed items-center rounded-pill border border-line px-6 text-body font-bold text-ink-3">
                {t('header.cancelRest', { left })}
              </button>
            )}
            {note || filledNote ? (
              <p id="batalkan-catatan" role={cancelAction?.note ? 'status' : undefined} className="text-label text-ink-2 sm:text-right">
                {sentences(note, !pending && filledNote)}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
