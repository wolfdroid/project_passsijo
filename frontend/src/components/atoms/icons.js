/**
 * Registry of icons: name → original FigCraft SVG file in public/assets/icons/.
 * Only icons that are used are listed; add a name here (and copy the unchanged SVG) when a batch needs it.
 */
export const ICON_FILES = {
  search: 'icon-search.svg',
  info: 'icon-info.svg',
  // Batch 7 (navigation and header): unchanged FigCraft SVGs.
  bell: 'icon-bell.svg',
  'chevron-down': 'icon-chevron-down.svg',
  home: 'icon-home.svg',
  community: 'icon-community.svg',
  support: 'icon-support.svg',
  research: 'icon-research.svg',
  settings: 'icon-settings.svg',
  documents: 'icon-documents.svg',
  market: 'icon-market.svg',
  logout: 'icon-logout.svg',
  funds: 'icon-funds.svg',
  watchlist: 'icon-watchlist.svg',
  // Not in FigCraft: drawn for this app in the same style (24 px, line 1.75).
  'watchlist-fill': 'icon-watchlist-fill.svg', // the same star, filled: the stock is on a list
  mail: 'icon-mail.svg',
  sidebar: 'icon-sidebar.svg',
  pause: 'icon-pause.svg',
  play: 'icon-play.svg',
};

/**
 * Icons that FigCraft does not have: unchanged Material Symbols (Rounded) in public/assets/icons/material/ (Apache 2.0, see the README there).
 * A name ending in `-fill` is the filled form of the same symbol, for a control that is on (a reaction that is given).
 */
export const MATERIAL_ICON_FILES = {
  'thumb-up': 'ms-thumb-up.svg',
  'thumb-up-fill': 'ms-thumb-up-fill.svg',
  lightbulb: 'ms-lightbulb.svg',
  'lightbulb-fill': 'ms-lightbulb-fill.svg',
  'chat-bubble': 'ms-chat-bubble.svg',
  edit: 'ms-edit.svg',
  flag: 'ms-flag.svg',
  'add-photo-alternate': 'ms-add-photo-alternate.svg',
  close: 'ms-close.svg',
  forum: 'ms-forum.svg',
  image: 'ms-image.svg',
  'more-horiz': 'ms-more-horiz.svg',
  // The staff console: menu, page parts and the facts of its lists.
  dashboard: 'ms-dashboard.svg',
  'support-agent': 'ms-support-agent.svg',
  gavel: 'ms-gavel.svg',
  'menu-book': 'ms-menu-book.svg',
  'monitor-heart': 'ms-monitor-heart.svg',
  'toggle-on': 'ms-toggle-on.svg',
  'admin-panel-settings': 'ms-admin-panel-settings.svg',
  'receipt-long': 'ms-receipt-long.svg',
  help: 'ms-help.svg',
  refresh: 'ms-refresh.svg',
  'arrow-back': 'ms-arrow-back.svg',
  'arrow-forward': 'ms-arrow-forward.svg',
  'chevron-left': 'ms-chevron-left.svg',
  'chevron-right': 'ms-chevron-right.svg',
  add: 'ms-add.svg',
  schedule: 'ms-schedule.svg',
  person: 'ms-person.svg',
  group: 'ms-group.svg',
  'priority-high': 'ms-priority-high.svg',
  category: 'ms-category.svg',
  inbox: 'ms-inbox.svg',
  history: 'ms-history.svg',
  description: 'ms-description.svg',
  'trending-up': 'ms-trending-up.svg',
  warning: 'ms-warning.svg',
  'check-circle': 'ms-check-circle.svg',
  block: 'ms-block.svg',
  lock: 'ms-lock.svg',
  visibility: 'ms-visibility.svg',
  'visibility-off': 'ms-visibility-off.svg',
  delete: 'ms-delete.svg',
  undo: 'ms-undo.svg',
  send: 'ms-send.svg',
  download: 'ms-download.svg',
  'upload-file': 'ms-upload-file.svg',
  database: 'ms-database.svg',
  'swap-horiz': 'ms-swap-horiz.svg',
  'smart-toy': 'ms-smart-toy.svg',
};

/**
 * @param {string} name
 * @returns {string | null} URL of the SVG asset, or null for an unknown name
 */
export function iconUrl(name) {
  if (typeof name !== 'string') return null;
  if (Object.hasOwn(ICON_FILES, name)) return `${import.meta.env.BASE_URL}assets/icons/${ICON_FILES[name]}`;
  if (Object.hasOwn(MATERIAL_ICON_FILES, name)) return `${import.meta.env.BASE_URL}assets/icons/material/${MATERIAL_ICON_FILES[name]}`;
  return null;
}
