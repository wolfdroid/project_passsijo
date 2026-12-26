import { cx } from '../../utils/cx.js';
import { warnUnknownOption } from '../warn.js';
import { Icon } from './Icon.jsx';
import { Spinner } from './Spinner.jsx';

const BASE = 'mo-control mo-tint focus-ring inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-pill disabled:cursor-not-allowed disabled:text-ink-3';

const VARIANTS = {
  plain: 'text-ink-2 hover:bg-bg hover:text-ink aria-expanded:bg-bg aria-expanded:text-ink',
  accent: 'text-primary-ink hover:bg-bg',
  soft: 'bg-bg text-ink hover:bg-line',
  outline: 'border border-ink-3 bg-panel text-ink hover:bg-bg disabled:border-line disabled:hover:bg-panel',
  marked: 'border border-ink-3 bg-panel text-orange hover:bg-bg', // like outline, for something that is kept (a filled star)
};

/**
 * A round button with only an icon (44 px, motion guide A02 and A13): the icon lifts under the pointer and gives way under a press, the target stays still. Its name is read out and shown as a short tooltip,
 * so the button has one size in every language. While `busy` the click is ignored but the button stays focusable (aria-busy).
 *
 * @param {object} props
 * @param {string} props.icon a name of icons.js
 * @param {string} props.label the accessible name
 * @param {string | null} [props.tip] the words of the tooltip when they differ from the name (they are then also its description); null = no tooltip
 * @param {'start' | 'end'} [props.tipSide='end'] the edge of the button the tooltip keeps to, so it does not reach past the card
 * @param {'plain' | 'accent' | 'soft' | 'outline' | 'marked'} [props.variant='plain']
 * @param {number} [props.size=24] of the icon, in px
 * @param {'button' | 'submit'} [props.type='button']
 * @param {boolean} [props.busy=false]
 * @param {(event: React.MouseEvent<HTMLButtonElement>) => void} [props.onClick]
 * @param {React.ReactNode} [props.children] a mark on the button (an unread count), outside the part a press moves
 * @param {string} [props.className]
 */
export function IconButton({ icon, label, tip = label, tipSide = 'end', variant = 'plain', size = 24, type = 'button', busy = false, onClick, children, className, ...rest }) {
  let variantClass = VARIANTS[variant];
  if (!variantClass) {
    warnUnknownOption('IconButton', 'variant', variant, 'plain');
    variantClass = VARIANTS.plain;
  }
  return (
    <button
      type={type}
      aria-label={label}
      aria-description={tip !== null && tip !== label ? tip : undefined}
      data-tip={tip ?? undefined}
      aria-busy={busy ? 'true' : undefined}
      onClick={busy ? (event) => event.preventDefault() : onClick}
      className={cx(BASE, variantClass, tip !== null && 'mo-tip', tip !== null && tipSide === 'end' && 'mo-tip-end', className)}
      {...rest}
    >
      <span className="mo-face"><span className="mo-icon">{busy ? <Spinner size="sm" decorative /> : <Icon name={icon} size={size} />}</span></span>
      {children}
    </button>
  );
}
