import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { IconButton } from '../../components/index.js';
import { useNotificationFeedContext } from '../../features/notifications/notificationContext.js';
import { NotificationLinkContext } from '../../features/notifications/notificationLinks.js';
import { badgeText } from '../../features/notifications/notificationModel.js';
import { NotificationPanel } from '../../features/notifications/NotificationPanel.jsx';
import { useT } from '../../i18n/index.js';
import { SHELL_MESSAGES } from './messages.js';

const renderLink = (props) => <Link {...props} />;

/**
 * The bell of the customer header and the panel it opens (FigCraft s44; Batch 17c). It follows the conventions of AccountMenu: a button with aria-expanded and aria-controls, the panel is a surface under the header (full width
 * on a phone, `w-96` from sm), it opens from the bell with `mo-pop` (colour and motion classes of styles/motion.css, which respect prefers-reduced-motion), a click outside and Escape close it, and Escape returns the focus to the bell. It differs
 * where a notification list is not a menu: the panel is a labelled region with buttons and links (not a list of menu items), and it reads each time it is opened (decision K9: layout mount, opening, after a write; never a timer).
 *
 * The number on the bell is the SERVER's unread count of all notifications: shown only when it is known and above 0 (while loading, or after a failed read, it is not drawn, never "0"), and it is also in the accessible name of the
 * button ("Notifikasi, 3 belum dibaca"), so it is not conveyed by the badge alone. It holds the open/closed state of the panel and nothing else: the data and the writes are the layout's feed (NotificationFeedContext).
 */
export function NotificationMenu() {
  const feed = useNotificationFeedContext();
  const t = useT(SHELL_MESSAGES);
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const buttonRef = useRef(null);
  const panelId = useId();
  const refresh = feed?.refresh;
  const writing = feed?.writes.busy !== null && feed?.writes.busy !== undefined;

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!feed) return null;
  const count = feed.section.unreadCount;
  const label = count !== null && count > 0 ? t('notifications.unread', { count }) : t('notifications');

  return (
    <div ref={containerRef} className="sm:relative">
      <IconButton
        ref={buttonRef}
        icon="bell"
        size={22}
        variant="soft"
        label={label}
        tip={null}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          if (!open) refresh(); // K9: the panel reads again each time it is opened
          setOpen((value) => !value);
        }}
        className="relative"
      >
        {count !== null && count > 0 ? (
          <span aria-hidden="true" className="absolute -right-1 -top-1 inline-flex min-w-5 items-center justify-center rounded-pill bg-orange px-1 text-caption font-bold text-ink">{badgeText(count)}</span>
        ) : null}
      </IconButton>
      {open ? (
        <div id={panelId} role="region" aria-label={t('notifications')} aria-busy={writing ? 'true' : undefined} className="mo-pop absolute inset-x-4 top-16 z-30 mt-2 overflow-hidden rounded-card border border-line bg-panel shadow-overlay sm:inset-x-auto sm:right-0 sm:top-full sm:w-96">
          <NotificationLinkContext.Provider value={renderLink}>
            <NotificationPanel
              section={feed.section}
              actions={{
                busy: feed.writes.busy,
                notice: feed.writes.notice,
                onDismissNotice: feed.writes.clearNotice,
                onRecheck: feed.writes.recheck,
                onMarkRead: (item) => feed.writes.markRead({ notificationId: item.id }),
                onMarkAllRead: feed.writes.markAllRead,
              }}
              onNavigate={() => setOpen(false)}
            />
          </NotificationLinkContext.Provider>
        </div>
      ) : null}
    </div>
  );
}
