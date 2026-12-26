import { InlineNotice } from '../../components/index.js';
import { AiSwitchPanel, AttentionLine, DashboardSection, HealthPanel, LastChangesPanel, ModulesPanel, RolesPanel, ServicesPanel, ShortcutsPanel, WorkPanel } from './OverviewSections.jsx';
import { formatDateLine, greetingFor } from './overviewModel.js';
import { StaffLink } from './StaffLink.jsx';
import { maskUsername } from '../../utils/credentialMask.js';
import { STAFF_PAGES } from '../../utils/staffPermissions.js';

/**
 * The staff landing page (FigCraft UX-2J "Staf · Ringkasan"), drawn from what it is given: the date and greeting, what needs attention, the figures of every domain the user may open (each from an answer of an EXISTING staff read, see
 * overviewModel.js), the panels the role has (service status, queue and data health, AI switch, last changes, modules, research shortcuts), ONE list of the work the user may open, and the roles of the session.
 * NO figure is computed or kept here and none is a default: while a read loads a placeholder stands in, and a failed read says so on its own panel. Nothing is fetched here.
 *
 * The heading of the page is the greeting (the layout header already names the page, so there is no second "Ringkasan" title).
 *
 * @param {object} props
 * @param {Array<'support' | 'moderation' | 'research' | 'serviceStatus' | 'serviceControls'>} props.pages the domain pages this user may open
 * @param {boolean} props.hasKnownGrant false: the account holds only grants this app does not know
 * @param {string} [props.username] who is signed in (the greeting)
 * @param {object} props.dashboard see describeDashboard
 * @param {Date} [props.now] replace in tests
 */
export function StaffHomePage({ pages, hasKnownGrant, username = '', dashboard, now = new Date() }) {
  const greeting = username ? `${greetingFor(now)}, ${maskUsername(username)}` : greetingFor(now);
  const hasPanels = dashboard.sections.length > 0 || dashboard.services !== null || dashboard.modules !== null;
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div>
        <p className="text-label text-ink-2">{formatDateLine(now)}</p>
        <h1 className="mt-1 break-words text-page font-bold text-ink">{greeting}</h1>
      </div>
      {pages.length > 0 ? <p role="status" className="sr-only">{dashboard.busy ? 'Memuat ringkasan…' : 'Ringkasan selesai dimuat.'}</p> : null}
      <AttentionLine attention={dashboard.attention} />
      {hasPanels ? (
        <div className="flex flex-col gap-6" role="group" aria-label="Ringkasan pekerjaan">
          {dashboard.sections.map((section) => <DashboardSection key={section.key} section={section} />)}
          {dashboard.shortcuts ? <ShortcutsPanel shortcuts={dashboard.shortcuts} /> : null}
          {dashboard.health ? <HealthPanel health={dashboard.health} /> : null}
          {dashboard.aiSwitch ? <AiSwitchPanel aiSwitch={dashboard.aiSwitch} /> : null}
          {dashboard.lastChanges ? <LastChangesPanel lastChanges={dashboard.lastChanges} /> : null}
          {dashboard.services ? <ServicesPanel services={dashboard.services} /> : null}
          {dashboard.modules ? <ModulesPanel modules={dashboard.modules} /> : null}
        </div>
      ) : null}
      {pages.length === 0 ? (
        <InlineNotice tone="info">
          {hasKnownGrant ? 'Peran Anda belum membuka halaman operasional.' : 'Akun staf Anda belum memiliki peran yang membuka halaman operasional.'}{' '}
          Bila peran baru diberikan, masuk lagi agar peran terbaca. Lihat <StaffLink to={STAFF_PAGES.access.path}>Peran dan akses</StaffLink> untuk peran Anda saat ini.
        </InlineNotice>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <WorkPanel work={dashboard.work} />
          {dashboard.roles ? <RolesPanel roles={dashboard.roles} /> : null}
        </div>
      )}
    </div>
  );
}
