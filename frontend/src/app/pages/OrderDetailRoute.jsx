import { useLayoutEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router';
import { OrderCancelDialogs } from '../../features/cancellation/OrderCancelDialogs.jsx';
import { useOrderCancel } from '../../features/cancellation/useOrderCancel.js';
import { ORDERS_MESSAGES } from '../../features/orders/messages.js';
import { OrderDetailScreen } from '../../features/orders/OrderDetailScreen.jsx';
import { OrdersLinkContext } from '../../features/orders/ordersLinks.js';
import { useOrderDetail } from '../../features/orders/useOrderDetail.js';
import { useT } from '../../i18n/index.js';
import { parseRouteId } from '../../utils/identifiers.js';
import { BalancePrivacy } from '../BalancePrivacy.jsx';
import { ReturnLink } from '../ReturnLink.jsx';
import { NotFoundPage } from './NotFoundPage.jsx';

const renderLink = (props) => <ReturnLink {...props} />;

/**
 * The order page joins two features that do not know each other: the order (features/orders) and "Batalkan order" (features/cancellation, behind VITE_ENABLE_ORDER_CANCEL). The orders feature only gets a plain `cancelAction`;
 * switched off, it gets none and keeps its disabled button with "Pembatalan order belum tersedia."
 */
function Detail({ orderId }) {
  const t = useT(ORDERS_MESSAGES);
  const navigate = useNavigate();
  const reread = useRef(null);
  const cancel = useOrderCancel(orderId, { onCanceled: () => reread.current?.() });
  const section = useOrderDetail(orderId, { reconcile: cancel.reconcile });
  useLayoutEffect(() => {
    reread.current = section.status === 'ready' ? section.refresh : null;
  });

  const order = section.status === 'ready' ? section.data.order : null;
  const note = cancel.pending ? t('header.cancelPending') : cancel.refusal === 'stale' ? t('header.cancelStale') : cancel.refusal ? t('header.cancelNotNow') : null;
  const cancelAction = cancel.enabled && order
    ? { onCancel: () => cancel.start(order.source, { stale: section.stale }), onStatus: cancel.showStatus, pending: cancel.pending, note }
    : null;

  return (
    <OrdersLinkContext.Provider value={renderLink}>
      <BalancePrivacy><OrderDetailScreen section={section} cancelAction={cancelAction} /></BalancePrivacy>
      {cancelAction ? <OrderCancelDialogs cancel={cancel} label={order.symbol} lotSize={order.lotSize} returnFocusId="order-identitas" onOpenOrders={() => navigate('/app/orders')} /> : null}
    </OrdersLinkContext.Provider>
  );
}

/**
 * Route element of /app/orders/:orderId (Batch 11b): the order detail with its data. The id is validated before anything is read (a malformed, zero, negative or unsafe id is the 404 page and no
 * request is sent). The detail is keyed by the id, so going from one order to another starts clean. It never sends or cancels an order.
 */
export function OrderDetailRoute() {
  const { orderId } = useParams();
  const id = parseRouteId(orderId);
  if (id === null) return <NotFoundPage />;
  return <Detail key={id} orderId={id} />;
}
