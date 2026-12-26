import { EmptyState, MaskedValue } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { describeGrant, STAFF_GRANTS } from '../../utils/staffPermissions.js';
import { STAFF_MESSAGES } from './messages.js';
import { CARD, CardHead, Fact, GOLDEN, PAGE, PageTop } from './StaffParts.jsx';

const CHIP = 'inline-flex min-h-8 items-center rounded-pill bg-bg px-3 text-label text-ink';

/**
 * "Pengaturan" (FigCraft "Staf · Pengaturan"): what the session says about this account (the user name and the ACTIVE grants, from GET /me) and how the session is protected. Read only: the server offers no staff setting to change,
 * so "Preferensi" says so in words and draws no switch, field or button. It fetches nothing.
 *
 * @param {object} props
 * @param {string} props.username
 * @param {{ known: string[], unknown: string[] }} props.grants see readStaffGrants
 */
export function StaffSettingsPage({ username, grants }) {
  const t = useT(STAFF_MESSAGES);
  const language = useLanguage();
  const held = STAFF_GRANTS.filter((code) => grants.known.includes(code));
  return (
    <div className={PAGE}>
      <PageTop title={t('settings.title')} lead={t('settings.lead')} />
      <div className={GOLDEN}>
        <section aria-labelledby="akun-staf" className={`${CARD} flex flex-col gap-4`}>
          <CardHead icon="person" id="akun-staf" title={t('settings.account')} />
          <dl className="flex flex-col gap-4">
            <Fact icon="person" label={t('settings.username')}>{username ? <MaskedValue value={username} kind="username" label={t('settings.username')} /> : '—'}</Fact>
            <Fact icon="admin-panel-settings" label={t('roles.title')}>
              {held.length + grants.unknown.length === 0 ? (
                <EmptyState embedded title={t('access.none')} description={t('access.noneText')} />
              ) : (
                <ul aria-label={t('roles.title')} className="mt-1 flex flex-wrap gap-2 font-normal">
                  {held.map((code) => <li key={code} className={CHIP}>{describeGrant(code, language)}</li>)}
                  {grants.unknown.map((code) => <li key={code} className={CHIP}>{describeGrant(code, language)}: <span className="ml-1 break-all">{code}</span></li>)}
                </ul>
              )}
            </Fact>
            <Fact icon="schedule" label={t('settings.expiry')}>{t('settings.expiryText')}</Fact>
          </dl>
        </section>
        <div className="flex min-w-0 flex-col gap-5">
          <section aria-labelledby="keamanan-sesi" className={`${CARD} flex flex-col gap-4`}>
            <CardHead icon="lock" id="keamanan-sesi" title={t('settings.session')} />
            <dl className="flex flex-col gap-4">
              <Fact icon="check-circle" label={t('settings.mfa')}>{t('settings.mfaText')}</Fact>
              <Fact icon="logout" label={t('settings.end')}>{t('settings.endText')}</Fact>
            </dl>
          </section>
          <section aria-labelledby="preferensi" className={`${CARD} flex flex-col gap-3`}>
            <CardHead icon="settings" tone="quiet" id="preferensi" title={t('settings.preferences')} />
            <p className="text-label text-ink-2">{t('settings.preferencesText')}</p>
          </section>
        </div>
      </div>
    </div>
  );
}
