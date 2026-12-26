import { STAFF_FOOTER_NAV, STAFF_NAV_GROUPS } from '../navigation.js';

const ALL_ITEMS = [...STAFF_NAV_GROUPS.flatMap((group) => group.items), ...STAFF_FOOTER_NAV];

/** The message key (SHELL_MESSAGES) of the title of the current page for the header: the nav item whose route is the longest prefix of the path. "Konsol Staf" for a page outside the menu. A plain paragraph: the page keeps its own h1. */
export function staffPageTitleKey(pathname) {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  let best = null;
  for (const item of ALL_ITEMS) {
    const match = item.end ? path === item.to : path === item.to || path.startsWith(`${item.to}/`);
    if (match && (!best || item.to.length > best.to.length)) best = item;
  }
  return best ? best.labelKey : 'staff.console';
}
