import { MoneyText } from '../../components/index.js';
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
 * "Ringkasan order" (FigCraft "Detail order"): how much is filled, as a bar and in words, and the terms of the order. The average fill price and the fees paid are NOT in
 * the contract's order: they are shown when they are given, else "Belum tersedia"; nothing is calculated here from fills.
 *
 * @param {{ order: object, summary: { averageFillPrice: string | null, feesPaid: string | null } | null }} props
 */
export function OrderSummaryCard({ order, summary }) {
  const t = useT(ORDERS_MESSAGES);
  const language = useLanguage();
  const rest = remainingQuantity(order.filledQuantity, order.quantity);
  const left = rest === null ? null : formatQuantity(rest, order.lotSize, language);
  const filledOf = formatFilledOf(order.filledQuantity, order.quantity, order.lotSize, language);
  const rule = restText(t, order.status, rest, left);
  const known = describeOrderStatus(order.status).known;
  const type = order.orderType === 'LIMIT' ? t(order.timeInForce === 'DAY' ? 'type.limitDay' : 'type.limit') : null;
  const average = summary ? summary.averageFillPrice : null;
  const fees = summary ? summary.feesPaid : null;

  return (
    <Card labelledBy="ringkasan-title">
      <h2 id="ringkasan-title" className="text-section text-ink">{t('summary.title')}</h2>
      {filledOf ? (
        <div className="mt-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-body text-ink">
            <p>{t('summary.filled', { filled: filledOf })}</p>
            {known && rule ? <p className="text-label text-ink-2">{rule}</p> : null}
          </div>
          <div
            role="progressbar"
            aria-label={t('summary.filled', { filled: filledOf })}
            aria-valuemin={0}
            aria-valuemax={order.quantity}
            aria-valuenow={order.filledQuantity}
            className="mt-2 h-2 overflow-hidden rounded-pill bg-disabled"
          >
            <div className="mo-grow h-full rounded-pill bg-primary" style={{ width: `${order.quantity === 0 ? 0 : (order.filledQuantity / order.quantity) * 100}%` }} />
          </div>
        </div>
      ) : (
        <p className="mt-5 text-body text-ink-2">{t('summary.noFilled')}</p>
      )}
      <div className="mt-6 grid gap-x-8 gap-y-3 text-label md:grid-cols-2">
        <dl className="divide-y divide-line">
          <Row label={t('summary.type')}>{type ?? <Missing />}</Row>
          <Row label={t('col.limit')}><MoneyText value={order.limitPrice} symbol={false} className="font-bold" /></Row>
          <Row label={t('col.quantity')}>{formatQuantityLong(order.quantity, order.lotSize, language) ?? <Missing />}</Row>
        </dl>
        <dl className="divide-y divide-line">
          <Row label={t('summary.average')}>{average === null ? <Missing /> : <MoneyText value={average} symbol={false} className="font-bold" />}</Row>
          <Row label={t('summary.fees')}>{fees === null ? <Missing /> : <MoneyText value={fees} className="font-bold" />}</Row>
          <Row label={t('summary.version')}>{Number.isSafeInteger(order.version) ? <span className="font-bold">{order.version}</span> : <Missing />}</Row>
        </dl>
      </div>
    </Card>
  );
}
