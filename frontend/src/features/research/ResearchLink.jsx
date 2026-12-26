import { useContext } from 'react';
import { cx } from '../../utils/cx.js';
import { ResearchLinkContext } from './researchLinks.js';

export const LINK_CLASS = 'mo-ulink mo-tint focus-ring inline-flex min-h-11 max-w-full items-center -mx-1 rounded-sm px-1 text-label font-bold text-ink underline';

/** An internal link of the Research screens (an atom of this feature): the route draws it, so the router stays in src/app. @param {{ to: string, className?: string, children: React.ReactNode }} props */
export function ResearchLink({ to, className = LINK_CLASS, children, ...rest }) {
  const renderLink = useContext(ResearchLinkContext);
  if (renderLink) return renderLink({ to, className: cx(className), children, ...rest });
  return (
    <a href={to} className={cx(className)} {...rest}>
      {children}
    </a>
  );
}
