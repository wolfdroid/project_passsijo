import { StatusBadge, StockLogo, Timestamp } from '../../components/index.js';
import { formatIDR } from '../../utils/money.js';
import { describeOrderStatus } from '../orders/orderStatus.js';
import { DashboardLink } from './DashboardLink.jsx';
import { Panel, PanelHeader } from './Panel.jsx';
import { SectionView } from './SectionView.jsx';
import { useLanguage, useT } from '../../i18n/index.js';
import { DASHBOARD_MESSAGES } from './messages.js';
import { ORDERS_MESSAGES } from '../orders/messages.js';


/**
 * "Order terbaru" card (FigCraft Beranda, right column), from GET /orders (newest first). Rows are information only: the prototype links
 * only "Semua order". An unknown status is shown as unknown, never as a success; a time the order does not have is "Belum tersedia".
 *
 * @param {{ section: object }} props
 */
export function RecentOrdersCard({ section }) {
  const t = useT(DASHBOARD_MESSAGES);
  const language = useLanguage();
  const say = useT(ORDERS_MESSAGES);
  return (
    <Panel labelledBy="order-title" busy={section.status === 'loading'}>
      <PanelHeader id="order-title" title={t('orders.title')} action={<DashboardLink to="/app/orders">{t('orders.all')}</DashboardLink>} />
      <SectionView section={section} loadingLabel={t('orders.loading')} emptyTitle={t('orders.empty')} placeholderClass="min-h-[260px]" skeleton={{ shape: 'text', rows: 4 }}>
        {(orders) => (
          <ul className="mo-rows mt-4">
            {orders.map((order) => {
              const status = describeOrderStatus(order.status, language); // the one place that words an order status (features/orders/orderStatus.js)
              const size = order.lots === null ? say('size.shares', { count: order.quantity.toLocaleString('id-ID') }) : say('size.lots', { count: order.lots });
              return (
                <li key={order.id} className="flex items-start justify-between gap-3 border-b border-line py-3 last:border-b-0">
                  <StockLogo symbol={order.ticker} className="mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="text-body text-ink">{['BUY', 'SELL'].includes(order.side) ? say(`side.${order.side}`) : order.side} {order.ticker}</p>
                    <p className="mt-0.5 text-label text-ink-2">{t('orders.size', { size, price: formatIDR(order.limitPrice, { symbol: false }) })}</p>
                    <p className="mt-0.5 text-label text-ink-2"><Timestamp value={order.placedAt} /></p>
                  </div>
                  <StatusBadge tone={status.tone} changeValue={order.status} className="shrink-0 text-label">{status.label}</StatusBadge>
                </li>
              );
            })}
          </ul>
        )}
      </SectionView>
    </Panel>
  );
}
