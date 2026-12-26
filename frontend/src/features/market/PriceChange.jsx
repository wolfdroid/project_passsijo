import { cx } from '../../utils/cx.js';
import { DIRECTION_TONE_CLASS } from '../../components/atoms/direction.js';
import { formatIDR } from '../../utils/money.js';
import { computePriceChange } from '../../utils/priceChange.js';
import { useT } from '../../i18n/index.js';
import { MARKET_MESSAGES } from './messages.js';

const MINUS = '\u2212';

function Mark({ direction }) {
  if (direction === 'flat') return <span aria-hidden="true">—</span>;
  const points = direction === 'up' ? '0,8 5,0 10,8' : '0,0 10,0 5,8';
  return (
    <svg width="10" height="8" viewBox="0 0 10 8" aria-hidden="true" className="self-center"><polygon points={points} fill="currentColor" /></svg>
  );
}

/**
 * The change of a price against the reading before (FigCraft: a triangle, the change, the percent). Computed here from the two canonical
 * money strings with exact arithmetic (utils/priceChange.js); nothing is shown when it can not be computed. The direction is also said in
 * words for a screen reader (colour and the triangle are never the only signal).
 *
 * @param {object} props
 * @param {string | null} props.last canonical money
 * @param {string | null} props.previous canonical money of the reading before
 * @param {boolean} [props.withAmount=false] "+150,00 (+2,80%)" instead of "+2,80%"
 * @param {string} [props.className]
 */
export function PriceChange({ last, previous, withAmount = false, className }) {
  const t = useT(MARKET_MESSAGES);
  const change = computePriceChange(last, previous);
  if (change === null) return <span className={cx('text-ink-2', className)}>—<span className="sr-only"> {t('change.none')}</span></span>;
  const amount = formatIDR(change.amount, { symbol: false, signed: true }).replace(/^-/, MINUS);
  return (
    <span className={cx('inline-flex items-baseline gap-1 whitespace-nowrap', DIRECTION_TONE_CLASS[change.direction], className)}>
      <Mark direction={change.direction} />
      <span className="sr-only">{t(`dir.${change.direction}`)} </span>
      <span>{withAmount ? `${amount} (${change.percent})` : change.percent}</span>
    </span>
  );
}
