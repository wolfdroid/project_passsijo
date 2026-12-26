import { Icon } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { describeGrant, STAFF_DOMAIN_PAGES, STAFF_GRANTS, STAFF_PAGES } from '../../utils/staffPermissions.js';
import { STAFF_MESSAGES } from './messages.js';
import { PAGE_ICONS } from './staffModel.js';
import { StaffLink } from './StaffLink.jsx';
import { CARD, CardHead, GOLDEN, IconTile, PAGE, PageTop } from './StaffParts.jsx';

/** The rules that most often surprise a new staff member, and what a step does NOT do. Each says only what the console does; none promises a feature that is not there. */
const RULES = Object.freeze({ admin: 'lock', twoPeople: 'group', refused: 'block' });
const REMEMBER = Object.freeze({ approved: 'check-circle', uncertain: 'help', grants: 'person', missing: 'schedule' });

function Notes({ items, label }) {
  const t = useT(STAFF_MESSAGES);
  return (
    <ul aria-label={label} className="mo-rows flex flex-col divide-y divide-line">
      {Object.entries(items).map(([key, icon]) => (
        <li key={key} className="flex min-w-0 items-start gap-3 py-3">
          <Icon name={icon} size={20} className="mt-px text-ink-3" />
          <div className="min-w-0">
            <h3 className="text-label font-bold text-ink">{t(`guide.${key}`)}</h3>
            <p className="text-label text-ink-2">{t(`guide.${key}Text`)}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * "Panduan Staf" (FigCraft "Panduan staf"): a read-only explanation of the console: which menu each role opens (with a link only to the menus THIS person may open), the rules that most often surprise a new staff member, and
 * what to remember while working. Plain text and the permission table (the one the menu and the route guard use, so this page cannot drift from them); it fetches nothing and invents no figure or feature.
 *
 * @param {object} props
 * @param {string[]} [props.openPages] the domain pages (keys of STAFF_PAGES) this person may open, from the same permission table as the menu; a menu not in it has no link
 */
export function StaffGuidePage({ openPages = [] }) {
  const t = useT(STAFF_MESSAGES);
  const language = useLanguage();
  return (
    <div className={PAGE}>
      <PageTop title={t('guide.title')} lead={t('guide.lead')} />
      <div className={GOLDEN}>
        <section aria-labelledby="menu-peran" className={`${CARD} flex flex-col gap-2`}>
          <CardHead icon="dashboard" id="menu-peran" title={t('guide.menus')} />
          <ul aria-label={t('guide.menusList')} className="mo-rows flex flex-col divide-y divide-line">
            {STAFF_DOMAIN_PAGES.map((page) => (
              <li key={page} className="flex min-w-0 flex-wrap items-center gap-3 py-3 sm:flex-nowrap">
                <IconTile name={PAGE_ICONS[page]} tone="quiet" />
                <div className="min-w-0 flex-1 basis-48">
                  <p className="text-body font-bold text-ink">{t(`guide.${page}`)}</p>
                  <p className="text-label text-ink-2">{t(`guide.${page}Text`)}</p>
                  <p className="text-caption text-ink-2">{t('guide.roles')}{STAFF_GRANTS.filter((code) => STAFF_PAGES[page].grants.includes(code)).map((code) => describeGrant(code, language)).join(', ')}</p>
                </div>
                {openPages.includes(page) ? (
                  <StaffLink to={STAFF_PAGES[page].path} aria-label={t('openPage', { page: t(`guide.${page}`) })}>{t('open')}<Icon name="arrow-forward" size={18} className="mo-arrow ml-1.5" /></StaffLink>
                ) : (
                  <p className="flex items-center gap-1.5 text-caption text-ink-2"><Icon name="lock" size={16} />{t('guide.closed')}</p>
                )}
              </li>
            ))}
          </ul>
        </section>
        <div className="flex min-w-0 flex-col gap-5">
          <section aria-labelledby="aturan-penting" className={`${CARD} flex flex-col gap-1`}>
            <CardHead icon="gavel" id="aturan-penting" title={t('guide.rules')} />
            <Notes items={RULES} label={t('guide.rules')} />
          </section>
          <section aria-labelledby="yang-perlu-diingat" className={`${CARD} flex flex-col gap-1`}>
            <CardHead icon="info" id="yang-perlu-diingat" title={t('guide.remember')} />
            <Notes items={REMEMBER} label={t('guide.rememberList')} />
          </section>
        </div>
      </div>
    </div>
  );
}
