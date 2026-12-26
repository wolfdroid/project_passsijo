import { useContext } from 'react';
import { ProfileLinkContext } from './profileLinks.js';

/** Text link (FigCraft link style: bold, underlined, 44px touch height). */
export const TEXT_LINK = 'mo-ulink focus-ring inline-flex min-h-11 items-center -mx-1 rounded-sm px-1 text-label font-bold text-ink underline';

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
