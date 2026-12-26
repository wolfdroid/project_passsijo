import { useContext } from 'react';
import { buttonClass } from '../../components/index.js';
import { PortfolioLinkContext } from './portfolioLinks.js';

/**
 * An internal link with the look of a Button `variant`: a text link when none is given. Its words are in a `mo-face`, which answers a press.
 *
 * @param {{ to: string, variant?: 'link' | 'primary' | 'secondary', className?: string, children: React.ReactNode }} props
 */
export function PortfolioLink({ to, variant = 'link', className, children, ...rest }) {
  const renderLink = useContext(PortfolioLinkContext);
  const look = buttonClass(variant, className);
  const face = <span className="mo-face">{children}</span>;
  if (renderLink) return renderLink({ to, className: look, children: face, ...rest });
  return (
    <a href={to} className={look} {...rest}>
      {face}
    </a>
  );
}
