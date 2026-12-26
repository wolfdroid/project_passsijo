import { Button, ErrorState, InlineNotice, LoadingState } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { describeSectionError } from '../dashboard/dashboardModel.js';
import { NOTIFICATION_MESSAGES } from './messages.js';
import { NotificationItem } from './NotificationItem.jsx';
import { NotificationLink } from './NotificationLink.jsx';

/**
 * The content of the bell's panel (FigCraft s44): the heading with "Tandai semua dibaca", the newest notifications, and "Lihat semua notifikasi". It draws the state of the read it is given (loading, error with a retry,
 * empty, the list) and the result of the last write in words, and fetches nothing: every button only calls a callback of the layout's menu. The unread count is the SERVER's; "Tandai semua dibaca" is not offered when the
 * count is 0 or not known.
 *
 * @param {object} props
 * @param {{ status: 'loading' | 'error' | 'empty' | 'ready', items: object[], unreadCount: number | null, error?: any, stale: boolean, retry: () => void, retrying: boolean }} props.section
 * @param {{ busy: null | object, notice: null | { tone: string, text: string, recheck: boolean }, onDismissNotice: () => void, onRecheck: () => void, onMarkRead: (item: object) => void, onMarkAllRead: () => void }} props.actions
 * @param {() => void} props.onNavigate called when a link is followed (the panel closes)
 */
export function NotificationPanel({ section, actions, onNavigate }) {
  const writing = actions.busy !== null;
  const t = useT(NOTIFICATION_MESSAGES);
  const language = useLanguage();
  const canMarkAll = section.unreadCount !== null && section.unreadCount > 0;
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 pt-3">
        <h2 className="text-sub font-bold text-ink">{t('title')}</h2>
        {canMarkAll ? (
          <Button variant="link" className="min-h-11" disabled={writing} loading={actions.busy?.kind === 'readAll'} loadingLabel={t('marking')} onClick={actions.onMarkAllRead}>{t('markAll')}</Button>
        ) : null}
      </div>

      {actions.notice ? (
        <div className="px-4 pb-2">
          <InlineNotice tone={actions.notice.tone} onDismiss={actions.onDismissNotice} action={actions.notice.recheck ? { label: t('recheck'), onClick: actions.onRecheck } : undefined}>{actions.notice.text}</InlineNotice>
        </div>
      ) : null}

      {section.status === 'loading' ? <LoadingState embedded label={t('loading')} shape="text" rows={3} className="px-4 py-3" /> : null}
      {section.status === 'error' ? (
        <div className="px-4 py-3">
          <ErrorState embedded title={t('loadError')} message={describeSectionError(section.error, language)} requestId={section.error?.requestId ?? null} onRetry={section.retry} retrying={section.retrying} />
        </div>
      ) : null}
      {section.status === 'empty' ? <p className="px-4 py-6 text-body text-ink-2">{t('panel.empty')}</p> : null}
      {section.status === 'ready' ? (
        <>
          {section.stale ? <p role="status" className="mx-4 my-2 rounded-md bg-warning-soft px-3 py-2 text-caption text-warning">{t('panel.stale')}</p> : null}
          <ul aria-label={t('panel.list')} className="max-h-[60vh] divide-y divide-line overflow-y-auto">
            {section.items.map((item) => (
              <NotificationItem key={item.id} item={item} compact busy={writing} onMarkRead={actions.onMarkRead} onNavigate={onNavigate} />
            ))}
          </ul>
        </>
      ) : null}

      <div className="border-t border-line p-2">
        <NotificationLink to="/app/notifications" onClick={onNavigate} className="mo-control mo-tint focus-ring flex min-h-11 items-center justify-center rounded-sm px-3 text-body font-bold text-ink hover:bg-bg"><span className="mo-face">{t('panel.all')}</span></NotificationLink>
      </div>
    </div>
  );
}
