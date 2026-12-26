import { cx } from '../../utils/cx.js';
import { Icon } from '../atoms/Icon.jsx';

/**
 * Something that is needed now and then: one line until it is opened (a native disclosure: the keyboard, a screen reader and "find in page" work without any script). The chevron turns and the content comes in once
 * (motion guide O12); closing is immediate.
 *
 * @param {object} props
 * @param {React.ReactNode} props.label the line; it may be a heading
 * @param {React.ReactNode} props.children
 * @param {string} [props.className] of the box
 * @param {string} [props.bodyClassName] of the content
 */
export function Disclosure({ label, children, className, bodyClassName = 'flex flex-col gap-3 pb-2' }) {
  return (
    <details className={cx('min-w-0', className)}>
      <summary className="mo-tint focus-ring inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-sm text-label font-bold text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
        <span className="mo-chevron"><Icon name="chevron-right" size={20} /></span>
        {label}
      </summary>
      <div className={cx('mo-enter min-w-0', bodyClassName)}>{children}</div>
    </details>
  );
}
