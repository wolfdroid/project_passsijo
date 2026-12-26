import { cx } from '../../utils/cx.js';
import { Icon } from './Icon.jsx';

// Focus styles come from the shared utilities in styles/index.css (focus-box, focus-ring-within).
const STATES = {
  normal: 'border-ink-3 bg-panel focus-box',
  // Read-only keeps the same visible border as a normal input (>= 3:1 against the card, WCAG 1.4.11)
  // and is told apart by its grey fill. Disabled is lighter and muted.
  readOnly: 'border-ink-3 bg-bg focus-box',
  // Invalid keeps a 2px red border; focus adds the 3px primary ring so focus stays visible.
  invalid: 'border-loss bg-panel outline-2 -outline-offset-2 outline-loss focus-ring-within',
  disabled: 'cursor-not-allowed border-line bg-disabled',
};

/**
 * Single-line text input (FigCraft "input" frame). Controlled by the caller.
 * Native attributes (id, value, onChange, placeholder, autoComplete, ref, …) go to the <input>;
 * `className` goes to the outer box. Money fields stay strings managed by the caller.
 *
 * @param {object} props
 * @param {boolean} [props.invalid=false] sets aria-invalid; the message lives in FormField
 * @param {boolean} [props.readOnly=false]
 * @param {boolean} [props.disabled=false]
 * @param {string} [props.type='text']
 * @param {string} [props.icon] a decorative icon at the start, a name of icons.js; it takes the primary colour while the box has focus
 * @param {React.ReactNode} [props.endAdornment] e.g. an icon button on the right
 * @param {string} [props.className]
 */
export function TextInput({
  invalid = false,
  readOnly = false,
  disabled = false,
  type = 'text',
  icon,
  endAdornment,
  className,
  ...rest
}) {
  let state = STATES.normal;
  if (disabled) state = STATES.disabled;
  else if (invalid) state = STATES.invalid;
  else if (readOnly) state = STATES.readOnly;

  return (
    <div className={cx('mo-tint group flex h-12 w-full items-center rounded-md border', state, className)}>
      {icon ? <Icon name={icon} size={20} className="mo-tint pointer-events-none ml-4 -mr-1 text-ink-3 group-focus-within:text-primary" /> : null}
      <input
        type={type}
        readOnly={readOnly}
        disabled={disabled}
        aria-invalid={invalid ? 'true' : undefined}
        className="h-full min-w-0 flex-1 rounded-md bg-transparent px-4 text-body text-ink outline-none placeholder:text-ink-3 disabled:cursor-not-allowed disabled:text-ink-3"
        {...rest}
      />
      {endAdornment ? <div className="shrink-0 pr-4">{endAdornment}</div> : null}
    </div>
  );
}
