import { InlineNotice } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { STAFF_PAGES } from '../../utils/staffPermissions.js';
import { STAFF_MESSAGES } from './messages.js';
import { AttentionLine, DashboardSection, RolesPanel, ServicesPanel } from './OverviewSections.jsx';
import { formatDateLine } from './overviewModel.js';
import { StaffLink } from './StaffLink.jsx';
import { GOLDEN, PAGE } from './StaffParts.jsx';

/**
 * The staff landing page (FigCraft UX-2J "Staf · Ringkasan"), drawn from what it is given: the date, what needs attention, one panel for every domain the user may open (its figures, its next item and the ONE link to its page;
 * every figure from an answer of an EXISTING staff read, see overviewModel.js), the service switches, and the roles of the session: seven panels at most.
 * NO figure is computed or kept here and none is a default: while a read loads a placeholder stands in, and a failed read says so on its own panel. Nothing is fetched here.
 *
 * The heading of the page is for a screen reader only: the layout header already shows the name of the page.
 *
 * @param {object} props
 * @param {Array<'support' | 'moderation' | 'research' | 'serviceStatus' | 'serviceControls'>} props.pages the domain pages this user may open
 * @param {boolean} props.hasKnownGrant false: the account holds only grants this app does not know
 * @param {object} props.dashboard see describeDashboard
 * @param {Date} [props.now] replace in tests
 */
export function StaffHomePage({ pages, hasKnownGrant, dashboard, now = new Date() }) {
  const t = useT(STAFF_MESSAGES);
  const language = useLanguage();
  const { sections, services, roles } = dashboard;
  return (
    <div className={PAGE}>
      <div>
        <p className="text-label text-ink-2">{formatDateLine(now, language)}</p>
        <h1 className="sr-only">{t('home.title')}</h1>
      </div>
      {pages.length > 0 ? <p role="status" className="sr-only">{t(dashboard.busy ? 'home.loading' : 'home.loaded')}</p> : null}
      <AttentionLine attention={dashboard.attention} />
      {pages.length === 0 ? (
        <InlineNotice tone="info">{t(hasKnownGrant ? 'home.noPages' : 'home.noGrant')} {t('home.signInAgain')} <StaffLink to={STAFF_PAGES.access.path}>{t('home.rolesPage')}</StaffLink>.</InlineNotice>
      ) : (
        <div role="group" aria-label={t('home.region')} className={GOLDEN}>
          <div className="flex min-w-0 flex-col gap-5">
            {sections.map((section) => <DashboardSection key={section.key} section={section} />)}
            {sections.length === 0 && services ? <ServicesPanel services={services} /> : null}
          </div>
          <div className="flex min-w-0 flex-col gap-5">
            {sections.length > 0 && services ? <ServicesPanel services={services} /> : null}
            {roles ? <RolesPanel roles={roles} /> : null}
          </div>
        </div>
      )}
    </div>
  );
}
