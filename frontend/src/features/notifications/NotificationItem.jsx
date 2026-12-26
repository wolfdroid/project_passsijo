import { Button, StatusBadge, Timestamp } from '../../components/index.js';
import { cx } from '../../utils/cx.js';
import { useT } from '../../i18n/index.js';
import { NOTIFICATION_MESSAGES } from './messages.js';
import { NotificationLink } from './NotificationLink.jsx';

/**
 * ONE notification (FigCraft s44 draws it in the bell's panel; the page lists the same row). Unread and read differ in words and shape, not only in colour: an unread one has the text "Belum dibaca", a bold title and a
 * bar at its side; a read one says "Sudah dibaca" (on the page) in the lighter text. The title and the text are drawn as text (React escapes them; nothing is parsed as HTML).
 *
 * The link: when the app may open the notification's `deepLink` (utils/deepLink.js) there is a link to THAT internal page; when the notification carried a link the app may not open, it says so in words and has no link; with
 * no link there is nothing. "Tandai dibaca" is a button of its own: opening a destination does not mark anything (marking is the customer's explicit action). It draws what it is given and fetches nothing.
 *
 * @param {object} props
 * @param {ReturnType<typeof import('./notificationModel.js').describeNotification>} props.item
 * @param {boolean} [props.compact] the bell's panel: one line of text, only the unread mark
 * @param {boolean} props.busy a write is running: "Tandai dibaca" waits
 * @param {(item: object) => void} props.onMarkRead
 * @param {() => void} [props.onNavigate] called when the link is followed (the panel closes)
 */
export function NotificationItem({ item, compact = false, busy, onMarkRead, onNavigate }) {
  const t = useT(NOTIFICATION_MESSAGES);
  return (
    <li className={cx('border-l-4 px-4 py-3', item.unread ? 'border-primary bg-primary-soft/40' : 'border-transparent')}>
      <article aria-label={item.unread ? t('item.unreadPrefix', { title: item.title }) : item.title} className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-ink-2">
          <span>{item.categoryLabel}</span>
          <Timestamp value={item.createdAt} className="text-ink-2" />
          {item.unread ? <StatusBadge tone="aktif" className="text-caption">{t('item.unread')}</StatusBadge> : compact ? null : <span>{t('item.read')}</span>}
        </div>
        <h3 className={cx('text-body text-ink', item.unread && 'font-bold')}>{item.title}</h3>
        {item.body ? <p className={cx('break-words text-label text-ink-2', compact && 'line-clamp-2')}>{item.body}</p> : null}
        <div className="flex flex-wrap items-center gap-x-6">
          {item.destination ? (
            <NotificationLink to={item.destination.to} onClick={onNavigate} aria-label={t('item.linkLabel', { link: item.destination.label, title: item.title })}>{item.destination.label}</NotificationLink>
          ) : item.hadLink ? (
            <span className="text-caption text-ink-2">{t('item.noDestination')}</span>
          ) : null}
          {item.unread ? (
            <Button variant="link" className="min-h-11" disabled={busy} onClick={() => onMarkRead(item)} aria-label={t('item.markReadOf', { title: item.title })}>{t('item.markRead')}</Button>
          ) : null}
        </div>
      </article>
    </li>
  );
}
