import { OrderListCard } from './OrderListCard.jsx';
import { OrdersHero } from './OrdersHero.jsx';
import { useT } from '../../i18n/index.js';
import { ORDERS_MESSAGES } from './messages.js';


/**
 * The customer order list (FigCraft "Daftar order"), as presentation: the hero and the list. It draws the state of each read it is given and fetches nothing, mutates nothing and decides
 * nothing about who may see it (the route guard and CustomerLayout do). Header, banner, "Pantauan" strip and disclaimer belong to CustomerLayout.
 *
 * @param {object} props
 * @param {{ name: string, detail: string } | null} props.hero the account box (information only), when the account is known
 * @param {object} props.list see OrderListCard
 * @param {number} props.page the page being shown
 * @param {string | null} props.status the status filter
 * @param {boolean} [props.invalidStatus] the address held a status filter this screen does not know; it was ignored, and this says so
 * @param {(page: number) => void} props.onPageChange
 * @param {(status: string | null) => void} props.onStatusChange
 */
export function OrdersPage({ hero, list, page, status = null, invalidStatus = false, onPageChange, onStatusChange }) {
  const t = useT(ORDERS_MESSAGES);
  return (
    <div className="flex flex-col gap-6">
      <OrdersHero account={hero} />
      {invalidStatus ? <p role="status" className="rounded-card bg-warning-soft px-5 py-4 text-label text-warning sm:px-8">{t('page.invalidStatus')}</p> : null}
      <OrderListCard section={list} page={page} status={status} onPageChange={onPageChange} onStatusChange={onStatusChange} />
    </div>
  );
}
