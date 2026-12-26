import { EmptyState, ErrorState, LoadingState, StatusBadge, Timestamp } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { SETTINGS_MESSAGES } from './messages.js';
import { SettingsCard } from './SettingsCard.jsx';

function Section({ title, titleId, section, loadingLabel, errorTitle, empty, children }) {
  const t = useT(SETTINGS_MESSAGES);
  return (
    <SettingsCard labelledBy={titleId}>
      <h2 id={titleId} className="text-section text-ink">{title}</h2>
      {section.status === 'loading' ? <LoadingState embedded label={loadingLabel} shape="text" rows={3} className="mt-6 min-h-[160px]" /> : null}
      {section.status === 'error' ? (
        <ErrorState embedded className="mt-6" title={errorTitle} message={section.errorMessage} requestId={section.error?.requestId ?? null} onRetry={section.retry} retrying={section.retrying} />
      ) : null}
      {section.status === 'ready' && empty ? <EmptyState embedded className="mt-6" title={empty.title} description={empty.description} /> : null}
      {section.status === 'ready' && !empty ? (
        <>
          {section.stale ? <p role="status" className="mt-4 rounded-md bg-warning-soft px-4 py-3 text-label text-warning">{t('stale')}</p> : null}
          {children}
        </>
      ) : null}
    </SettingsCard>
  );
}

/**
 * The "Notifikasi & izin" tab (FigCraft s32), READ-ONLY (Batch 17d, decisions K6 and K5): where notifications are delivered (Di BIONS, Email, Push: the state the server reports, nothing promised), the sentence of the design that choices
 * per kind of notification are not available in this version, and the policies the customer has decided on (what the server says, no way to change them). No switch, no Save, no browser permission request and no push subscription.
 * It draws the sections it is given and fetches nothing.
 *
 * @param {{ view: { preferences: object, consents: object } }} props
 */
export function NotificationSettingsPanel({ view }) {
  const { preferences, consents } = view;
  const channels = preferences.data?.channels ?? [];
  const noPreferences = preferences.status === 'ready' && !preferences.data.offered;
  const t = useT(SETTINGS_MESSAGES);
  return (
    <div className="flex flex-col gap-6">
      <Section title={t('prefs.title')} titleId="notifikasi-saluran-title" section={preferences} loadingLabel={t('prefs.loading')} errorTitle={t('prefs.error')}
        empty={noPreferences ? { title: t('prefs.emptyTitle'), description: t('prefs.emptyText') } : null}>
        <ul aria-label={t('prefs.list')} className="mt-6 divide-y divide-line">
          {channels.map((channel) => (
            <li key={channel.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
              <div className="min-w-0">
                <p className="text-body font-bold text-ink">{channel.label}</p>
                {channel.locked > 0 ? <p className="text-caption text-ink-2">{t('prefs.locked', { count: channel.locked })}</p> : null}
              </div>
              <StatusBadge tone={channel.tone}>{channel.status}</StatusBadge>
            </li>
          ))}
        </ul>
        <p className="mt-4 rounded-md bg-bg px-4 py-3 text-label text-ink-2">{t('prefs.perType')}</p>
      </Section>

      <Section title={t('consents.title')} titleId="kebijakan-title" section={consents} loadingLabel={t('consents.loading')} errorTitle={t('consents.error')}
        empty={consents.status === 'ready' && consents.data.rows.length === 0 ? { title: t('consents.emptyTitle'), description: t('consents.emptyText') } : null}>
        <ul aria-label={t('consents.list')} className="mt-6 divide-y divide-line">
          {consents.data?.rows.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
              <div className="min-w-0">
                <p className="break-words text-body font-bold text-ink">{row.label}</p>
                <p className="text-caption text-ink-2">
                  {t('consents.version', { no: row.version })}
                  {row.decidedAt ? <>{t('consents.decided')}<Timestamp value={row.decidedAt} /></> : null}
                </p>
              </div>
              <StatusBadge tone={row.status.tone}>{row.status.label}</StatusBadge>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-label text-ink-2">{t('consents.readOnly')}</p>
      </Section>
    </div>
  );
}
