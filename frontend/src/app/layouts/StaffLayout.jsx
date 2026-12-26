import { useId, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { ChoiceGroup, Icon, IconButton } from '../../components/index.js';
import { LANGUAGES, useT } from '../../i18n/index.js';
import { useAuthStore } from '../../stores/useAuthStore.js';
import { usePreferencesStore } from '../../stores/usePreferencesStore.js';
import { visibleStaffNav } from '../../utils/staffPermissions.js';
import { STAFF_FOOTER_NAV, STAFF_NAV_GROUPS } from '../navigation.js';
import { usePageEntrance } from '../usePageEntrance.js';
import { useRouteFocus } from '../useRouteFocus.js';
import { BrandLogo } from './BrandLogo.jsx';
import { SHELL_MESSAGES } from './messages.js';
import { ProductOf } from './SiteFooter.jsx';
import { staffPageTitleKey } from './staffPageTitle.js';
import { UserAvatar } from './UserAvatar.jsx';
import { useExit } from './useExit.js';
import { useOverlayMenu } from './useOverlayMenu.js';

const ITEM = 'mo-control mo-tint focus-ring-light flex min-h-11 items-center gap-3 rounded-sm border-l-4 px-2 py-2 text-left text-body';
const GROUP_TITLE = 'px-3 pb-1 text-label text-nav-ink';

function StaffNavLink({ item, onNavigate }) {
  const t = useT(SHELL_MESSAGES);
  return (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      className={({ isActive }) => `${ITEM} ${isActive ? 'border-orange bg-nav-active font-bold text-on-deep' : 'border-transparent text-nav-ink hover:bg-nav-active'}`}
    >
      <span className="mo-icon shrink-0"><Icon name={item.icon} size={22} /></span>
      <span className="min-w-0 break-words">
        {t(item.labelKey)}
        {item.noteKey ? ' ' : null}
        {item.noteKey ? <span className="block text-label font-normal text-nav-ink">{t(item.noteKey)}</span> : null}
      </span>
    </NavLink>
  );
}

/**
 * Layout of the staff workspace (FigCraft "BIONS Konsol Staf"): a dark-teal sidebar with the groups of navigation.js, then
 * Bantuan and Akun, and the BNI Sekuritas identity; and a header with the page title, the language and the simulation chip.
 *
 * On a screen narrower than 1024px the sidebar becomes a top bar and its navigation opens over the page (L03) with the "Menu" button,
 * so navigation is never lost on a small screen. Escape, another page, or a press or focus outside the sidebar closes it (useOverlayMenu.js). From 1024px the button at the start of the header hides the sidebar and shows it again; that lasts until the page is reloaded. "Keluar" asks the sign-out service (useExit.js).
 * The simulation chip is in the header at every width.
 */
export function StaffLayout() {
  const [sidebar, setSidebar] = useState(true); // from 1024px
  const panelId = useId();
  const sidebarId = useId();
  const { pathname } = useLocation();
  const mainRef = useRouteFocus();
  const page = usePageEntrance();
  const { pending, message, exit } = useExit();
  const { open: menuOpen, close, toggle: toggleMenu, boxRef, buttonRef, onBlur } = useOverlayMenu(page.key, pending);
  const t = useT(SHELL_MESSAGES);
  const language = usePreferencesStore((state) => state.language);
  const setPreferences = usePreferencesStore((state) => state.setPreferences);
  const user = useAuthStore((state) => state.user);
  const groups = visibleStaffNav(STAFF_NAV_GROUPS, user); // only what the grants of the session open (Batch 21b); the server still decides
  const help = visibleStaffNav([{ titleKey: '', items: STAFF_FOOTER_NAV }], user).flatMap((group) => group.items);

  return (
    <div className={`mo-side min-h-screen bg-bg lg:grid ${sidebar ? 'lg:grid-cols-[272px_minmax(0,1fr)]' : 'lg:grid-cols-[0px_minmax(0,1fr)]'}`}>
      <a href="#konten-utama" className="focus-ring-light sr-only rounded-sm bg-panel px-4 py-2 font-bold focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50">
        {t('skip')}
      </a>
      <aside
        id={sidebarId}
        ref={boxRef}
        onBlur={onBlur}
        className={`relative bg-teal-deep text-nav-ink lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden lg:[scrollbar-color:var(--color-nav-ink)_transparent] lg:[scrollbar-width:thin] ${sidebar ? '' : 'lg:invisible'}`}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 lg:min-w-64 lg:px-6 lg:pb-6 lg:pt-6">
          <Link to="/staff" aria-label={t('staff.home')} className="focus-ring-light inline-flex min-h-11 items-center rounded-sm">
            <BrandLogo tone="white" className="h-9 w-auto" />
          </Link>
          <button
            ref={buttonRef}
            type="button"
            aria-expanded={menuOpen}
            aria-controls={panelId}
            onClick={toggleMenu}
            className="mo-control mo-tint focus-ring-light inline-flex min-h-11 items-center rounded-pill border border-nav-ink px-4 font-bold text-on-deep hover:bg-nav-active lg:hidden"
          >
            <span className="mo-face">
              {t('menu')}
              <span className="mo-chevron"><Icon name="chevron-down" size={16} /></span>
            </span>
          </button>
        </div>

        {/* 4.25rem is the height of the top bar. */}
        <div id={panelId} className={`${menuOpen ? 'mo-sheet flex' : 'hidden'} absolute inset-x-0 top-full z-20 max-h-[calc(100dvh-4.25rem)] flex-col gap-6 overflow-y-auto bg-teal-deep px-3 pb-6 shadow-overlay lg:static lg:z-auto lg:flex lg:max-h-none lg:min-w-64 lg:flex-1 lg:overflow-visible lg:bg-transparent lg:shadow-none`}>
          <nav aria-label={t('staff.nav')} className="flex flex-col gap-6">
            {groups.map((group) => (
              <div key={group.titleKey}>
                <p className={GROUP_TITLE}>{t(group.titleKey)}</p>
                <ul className="flex flex-col gap-1">
                  {group.items.map((item) => (
                    <li key={item.to}>
                      <StaffNavLink item={item} onNavigate={close} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>

          <nav aria-label={t('staff.helpNav')} className="flex flex-col gap-4 border-t border-nav-active pt-4 lg:mt-auto">
            {help.length > 0 ? (
              <div>
                <p className={GROUP_TITLE}>{t('staff.group.help')}</p>
                <ul className="flex flex-col gap-1">
                  {help.map((item) => (
                    <li key={item.to}>
                      <StaffNavLink item={item} onNavigate={close} />
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div>
              <p className={GROUP_TITLE}>{t('staff.group.account')}</p>
              <ul className="flex flex-col gap-1">
                <li>
                  <button
                    type="button"
                    aria-busy={pending ? 'true' : undefined}
                    aria-disabled={pending ? 'true' : undefined}
                    onClick={exit}
                    className={`${ITEM} w-full border-transparent text-nav-ink hover:bg-nav-active aria-disabled:cursor-wait aria-disabled:opacity-70`}
                  >
                    <span className="mo-icon shrink-0"><Icon name="logout" size={22} /></span>
                    {t(pending ? 'exiting' : 'exit')}
                  </button>
                  {message ? <p role="alert" className="px-3 pt-1 text-label font-bold text-on-deep">{message}</p> : null}
                </li>
              </ul>
            </div>
            <ProductOf className="border-t border-nav-active px-3 pt-4" />
          </nav>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="px-4 py-4 md:px-6 lg:px-10">
          {/* the same width as the pages (StaffParts PAGE), so both keep one left edge when the sidebar is hidden */}
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="flex min-w-0 items-center gap-3">
            {/* Its tooltip is under it: above it there is only the top edge of the window. */}
            <IconButton icon="sidebar" size={20} variant="outline" label={t(sidebar ? 'staff.hideNav' : 'staff.showNav')} tipSide="start" aria-controls={sidebarId} onClick={() => setSidebar(!sidebar)} className="max-lg:hidden after:bottom-auto! after:top-[calc(100%+6px)]!" />
            <p className="min-w-0 break-words text-section font-bold text-ink">{t(staffPageTitleKey(pathname))}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {/* The widest sentence of both languages fits this width, so nothing beside it moves when the language changes. */}
            <span role="note" className="inline-flex min-h-8 min-w-52 items-center justify-center rounded-pill bg-sim px-2 text-caption font-bold text-on-bright sm:min-w-60 sm:text-label">
              {t('staff.chip')}
            </span>
            <ChoiceGroup
              hideLegend
              legend={t('language')}
              value={language}
              onChange={(value) => setPreferences({ language: value })}
              options={LANGUAGES.map((value) => ({ value, label: value.toUpperCase(), lang: value }))}
              className="w-28"
            />
            <span className="hidden sm:inline-flex"><UserAvatar /></span>
          </div>
          </div>
        </header>
        <main id="konten-utama" ref={mainRef} tabIndex={-1} className="min-w-0 flex-1 px-4 pb-10 focus:outline-none md:px-6 lg:px-10">
          <div key={page.key} className={page.className}>
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
