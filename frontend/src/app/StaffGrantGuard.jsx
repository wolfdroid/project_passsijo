import { Link, Outlet } from 'react-router';
import { STAFF_MESSAGES } from '../features/staff/messages.js';
import { useT } from '../i18n/index.js';
import { useAuthStore } from '../stores/useAuthStore.js';
import { canUseStaffPage } from '../utils/staffPermissions.js';

/**
 * The guard of one staff page (Batch 21b), inside the staff layout and after RequireSession (which already made sure the session is a staff session whose roles are loaded). It lets the page render only when the user holds an ACTIVE
 * grant that page accepts (utils/staffPermissions.js); otherwise it draws "no access" IN the layout, naming nothing about the page. It re-reads the profile of the session on every render, so a profile that was refreshed with other
 * grants is followed at once. This shapes the interface only: the server decides, and a 403 of any staff read or write is still handled by the screen that made it (an ordinary ROLE_REQUIRED does not end the session).
 *
 * @param {{ page: string }} props a key of STAFF_PAGES
 */
export function RequireStaffGrant({ page }) {
  const t = useT(STAFF_MESSAGES);
  const user = useAuthStore((state) => state.user);
  if (!canUseStaffPage(user, page)) {
    return (
      <div role="alert" className="flex max-w-xl flex-col items-start gap-3 rounded-card bg-panel p-6 shadow-card md:p-8">
        <h1 className="text-section text-ink">{t('noAccess.title')}</h1>
        <p className="text-body text-ink-2">{t('noAccess.text')}</p>
        <Link to="/staff" className="mo-ulink focus-ring inline-flex min-h-11 items-center rounded-sm font-bold text-ink underline">{t('noAccess.back')}</Link>
      </div>
    );
  }
  return <Outlet />;
}
