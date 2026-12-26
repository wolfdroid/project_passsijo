import { ErrorState, InlineNotice, LoadingState, MaskedValue, StatusBadge } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { SETTINGS_MESSAGES } from './messages.js';
import { SettingsCard } from './SettingsCard.jsx';

/** One line of the account: the label in its own column, then the value, so the values share one left edge. */
function Row({ label, children }) {
  return (
    <div className="grid items-center gap-x-6 gap-y-1 py-4 sm:grid-cols-[200px_minmax(0,1fr)]">
      <dt className="text-ink-2">{label}</dt>
      <dd className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-ink">{children}</dd>
    </div>
  );
}

/**
 * The "Profil" tab (FigCraft s30), READ-ONLY (Batch 17d, decision K3): the account as GET /me says it. There is NO Save or Cancel and no field to type in, because the contract has no endpoint that changes the account's name
 * (PUT /me/profile belongs to the Community profile and is not used here: the panel says where that one is changed). It draws the section it is given and fetches nothing.
 *
 * @param {{ section: { status: 'loading' | 'error' | 'ready', data: object | null, errorMessage?: string, error?: object | null, retry: () => void, retrying: boolean, stale: boolean } }} props
 */
export function ProfilePanel({ section }) {
  const t = useT(SETTINGS_MESSAGES);
  return (
    <SettingsCard labelledBy="profil-akun-title">
      <h2 id="profil-akun-title" className="text-section text-ink">{t('profile.title')}</h2>
      {section.status === 'loading' ? <LoadingState embedded label={t('profile.loading')} shape="text" rows={3} className="mt-6 min-h-[160px]" /> : null}
      {section.status === 'error' ? (
        <ErrorState embedded className="mt-6" title={t('profile.error')} message={section.errorMessage} requestId={section.error?.requestId ?? null} onRetry={section.retry} retrying={section.retrying} />
      ) : null}
      {section.status === 'ready' ? (
        <>
          {section.stale ? <p role="status" className="mt-4 rounded-md bg-warning-soft px-4 py-3 text-label text-warning">{t('stale')}</p> : null}
          <dl className="mt-4 divide-y divide-line text-body">
            <Row label={t('profile.username')}><MaskedValue value={section.data.username} kind="username" label={t('profile.username')} /></Row>
            <Row label={t('profile.email')}>
              {section.data.email === null ? <span className="break-all">{section.data.emailLabel}</span> : <MaskedValue value={section.data.email} kind="email" label={t('profile.email')} />}
              {section.data.emailVerifiedLabel ? <StatusBadge tone={section.data.emailVerified ? 'aktif' : 'menunggu'}>{section.data.emailVerifiedLabel}</StatusBadge> : null}
            </Row>
            <Row label={t('profile.status')}>{section.data.statusLabel}</Row>
          </dl>
          <InlineNotice tone="info" className="mt-6">
            {t('profile.note')}
          </InlineNotice>
        </>
      ) : null}
    </SettingsCard>
  );
}
