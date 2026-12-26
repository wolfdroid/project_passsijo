import { cx } from '../../utils/cx.js';
import { STOCK_LOGOS } from './stockLogos.js';

const SIZES = { sm: 'size-6 rounded-sm text-caption', md: 'size-10 rounded-md text-body', lg: 'size-14 rounded-md text-section' };

/**
 * The logo of the company behind a stock code; the first letter of the code when there is none. Decorative: the code is always written beside it.
 *
 * @param {object} props
 * @param {string} props.symbol
 * @param {'sm' | 'md' | 'lg'} [props.size='md'] 24, 40 or 56 px
 * @param {string} [props.className]
 */
export function StockLogo({ symbol, size = 'md', className }) {
  const box = cx('shrink-0', SIZES[size], className);
  if (STOCK_LOGOS.includes(symbol)) return <img src={`${import.meta.env.BASE_URL}assets/logos/${symbol.toLowerCase()}.svg`} alt="" width={64} height={64} data-logo={symbol} className={box} />;
  return <span aria-hidden="true" className={cx('inline-flex items-center justify-center bg-teal-deep font-bold text-on-deep', box)}>{symbol.charAt(0)}</span>;
}
