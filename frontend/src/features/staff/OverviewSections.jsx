import { ErrorState, LoadingState } from '../../components/index.js';
import { STAFF_PAGES } from '../../utils/staffPermissions.js';
import { describeStaffReadError } from './staffModel.js';
import { StaffLink } from './StaffLink.jsx';

/**
 * The metric panels of the Staff Dashboard (UX-1B.3, FigCraft UX-2J). Pure presentation: every value arrives ready-made from overviewModel.js (which got it from an existing staff read), nothing is fetched or counted here. A figure is drawn ONLY
 * for a metric that is `ready`; while it loads a placeholder stands in (never a zero), and a metric that failed says so on its own, so one failure does not erase the figures that did arrive.
 */

const GRID = 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-4';
const TONES = { attention: 'bg-warning-soft', none: 'bg-bg' };

/** The retry of every distinct read behind some metrics, each asked once. */
const retryAll = (items) => () => {
  for (const retry of new Set(items.map((item) => item.retry).filter((retry) => typeof retry === 'function'))) retry();
};

/** After a 403 (the role changed): where the current roles are shown. Not for MFA_REQUIRED (that one says to sign in again) and not for any other failure. */
function AccessHint({ error }) {
  if (error?.status !== 403 || error?.code === 'MFA_REQUIRED') return null;
  return <div className="mt-2"><StaffLink to={STAFF_PAGES.access.path}>Lihat Peran dan Akses</StaffLink></div>;
}

function MetricCell({ metric }) {
  if (metric.status === 'error') {
    return (
      <div className="min-w-0 rounded-md bg-bg p-4">
        <ErrorState embedded title={`${metric.label} tidak dapat dimuat`} message={describeStaffReadError(metric.error)} requestId={metric.error?.requestId ?? null} onRetry={metric.retry} retrying={metric.retrying} />
        <AccessHint error={metric.error} />
      </div>
    );
  }
  return (
    <dl className={`m-0 flex min-w-0 flex-col gap-1 rounded-md p-4 ${TONES[metric.tone] ?? TONES.none}`} aria-busy={metric.status === 'loading' ? 'true' : undefined}>
      <dt className="break-words text-label font-bold text-ink-2">{metric.label}</dt>
      <dd className="m-0 flex min-w-0 flex-col gap-1">
        {metric.status === 'loading' ? (
          <>
            <span aria-hidden="true" className="mo-bone h-7 w-16" />
            <span className="sr-only">Memuat…</span>
          </>
        ) : (
          <>
            <span className="break-words text-section font-bold text-ink">{metric.value}</span>
            {metric.hint ? <span className="break-words text-caption text-ink-2">{metric.hint}</span> : null}
          </>
        )}
      </dd>
    </dl>
  );
}

function NextBlock({ next, note, headingId }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 border-t border-line pt-4" aria-labelledby={headingId} role="group">
      <h3 id={headingId} className="text-sub font-bold text-ink">Berikutnya di antrean</h3>
      {next.status === 'loading' ? (
        <div aria-busy="true">
          <span aria-hidden="true" className="mo-bone block h-4 w-3/5" />
          <span className="sr-only">Memuat…</span>
        </div>
      ) : null}
      {next.status === 'error' ? <p className="text-body text-ink-2">{describeStaffReadError(next.error)}</p> : null}
      {next.status === 'ready' && next.empty ? <p className="text-body text-ink-2">{next.emptyText}</p> : null}
      {next.status === 'ready' && !next.empty ? (
        <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[max-content_minmax(0,1fr)]">
          {next.rows.map((row) => (
            <div key={row.label} className="contents">
              <dt className="text-label font-bold text-ink-2">{row.label}</dt>
              <dd className="m-0 min-w-0 break-words text-body text-ink">{row.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {note && next.status === 'ready' && !next.empty ? <p className="text-caption text-ink-2">{note}</p> : null}
    </div>
  );
}

/** One domain panel: its title, its figures, optionally the next item of its queue, and the link to the page that works on them. */
export function DashboardSection({ section }) {
  const headingId = `staff-dashboard-${section.key}`;
  const failed = section.metrics.every((metric) => metric.status === 'error');
  const loading = section.metrics.some((metric) => metric.status === 'loading');
  return (
    <section aria-labelledby={headingId} aria-busy={loading ? 'true' : undefined} className="flex min-w-0 flex-col gap-4 rounded-card bg-panel p-5 shadow-card sm:p-6">
      <h2 id={headingId} className="min-w-0 break-words text-section font-bold text-ink">{section.title}</h2>
      {failed ? (
        <div>
          <ErrorState
            embedded
            title={section.errorTitle ?? `${section.title} tidak dapat dimuat`}
            message={describeStaffReadError(section.metrics[0].error)}
            requestId={section.metrics[0].error?.requestId ?? null}
            onRetry={retryAll(section.metrics)}
            retrying={section.metrics.some((metric) => metric.retrying)}
          />
          <AccessHint error={section.metrics[0].error} />
        </div>
      ) : (
        <>
          <div className={GRID}>{section.metrics.map((metric) => <MetricCell key={metric.id} metric={metric} />)}</div>
          {section.next ? <NextBlock next={section.next} note={section.nextNote} headingId={`${headingId}-next`} /> : null}
        </>
      )}
    </section>
  );
}

/** The line that says what needs attention now (from the same read of the status as the operations panel). Loading says so; an error is said once, by the operations panel. */
export function AttentionLine({ attention }) {
  if (attention.status === 'off' || attention.status === 'error') return null;
  if (attention.status === 'loading') return <LoadingState embedded label="Memeriksa apa yang perlu perhatian…" shape="text" rows={1} />;
  const { line } = attention;
  return (
    <div role="status" className={`flex flex-wrap items-center gap-x-3 rounded-md px-4 py-3 text-label ${line.tone === 'attention' ? 'bg-warning-soft text-warning' : 'bg-bg text-ink-2'}`}>
      <p className="min-w-[12rem] flex-1">{line.text}</p>
      {line.tone === 'attention' ? <StaffLink to={STAFF_PAGES.serviceStatus.path}>Lihat Status Layanan</StaffLink> : null}
    </div>
  );
}

// ---------------------------------------------------------------- the panels of UX-2J (all of them drawn from answers that the sections above already read)

const PANEL = 'flex min-w-0 flex-col gap-4 rounded-card bg-panel p-5 shadow-card sm:p-6';
const ROW = 'flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-line py-3 first:border-t-0';

/** A panel with its own heading. While its read loads it says so (placeholder bars, never a figure); a failure is said ONCE by the panel that owns the read (`quiet` panels draw nothing then). */
function Panel({ id, title, aside, state = 'ready', quiet = false, error, retry, retrying, errorTitle, children }) {
  if (state === 'error' && quiet) return null;
  const headingId = `staff-panel-${id}`;
  return (
    <section aria-labelledby={headingId} aria-busy={state === 'loading' ? 'true' : undefined} className={PANEL}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 id={headingId} className="min-w-0 break-words text-section font-bold text-ink">{title}</h2>
        {state === 'ready' && aside ? <span className="text-label font-bold text-ink-2">{aside}</span> : null}
      </div>
      {state === 'loading' ? (
        <div>
          <span aria-hidden="true" className="mo-bone block h-4 w-3/5" />
          <span className="sr-only">Memuat…</span>
        </div>
      ) : null}
      {state === 'error' ? (
        <div>
          <ErrorState embedded title={errorTitle ?? `${title} tidak dapat dimuat`} message={describeStaffReadError(error)} requestId={error?.requestId ?? null} onRetry={retry} retrying={retrying} />
          <AccessHint error={error} />
        </div>
      ) : null}
      {state === 'ready' ? children : null}
    </section>
  );
}

function FactRows({ rows }) {
  return (
    <dl className="m-0 flex flex-col">
      {rows.map((row) => (
        <div key={row.label} className={ROW}>
          <dt className="text-label text-ink-2">{row.label}</dt>
          <dd className="m-0 min-w-0 break-words text-body font-bold text-ink">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

const Note = ({ children }) => <p className="text-caption text-ink-2">{children}</p>;

/** "Status per layanan": the six switches, each named, with the state in WORDS beside its colour. */
export function ServicesPanel({ services }) {
  return (
    <Panel id="services" title="Status per layanan" aside={services.summary} state={services.status} error={services.error} retry={services.retry} retrying={services.retrying} errorTitle="Saklar layanan tidak dapat dimuat">
      <ul className="m-0 flex list-none flex-col p-0">
        {services.rows?.map((row) => (
          <li key={row.code} className={ROW}>
            <span className="min-w-0 break-words text-body text-ink">{row.label}</span>
            <span className={`inline-flex min-h-8 items-center gap-2 rounded-pill px-3 text-label font-bold ${row.enabled ? 'bg-bg text-ink' : 'bg-warning-soft text-warning'}`}>
              <span aria-hidden="true" className={`size-2 rounded-full ${row.enabled ? 'bg-gain' : 'bg-warning'}`} />
              {row.enabled ? 'Menyala' : 'Mati'}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** "Kesehatan antrean dan data" (TRADING_OPS). A failure of the status read is said by the operations panel, so this one is quiet then. */
export function HealthPanel({ health }) {
  return (
    <Panel id="health" title="Kesehatan antrean dan data" state={health.status} quiet>
      <FactRows rows={health.rows} />
      <Note>{health.note}</Note>
    </Panel>
  );
}

/** "Saklar Asisten AI" (AI_OPS). */
export function AiSwitchPanel({ aiSwitch }) {
  return (
    <Panel id="ai" title="Saklar Asisten AI" aside={aiSwitch.status === 'ready' ? (aiSwitch.enabled ? 'Menyala' : 'Mati') : null} state={aiSwitch.status} quiet>
      <FactRows rows={aiSwitch.rows} />
      {aiSwitch.note ? <Note>{aiSwitch.note}</Note> : null}
    </Panel>
  );
}

/** "Perubahan terakhir tiap saklar" (SECURITY_OPS). */
export function LastChangesPanel({ lastChanges }) {
  return (
    <Panel id="changes" title="Perubahan terakhir tiap saklar" state={lastChanges.status} quiet>
      {lastChanges.rows.length === 0 ? <p className="text-body text-ink-2">Belum ada perubahan saklar yang tercatat.</p> : <FactRows rows={lastChanges.rows.map((row) => ({ label: row.label, value: row.value }))} />}
      <Note>{lastChanges.note}</Note>
    </Panel>
  );
}

/** "Modul yang dapat Anda buka" (ADMIN): ADMIN is not a full access, so what its grants do not open is said with the role it needs. */
export function ModulesPanel({ modules }) {
  return (
    <Panel id="modules" title="Modul yang dapat Anda buka">
      <ul className="m-0 flex list-none flex-col p-0">
        {modules.rows.map((row) => (
          <li key={row.page} className={ROW}>
            <span className="min-w-0 break-words text-body text-ink">{row.title}</span>
            <span className={`inline-flex min-h-8 items-center rounded-pill px-3 text-label font-bold ${row.available ? 'bg-bg text-ink' : 'bg-warning-soft text-warning'}`}>{row.available ? 'Dapat dibuka' : row.need}</span>
          </li>
        ))}
      </ul>
      {modules.note ? <Note>{modules.note}</Note> : null}
    </Panel>
  );
}

/** "Pintasan Penerbitan Riset": the two routes the research module already has. */
export function ShortcutsPanel({ shortcuts }) {
  return (
    <Panel id="shortcuts" title={shortcuts.title}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        {shortcuts.links.map((link) => <StaffLink key={link.to} to={link.to}>{link.label}<span aria-hidden="true" className="ml-1.5">→</span></StaffLink>)}
      </div>
      <Note>{shortcuts.note}</Note>
    </Panel>
  );
}

/** "Pekerjaan menunggu": ONE list with every page the user may open, each with a line from the answers read here and the link to it. It replaces the cards that repeated these links. */
export function WorkPanel({ work }) {
  return (
    <Panel id="work" title="Pekerjaan menunggu">
      <ul className="m-0 flex list-none flex-col p-0">
        {work.map((row) => (
          <li key={row.page} className={ROW}>
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="min-w-0 break-words text-body font-bold text-ink">{row.title}</span>
              <span className={`break-words text-label ${row.tone === 'error' ? 'text-warning' : 'text-ink-2'}`}>{row.text}</span>
            </div>
            <StaffLink to={row.to} aria-label={`Buka ${row.title}`}>Buka<span aria-hidden="true" className="ml-1.5">→</span></StaffLink>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** "Peran aktif": the roles of the session in words, and the page that explains them. It reads nothing. */
export function RolesPanel({ roles }) {
  return (
    <Panel id="roles" title="Peran aktif">
      <p className="m-0 break-words text-body text-ink">{roles.labels.join(', ')}</p>
      <div><StaffLink to={roles.link.to}>{roles.link.label}<span aria-hidden="true" className="ml-1.5">→</span></StaffLink></div>
    </Panel>
  );
}
