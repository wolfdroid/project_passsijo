import { LotBar, MoneyText } from '../../components/index.js';
import { formatFilledOf, formatQuantity, formatQuantityLong, remainingQuantity } from './orderFormat.js';
import { describeOrderStatus } from './orderStatus.js';
import { Card } from './Card.jsx';
import { Missing } from './Missing.jsx';
import { useLanguage, useT } from '../../i18n/index.js';
import { ORDERS_MESSAGES } from './messages.js';


function Row({ label, children }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-4 py-2">
      <dt className="text-ink-2">{label}</dt>
      <dd className="text-right text-ink">{children}</dd>
    </div>
  );
}

/** What the rest of the order is doing, in words, for the statuses where it is known; nothing for the others (nothing is guessed). */
const REST = { WORKING: 'rest.active', PARTIALLY_FILLED: 'rest.active', QUEUED: 'rest.queued', PENDING_ACK: 'rest.pending', CANCELED: 'rest.canceled', EXPIRED: 'rest.expired' };

function restText(t, status, rest, left) {
  if (rest === null || rest === 0) return null;
  return Object.hasOwn(REST, status) ? t(REST[status], { left }) : null;
}

/**
 * "Ringkasan order" (FigCraft "Detail order"): how much is filled, lot by lot and in words, and the terms of the order. The average fill price and the fees paid that FigCraft draws are not read by
 * this app yet (docs/backend-dependencies.md, ORD-04): they have no row, and nothing is calculated here from fills.
 *
 * @param {{ order: object }} props
 */
export function OrderSummaryCard({ order }) {
  const t = useT(ORDERS_MESSAGES);
  const language = useLanguage();
  const rest = remainingQuantity(order.filledQuantity, order.quantity);
  const left = rest === null ? null : formatQuantity(rest, order.lotSize, language);
  const filledOf = formatFilledOf(order.filledQuantity, order.quantity, order.lotSize, language);
  const rule = restText(t, order.status, rest, left);
  const known = describeOrderStatus(order.status).known;
  const type = order.orderType === 'LIMIT' ? t(order.timeInForce === 'DAY' ? 'type.limitDay' : 'type.limit') : null;

  return (
    <Card labelledBy="ringkasan-title">
      <h2 id="ringkasan-title" className="text-section text-ink">{t('summary.title')}</h2>
      {filledOf ? (
        <div className="mt-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-body text-ink">
            <p>{t('summary.filled', { filled: filledOf })}</p>
            {known && rule ? <p className="text-label text-ink-2">{rule}</p> : null}
          </div>
          <LotBar filled={order.filledQuantity} total={order.quantity} lotSize={order.lotSize} label={t('summary.filled', { filled: filledOf })} className="mt-3" />
        </div>
      ) : (
        <p className="mt-5 text-body text-ink-2">{t('summary.noFilled')}</p>
      )}
      <dl className="mt-6 divide-y divide-line text-label">
        <Row label={t('summary.type')}>{type ?? <Missing />}</Row>
        <Row label={t('col.limit')}><MoneyText value={order.limitPrice} symbol={false} isPrice /></Row>
        <Row label={t('col.quantity')}>{formatQuantityLong(order.quantity, order.lotSize, language) ?? <Missing />}</Row>
      </dl>
    </Card>
  );
}
