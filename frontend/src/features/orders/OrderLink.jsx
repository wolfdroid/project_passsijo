import { useContext } from 'react';
import { cx } from '../../utils/cx.js';
import { OrdersLinkContext } from './ordersLinks.js';

/** Text link (FigCraft link style: bold, underlined, 44px touch height). */
export const LINK_CLASS = 'mo-ulink focus-ring inline-flex min-h-11 items-center -mx-1 rounded-sm px-1 text-label font-bold text-ink underline';

/** @param {{ to: string, className?: string, children: React.ReactNode }} props */
export function OrderLink({ to, className = LINK_CLASS, children, ...rest }) {
  const renderLink = useContext(OrdersLinkContext);
  if (renderLink) return renderLink({ to, className: cx(className), children, ...rest });
  return (
    <a href={to} className={cx(className)} {...rest}>
      {children}
    </a>
  );
}
