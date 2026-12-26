import { useContext } from 'react';
import { ProfileLinkContext } from './profileLinks.js';

/** Text link (FigCraft link style: bold, underlined, 44px touch height). */
export const TEXT_LINK = 'mo-ulink focus-ring inline-flex min-h-11 items-center -mx-1 rounded-sm px-1 text-label font-bold text-ink underline';
/** Links with the look of Button "primary" and "secondary". Their words go in a `mo-face`, which answers a press. */
export const PILL_LINK = 'mo-control mo-tint focus-ring inline-flex min-h-11 items-center justify-center rounded-pill bg-action px-5 text-body font-bold text-on-bright hover:bg-action-hover';
export const OUTLINE_LINK = 'mo-control mo-tint focus-ring inline-flex min-h-11 items-center justify-center rounded-pill border border-ink-3 bg-panel px-5 text-body font-bold text-ink hover:bg-bg';

/** @param {{ to: string, className?: string, onClick?: () => void, children: React.ReactNode }} props */
export function ProfileLink({ to, className = TEXT_LINK, children, ...rest }) {
  const renderLink = useContext(ProfileLinkContext);
  if (renderLink) return renderLink({ to, className, children, ...rest });
  return (
    <a href={to} className={className} {...rest}>
      {children}
    </a>
  );
}
