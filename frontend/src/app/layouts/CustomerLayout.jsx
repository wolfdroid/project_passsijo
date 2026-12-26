import { useId, useMemo, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { Icon, MockDataBadge, ModeSwitch } from '../../components/index.js';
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
import { usePageEntrance } from '../usePageEntrance.js';
import { useRouteFocus } from '../useRouteFocus.js';
import { AccountMenu } from './AccountMenu.jsx';
import { BrandLogo } from './BrandLogo.jsx';
import { SHELL_MESSAGES } from './messages.js';
import { SiteFooter } from './SiteFooter.jsx';
import { NotificationMenu } from './NotificationMenu.jsx';

const renderLink = (props) => <Link {...props} />;
const FRAME = 'mx-auto w-full max-w-[1440px] px-4 md:px-6 xl:px-20';

/**
 * Layout of the signed-in customer area (prototype "Beranda · Nav atas").
 *
 * Header: logo, main navigation, ModeSwitch, the notification bell (NotificationMenu: Batch 17c), account menu. From 1280px (xl) the navigation and the
 * ModeSwitch sit in the header row; below that they are in one panel opened by the "Menu" button, so nothing
 * overflows or stacks on a narrow screen. Under the header: the "Pantauan"
 * strip (Batch 10d: ONE read of the customer's watchlists, drawn by PantauanStrip, and shared with Pasar and Detail saham through PantauanContext), the page, and the disclaimer.
 * The layout is only ever rendered for a signed-in customer (the route guard), so the read starts and stops with that session.
 *
 * The simulation strip (SimulationBanner) is not drawn (2026-12-22, at the owner's request); the header's ModeSwitch still says "Simulasi".
 * MockDataBadge (where the data comes from) appears only while the mock API is in use.
 * The learning assistant (AssistantChat) is drawn only in a build that switches it on. A page opens it with the function in the Outlet's context, which is undefined when there is no assistant.
 */
export function CustomerLayout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const hasAssistant = isAiEnabled();
  const panelId = useId();
  const mainRef = useRouteFocus();
  const page = usePageEntrance();
  const isMock = useMemo(() => getConfig().isMock, []);
  const pantauan = usePantauan();
  const t = useT(SHELL_MESSAGES);
  const notifications = useNotificationFeed(); // Batch 17c: ONE read of the notifications (page 1 and the server's unread count): at mount, when the bell opens, after a write; no timer

  return (
    <NotificationFeedContext.Provider value={notifications}>
    <div className="flex min-h-screen flex-col bg-bg">
      <a href="#konten-utama" className="focus-ring sr-only rounded-sm bg-panel px-4 py-2 font-bold focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50">
        {t('skip')}
      </a>
      <header className="relative bg-panel">
        <div className={`${FRAME} flex flex-wrap items-center gap-x-4 gap-y-2 py-3 xl:flex-nowrap`}>
          <Link to="/app" aria-label={t('home')} className="focus-ring inline-flex min-h-11 shrink-0 items-center rounded-sm">
            <BrandLogo />
          </Link>

          <div className="ml-auto flex items-center gap-3 xl:order-3 xl:ml-0">
            <NotificationMenu />
            <AccountMenu />
            <button
              type="button"
              aria-expanded={menuOpen}
              aria-controls={panelId}
              onClick={() => setMenuOpen((value) => !value)}
              className="mo-tint focus-ring inline-flex min-h-11 items-center gap-2 rounded-pill border border-ink px-4 font-bold text-ink hover:bg-bg xl:hidden"
            >
              {t('menu')}
              <span className="mo-chevron"><Icon name="chevron-down" size={16} /></span>
            </button>
          </div>

          <div id={panelId} className={`${menuOpen ? 'mo-sheet flex' : 'hidden'} order-last w-full min-w-0 flex-col gap-4 border-t border-line pt-3 xl:order-2 xl:flex xl:w-auto xl:flex-1 xl:pl-6 xl:flex-row xl:items-center xl:justify-between xl:border-0 xl:pt-0`}>
            <nav aria-label={t('mainNav')}>
              <ul className="flex flex-col gap-1 xl:flex-row xl:gap-6">
                {CUSTOMER_NAV.map((item) => (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.end}
                      onClick={() => setMenuOpen(false)}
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
            <ModeSwitch className="self-start" />
          </div>
        </div>
      </header>

      <MarketLinkContext.Provider value={renderLink}>
        <PantauanStrip section={pantauan} frameClass={FRAME} />
      </MarketLinkContext.Provider>

      <main id="konten-utama" ref={mainRef} tabIndex={-1} className={`${FRAME} flex-1 pb-12 pt-6 focus:outline-none`}>
        <PantauanContext.Provider value={pantauan}>
          <div key={page.key} className={page.className}>
            <Outlet context={hasAssistant ? () => setChatOpen(true) : undefined} />
          </div>
        </PantauanContext.Provider>
      </main>
    </div>
    <SiteFooter frameClass={`${FRAME} lg:pr-24`} disclaimer={t('disclaimer')}>{isMock ? <MockDataBadge visible /> : null}</SiteFooter>
    {hasAssistant ? <AssistantChat open={chatOpen} onOpenChange={setChatOpen} /> : null}
    </NotificationFeedContext.Provider>
  );
}
