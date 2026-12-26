import { OrderEventsCard } from './OrderEventsCard.jsx';
import { OrderFillsCard } from './OrderFillsCard.jsx';
import { OrderFundsCard } from './OrderFundsCard.jsx';
import { OrderHeaderCard } from './OrderHeaderCard.jsx';
import { OrderLink } from './OrderLink.jsx';
import { OrderSummaryCard } from './OrderSummaryCard.jsx';
import { formatOrderNumber, formatQuantity, remainingQuantity } from './orderFormat.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { ORDERS_MESSAGES } from './messages.js';


/**
 * The customer order detail (FigCraft "Detail order"), as presentation: the path back to the list, the identity and status, the summary, the funds, the fills and the history. It
 * draws what it is given and fetches nothing, mutates nothing and sends no order or cancellation ("Batalkan sisa" is drawn and disabled). A part that is not given (funds, fills, events)
 * says it is not available; it is never filled in. A canceled order that was partly filled says what was canceled and that the filled part stays (as in the prototype).
 *
 * @param {object} props
 * @param {{ id: number, side: string, symbol: string, name?: string, status: string, quantity: number, lotSize: number | null, limitPrice: string, filledQuantity: number, version?: number,
 *   orderType?: string, timeInForce?: string, submittedAt: string | null, expiresAt: string | null }} props.order
 * @param {object | null} props.funds see OrderFundsCard
 * @param {object[] | null} props.fills see OrderFillsCard
 * @param {object[] | null} props.events see OrderEventsCard
 */
export function OrderDetailPage({ order, cancelAction = null, funds = null, fills = null, events = null }) {
  const t = useT(ORDERS_MESSAGES);
  const language = useLanguage();
  const rest = remainingQuantity(order.filledQuantity, order.quantity);
  const canceledRest = order.status === 'CANCELED' && order.filledQuantity > 0 && rest !== null && rest > 0;
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-page font-bold text-ink">
        <OrderLink to="/app/orders" className="mo-link focus-ring inline-flex min-h-11 items-center rounded-sm"><span className="mo-link-text">{t('detail.crumb')}</span></OrderLink> / {formatOrderNumber(order.id)}
      </h1>
      <OrderHeaderCard order={order} cancelAction={cancelAction} />
      {canceledRest ? (
        <p role="status" className="rounded-card bg-primary-soft px-5 py-4 text-body text-primary-ink sm:px-8">
          {t('detail.canceledRest', { rest: formatQuantity(rest, order.lotSize, language), filled: formatQuantity(order.filledQuantity, order.lotSize, language) })}
        </p>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-golden">
        <OrderSummaryCard order={order} />
        <OrderFundsCard funds={funds} lotSize={order.lotSize} />
      </div>
      <div className="grid gap-6 lg:grid-cols-golden">
        <OrderFillsCard fills={fills} lotSize={order.lotSize} />
        <OrderEventsCard events={events} />
      </div>
    </div>
  );
}
