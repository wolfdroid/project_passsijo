import { useContext } from 'react';
import { cx } from '../../utils/cx.js';
import { StaffLinkContext } from './staffLinks.js';

/** Text link of a staff card (bold, underlined, 44 px high). */
export const STAFF_LINK_CLASS = 'mo-ulink focus-ring inline-flex min-h-11 items-center -mx-1 rounded-sm px-1 text-label font-bold text-ink underline';

/** @param {{ to: string, className?: string, children: import('react').ReactNode }} props */
export function StaffLink({ to, className = STAFF_LINK_CLASS, children, ...rest }) {
  const renderLink = useContext(StaffLinkContext);
  if (renderLink) return renderLink({ to, className: cx(className), children, ...rest });
  return <a href={to} className={cx(className)} {...rest}>{children}</a>;
}
