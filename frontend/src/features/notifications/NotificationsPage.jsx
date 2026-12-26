import { useRef } from 'react';
import { Button, EmptyState, ErrorState, InlineNotice, LoadingState, Reveal } from '../../components/index.js';
import { cx } from '../../utils/cx.js';
import { useT } from '../../i18n/index.js';
import { NOTIFICATION_MESSAGES } from './messages.js';
import { Card } from './Card.jsx';
import { NotificationItem } from './NotificationItem.jsx';


/**
 * The customer "Notifikasi" page, DERIVED (there is no screen of its own in FigCraft: it takes the row of the bell's panel, s44, and the tabs, table-less list and paging of s24 "Dokumen"; Batch 17c, decision K1): the title, the
 * result of the last write in words, the tabs "Semua" / "Belum dibaca", "Tandai semua dibaca", and ONE page of notifications. It draws the state of the read it is given and fetches nothing: every button only calls a
 * callback. The unread count is the server's number of ALL unread notifications (not only this page). It is not an exact reproduction of a FigCraft screen.
 *
 * @param {object} props
 * @param {object} props.view from useNotificationsPage: `list` (status, data, unreadCount, ...), `busy`, `notice`, and the callbacks
 * @param {boolean} props.unreadOnly the "Belum dibaca" filter
 * @param {boolean} [props.invalidFilter] the address held a filter this page does not know; it was ignored, and this says so
 * @param {(unreadOnly: boolean) => void} props.onFilterChange
 * @param {(page: number) => void} props.onPageChange
 */
export function NotificationsPage({ view, unreadOnly, invalidFilter = false, onFilterChange, onPageChange }) {
  const { list, notice, busy } = view;
  const titleRef = useRef(null);
  const t = useT(NOTIFICATION_MESSAGES);
  const writing = busy !== null;
  const data = list.data;
  const go = (next) => {
    onPageChange(next);
    titleRef.current?.focus();
  };
  const canMarkAll = list.unreadCount !== null && list.unreadCount > 0;

  return (
    <div className="flex flex-col gap-6">
      <header className="mt-2 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div>
          <h1 className="text-page font-bold text-ink">{t('title')}</h1>
          <p className="mt-1 text-body text-ink-2">{t('lead')}</p>
        </div>
        {canMarkAll ? (
          <Button variant="secondary" disabled={writing} loading={busy?.kind === 'readAll'} loadingLabel={t('marking')} onClick={view.onMarkAllRead}>{t('markAll')}</Button>
        ) : null}
      </header>

      {invalidFilter ? <p role="status" className="rounded-card bg-warning-soft px-5 py-4 text-label text-warning sm:px-8">{t('invalidFilter')}</p> : null}
      {notice ? <InlineNotice tone={notice.tone} onDismiss={view.onDismissNotice} action={notice.recheck ? { label: t('recheck'), onClick: view.onRecheck } : undefined}>{notice.text}</InlineNotice> : null}

      <Card labelledBy="daftar-notifikasi-title">
        <h2 id="daftar-notifikasi-title" ref={titleRef} tabIndex={-1} className="sr-only">{t('list.title')}</h2>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div role="group" aria-label={t('list.views')} className="inline-flex max-w-full flex-wrap rounded-pill bg-disabled">
            {/* one button per tab, chosen or not: a pressed tab keeps the focus */}
            {[{ unread: false, label: t('tab.all') }, { unread: true, label: list.unreadCount === null ? t('tab.unread') : t('tab.unreadCount', { count: list.unreadCount }) }].map((tab) => {
              const selected = tab.unread === unreadOnly;
              return <button key={String(tab.unread)} type="button" aria-current={selected ? 'true' : undefined} onClick={selected ? undefined : () => onFilterChange(tab.unread)} className={cx('mo-tint focus-ring min-h-11 rounded-pill px-3 text-label text-ink sm:px-4', selected ? 'bg-panel font-bold shadow-card' : 'hover:bg-panel/60')}>{tab.label}</button>;
            })}
          </div>
        </div>

        <Reveal status={list.status}>
          {list.status === 'loading' ? <LoadingState embedded label={t('loading')} shape="text" rows={5} className="mt-6 min-h-[240px]" /> : null}
          {list.status === 'error' ? (
            <ErrorState embedded className="mt-6" title={t('loadError')} message={list.errorMessage} requestId={list.error?.requestId ?? null} onRetry={list.retry} retrying={list.retrying} />
          ) : null}
          {list.status === 'empty' && list.reason !== 'range' ? (
            <EmptyState embedded className="mt-6" title={t(`empty.${list.reason}.title`)} description={t(`empty.${list.reason}.text`)}
              action={list.reason === 'filtered' ? <Button variant="secondary" onClick={() => onFilterChange(false)}>{t('showAll')}</Button> : null} />
          ) : null}
          {list.status === 'empty' && list.reason === 'range' ? (
            <EmptyState embedded className="mt-6" title={t('range.title')} description={t('range.text', { pages: data.pageCount })} action={<Button variant="secondary" onClick={() => go(1)}>{t('range.first')}</Button>} />
          ) : null}

          {list.status === 'ready' ? (
            <>
              {list.stale ? <p role="status" className="mt-4 rounded-md bg-warning-soft px-4 py-3 text-label text-warning">{t('stale')}</p> : null}
              <ul aria-label={t('list.label', { page: data.page, pages: data.pageCount })} className="mt-6 divide-y divide-line">
                {data.rows.map((item) => (
                  <NotificationItem key={item.id} item={item} busy={writing} onMarkRead={view.onMarkRead} />
                ))}
              </ul>
            </>
          ) : null}
        </Reveal>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
          <p role="status" className="text-label text-ink-2">
            {list.status === 'ready' ? t('pages.status', { from: data.from, to: data.to, total: data.total, page: data.page, pages: data.pageCount }) : list.status === 'loading' ? t('pages.loading') : ''}
          </p>
          <div className="flex flex-wrap gap-3" role="group" aria-label={t('pages.group')}>
            <Button variant="secondary" disabled={list.status !== 'ready' || data.page <= 1} onClick={() => go(data.page - 1)}>{t('pages.prev')}</Button>
            <Button variant="secondary" disabled={list.status !== 'ready' || data.page >= data.pageCount} onClick={() => go(data.page + 1)}>{t('pages.next')}</Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
