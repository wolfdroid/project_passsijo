import { cx } from '../../utils/cx.js';

/**
 * The name of a column, inside a cell, for a table whose rows are stacked on a phone (the header row is then out of sight). Hidden from a screen reader, which reads the column header already.
 *
 * @param {{ children: React.ReactNode, className?: string }} props `block` puts the name above the value
 */
export function CellLabel({ children, className }) {
  return <span aria-hidden="true" className={cx('text-label text-ink-2 md:hidden', className)}>{children} </span>;
}
