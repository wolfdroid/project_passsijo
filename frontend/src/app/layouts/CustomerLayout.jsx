import { useId, useMemo, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { Button, Icon, MockDataBadge, ModeSwitch, SimulationNote } from '../../components/index.js';
import { getConfig } from '../../config.js';
import { AssistantChat } from '../../features/education/AssistantChat.jsx';
import { PantauanContext } from '../../features/market/pantauanContext.js';
import { PantauanStrip } from '../../features/market/PantauanStrip.jsx';
import { MarketLinkContext } from '../../features/market/marketLinks.js';
import { usePantauan } from '../../features/market/usePantauan.js';
import { NotificationFeedContext } from '../../features/notifications/notificationContext.js';
import { useNotificationFeed } from '../../features/notifications/useNotificationFeed.js';
import { useT } from '../../i18n/index.js';
import { isAiEnabled } from '../../services/educationApi.js';
import { CUSTOMER_NAV } from '../navigation.js';
import { ListLink } from '../ReturnLink.jsx';
import { usePageEntrance } from '../usePageEntrance.js';
import { growFromPress } from '../../hooks/pressPoint.js';
import { useRouteFocus } from '../useRouteFocus.js';
import { AccountMenu } from './AccountMenu.jsx';
import { BrandLogo } from './BrandLogo.jsx';
import { SHELL_MESSAGES } from './messages.js';
import { SiteFooter } from './SiteFooter.jsx';
import { NotificationMenu } from './NotificationMenu.jsx';
import { useOverlayMenu } from './useOverlayMenu.js';

const renderLink = (props) => <ListLink {...props} />;
const FRAME = 'mx-auto w-full max-w-[1440px] px-4 md:px-6 xl:px-20';

/**
 * Layout of the signed-in customer area (prototype "Beranda · Nav atas").
 *
 * Header: logo, main navigation, ModeSwitch, the notification bell (NotificationMenu: Batch 17c), account menu. From 1280px (xl) the navigation and the
 * ModeSwitch sit in the header row; below that they are in one panel that the "Menu" button opens over the page (L03), so nothing
 * overflows, stacks or moves on a narrow screen. Escape, another page, or a press or focus outside the header closes it (useOverlayMenu.js). Under the header: the "Pantauan"
 * strip (Batch 10d: ONE read of the customer's watchlists, drawn by PantauanStrip, and shared with Pasar and Detail saham through PantauanContext), the page, and the disclaimer.
 * The layout is only ever rendered for a signed-in customer (the route guard), so the read starts and stops with that session.
 *
 * "Simulasi — menggunakan uang virtual" is a small line under the logo of every page (SimulationNote, 2026-12-28); there is no coloured strip (2026-12-22, at the owner's request).
 * MockDataBadge (where the data comes from) appears only while the mock API is in use.
 * The learning assistant (AssistantChat) is drawn only in a build that switches it on: its round button from 1280px, where the margin has room for it, and an entry of the menu below that. A page opens it with the function in the Outlet's context, which is undefined when there is no assistant.
 */
export function CustomerLayout() {
  const [chatOpen, setChatOpen] = useState(false);
  const hasAssistant = isAiEnabled();
  const panelId = useId();
  const mainRef = useRouteFocus();
  const page = usePageEntrance();
  const { open: menuOpen, close: closeMenu, toggle: toggleMenu, boxRef, buttonRef, onBlur } = useOverlayMenu(page.key);
  const isMock = useMemo(() => getConfig().isMock, []);
  const pantauan = usePantauan();
  const t = useT(SHELL_MESSAGES);
  const notifications = useNotificationFeed(); // Batch 17c: ONE read of the notifications (page 1 and the server's unread count): at mount, when the bell opens, after a write; no timer

  return (
    <NotificationFeedContext.Provider value={notifications}>
    <div className="flex min-h-screen flex-col bg-bg">
      {/* no jump by the browser: its history entry is one the router can not count, and the back guard (src/app/LeaveGuard.jsx) needs the count */}
      <a href="#konten-utama" onClick={(event) => { event.preventDefault(); mainRef.current?.focus(); }} className="focus-ring sr-only rounded-sm bg-panel px-4 py-2 font-bold focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50">
        {t('skip')}
      </a>
      <header ref={boxRef} onBlur={onBlur} className="relative bg-panel">
        <div className={`${FRAME} flex flex-wrap items-center gap-x-4 gap-y-1 py-2 sm:gap-y-2 sm:py-3 xl:flex-nowrap`}>
          {/* the negative margins keep the header at 4.25rem; on a phone the note gets its own line under the buttons (5rem); at xl it takes two, so the menu keeps its room */}
          <div className="contents sm:-my-1.5 sm:flex sm:shrink-0 sm:flex-col sm:items-start">
            <Link to="/app" aria-label={t('home')} className="focus-ring inline-flex min-h-11 items-center rounded-sm">
              <BrandLogo />
            </Link>
            <SimulationNote className="order-last basis-full sm:order-none sm:-mt-1.5 sm:basis-auto xl:max-w-44 xl:leading-tight 2xl:max-w-none 2xl:leading-normal" />
          </div>

          <div className="ml-auto flex items-center gap-3 xl:order-3 xl:ml-0">
            <NotificationMenu />
            <AccountMenu />
            <Button ref={buttonRef} variant="secondary" aria-expanded={menuOpen} aria-controls={panelId} onClick={toggleMenu} className="xl:hidden">
              {t('menu')}
              <span className="mo-chevron"><Icon name="chevron-down" size={16} /></span>
            </Button>
          </div>

          {/* z-20: over the page, under the panels of the bell and the avatar (z-30). 5rem is the height of the header on a phone. */}
          <div id={panelId} className={`${menuOpen ? 'mo-pop flex' : 'hidden'} absolute inset-x-0 top-full z-20 max-h-[calc(100dvh-5rem)] min-w-0 flex-col gap-4 overflow-y-auto border-t border-line bg-panel px-4 pb-4 pt-3 shadow-overlay md:px-6 xl:static xl:z-auto xl:order-2 xl:flex xl:max-h-none xl:flex-1 xl:flex-row xl:items-center xl:justify-between xl:overflow-visible xl:border-0 xl:bg-transparent xl:p-0 xl:pl-3 xl:shadow-none 2xl:pl-6`}>
            <nav aria-label={t('mainNav')}>
              <ul className="flex flex-col gap-1 xl:flex-row xl:gap-5 2xl:gap-6">
                {CUSTOMER_NAV.map((item) => (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.end}
                      onClick={closeMenu}
                      className={({ isActive }) =>
                        `mo-nav-link mo-tint focus-ring flex min-h-11 items-center text-body xl:min-w-11 xl:justify-center xl:px-0 ${isActive ? 'font-bold text-ink' : 'text-ink-2 hover:text-ink'}`
                      }
                    >
                      {t(item.labelKey)}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </nav>
            {hasAssistant ? <Button variant="secondary" onClick={() => { closeMenu(); setChatOpen(true); }} className="self-start xl:hidden"><Icon name="smart-toy" size={20} />{t('askAssistant')}</Button> : null}
            <ModeSwitch className="self-start" />
          </div>
        </div>
      </header>

      <MarketLinkContext.Provider value={renderLink}>
        <PantauanStrip section={pantauan} frameClass={FRAME} />
      </MarketLinkContext.Provider>

      <main id="konten-utama" ref={mainRef} tabIndex={-1} className={`${FRAME} flex-1 pb-12 pt-6 focus:outline-none`}>
        <PantauanContext.Provider value={pantauan}>
          <div key={page.key} ref={growFromPress} className={page.className}>
            <Outlet context={hasAssistant ? () => setChatOpen(true) : undefined} />
          </div>
        </PantauanContext.Provider>
      </main>
    </div>
    <SiteFooter frameClass={`${FRAME} xl:pr-24`} disclaimer={t('disclaimer')}>{isMock ? <MockDataBadge visible /> : null}</SiteFooter>
    {hasAssistant ? <AssistantChat open={chatOpen} onOpenChange={setChatOpen} menuButton={buttonRef} /> : null}
    </NotificationFeedContext.Provider>
  );
}
