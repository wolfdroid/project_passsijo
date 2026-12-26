import { useRef } from 'react';
import { Button, CellLabel, EmptyState, ErrorState, LoadingState, LotBar, MoneyText, Reveal, StatusBadge, StockLogo } from '../../components/index.js';
import { cx } from '../../utils/cx.js';
import { formatInstant } from '../../utils/dates.js';
import { formatFilledOf, formatOrderNumber, formatQuantity } from './orderFormat.js';
import { describeOrderStatus } from './orderStatus.js';
import { describeSectionError } from '../dashboard/dashboardModel.js';
import { Card } from './Card.jsx';
import { OrderFilter } from './OrderFilter.jsx';
import { OrderLink } from './OrderLink.jsx';
import { useLanguage, useT } from '../../i18n/index.js';
import { ORDERS_MESSAGES } from './messages.js';


const SIDE_COLORS = { BUY: 'text-orange-ink', SELL: 'text-primary-ink' };

/** "10 Des 2026" over "14.06 WIB", as the prototype stacks them. */
function When({ value }) {
  const t = useT(ORDERS_MESSAGES);
  const language = useLanguage();
  let text;
  try {
    text = formatInstant(value, { language });
  } catch {
    text = null;
  }
  if (text === null) return <span className="text-ink-2">{t('notAvailable')}</span>;
  const [date, time] = text.split(', ');
  return (
    <time dateTime={value} className="block whitespace-nowrap">
      <span className="block">{date}</span>
      <span className="block">{time}</span>
    </time>
  );
}

const EMPTY = ['none', 'filtered', 'noAccount', 'noRun'];

/**
 * "Daftar order" card (FigCraft "Daftar order"): the views, the status filter, the table of ONE page of orders, and the footer. It draws the state of the read it is given (loading, failed,
 * empty in its several ways, or the page) and fetches nothing. "Semua" clears the filter; "Terbuka" and "Selesai" (groups of statuses) are not in the contract (its filter takes ONE status), so
 * they stay drawn and disabled with their reason, and the status select is the filter that exists. Paging is the server's: the buttons ask the caller for the previous or next page. A row opens
 * its detail through the "Lihat detail" link. On a phone each row is a small card of two columns instead of a table to scroll sideways; the roles are written out because a browser may drop them
 * from a table that is laid out as a grid. The reason of a finished order and the quantities in lots come from data the caller may not have: a missing one is "Belum tersedia" or shares.
 *
 * @param {object} props
 * @param {{ status: 'loading' | 'error' | 'empty' | 'ready', polling?: boolean, reason?: 'none' | 'filtered' | 'range' | 'noAccount' | 'noRun', error?: any, retry?: () => void, retrying?: boolean, stale?: boolean,
 *   data: null | { rows: object[], page: number, pageCount: number, total: number, from: number, to: number, runNumber?: number | null } }} props.section
 * @param {number} props.page the page being shown or loading (1-based)
 * @param {string | null} props.status the status filter (null = all)
 * @param {(page: number) => void} props.onPageChange
 * @param {(status: string | null) => void} props.onStatusChange
 */
export function OrderListCard({ section, page, status = null, onPageChange, onStatusChange }) {
  const titleRef = useRef(null);
  const t = useT(ORDERS_MESSAGES);
  const language = useLanguage();
  const data = section.data;
  const go = (next) => {
    onPageChange(next);
    titleRef.current?.focus(); // the pressed button is about to be replaced by the loading state: keep the place
  };
  const pageCount = data ? data.pageCount : page;
  const busy = section.status === 'loading';

  return (
    <Card labelledBy="daftar-order-title">
      <h2 id="daftar-order-title" ref={titleRef} tabIndex={-1} className="sr-only">{t('list.title')}</h2>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div role="group" aria-label={t('list.view')} className="inline-flex max-w-full rounded-pill bg-disabled">
          {/* one button, chosen or not: a pressed view keeps the focus */}
          <button type="button" aria-current={status === null ? 'true' : undefined} onClick={status === null ? undefined : () => onStatusChange(null)} className={cx('mo-tint focus-ring min-h-11 rounded-pill px-3 text-label text-ink sm:px-4', status === null ? 'bg-panel font-bold shadow-card' : 'hover:bg-panel/60')}>{t('list.all')}</button>
          {['open', 'done'].map((name) => (
            <button key={name} type="button" disabled aria-describedby="kelompok-catatan" title={t('list.groupSoon')} className="focus-ring min-h-11 cursor-not-allowed rounded-pill px-3 text-label text-ink-3 sm:px-4">
              {t(`list.${name}`)}
            </button>
          ))}
          <span id="kelompok-catatan" className="sr-only">{t('list.groupNote')}</span>
        </div>
        <OrderFilter value={status} onChange={onStatusChange} />
      </div>
      {section.status === 'ready' && section.polling === true ? <p className="mt-4 text-label text-ink-2">{t('list.polling')}</p> : null}

      <Reveal status={section.status}>
        {section.status === 'loading' ? <LoadingState embedded label={t('list.loading')} shape="table" rows={5} columns={7} className="mt-6 min-h-[320px]" /> : null}
        {section.status === 'error' ? (
          <ErrorState embedded className="mt-6 justify-center" title={t('list.error')} message={describeSectionError(section.error, language)} requestId={section.error?.requestId ?? null} onRetry={section.retry} retrying={section.retrying === true} />
        ) : null}
        {section.status === 'empty' && section.reason !== 'range' ? (
          <EmptyState embedded className="mt-6 justify-center" title={EMPTY.includes(section.reason) ? t(`list.${section.reason}`) : null} description={EMPTY.includes(section.reason) ? t(`list.${section.reason}Text`) : null}
            action={section.reason === 'filtered' ? <Button variant="secondary" onClick={() => onStatusChange(null)}>{t('list.showAll')}</Button> : null} />
        ) : null}
        {section.status === 'empty' && section.reason === 'range' ? (
          <EmptyState embedded className="mt-6 justify-center" title={t('list.emptyPage')} description={t('list.emptyPageText', { count: pageCount })} action={<Button variant="secondary" onClick={() => go(1)}>{t('list.firstPage')}</Button>} />
        ) : null}

        {section.status === 'ready' ? (
          <>
            {section.stale ? <p role="status" className="mt-4 rounded-md bg-warning-soft px-4 py-3 text-label text-warning">{t('list.stale')}</p> : null}
            <div role="region" aria-label={t('list.table')} tabIndex={0} className="focus-ring relative mt-6 rounded-sm md:overflow-x-auto">
              <table role="table" className="w-full border-collapse text-body max-md:block md:min-w-[880px]">
                <caption className="sr-only">{t('list.caption')}</caption>
                <thead role="rowgroup" className="max-md:sr-only">
                  <tr role="row" className="bg-bg text-label text-ink-2">
                    <th role="columnheader" scope="col" className="rounded-l-md px-4 py-3 text-left font-normal">{t('col.time')}</th>
                    <th role="columnheader" scope="col" className="px-4 py-3 text-left font-normal">{t('col.order')}</th>
                    <th role="columnheader" scope="col" className="px-4 py-3 text-left font-normal">{t('col.stock')}</th>
                    <th role="columnheader" scope="col" className="px-4 py-3 text-right font-normal">{t('col.quantity')}</th>
                    <th role="columnheader" scope="col" className="px-4 py-3 text-right font-normal">{t('col.limit')}</th>
                    <th role="columnheader" scope="col" className="px-4 py-3 text-right font-normal">{t('col.filled')}</th>
                    <th role="columnheader" scope="col" className="px-4 py-3 text-left font-normal">{t('col.status')}</th>
                    <th role="columnheader" scope="col" className="rounded-r-md px-4 py-3 text-right font-normal">{t('col.action')}</th>
                  </tr>
                </thead>
                <tbody role="rowgroup" className="max-md:block">
                  {data.rows.map((row) => {
                    const side = Object.hasOwn(SIDE_COLORS, row.side) ? { word: t(`side.${row.side}`), color: SIDE_COLORS[row.side] } : { word: String(row.side), color: 'text-ink' };
                    const state = describeOrderStatus(row.status, language);
                    const number = formatOrderNumber(row.id);
                    return (
                      <tr role="row" key={row.id} className="mo-tint max-md:grid max-md:grid-cols-[auto_minmax(0,1fr)] max-md:items-center max-md:gap-x-4 max-md:pb-1 max-md:pt-4 border-b border-line align-middle last:border-b-0 hover:bg-primary-soft focus-within:bg-primary-soft">
                        <td role="cell" className="text-ink max-md:order-3 max-md:row-span-2 md:rounded-l-md md:px-4 md:py-4"><When value={row.placedAt} /></td>
                        <th role="rowheader" scope="row" className="px-4 py-4 text-left font-normal text-ink-2 max-md:sr-only">{number}</th>
                        <td role="cell" className="max-md:order-1 max-md:pb-3 md:px-4 md:py-4">
                          <span className="flex items-center gap-3">
                            <StockLogo symbol={row.symbol} />
                            <span>
                              <span className={cx('block whitespace-nowrap', side.color)}>{side.word} {row.symbol}</span>
                              {row.note ? <span className="mt-0.5 block text-label text-ink-2">{row.note}</span> : null}
                            </span>
                          </span>
                        </td>
                        <td role="cell" className="whitespace-nowrap text-right text-ink max-md:order-4 md:px-4 md:py-4">{formatQuantity(row.quantity, row.lotSize, language) ?? t('notAvailable')}</td>
                        <td role="cell" className="text-right text-ink max-md:order-5 md:whitespace-nowrap md:px-4 md:py-4"><CellLabel>{t('limitShort')}</CellLabel><MoneyText value={row.limitPrice} symbol={false} /></td>
                        <td role="cell" className="whitespace-nowrap text-ink-2 max-md:order-6 md:px-4 md:py-4 md:text-right">
                          {formatFilledOf(row.filledQuantity, row.quantity, row.lotSize, language) ?? t('notAvailable')}
                          {row.filledQuantity === null ? null : <LotBar filled={row.filledQuantity} total={row.quantity} lotSize={row.lotSize} className="mt-1.5 w-24 md:ml-auto" />}
                        </td>
                        <td role="cell" className="text-right max-md:order-2 max-md:pb-3 md:px-4 md:py-4 md:text-left"><StatusBadge tone={state.tone} changeValue={row.status} className="text-label md:whitespace-nowrap">{state.label}</StatusBadge></td>
                        <td role="cell" className="text-right max-md:order-7 md:rounded-r-md md:px-4 md:py-3">
                          <OrderLink to={`/app/orders/${row.id}`} className="mo-ulink focus-ring inline-flex min-h-11 items-center whitespace-nowrap -mx-1 rounded-sm px-1 text-label font-bold text-ink underline">
                            {t('list.detail')}{' '}<span className="sr-only">{t('list.orderNo', { number })}</span>
                          </OrderLink>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
      </Reveal>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <p role="status" className="text-label text-ink-2">
          {section.status === 'ready' ? t(data.runNumber ? 'list.showingRun' : 'list.showing', { from: data.from, to: data.to, total: data.total, run: data.runNumber, page: data.page, pages: data.pageCount }) : busy ? t('list.loadingPage', { page }) : ''}
        </p>
        <div className="flex flex-wrap gap-3" role="group" aria-label={t('list.pages')}>
          <Button variant="secondary" aria-describedby="halaman-sebelumnya" disabled={section.status !== 'ready' || data.page <= 1} onClick={() => go(data.page - 1)}>{t('previous')}</Button>
          <Button variant="secondary" aria-describedby="halaman-berikutnya" disabled={section.status !== 'ready' || data.page >= data.pageCount} onClick={() => go(data.page + 1)}>{t('next')}</Button>
          <span id="halaman-sebelumnya" className="sr-only">{section.status === 'ready' && data.page > 1 ? t('list.toPage', { page: data.page - 1, pages: data.pageCount }) : t('list.noPrevious')}</span>
          <span id="halaman-berikutnya" className="sr-only">{section.status === 'ready' && data.page < data.pageCount ? t('list.toPage', { page: data.page + 1, pages: data.pageCount }) : t('list.noNext')}</span>
        </div>
      </div>
    </Card>
  );
}
