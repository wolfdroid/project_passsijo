import { useContext } from 'react';
import { cx } from '../../utils/cx.js';
import { PortfolioLinkContext } from './portfolioLinks.js';

/** Text link (FigCraft link style: bold, underlined, 44px touch height). */
export const LINK_CLASS = 'mo-ulink focus-ring inline-flex min-h-11 items-center -mx-1 rounded-sm px-1 text-label font-bold text-ink underline';
/** Primary pill that is a link (same look as Button variant "primary"). Its words go in a `mo-face`, which answers a press. */
export const PILL_LINK_CLASS = 'mo-control mo-tint focus-ring inline-flex min-h-11 w-full items-center justify-center rounded-pill bg-action px-5 text-body font-bold text-on-bright hover:bg-action-hover';

/** Secondary pill that is a link (same look as Button variant "secondary"). */
export const SECONDARY_PILL_LINK_CLASS = 'mo-control mo-tint focus-ring inline-flex min-h-11 w-full items-center justify-center rounded-pill border border-ink-3 bg-panel px-5 text-body font-bold text-ink hover:bg-bg';

/** @param {{ to: string, className?: string, children: React.ReactNode }} props */
export function PortfolioLink({ to, className = LINK_CLASS, children, ...rest }) {
  const renderLink = useContext(PortfolioLinkContext);
  if (renderLink) return renderLink({ to, className: cx(className), children, ...rest });
  return (
    <a href={to} className={cx(className)} {...rest}>
      {children}
    </a>
  );
}
