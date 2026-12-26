/**
 * Navigation data for the layouts. Labels follow the prototype (BIONS Prototype Visual Enhancement); targets follow
 * FE guide §6. Data only, so tests and layouts read the same list.
 */

/** Main navigation of the customer header (prototype order). `end` makes /app match only the dashboard. `labelKey` is the name in layouts/messages.js. */
export const CUSTOMER_NAV = Object.freeze([
  { labelKey: 'nav.home', to: '/app', end: true },
  { labelKey: 'nav.market', to: '/app/market' },
  { labelKey: 'nav.portfolio', to: '/app/portfolio' },
  { labelKey: 'nav.orders', to: '/app/orders' },
  { labelKey: 'nav.research', to: '/app/research' },
  { labelKey: 'nav.community', to: '/app/community' },
]);

/**
 * Routes of FE guide §6 that the prototype does not show in the header: reachable from the account menu.
 * Sign-out is not here: it belongs to the auth batch.
 */
export const ACCOUNT_MENU = Object.freeze([
  { labelKey: 'account.watchlists', to: '/app/watchlists', icon: 'watchlist' },
  { labelKey: 'account.funding', to: '/app/funding', icon: 'funds' },
  { labelKey: 'account.documents', to: '/app/documents', icon: 'documents' },
  { labelKey: 'account.support', to: '/app/support', icon: 'support' },
  { labelKey: 'account.settings', to: '/app/settings', icon: 'settings' },
]);

/**
 * Staff sidebar groups. Labels, groups and order follow the final FigCraft "BIONS Konsol Staf" pages (UX-1B.1).
 * `page` is a key of STAFF_PAGES (utils/staffPermissions.js): the layout shows only the items the user's grants open
 * (Batch 21b). Routes and `page` keys did not change. `note` is a short caption shown under the label.
 */
export const STAFF_NAV_GROUPS = Object.freeze([
  { titleKey: 'staff.group.main', items: [{ labelKey: 'staff.overview', to: '/staff', end: true, icon: 'dashboard', page: 'dashboard' }] },
  {
    titleKey: 'staff.group.operations',
    items: [
      { labelKey: 'staff.support', to: '/staff/dukungan', icon: 'support-agent', page: 'support' },
      { labelKey: 'staff.moderation', to: '/staff/moderasi', icon: 'gavel', page: 'moderation' },
      { labelKey: 'staff.research', to: '/staff/riset', icon: 'menu-book', page: 'research' },
      { labelKey: 'staff.status', to: '/staff/status-layanan', icon: 'monitor-heart', page: 'serviceStatus' },
      { labelKey: 'staff.simulation', to: '/staff/kontrol-simulasi', icon: 'toggle-on', page: 'serviceControls' },
    ],
  },
  {
    titleKey: 'staff.group.access',
    items: [
      { labelKey: 'staff.roles', to: '/staff/peran-akses', icon: 'admin-panel-settings', page: 'access' },
      { labelKey: 'staff.audit', to: '/staff/log-audit', icon: 'receipt-long', page: 'auditLog', noteKey: 'staff.notAvailable' },
    ],
  },
]);

/** Staff items of the group "Bantuan" below the groups ("Keluar", group "Akun", is a button of the layout, not a route). */
export const STAFF_FOOTER_NAV = Object.freeze([
  { labelKey: 'staff.guide', to: '/staff/panduan', icon: 'help', page: 'guide' },
  { labelKey: 'staff.settings', to: '/staff/pengaturan', icon: 'settings', page: 'settings' },
]);
