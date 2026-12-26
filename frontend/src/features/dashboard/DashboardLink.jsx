import { useContext } from 'react';
import { buttonClass, Icon } from '../../components/index.js';
import { cx } from '../../utils/cx.js';
import { DashboardLinkContext } from './dashboardLinks.js';

const LINK_CLASS = buttonClass('link');

/**
 * @param {object} props
 * @param {string} props.to internal path
 * @param {string} [props.className] the look; a text link with an arrow when left out
 * @param {React.ReactNode} props.children
 */
export function DashboardLink({ to, className = LINK_CLASS, children, ...rest }) {
  const renderLink = useContext(DashboardLinkContext);
  const content = className === LINK_CLASS ? <span className="mo-face">{children}<Icon name="arrow-forward" size={16} className="mo-arrow" /></span> : children;
  if (renderLink) return renderLink({ to, className: cx(className), children: content, ...rest });
  return (
    <a href={to} className={cx(className)} {...rest}>
      {content}
    </a>
  );
}
