import { useContext } from 'react';
import { cx } from '../../utils/cx.js';
import { MarketLinkContext } from './marketLinks.js';

/** Text link (FigCraft link style: bold, underlined, 44px touch height). */
export const LINK_CLASS = 'mo-ulink focus-ring inline-flex min-h-11 items-center -mx-1 rounded-sm px-1 text-label font-bold text-ink underline';

/** @param {{ to: string, className?: string, children: React.ReactNode }} props */
export function MarketLink({ to, className = LINK_CLASS, children, ...rest }) {
  const renderLink = useContext(MarketLinkContext);
  if (renderLink) return renderLink({ to, className: cx(className), children, ...rest });
  return (
    <a href={to} className={cx(className)} {...rest}>
      {children}
    </a>
  );
}
