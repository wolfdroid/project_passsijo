import { ErrorState, Icon, LoadingState } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { STAFF_PAGES } from '../../utils/staffPermissions.js';
import { STAFF_MESSAGES } from './messages.js';
import { describeStaffReadError, PAGE_ICONS } from './staffModel.js';
import { CARD, CardHead, FactRows, MetaLine, More, Stat, StatBone, SwitchState } from './StaffParts.jsx';
import { StaffLink } from './StaffLink.jsx';

/**
 * The panels of the Staff Dashboard (UX-1B.3). Pure presentation: every value arrives ready-made from overviewModel.js (which got it from an existing staff read), nothing is fetched or counted here. A figure is drawn ONLY
 * for a metric that is `ready`; while it loads a placeholder stands in (never a zero), and a metric that failed says so on its own, so one failure does not erase the figures that did arrive.
 */

const PANEL = `${CARD} flex flex-col gap-4`;

/** The retry of every distinct read behind some metrics, each asked once. */
const retryAll = (items) => () => {
  for (const retry of new Set(items.map((item) => item.retry).filter((retry) => typeof retry === 'function'))) retry();
};

/** What a failed read says, with its retry, and after a 403 (the role changed) where the current roles are shown. Not for MFA_REQUIRED (that one says to sign in again) and not for any other failure. */
function ReadError({ title, error, onRetry, retrying }) {
  const t = useT(STAFF_MESSAGES);
  const language = useLanguage();
  return (
    <div>
      <ErrorState embedded title={title} message={describeStaffReadError(error, language)} requestId={error?.requestId ?? null} onRetry={onRetry} retrying={retrying} />
      {error?.status === 403 && error?.code !== 'MFA_REQUIRED' ? <div className="mt-2"><StaffLink to={STAFF_PAGES.access.path}>{t('roles.link')}</StaffLink></div> : null}
    </div>
  );
}

function MetricCell({ metric }) {
  const t = useT(STAFF_MESSAGES);
  if (metric.status === 'error') return <div className="min-w-0 rounded-md bg-bg p-3"><ReadError title={t('cannotLoad', { name: metric.label })} error={metric.error} onRetry={metric.retry} retrying={metric.retrying} /></div>;
  return <Stat label={metric.label} value={metric.value} tone={metric.tone} busy={metric.status === 'loading'}><StatBone /></Stat>;
}

function NextBlock({ next, headingId }) {
  const t = useT(STAFF_MESSAGES);
  const language = useLanguage();
  return (
    <div role="group" aria-labelledby={headingId} aria-busy={next.status === 'loading' ? 'true' : undefined} className="flex min-w-0 flex-col gap-1 border-t border-line pt-3">
      <h3 id={headingId} className="text-caption font-bold text-ink-2">{t('next.title')}</h3>
      {next.status === 'loading' ? <StatBone /> : null}
      {next.status === 'error' ? <p className="text-body text-ink-2">{describeStaffReadError(next.error, language)}</p> : null}
      {next.status === 'ready' && next.empty ? <p className="text-body text-ink-2">{next.emptyText}</p> : null}
      {next.item ? <><p className="min-w-0 break-words text-body font-bold text-ink">{next.item.title}</p><MetaLine items={next.item.meta} /></> : null}
    </div>
  );
}

/** The way from a panel to its page: "Buka" with an arrow; the name of the page is read out. */
function OpenLink({ to, page }) {
  const t = useT(STAFF_MESSAGES);
  return <StaffLink to={to} aria-label={t('openPage', { page })}>{t('open')}<Icon name="arrow-forward" size={18} className="mo-arrow ml-1.5" /></StaffLink>;
}

/** One domain panel: its title with the link to its page, its figures, and optionally the next item of its queue, more links, or the health of the queues. */
export function DashboardSection({ section }) {
  const t = useT(STAFF_MESSAGES);
  const headingId = `staff-dashboard-${section.key}`;
  const failed = section.metrics.every((metric) => metric.status === 'error');
  const loading = section.metrics.some((metric) => metric.status === 'loading');
  return (
    <section aria-labelledby={headingId} aria-busy={loading ? 'true' : undefined} className={PANEL}>
      <CardHead icon={PAGE_ICONS[section.key]} id={headingId} title={section.title}><OpenLink to={section.to} page={section.page} /></CardHead>
      {failed ? (
        <ReadError title={section.errorTitle ?? t('cannotLoad', { name: section.title })} error={section.metrics[0].error} onRetry={retryAll(section.metrics)} retrying={section.metrics.some((metric) => metric.retrying)} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-[repeat(auto-fit,minmax(8rem,1fr))]">{section.metrics.map((metric) => <MetricCell key={metric.id} metric={metric} />)}</div>
          {section.next ? <NextBlock next={section.next} headingId={`${headingId}-next`} /> : null}
        </>
      )}
      {section.links.length > 0 ? (
        <div className="flex flex-wrap gap-x-5 border-t border-line pt-2">
          {section.links.map((link) => <StaffLink key={link.to} to={link.to}><Icon name={link.icon} size={18} className="mr-1.5" />{link.label}</StaffLink>)}
        </div>
      ) : null}
      {section.health && !failed ? (
        <div className="border-t border-line pt-1">
          <More label={t('health.title')}>
            <FactRows rows={section.health.rows} />
            <p className="text-caption text-ink-2">{section.health.note}</p>
          </More>
        </div>
      ) : null}
    </section>
  );
}

/** The line that says what needs attention now (from the same read of the status as the operations panel). Loading says so; an error is said once, by the operations panel. */
export function AttentionLine({ attention }) {
  const t = useT(STAFF_MESSAGES);
  if (attention.status === 'off' || attention.status === 'error') return null;
  if (attention.status === 'loading') return <LoadingState embedded label={t('attention.checking')} shape="text" rows={1} />;
  const { line } = attention;
  const urgent = line.tone === 'attention';
  return (
    <div role="status" className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-4 py-2 text-label ${urgent ? 'bg-warning-soft text-warning' : 'bg-panel text-ink-2'}`}>
      <Icon name={urgent ? 'warning' : 'check-circle'} size={20} />
      <p className="min-w-0 flex-1 basis-48">{line.text}</p>
      {urgent ? <StaffLink to={STAFF_PAGES.serviceStatus.path}>{t('attention.link')}</StaffLink> : null}
    </div>
  );
}

/** "Status per layanan": the six switches, each named, with its state in WORDS beside its colour and its one latest change. */
export function ServicesPanel({ services }) {
  const t = useT(STAFF_MESSAGES);
  const loading = services.status === 'loading';
  return (
    <section aria-labelledby="staff-panel-services" aria-busy={loading ? 'true' : undefined} className={PANEL}>
      <CardHead icon={PAGE_ICONS.serviceControls} id="staff-panel-services" title={t('services.title')}><OpenLink to={STAFF_PAGES.serviceControls.path} page={t('page.serviceControls')} /></CardHead>
      {loading ? <div><StatBone /></div> : null}
      {services.status === 'error' ? <ReadError title={t('services.error')} error={services.error} onRetry={services.retry} retrying={services.retrying} /> : null}
      {services.status === 'ready' ? (
        <>
          <p className="text-label font-bold text-ink-2">{services.summary}</p>
          <ul className="mo-rows m-0 flex list-none flex-col divide-y divide-line p-0">
            {services.rows.map((row) => (
              <li key={row.code} className="flex min-w-0 items-center justify-between gap-3 py-2">
                <span className="flex min-w-0 flex-col">
                  <span className="break-words text-body font-bold text-ink">{row.label}</span>
                  <span className="break-words text-caption text-ink-2">{row.change}</span>
                </span>
                <SwitchState enabled={row.enabled} />
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

/** "Peran aktif": the roles of the session in words, and the page that explains them. It reads nothing. */
export function RolesPanel({ roles }) {
  const t = useT(STAFF_MESSAGES);
  return (
    <section aria-labelledby="staff-panel-roles" className={PANEL}>
      <CardHead icon="admin-panel-settings" id="staff-panel-roles" title={t('roles.title')} />
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
        {roles.map((role) => <li key={role} className="inline-flex min-h-8 items-center rounded-pill bg-bg px-3 text-label text-ink">{role}</li>)}
      </ul>
      <div><StaffLink to={STAFF_PAGES.access.path}>{t('roles.link')}<Icon name="arrow-forward" size={18} className="mo-arrow ml-1.5" /></StaffLink></div>
    </section>
  );
}
