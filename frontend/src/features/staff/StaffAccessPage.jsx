import { EmptyState, Icon } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { maskUsername } from '../../utils/credentialMask.js';
import { describeGrant, STAFF_DOMAIN_PAGES, STAFF_GRANTS, STAFF_PAGES } from '../../utils/staffPermissions.js';
import { STAFF_MESSAGES } from './messages.js';
import { PAGE_ICONS } from './staffModel.js';
import { CARD, CardHead, GOLDEN, PAGE, PageTop } from './StaffParts.jsx';

/** The pages a known grant opens, from the same table the menu uses. */
const opensOf = (code) => STAFF_DOMAIN_PAGES.filter((page) => STAFF_PAGES[page].grants.includes(code));

/**
 * "Peran dan Akses" (FigCraft "Peran dan akses"): what THIS person can open now, from the profile of the session (GET /me): the user name and the ACTIVE grants, and a table of which role opens which module, drawn from the same table
 * as the menu and the route guard (so it cannot drift from them). Read only, and nothing here changes a role: making, changing, giving or taking away a role is not offered by the server to this console, and the page says so. A grant
 * this app does not know is shown as "Peran lain" with its code as plain text; it opens no page. It fetches nothing.
 *
 * @param {object} props
 * @param {string} props.username
 * @param {{ known: string[], unknown: string[] }} props.grants see readStaffGrants
 */
export function StaffAccessPage({ username, grants }) {
  const t = useT(STAFF_MESSAGES);
  const language = useLanguage();
  const held = STAFF_GRANTS.filter((code) => grants.known.includes(code));
  const names = opensOf('ADMIN').map((page) => t(`page.${page}`));
  const adminPages = `${names.slice(0, -1).join(', ')}, ${t('access.and')} ${names.at(-1)}`;
  return (
    <div className={PAGE}>
      <PageTop title={t('access.title')} lead={t('access.lead')} />
      <div className={GOLDEN}>
        <div className="flex min-w-0 flex-col gap-5 xl:order-2">
          <section aria-labelledby="akses-saya" className={`${CARD} flex flex-col gap-3`}>
            <CardHead icon="person" id="akses-saya" title={t('access.mine')} />
            <p className="text-label text-ink-2">{t('access.signedIn')} <span className="break-words font-bold text-ink">{maskUsername(username) || '—'}</span></p>
            {held.length + grants.unknown.length === 0 ? (
              <EmptyState embedded title={t('access.none')} description={t('access.noneText')} />
            ) : (
              <ul aria-label={t('roles.title')} className="flex flex-col divide-y divide-line">
                {held.map((code) => (
                  <li key={code} className="flex flex-col gap-0.5 py-2">
                    <span className="text-body font-bold text-ink">{describeGrant(code, language)}</span>
                    <span className="text-caption text-ink-2">{opensOf(code).map((page) => t(`page.${page}`)).join(', ')}</span>
                  </li>
                ))}
                {grants.unknown.map((code) => (
                  <li key={code} className="flex flex-col gap-0.5 py-2">
                    <span className="text-body font-bold text-ink">{describeGrant(code, language)}: <span className="break-all font-normal">{code}</span></span>
                    <span className="text-caption text-ink-2">{t('access.opensNothing')}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-labelledby="administrasi-peran" className={`${CARD} flex flex-col gap-3`}>
            <CardHead icon="lock" tone="quiet" id="administrasi-peran" title={t('access.manage')} />
            <p className="text-label text-ink-2"><span className="font-bold">{t('unavailable')}</span>. {t('access.manageText')}</p>
          </section>
        </div>
        <section aria-labelledby="peran-modul" className={`${CARD} flex flex-col gap-3`}>
          <CardHead icon="admin-panel-settings" id="peran-modul" title={t('access.table')} />
          <p className="text-label text-ink-2">{t('access.adminNote', { pages: adminPages })}</p>
          <div role="region" aria-label={t('access.scroll')} tabIndex={0} className="focus-ring relative overflow-x-auto rounded-sm">
            <table className="w-full min-w-[500px] table-fixed border-collapse text-left text-label">
              <caption className="sr-only">{t('access.caption')}</caption>
              <thead>
                <tr className="border-b border-line align-bottom">
                  <th scope="col" className="w-32 px-2 py-2 font-bold text-ink-2">{t('access.role')}</th>
                  {STAFF_DOMAIN_PAGES.map((page) => (
                    <th key={page} scope="col" className="px-0.5 py-2 text-center text-caption font-bold text-ink-2">
                      <span className="mb-1 flex justify-center text-ink-3"><Icon name={PAGE_ICONS[page]} size={20} /></span>
                      {t(`page.${page}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {STAFF_GRANTS.map((code) => (
                  <tr key={code} className={`border-b border-line last:border-b-0 ${grants.known.includes(code) ? 'bg-primary-soft' : ''}`}>
                    <th scope="row" className="py-2 pl-2 font-bold text-ink">
                      {describeGrant(code, language)}
                      {grants.known.includes(code) ? <span className="block text-caption font-normal text-ink-2">{t('access.yours')}</span> : null}
                    </th>
                    {STAFF_DOMAIN_PAGES.map((page) => {
                      const opens = STAFF_PAGES[page].grants.includes(code);
                      return (
                        <td key={page} className="px-1 py-2 text-center">
                          {opens ? <Icon name="check-circle" size={20} className="align-middle text-primary-ink" /> : <span aria-hidden="true" className="text-ink-3">—</span>}
                          <span className="sr-only">{t(opens ? 'access.yes' : 'access.no')}</span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
