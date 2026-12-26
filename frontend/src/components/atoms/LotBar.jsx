import { cx } from '../../utils/cx.js';

const MAX_BLOCKS = 10; // more lots than this are too narrow to count, so one bar shows the same share

/**
 * How much of an order is filled, one block for each lot: "2 dari 5 lot" is two of five blocks. An order of many lots, or whose lot size is not known, is one bar.
 *
 * @param {object} props
 * @param {number} props.filled shares filled
 * @param {number} props.total shares ordered
 * @param {number | null} [props.lotSize] shares per lot
 * @param {string} [props.label] makes it a progress bar with this name; without it the bar only repeats the words beside it and is hidden from a screen reader
 * @param {string} [props.className]
 */
export function LotBar({ filled, total, lotSize = null, label, className }) {
  const lots = total / lotSize;
  const blocks = Number.isInteger(lots) && lots >= 1 && lots <= MAX_BLOCKS ? lots : 1;
  const semantics = label ? { role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': filled } : { 'aria-hidden': true };
  return (
    <div {...semantics} className={cx('flex gap-1', className)}>
      {Array.from({ length: blocks }, (_, block) => {
        const share = Math.min(1, Math.max(0, (filled * blocks) / total - block));
        return (
          <span key={block} className="h-2 flex-1 overflow-hidden rounded-pill bg-disabled">
            {share > 0 ? <span className="mo-grow block h-full rounded-pill bg-primary" style={{ width: `${share * 100}%` }} /> : null}
          </span>
        );
      })}
    </div>
  );
}
